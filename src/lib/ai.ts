import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import OpenAI, { toFile } from "openai";
import { createAdminClient } from "./supabase/admin";

// The single AI helper (D2). Every AI call goes through logged(), which writes one ai_calls row per call,
// success or error, with response time and cost. Server only: the key never reaches the browser (P3).

// Models: one constant each, so switching is a one-line edit. Prices checked on developers.openai.com, Dec 16 2026.
export const INTERVIEWER_MODEL = "gpt-6.1-terra"; // Responses API, $1 / $5 per 1M input / output tokens
export const TTS_MODEL = "tts-1"; // /v1/audio/speech, $15 per 1M characters (shuts down Jan 6 2027)
export const TTS_VOICE = "alloy";
// Speech-to-text: the only OpenAI model with word timestamps (ARCHITECTURE.md decision b). $0.006 per audio minute
// (shuts down Feb 26 2027).
export const TRANSCRIBE_MODEL = "whisper-1";
export const TRANSCRIBE_PROMPT = "stt-fillers.v1";
// Shorter than the answer route's maxDuration (60 s), so a slow call still fails here and gets logged.
const TRANSCRIBE_TIMEOUT_MS = 45_000;

const PRICES = {
  [INTERVIEWER_MODEL]: { inputPerToken: 1 / 1e6, outputPerToken: 5 / 1e6 },
  [TTS_MODEL]: { perChar: 15 / 1e6 },
  [TRANSCRIBE_MODEL]: { perMinute: 0.006 },
} as const;

type Step = "question" | "follow_up" | "transcription" | "speech" | "report" | "job_check" | "closing"; // job_check: 006, closing: 007

type LogMeta = {
  step: Step;
  model: string;
  interviewId?: string | null;
  turnId?: string | null;
  promptVersion?: string | null;
  input: unknown;
};

// No hidden SDK retries (the log shows every real call); retry-once is loggedWithRetry() below.
const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 0, timeout: 20_000 });

// Runs one AI call, times it, and writes its ai_calls row. Returns the result and the log row id.
// On an AI error the row holds the error and the error is rethrown. If the log row cannot be written, that throws too.
async function logged<T>(
  meta: LogMeta,
  call: () => Promise<{ result: T; output: unknown; costUsd: number }>,
): Promise<{ result: T; logId: string }> {
  const started = Date.now();
  let outcome: { result: T; output: unknown; costUsd: number } | undefined;
  let failure: unknown;
  try {
    outcome = await call();
  } catch (e) {
    failure = e;
  }
  const { data, error } = await createAdminClient()
    .from("ai_calls")
    .insert({
      interview_id: meta.interviewId ?? null,
      turn_id: meta.turnId ?? null,
      step: meta.step,
      prompt_version: meta.promptVersion ?? null,
      model: meta.model,
      input: meta.input,
      output: outcome?.output ?? null,
      response_ms: Date.now() - started,
      cost_usd: outcome ? Number(outcome.costUsd.toFixed(6)) : null,
      error: failure ? errorText(failure) : null,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`Could not write the AI call log: ${error?.message}`);
  if (failure || !outcome) throw failure;
  return { result: outcome.result, logId: data.id };
}

// Failure cases: "retry once". Each attempt is its own ai_calls row; the second is marked attempt 2 in its input.
// If the second attempt fails too, its error is thrown and the caller saves the interview as failed.
async function loggedWithRetry<T>(
  meta: LogMeta,
  call: () => Promise<{ result: T; output: unknown; costUsd: number }>,
): Promise<{ result: T; logId: string }> {
  try {
    return await logged(meta, call);
  } catch (first) {
    console.warn(`AI ${meta.step} failed, retrying once:`, errorText(first));
    const input = meta.input && typeof meta.input === "object" ? { ...meta.input, attempt: 2 } : { input: meta.input, attempt: 2 };
    return logged({ ...meta, input }, call);
  }
}

function errorText(e: unknown): string {
  if (e instanceof OpenAI.APIError) return `${e.status ?? ""} ${e.name}: ${e.message}`.trim();
  return e instanceof Error ? `${e.name}: ${e.message}` : String(e);
}

// Prompt files live in prompts/ with the version in the name, e.g. "interviewer.v1" -> prompts/interviewer.v1.md.
async function loadPrompt(version: string): Promise<string> {
  return readFile(path.join(process.cwd(), "prompts", `${version}.md`), "utf8");
}

// LLM call (interviewer now; analyzer later). The prompt file is the instructions; input is the request.
// With jsonSchema the model must answer with JSON matching it (Structured Outputs); text is that JSON, unparsed.
export async function generateText(opts: {
  step: Step;
  promptVersion: string;
  input: string;
  interviewId: string | null; // null: not tied to an interview (the Setup job-description check)
  turnId?: string | null;
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  // The analyzer (F4) asks for a little reasoning and more time than the interviewer's quick turns.
  reasoningEffort?: "none" | "low";
  timeoutMs?: number;
  // false: one attempt only (the report: its screen has a Retry button, and two attempts would not fit in 60 s).
  retry?: boolean;
}): Promise<{ text: string; logId: string }> {
  const instructions = await loadPrompt(opts.promptVersion);
  const { result, logId } = await (opts.retry === false ? logged : loggedWithRetry)(
    {
      step: opts.step,
      model: INTERVIEWER_MODEL,
      interviewId: opts.interviewId,
      turnId: opts.turnId,
      promptVersion: opts.promptVersion,
      input: {
        instructions,
        input: opts.input,
        json_schema: opts.jsonSchema ?? null,
        reasoning_effort: opts.reasoningEffort ?? "none",
      },
    },
    async () => {
      const res = await openai.responses.create(
        {
          model: INTERVIEWER_MODEL,
          instructions,
          input: opts.input,
          reasoning: { effort: opts.reasoningEffort ?? "none" }, // "none" by default: speed matters for I4
          ...(opts.jsonSchema && {
            text: {
              format: { type: "json_schema", name: opts.jsonSchema.name, schema: opts.jsonSchema.schema, strict: true },
            },
          }),
        },
        opts.timeoutMs ? { timeout: opts.timeoutMs } : undefined,
      );
      const text = res.output_text.trim();
      if (!text) throw new Error("The model returned an empty answer.");
      const price = PRICES[INTERVIEWER_MODEL];
      const usage = res.usage;
      return {
        result: text,
        output: { text, usage: usage ?? null, response_id: res.id },
        costUsd: usage
          ? usage.input_tokens * price.inputPerToken + usage.output_tokens * price.outputPerToken
          : 0,
      };
    },
  );
  return { text: result, logId };
}

// Text-to-speech for the interviewer's voice. Returns mp3 bytes; the log keeps the text, not the audio.
export async function speak(opts: { text: string; interviewId: string; turnId: string }): Promise<ArrayBuffer> {
  const { result } = await loggedWithRetry(
    {
      step: "speech",
      model: TTS_MODEL,
      interviewId: opts.interviewId,
      turnId: opts.turnId,
      input: { text: opts.text, voice: TTS_VOICE, format: "mp3" },
    },
    async () => {
      const res = await openai.audio.speech.create({
        model: TTS_MODEL,
        voice: TTS_VOICE,
        input: opts.text,
        response_format: "mp3",
      });
      const audio = await res.arrayBuffer();
      return {
        result: audio,
        output: { format: "mp3", bytes: audio.byteLength },
        costUsd: opts.text.length * PRICES[TTS_MODEL].perChar,
      };
    },
  );
  return result;
}

export type Word = { word: string; start: number; end: number }; // seconds from the start of the audio

// Speech-to-text of one answer, with word timestamps. The prompt is written full of fillers so whisper keeps
// "um" and "uh" (check 6). The log keeps the full text and words, not the audio (that is in Storage).
export async function transcribe(opts: {
  audio: ArrayBuffer;
  filename: string;
  type: string;
  interviewId: string;
  turnId: string;
}): Promise<{ text: string; words: Word[]; durationSec: number; noSpeechProbs: number[]; prompt: string }> {
  const prompt = (await loadPrompt(TRANSCRIBE_PROMPT)).trim();
  const { result } = await loggedWithRetry(
    {
      step: "transcription",
      model: TRANSCRIBE_MODEL,
      interviewId: opts.interviewId,
      turnId: opts.turnId,
      promptVersion: TRANSCRIBE_PROMPT,
      input: { filename: opts.filename, type: opts.type, bytes: opts.audio.byteLength, prompt },
    },
    async () => {
      const res = await openai.audio.transcriptions.create(
        {
          model: TRANSCRIBE_MODEL,
          file: await toFile(opts.audio, opts.filename, { type: opts.type }),
          response_format: "verbose_json",
          timestamp_granularities: ["word", "segment"], // segments carry no_speech_prob
          prompt,
        },
        { timeout: TRANSCRIBE_TIMEOUT_MS },
      );
      const text = res.text.trim();
      const words: Word[] = (res.words ?? []).map((w) => ({ word: w.word, start: w.start, end: w.end }));
      const noSpeechProbs = (res.segments ?? []).map((seg) => seg.no_speech_prob);
      return {
        result: { text, words, durationSec: res.duration, noSpeechProbs },
        output: { text, words, duration: res.duration, language: res.language, no_speech_probs: noSpeechProbs },
        costUsd: (res.duration / 60) * PRICES[TRANSCRIBE_MODEL].perMinute,
      };
    },
  );
  return { ...result, prompt };
}

// Links an ai_calls row to the turn it produced (the turn does not exist until after the call).
// step: set when the model chose what the call became (a follow-up or a main question).
export async function linkCallToTurn(logId: string, turnId: string, step?: Step): Promise<void> {
  const { error } = await createAdminClient()
    .from("ai_calls")
    .update(step ? { turn_id: turnId, step } : { turn_id: turnId })
    .eq("id", logId);
  if (error) throw new Error(`Could not link the AI call log to the turn: ${error.message}`);
}
