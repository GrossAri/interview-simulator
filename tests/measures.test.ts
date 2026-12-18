import { describe, expect, it } from "vitest";
import { countFillers, delivery, formatDuration, measure } from "@/lib/measures";

// The four measures (F3) are computed in code. Check 6: "um" five times -> a count of 4, 5 or 6.

describe("countFillers", () => {
  it.each([
    ["Um, so I was, um, working on the project and, um, we had, um, a deadline. Um, it went well.", 5],
    ["Umm, uh, I think, uhh, the result was good.", 3],
    ["I like pizza and I would like to work here. It looks like a good fit.", 0],
    ["We were, like, really behind. And like we had to fix it. He was like, no way.", 3],
    ["You know, it was basically a mess. Do you know what I mean?", 2],
    ["What kind of tool? It was kind of hard and sort of slow.", 2],
    ["I mean, the team was great. That's what I mean.", 1],
    ["Like, I didn't expect it.", 1],
    ["", 0],
  ])("%s -> %i", (text, want) => {
    expect(countFillers(text).total).toBe(want);
  });

  it("names which fillers were used", () => {
    expect(countFillers("Um, you know, um, basically.").byFiller).toEqual({ um: 2, "you know": 1, basically: 1 });
  });
});

describe("measure", () => {
  const base = { transcript: "We shipped it on time.", words: null, answer_length_ms: 60_000, time_to_start_ms: 2_000 };

  it("flags more than 5 fillers per minute, not exactly 5", () => {
    const five = "um ".repeat(5);
    expect(measure({ ...base, transcript: five }).flags.fillers).toBe(false);
    expect(measure({ ...base, transcript: five + "um" }).flags.fillers).toBe(true);
  });

  it("flags answers under 30 s or over 2 min", () => {
    expect(measure({ ...base, answer_length_ms: 29_000 }).flags.length).toBe("short");
    expect(measure({ ...base, answer_length_ms: 30_000 }).flags.length).toBeNull();
    expect(measure({ ...base, answer_length_ms: 120_000 }).flags.length).toBeNull();
    expect(measure({ ...base, answer_length_ms: 121_000 }).flags.length).toBe("long");
  });

  it("flags a start over 10 s", () => {
    expect(measure({ ...base, time_to_start_ms: 10_000 }).flags.slowStart).toBe(false);
    expect(measure({ ...base, time_to_start_ms: 10_001 }).flags.slowStart).toBe(true);
  });

  it("does not call one um in a 3-second answer 20 per minute", () => {
    expect(measure({ ...base, transcript: "Um, yes.", answer_length_ms: 3_000 }).fillersPerMinute).toBe(6);
  });
});

describe("delivery (extra)", () => {
  it("counts pauses of 3 s or more and the pace", () => {
    const words = [
      { word: "a", start: 0, end: 0.5 },
      { word: "b", start: 4, end: 4.5 },
      { word: "c", start: 5, end: 5.5 },
      { word: "d", start: 10, end: 10.5 },
    ];
    expect(delivery(words)).toEqual({ wordsPerMinute: 23, longPauses: 2, longestPauseMs: 4500 });
  });

  it("is empty without words", () => {
    expect(delivery(null)).toEqual({ wordsPerMinute: null, longPauses: 0, longestPauseMs: 0 });
  });
});

it("formatDuration", () => {
  expect(formatDuration(42_000)).toBe("42 s");
  expect(formatDuration(65_000)).toBe("1:05");
  expect(formatDuration(null)).toBe("–");
});
