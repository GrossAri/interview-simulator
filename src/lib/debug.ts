import "server-only";

// Debug interviews (extra): staff only, no microphone, typed answers and no interviewer voice, so the whole flow
// can be tested without a mic (or by a browser-automation tool). Allowed on localhost; on a deployed site only
// when ALLOW_DEBUG_INTERVIEWS=1 is set. Not a product feature: I2 (voice only) holds for everyone else.
export function debugAllowed(account: { isStaff: boolean } | null | undefined): boolean {
  if (!account?.isStaff) return false;
  return process.env.NODE_ENV !== "production" || process.env.ALLOW_DEBUG_INTERVIEWS === "1";
}

// A typed answer as word timestamps, as if spoken at ~150 words a minute after a 1 s pause, so every measure
// (length, time to start, pace, fillers) works on it.
export function debugWords(text: string): { word: string; start: number; end: number }[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word, i) => ({ word, start: 1 + i * 0.4, end: 1 + i * 0.4 + 0.35 }));
}
