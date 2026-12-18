import { requireAccount } from "@/lib/auth";
import { capStatus, DAILY_CAP } from "@/lib/cap";
import { debugAllowed } from "@/lib/debug";
import { endStaleInterviews } from "@/lib/lifecycle";
import SignedInShell from "../SignedInShell";
import SetupForm from "./SetupForm";

// Reads the session per request: opt out of instant-navigation validation (Next docs: authentication-with-cache-
// components). The root layout's instant = false does not cover child pages.
export const instant = false;

const ET_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", timeStyle: "short" });

// Setup (S1–S4): type, optional target role, length, microphone check, and interviews left today (A3).
export default async function Setup() {
  const account = await requireAccount();
  await endStaleInterviews(account.id);
  const cap = await capStatus(account);
  const blocked = !cap.exempt && cap.left === 0 ? `Resets at ${ET_TIME.format(new Date(cap.resetsAt))} ET` : null;

  return (
    <SignedInShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">New interview</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-white">Set up your practice interview</h1>
        </div>
        <p className="pill border-white/10 bg-white/5 px-3 py-1 text-sm text-slate-300">
          {cap.exempt ? "Staff account · no daily limit" : `${cap.left} of ${DAILY_CAP} interviews left today`}
        </p>
      </div>
      <SetupForm capReached={blocked} debugAvailable={debugAllowed(account)} />
    </SignedInShell>
  );
}
