// Voice analysis (extra, not in the v1 spec): pitch and loudness of the user's voice, measured in the browser
// from the microphone while they answer. Only a small summary per answer is saved (turns.voice); the audio
// itself is the same recording as always. Pure functions, no imports: used in the browser and on the server.

export type VoiceSummary = {
  pitchMedianHz: number | null; // typical speaking pitch
  pitchVariationSt: number | null; // spread of pitch in semitones (how much the voice moves up and down)
  loudnessVariationDb: number | null; // spread of loudness while speaking, in dB
  voicedSeconds: number; // time with voice detected
  frames: number; // pitch frames measured
};

const MIN_HZ = 70;
const MAX_HZ = 400;
const MIN_CLARITY = 0.6;

// Pitch of one frame by normalized autocorrelation, or null if the frame is not clearly voiced.
export function detectPitch(buf: Float32Array, sampleRate: number): number | null {
  const minLag = Math.floor(sampleRate / MAX_HZ);
  const maxLag = Math.min(Math.floor(sampleRate / MIN_HZ), Math.floor(buf.length / 2));
  const n = buf.length - maxLag;
  if (n <= 0) return null;
  const r = new Float32Array(maxLag + 1);
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let i = 0; i < n; i++) {
      const x = buf[i];
      const y = buf[i + lag];
      xy += x * y;
      xx += x * x;
      yy += y * y;
    }
    r[lag] = xx && yy ? xy / Math.sqrt(xx * yy) : 0;
    if (r[lag] > best) best = r[lag];
  }
  if (best < MIN_CLARITY) return null;
  // The first peak close to the best one: avoids reading half the real pitch (an octave error).
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    if (r[lag] >= 0.9 * best && r[lag] >= r[lag - 1] && r[lag] >= r[lag + 1]) return sampleRate / lag;
  }
  return null;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function std(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
}

const round1 = (x: number) => Math.round(x * 10) / 10;

export function summarizeVoice(pitchesHz: number[], loudnessDb: number[], voicedMs: number): VoiceSummary {
  let pitchMedianHz: number | null = null;
  let pitchVariationSt: number | null = null;
  if (pitchesHz.length >= 20) {
    const med = median(pitchesHz);
    const st = pitchesHz.map((f) => 12 * Math.log2(f / med)).filter((x) => Math.abs(x) <= 12); // drop octave slips
    pitchMedianHz = Math.round(med);
    pitchVariationSt = st.length >= 20 ? round1(std(st)) : null;
  }
  return {
    pitchMedianHz,
    pitchVariationSt,
    loudnessVariationDb: loudnessDb.length >= 20 ? round1(std(loudnessDb)) : null,
    voicedSeconds: round1(voicedMs / 1000),
    frames: pitchesHz.length,
  };
}

// Reads a summary sent by the browser; anything malformed becomes null (it is an extra, never a blocker).
export function parseVoice(raw: unknown): VoiceSummary | null {
  if (typeof raw !== "string") return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const num = (x: unknown, max: number) => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= max ? x : null);
    return {
      pitchMedianHz: num(v.pitchMedianHz, MAX_HZ),
      pitchVariationSt: num(v.pitchVariationSt, 24),
      loudnessVariationDb: num(v.loudnessVariationDb, 60),
      voicedSeconds: num(v.voicedSeconds, 3600) ?? 0,
      frames: num(v.frames, 1e6) ?? 0,
    };
  } catch {
    return null;
  }
}

// Plain-words reading of the summary. Typical conversational speech moves about 2 to 4 semitones.
export function describeVoice(v: VoiceSummary): { pitch: string | null; loudness: string | null; monotone: boolean } {
  const st = v.pitchVariationSt;
  const db = v.loudnessVariationDb;
  return {
    pitch:
      st == null
        ? null
        : st < 1.5
          ? "monotone: your pitch barely moved"
          : st <= 4
            ? "natural variation in pitch"
            : "very expressive pitch",
    loudness: db == null ? null : db < 2.5 ? "very even loudness" : db > 9 ? "uneven loudness (trailing off or bursts)" : "steady loudness",
    monotone: st != null && st < 1.5,
  };
}
