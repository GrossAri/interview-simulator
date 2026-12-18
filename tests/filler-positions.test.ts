import { describe, expect, it } from "vitest";
import { countFillers, fillerWordIndexes, transcriptWords } from "@/lib/measures";

// The highlighted transcript marks the same words the filler count counts.
describe("fillerWordIndexes", () => {
  it("marks single and two-word fillers by word position", () => {
    const text = "Um, so I mean, we kind of shipped it, you know.";
    const words = transcriptWords(text).map((w) => w.word);
    const marked = [...fillerWordIndexes(text)].sort((a, b) => a - b).map((i) => words[i]);
    expect(marked).toEqual(["Um", "I", "mean", "kind", "of", "you", "know"]);
  });

  it("agrees with the count", () => {
    const text = "Like, um, I'd like to, uh, basically lead. What kind of tool? Sort of a CRM.";
    const { total } = countFillers(text);
    const idx = fillerWordIndexes(text);
    const twoWord = 1; // "Sort of" marks two words for one filler
    expect(idx.size).toBe(total + twoWord);
  });

  it("keeps the text between words, so the transcript can be rebuilt", () => {
    const text = "Hello, world! It's fine.";
    const w = transcriptWords(text);
    expect(w.map((x) => x.before + x.word).join("") + text.slice(w[w.length - 1].end)).toBe(text);
  });
});
