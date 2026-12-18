import { getAccount } from "@/lib/auth";
import { transcribe, type Word } from "@/lib/ai";
import { getOwnInterview, isUuid } from "@/lib/interviews";
import { debugAllowed, debugWords } from "@/lib/debug";
import { failInterview } from "@/lib/lifecycle";
import { parseVoice } from "@/lib/voice";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Longer than the transcription timeout in src/lib/ai.ts (45 s), so a slow call is logged as failed, not cut off.
export const maxDuration = 60;

const MAX_BYTES = 25 * 1024 * 1024; // the bucket's and the speech-to-text limit
const MAX_RECORDING_MS = 185_000; // the turn ends at 3:00; a little slack for the browser's clock
const AUDIO_TYPES: Record<string, string> = { "audio/webm": "webm", "audio/mp4": "mp4", "audio/ogg": "ogg" }; // Chrome/Edge, Safari, Firefox

const fail = (status: number, error: string, code?: string) => Response.json({ error, code }, { status });

// POST: one recorded answer (I2, D1). Stores the audio, transcribes it on the server, works out time to start
// and answer length (ARCHITECTURE.md decision a) and saves them on the turn. Owner only (P1).
// Form fields: audio (the recording), recording_ms (the browser's recording duration), and speech_start_ms
// (optional: when the browser's mic level first showed speech, ms after recording started), and speech_detected
// (optional "true"/"false": whether the mic level showed speech at all; left out when it could not be measured).
export async function POST(req: Request, ctx: RouteContext<"/api/turns/[turnId]/answer">) {
  const account = await getAccount();
  if (!account?.noticeAcceptedAt) return fail(401, "Not signed in");

  const { turnId } = await ctx.params;
  if (!isUuid(turnId)) return fail(404, "Not found");

  const supabase = await createClient();
  const { data: turn, error: turnError } = await supabase
    .from("turns")
    .select("id, interview_id, transcript")
    .eq("id", turnId)
    .maybeSingle();
  if (turnError) return fail(500, `Could not load the question: ${turnError.message}`);
  const interview = turn ? await getOwnInterview(account.id, turn.interview_id) : null;
  if (!turn || !interview) return fail(404, "Not found");
  if (interview.status !== "in_progress") return fail(409, "This interview has already ended.");
  if (turn.transcript !== null) return fail(409, "This answer is already saved.");

  const form = await req.formData().catch(() => null);

  // Debug interviews (staff, localhost): a typed answer instead of audio. No storage, no transcription.
  const debugText = String(form?.get("debug_text") ?? "").trim();
  if (debugText) {
    if (!debugAllowed(account)) return fail(403, "Typed answers are only for staff debug interviews.");
    const words = debugWords(debugText);
    const recording = Math.round((words.at(-1)?.end ?? 1) * 1000) + 500;
    const { data: saved, error } = await createAdminClient()
      .from("turns")
      .update({
        transcript: debugText,
        words,
        recording_ms: recording,
        time_to_start_ms: 1000,
        answer_length_ms: recording - 1000,
        answered_at: new Date().toISOString(),
      })
      .eq("id", turn.id)
      .is("transcript", null)
      .select("id")
      .maybeSingle();
    if (error) return fail(500, `Your answer could not be saved: ${error.message}`);
    if (!saved) return fail(409, "This answer is already saved.");
    return Response.json({ saved: true, transcript: debugText });
  }

  // Validate the upload.
  const audio = form?.get("audio");
  const recordingMs = Number(form?.get("recording_ms"));
  if (!(audio instanceof File) || audio.size === 0) return fail(400, "No recording was received.");
  if (audio.size > MAX_BYTES) return fail(400, "The recording is too large.");
  const type = audio.type.split(";")[0].trim().toLowerCase(); // "audio/webm;codecs=opus" -> "audio/webm"
  const ext = AUDIO_TYPES[type];
  if (!ext) return fail(400, `This recording format is not supported (${audio.type || "unknown"}).`);
  if (!Number.isInteger(recordingMs) || recordingMs < 1 || recordingMs > MAX_RECORDING_MS) {
    return fail(400, "The recording length is missing or invalid.");
  }
  const speechStartRaw = form?.get("speech_start_ms");
  const speechStartMs = speechStartRaw === null || speechStartRaw === undefined ? null : Number(speechStartRaw);
  if (speechStartMs !== null && (!Number.isInteger(speechStartMs) || speechStartMs < 0 || speechStartMs > recordingMs)) {
    return fail(400, "The speech start time is invalid.");
  }
  const speechDetected = form?.get("speech_detected") ?? null;
  if (speechDetected !== null && speechDetected !== "true" && speechDetected !== "false") {
    return fail(400, "The speech flag is invalid.");
  }
  // The mic level never showed speech: whatever whisper would make of the silence (it invents text, primed by the
  // filler prompt), there is no answer. Nothing is stored or transcribed.
  if (speechDetected === "false") return nothingTranscribed();

  // Store first, so the audio is kept even if transcription fails (F6 keeps "what was captured").
  // upsert: a retake after "nothing transcribed" replaces the empty attempt at the same path.
  const bytes = await audio.arrayBuffer();
  const audioPath = `${interview.owner_id}/${interview.id}/${turn.id}.${ext}`;
  const admin = createAdminClient();
  const { error: uploadError } = await admin.storage
    .from("answers")
    .upload(audioPath, bytes, { contentType: type, upsert: true });
  if (uploadError) {
    console.error("Answer upload failed", uploadError);
    return fail(502, "Your answer could not be stored. Try again.");
  }

  let stt: Awaited<ReturnType<typeof transcribe>>;
  try {
    stt = await transcribe({
      audio: bytes,
      filename: `${turn.id}.${ext}`,
      type,
      interviewId: interview.id,
      turnId: turn.id,
    });
  } catch (e) {
    console.error("Transcription failed twice", e);
    // The audio is already in storage; keep its path on the turn ("save ... with what was captured").
    await admin.from("turns").update({ audio_path: audioPath }).eq("id", turn.id).is("transcript", null);
    return failInterview(interview.id, "Your answer could not be transcribed");
  }

  // Nothing transcribed: never save an empty answer (Failure cases).
  if (
    !hasSpeech(stt.text) ||
    stt.words.length === 0 ||
    isPromptEcho(stt.text, stt.prompt) ||
    allNoSpeech(stt.noSpeechProbs)
  ) {
    return nothingTranscribed();
  }

  // Decision (a): second 0 of the audio is the end of the question. Time to start comes from the browser's mic
  // level (whisper places a first "um" up to ~2 s late); if the browser heard no speech, whisper's first word.
  const timeToStartMs =
    speechStartMs ?? Math.min(recordingMs, Math.round(firstWordStart(stt.words) * 1000));
  const answerLengthMs = recordingMs - timeToStartMs;
  if (Math.abs(stt.durationSec * 1000 - recordingMs) > 3000) {
    console.warn(`Turn ${turn.id}: browser says ${recordingMs} ms, audio file says ${stt.durationSec} s`);
  }

  // Only fill a turn that has no answer yet, so a double submit can never overwrite one.
  const { data: saved, error: saveError } = await admin
    .from("turns")
    .update({
      transcript: stt.text,
      words: stt.words,
      audio_path: audioPath,
      recording_ms: recordingMs,
      time_to_start_ms: timeToStartMs,
      answer_length_ms: answerLengthMs,
      answered_at: new Date().toISOString(),
    })
    .eq("id", turn.id)
    .is("transcript", null)
    .select("id")
    .maybeSingle();
  if (saveError) return fail(500, `Your answer could not be saved: ${saveError.message}`);
  if (!saved) return fail(409, "This answer is already saved.");

  // Voice analysis (extra): saved on its own, so a missing column (migration 005 not run yet) or a malformed
  // summary never costs the user their answer.
  const voice = parseVoice(form?.get("voice"));
  if (voice) {
    const { error: voiceError } = await admin.from("turns").update({ voice }).eq("id", turn.id);
    if (voiceError) console.warn("Voice summary not saved:", voiceError.message);
  }

  return Response.json({ saved: true, transcript: stt.text });
}

function firstWordStart(words: Word[]): number {
  return Math.max(0, Math.min(...words.map((w) => w.start)));
}

function nothingTranscribed() {
  return fail(422, "We couldn't hear an answer. Please answer again.", "nothing_transcribed");
}

// Whisper's own estimate per segment that it heard no speech. Every segment above this = invented text.
const NO_SPEECH_PROB = 0.6;
function allNoSpeech(probs: number[]): boolean {
  return probs.length > 0 && probs.every((p) => p > NO_SPEECH_PROB);
}

// On silence whisper can return only dots or an ellipsis ("… …"). An answer needs at least one letter or digit.
function hasSpeech(text: string): boolean {
  return /[\p{L}\p{N}]/u.test(text);
}

// On silence whisper sometimes returns its own prompt. Treat that as nothing transcribed.
function isPromptEcho(text: string, prompt: string): boolean {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
  const t = norm(text);
  const p = norm(prompt);
  return t === p || (t.split(" ").length >= 8 && p.includes(t));
}
