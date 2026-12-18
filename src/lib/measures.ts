// The four measures of the report (F3, spec table), computed in code so they are exact and repeatable.
// Rambling is judged by the analyzer (an AI call); the other three come from the transcript and timings.
// Also delivery extras from the word timestamps (pace and pauses): not required by the spec, labeled as extra.
// Pure functions, no imports: safe to use on the server and in the browser.

export type Word = { word: string; start: number; end: number };

export const FILLER_PER_MINUTE_LIMIT = 5; // flagged when more than 5 per minute
export const SHORT_ANSWER_MS = 30_000; // flagged under 30 seconds
export const LONG_ANSWER_MS = 120_000; // or over 2 minutes
export const SLOW_START_MS = 10_000; // flagged over 10 seconds
export const LONG_PAUSE_MS = 3_000; // delivery extra: a silence this long inside an answer

export type FillerName = "um" | "uh" | "like" | "you know" | "I mean" | "sort of" | "kind of" | "basically";

export type Measures = {
  fillerCount: number;
  fillersPerMinute: number;
  fillers: Partial<Record<FillerName, number>>;
  answerLengthMs: number | null;
  timeToStartMs: number | null;
  flags: {
    fillers: boolean;
    length: "short" | "long" | null;
    slowStart: boolean;
  };
  delivery: {
    wordsPerMinute: number | null;
    longPauses: number;
    longestPauseMs: number;
  };
};

// Words before "kind of" / "sort of" that make it a real phrase ("what kind of tool"), not a filler.
const KIND_OF_DETERMINERS = new Set(
  "what this that the a an any some every which same one these those my your our their his her its different another no each".split(" "),
);
// Words before "like" that make it a verb or comparison ("I'd like", "looks like"), not a filler.
const LIKE_NOT_FILLER = new Set(
  "i you we they he she would 'd i'd you'd we'd they'd to don't didn't doesn't do does did really also feel feels felt look looks looked sound sounds sounded seem seems seemed something things stuff more less much not".split(
    " ",
  ),
);
// Words before "like" that usually make it a filler ("and like, we...", "he was like").
const LIKE_FILLER_AFTER = new Set("and but so or was were is it's i'm like um uh then".split(" "));

type Token = { word: string; before: string; after: string };

// Splits a transcript into lower-case words, remembering the punctuation right before and after each.
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  const re = /[a-z0-9']+/gi;
  let m: RegExpExecArray | null;
  let lastEnd = 0;
  while ((m = re.exec(text))) {
    const before = text.slice(lastEnd, m.index);
    if (tokens.length) tokens[tokens.length - 1].after = before;
    tokens.push({ word: m[0].toLowerCase().replace(/’/g, "'"), before, after: "" });
    lastEnd = m.index + m[0].length;
  }
  if (tokens.length) tokens[tokens.length - 1].after = text.slice(lastEnd);
  return tokens;
}

const hasComma = (s: string) => /[,;—–-]/.test(s);
const sentenceStart = (s: string) => /[.!?]/.test(s);

// Counts the spec's filler words in a transcript: "um", "uh", "like" (as filler), "you know", "I mean",
// "sort of", "kind of", "basically". Variants such as "umm", "uhh" and "uhm" count as "um"/"uh".
export function countFillers(text: string): { total: number; byFiller: Partial<Record<FillerName, number>> } {
  const { byFiller } = scanFillers(text);
  const total = Object.values(byFiller).reduce((a, b) => a + (b ?? 0), 0);
  return { total, byFiller };
}

// Which words of the transcript are fillers, by word index (the same split as transcriptWords). For the
// highlighted transcript and the markers on the answer player.
export function fillerWordIndexes(text: string): Set<number> {
  return scanFillers(text).indexes;
}

// The transcript split into the words the filler count uses, with the text between them, in order.
export function transcriptWords(text: string): { word: string; before: string; start: number; end: number }[] {
  const out: { word: string; before: string; start: number; end: number }[] = [];
  const re = /[a-z0-9']+/gi;
  let m: RegExpExecArray | null;
  let last = 0;
  while ((m = re.exec(text))) {
    out.push({ word: m[0], before: text.slice(last, m.index), start: m.index, end: m.index + m[0].length });
    last = m.index + m[0].length;
  }
  return out;
}

function scanFillers(text: string): { byFiller: Partial<Record<FillerName, number>>; indexes: Set<number> } {
  const t = tokenize(text);
  const byFiller: Partial<Record<FillerName, number>> = {};
  const indexes = new Set<number>();
  let at = 0;
  const add = (f: FillerName) => {
    byFiller[f] = (byFiller[f] ?? 0) + 1;
    indexes.add(at);
    if (f.includes(" ")) indexes.add(at + 1);
  };

  for (let i = 0; i < t.length; i++) {
    at = i;
    const w = t[i].word;
    const prev = i > 0 ? t[i - 1].word : "";
    const next = i + 1 < t.length ? t[i + 1].word : "";
    const first = i === 0 || sentenceStart(t[i].before);

    if (/^u+h*m+$|^e+r+m+$/.test(w)) add("um");
    else if (/^u+h+$/.test(w)) add("uh");
    else if (w === "basically") add("basically");
    else if (w === "you" && next === "know") {
      if (!["do", "did", "if", "would", "don't", "didn't", "you'd", "will", "to"].includes(prev)) add("you know");
    } else if (w === "i" && next === "mean") {
      if (!["what", "if", "that"].includes(prev)) add("I mean");
    } else if ((w === "kind" || w === "sort") && next === "of") {
      if (!KIND_OF_DETERMINERS.has(prev) || first) add(w === "kind" ? "kind of" : "sort of");
    } else if (w === "like") {
      if (hasComma(t[i].after)) add("like");
      else if (first || hasComma(t[i].before)) add("like");
      else if (LIKE_NOT_FILLER.has(prev)) continue;
      else if (LIKE_FILLER_AFTER.has(prev)) add("like");
    }
  }
  return { byFiller, indexes };
}

// Pace and pauses from the word timestamps (delivery extras).
export function delivery(words: Word[] | null | undefined): Measures["delivery"] {
  if (!words?.length) return { wordsPerMinute: null, longPauses: 0, longestPauseMs: 0 };
  const spanSec = words[words.length - 1].end - words[0].start;
  let longPauses = 0;
  let longest = 0;
  for (let i = 1; i < words.length; i++) {
    const gapMs = (words[i].start - words[i - 1].end) * 1000;
    if (gapMs >= LONG_PAUSE_MS) longPauses++;
    longest = Math.max(longest, gapMs);
  }
  return {
    wordsPerMinute: spanSec >= 5 ? Math.round(words.length / (spanSec / 60)) : null,
    longPauses,
    longestPauseMs: Math.round(longest),
  };
}

export function measure(turn: {
  transcript: string | null;
  words?: Word[] | null;
  answer_length_ms: number | null;
  time_to_start_ms: number | null;
}): Measures {
  const { total, byFiller } = countFillers(turn.transcript ?? "");
  const lengthMs = turn.answer_length_ms;
  // Per minute of answer; an answer under 10 seconds counts as 10 seconds so a single "um" is not "6 per minute".
  const minutes = Math.max(lengthMs ?? 0, 10_000) / 60_000;
  const perMinute = Math.round((total / minutes) * 10) / 10;
  return {
    fillerCount: total,
    fillersPerMinute: perMinute,
    fillers: byFiller,
    answerLengthMs: lengthMs,
    timeToStartMs: turn.time_to_start_ms,
    flags: {
      fillers: perMinute > FILLER_PER_MINUTE_LIMIT,
      length: lengthMs == null ? null : lengthMs < SHORT_ANSWER_MS ? "short" : lengthMs > LONG_ANSWER_MS ? "long" : null,
      slowStart: (turn.time_to_start_ms ?? 0) > SLOW_START_MS,
    },
    delivery: delivery(turn.words),
  };
}

// "1:05" or "42 s".
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return "–";
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
