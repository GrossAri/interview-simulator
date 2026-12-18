import { describe, expect, it } from "vitest";
import { describeVoice, detectPitch, parseVoice, summarizeVoice } from "@/lib/voice";

// Voice analysis (extra): pitch by autocorrelation, summary in semitones, plain-words reading.
const SR = 48_000;
function tone(hz: number): Float32Array {
  const b = new Float32Array(2048);
  for (let i = 0; i < b.length; i++) {
    const t = i / SR;
    b[i] = 0.3 * Math.sin(2 * Math.PI * hz * t) + 0.2 * Math.sin(4 * Math.PI * hz * t) + 0.1 * Math.sin(6 * Math.PI * hz * t);
  }
  return b;
}

describe("detectPitch", () => {
  it.each([85, 120, 180, 220, 310])("finds %i Hz within 1 Hz", (hz) => {
    expect(Math.abs(detectPitch(tone(hz), SR)! - hz)).toBeLessThan(1);
  });
  it("returns null for noise", () => {
    let seed = 1;
    const noise = new Float32Array(2048).map(() => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.2);
    expect(detectPitch(noise, SR)).toBeNull();
  });
});

describe("summarizeVoice and describeVoice", () => {
  const dbs = Array.from({ length: 100 }, (_, i) => -30 + (i % 10));
  it("a flat pitch reads as monotone", () => {
    const s = summarizeVoice(Array.from({ length: 100 }, (_, i) => 150 + (i % 3)), dbs, 40_000);
    expect(s.pitchVariationSt).toBeLessThan(1.5);
    expect(describeVoice(s).monotone).toBe(true);
  });
  it("a moving pitch reads as natural variation", () => {
    const s = summarizeVoice(Array.from({ length: 100 }, (_, i) => 150 * 2 ** ((3 * Math.sin(i / 5)) / 12)), dbs, 40_000);
    expect(describeVoice(s).pitch).toBe("natural variation in pitch");
  });
  it("too little voice gives no verdict", () => {
    const s = summarizeVoice([150, 160], [-30, -31], 500);
    expect(s.pitchVariationSt).toBeNull();
    expect(describeVoice(s).pitch).toBeNull();
  });
});

describe("parseVoice", () => {
  it("accepts a valid summary and rejects junk", () => {
    const ok = { pitchMedianHz: 150, pitchVariationSt: 2.1, loudnessVariationDb: 4, voicedSeconds: 40, frames: 300 };
    expect(parseVoice(JSON.stringify(ok))).toEqual(ok);
    expect(parseVoice("not json")).toBeNull();
    expect(parseVoice(null)).toBeNull();
    expect(parseVoice(JSON.stringify({ pitchMedianHz: -5 }))?.pitchMedianHz).toBeNull();
  });
});
