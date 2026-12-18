import { beforeEach, describe, expect, it, vi } from "vitest";

// Tests for POST /api/turns/[turnId]/answer (F3.2) that need no microphone. Supabase and OpenAI are replaced by
// small in-memory fakes; the route and the real ownership check (getOwnInterview) run as they do in the app.

const OWNER = "11111111-1111-4111-8111-111111111111";
const OTHER_USER = "22222222-2222-4222-8222-222222222222";
const INTERVIEW = "33333333-3333-4333-8333-333333333333";
const TURN = "44444444-4444-4444-8444-444444444444";

type Row = Record<string, unknown>;
type Db = { interviews: Row[]; turns: Row[]; uploadError: { message: string } | null };

const state = vi.hoisted(() => ({
  db: null as unknown as Db,
  uploads: [] as { bucket: string; path: string; contentType: string }[],
  updates: [] as Row[],
}));

// A tiny stand-in for the Supabase query builder: select / eq / is / update / maybeSingle, and storage upload.
function fakeSupabase() {
  return {
    from(table: keyof Db) {
      const filters: [string, unknown][] = [];
      let patch: Row | null = null;
      const q = {
        select: () => q,
        eq: (col: string, val: unknown) => (filters.push([col, val]), q),
        is: (col: string, val: unknown) => (filters.push([col, val]), q),
        update: (p: Row) => ((patch = p), q),
        maybeSingle: async () => {
          const rows = (state.db[table] as Row[]).filter((r) => filters.every(([c, v]) => (r[c] ?? null) === v));
          const row = rows[0] ?? null;
          if (row && patch) {
            Object.assign(row, patch);
            state.updates.push(patch);
          }
          return { data: row, error: null };
        },
      };
      return q;
    },
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, _body: unknown, opts: { contentType: string }) => {
          state.uploads.push({ bucket, path, contentType: opts.contentType });
          return { error: state.db.uploadError };
        },
      }),
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => fakeSupabase() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => fakeSupabase() }));
vi.mock("@/lib/auth", () => ({ getAccount: vi.fn() }));
vi.mock("@/lib/ai", () => ({ transcribe: vi.fn() }));

const { getAccount } = await import("@/lib/auth");
const { transcribe } = await import("@/lib/ai");
const { POST } = await import("@/app/api/turns/[turnId]/answer/route");

const PROMPT = "Umm, so, uh, I mean, like, you know, I was, um, basically, kind of, sort of working on it.";
const WORDS = [
  { word: "Um", start: 8.02, end: 9.42 },
  { word: "so", start: 9.5, end: 9.8 },
];

function signIn(id: string | null, noticeAccepted = true) {
  vi.mocked(getAccount).mockResolvedValue(
    (id ? { id, noticeAcceptedAt: noticeAccepted ? "2026-12-16T00:00:00Z" : null } : null) as never,
  );
}

function stt(text: string, words = WORDS, noSpeechProbs = [0.05], durationSec = 30.4) {
  vi.mocked(transcribe).mockResolvedValue({ text, words, durationSec, noSpeechProbs, prompt: PROMPT });
}

function post(
  fields: { audio?: Blob | null; recording_ms?: string; speech_start_ms?: string; speech_detected?: string },
  turnId = TURN,
) {
  const form = new FormData();
  const audio = fields.audio === undefined ? new Blob([new Uint8Array(100)], { type: "audio/webm;codecs=opus" }) : fields.audio;
  if (audio) form.append("audio", audio, "answer.webm");
  form.append("recording_ms", fields.recording_ms ?? "30442");
  if (fields.speech_start_ms !== undefined) form.append("speech_start_ms", fields.speech_start_ms);
  if (fields.speech_detected !== undefined) form.append("speech_detected", fields.speech_detected);
  const req = new Request(`http://localhost/api/turns/${turnId}/answer`, { method: "POST", body: form });
  return POST(req, { params: Promise.resolve({ turnId }) } as Parameters<typeof POST>[1]);
}

const turn = () => state.db.turns[0];

beforeEach(() => {
  state.db = {
    interviews: [
      { id: INTERVIEW, owner_id: OWNER, target_role: null, length: "short", status: "in_progress", deleted_by_user_at: null },
    ],
    turns: [{ id: TURN, interview_id: INTERVIEW, transcript: null }],
    uploadError: null,
  };
  state.uploads = [];
  state.updates = [];
  vi.mocked(transcribe).mockReset();
  signIn(OWNER);
  stt("Um, so, I led the project.");
});

describe("who may answer", () => {
  it("401 when signed out", async () => {
    signIn(null);
    expect((await post({})).status).toBe(401);
  });

  it("401 when the notice is not accepted", async () => {
    signIn(OWNER, false);
    expect((await post({})).status).toBe(401);
  });

  it("404 for another user's turn, and nothing is stored or transcribed", async () => {
    signIn(OTHER_USER);
    expect((await post({})).status).toBe(404);
    expect(state.uploads).toHaveLength(0);
    expect(transcribe).not.toHaveBeenCalled();
  });

  it("404 for a deleted interview", async () => {
    state.db.interviews[0].deleted_by_user_at = "2026-12-16T00:00:00Z";
    expect((await post({})).status).toBe(404);
  });

  it("404 for an address that is not a turn id", async () => {
    expect((await post({}, "not-a-uuid")).status).toBe(404);
  });
});

describe("bad uploads (400)", () => {
  it("no audio", async () => {
    expect((await post({ audio: null })).status).toBe(400);
  });

  it("empty audio", async () => {
    expect((await post({ audio: new Blob([], { type: "audio/webm" }) })).status).toBe(400);
  });

  it("a type that is not webm or mp4", async () => {
    const res = await post({ audio: new Blob([new Uint8Array(10)], { type: "video/x-msvideo" }) });
    expect(res.status).toBe(400);
  });

  it("missing or impossible recording length", async () => {
    expect((await post({ recording_ms: "" })).status).toBe(400);
    expect((await post({ recording_ms: "0" })).status).toBe(400);
    expect((await post({ recording_ms: "200000" })).status).toBe(400); // over 3:00 plus slack
  });

  it("speech start after the end of the recording", async () => {
    expect((await post({ recording_ms: "5000", speech_start_ms: "6000" })).status).toBe(400);
    expect((await post({ speech_start_ms: "-1" })).status).toBe(400);
  });

  it("nothing is stored for a bad upload", async () => {
    await post({ audio: null });
    expect(state.uploads).toHaveLength(0);
  });
});

describe("already saved or ended (409)", () => {
  it("an answer is never overwritten", async () => {
    turn().transcript = "First answer.";
    expect((await post({})).status).toBe(409);
    expect(turn().transcript).toBe("First answer.");
    expect(state.uploads).toHaveLength(0);
  });

  it("the interview has ended", async () => {
    state.db.interviews[0].status = "completed";
    expect((await post({})).status).toBe(409);
  });
});

describe("nothing transcribed (422)", () => {
  it.each([
    ["empty text", "", []],
    ["no words", "Hello.", []],
    ["whisper echoing its prompt", PROMPT, WORDS],
    // Seen on the live site: a silent answer came back as ellipses, with "words" for them.
    ["only ellipses", "… …", [{ word: "…", start: 0, end: 1 }, { word: "…", start: 1, end: 2 }]],
    ["only dots", "...", [{ word: "...", start: 0, end: 1 }]],
    ["dots and spaces", ". .", [{ word: ".", start: 0, end: 1 }, { word: ".", start: 1, end: 2 }]],
  ])("%s: asks to repeat and saves no answer", async (_label, text, words) => {
    stt(text as string, words as typeof WORDS);
    const res = await post({ speech_start_ms: "5000" });
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("nothing_transcribed");
    expect(turn().transcript).toBeNull();
    expect(state.updates).toHaveLength(0);
  });
});

describe("whisper inventing text from silence (422)", () => {
  // Seen on the live site after ~2 s of saying nothing: "... ...", "CHIRPING", "And, uh, yeah."
  it("the browser heard no speech: 422 whatever whisper would say, nothing stored or transcribed", async () => {
    stt("And, uh, yeah.");
    const res = await post({ speech_detected: "false" });
    expect(res.status).toBe(422);
    expect((await res.json()).code).toBe("nothing_transcribed");
    expect(transcribe).not.toHaveBeenCalled();
    expect(state.uploads).toHaveLength(0);
    expect(turn().transcript).toBeNull();
  });

  it("the browser heard speech: saved as usual", async () => {
    expect((await post({ speech_detected: "true", speech_start_ms: "1200" })).status).toBe(200);
    expect(turn().transcript).toBe("Um, so, I led the project.");
  });

  it("a flag that is not true or false is a bad upload", async () => {
    expect((await post({ speech_detected: "maybe" })).status).toBe(400);
  });

  it.each([
    ["CHIRPING", [0.91]],
    ["And, uh, yeah.", [0.75, 0.62]],
  ])("every segment is probably not speech (%s): 422, no answer saved", async (text, probs) => {
    stt(text, [{ word: text, start: 0.5, end: 1 }], probs);
    const res = await post({});
    expect(res.status).toBe(422);
    expect(turn().transcript).toBeNull();
    expect(state.updates).toHaveLength(0);
  });

  it("one segment that is probably speech keeps the answer", async () => {
    stt("And, uh, yeah. I led the project.", WORDS, [0.9, 0.1]);
    expect((await post({})).status).toBe(200);
  });

  it("exactly 0.6 is not above the limit", async () => {
    stt("Yes.", WORDS, [0.6]);
    expect((await post({})).status).toBe(200);
  });
});

describe("AI or storage failure (502)", () => {
  it("transcription fails: said plainly, no answer saved", async () => {
    vi.mocked(transcribe).mockRejectedValue(new Error("timeout"));
    const res = await post({});
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/could not be transcribed/);
    expect(turn().transcript).toBeNull();
  });

  it("storage fails: not transcribed, not saved", async () => {
    state.db.uploadError = { message: "bucket full" };
    expect((await post({})).status).toBe(502);
    expect(transcribe).not.toHaveBeenCalled();
    expect(turn().transcript).toBeNull();
  });
});

describe("saved answer and time measures (ARCHITECTURE.md decision a)", () => {
  it("stores webm audio at owner/interview/turn and saves transcript and words", async () => {
    const res = await post({ speech_start_ms: "5999" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ saved: true, transcript: "Um, so, I led the project." });
    expect(state.uploads).toEqual([
      { bucket: "answers", path: `${OWNER}/${INTERVIEW}/${TURN}.webm`, contentType: "audio/webm" },
    ]);
    expect(turn()).toMatchObject({
      transcript: "Um, so, I led the project.",
      words: WORDS,
      audio_path: `${OWNER}/${INTERVIEW}/${TURN}.webm`,
      recording_ms: 30442,
    });
  });

  it("time to start comes from the browser's mic level when sent", async () => {
    await post({ recording_ms: "30442", speech_start_ms: "5999" });
    expect(turn()).toMatchObject({ time_to_start_ms: 5999, answer_length_ms: 30442 - 5999 });
  });

  it("falls back to whisper's first word when the browser heard no speech", async () => {
    await post({ recording_ms: "30442" });
    expect(turn()).toMatchObject({ time_to_start_ms: 8020, answer_length_ms: 30442 - 8020 });
  });

  it("the fallback never exceeds the recording length", async () => {
    stt("Late word.", [{ word: "Late", start: 12, end: 12.5 }]);
    await post({ recording_ms: "10000" });
    expect(turn()).toMatchObject({ time_to_start_ms: 10000, answer_length_ms: 0 });
  });

  it("Safari's mp4 is stored as audio/mp4", async () => {
    await post({ audio: new Blob([new Uint8Array(100)], { type: "audio/mp4" }), speech_start_ms: "1000" });
    expect(state.uploads[0]).toMatchObject({ path: `${OWNER}/${INTERVIEW}/${TURN}.mp4`, contentType: "audio/mp4" });
  });
});
