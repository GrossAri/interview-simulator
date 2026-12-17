import "server-only";
import type { Interview } from "./interviews";
import { createAdminClient } from "./supabase/admin";

// How an interview ends outside the interview screen (Failure cases, H3).

// An interview with no activity for this long was abandoned (tab closed, connection lost).
export const STALE_MS = 15 * 60 * 1000;

// Moves a running interview to its final status. Only an in_progress interview changes, so this can never
// turn a completed or failed interview into something else.
export async function finishInterview(id: string, status: Exclude<Interview["status"], "in_progress">, endedAt?: string) {
  const { error } = await createAdminClient()
    .from("interviews")
    .update({ status, ended_at: endedAt ?? new Date().toISOString() })
    .eq("id", id)
    .eq("status", "in_progress");
  if (error) throw new Error(`Could not save the interview's status: ${error.message}`);
}

// "Connection lost or tab closed: answers already given stay saved. The interview appears in History as ended
// early." An interview still in progress with no new turn or answer for 15 minutes is saved as ended early,
// with its last activity as the end time. Runs when History, Setup or Team view is opened.
// ownerId null = every user's (Team view).
export async function endStaleInterviews(ownerId: string | null, now = Date.now()): Promise<void> {
  const cutoff = now - STALE_MS;
  let query = createAdminClient()
    .from("interviews")
    .select("id, started_at, turns(created_at, answered_at)")
    .eq("status", "in_progress")
    .lt("started_at", new Date(cutoff).toISOString());
  if (ownerId) query = query.eq("owner_id", ownerId);
  const { data, error } = await query;
  if (error) throw new Error(`Could not check for abandoned interviews: ${error.message}`);
  for (const row of data ?? []) {
    const last = lastActivity(row);
    if (last < cutoff) await finishInterview(row.id, "ended_early", new Date(last).toISOString());
  }
}

export function lastActivity(row: {
  started_at: string;
  turns?: { created_at: string | null; answered_at: string | null }[] | null;
}): number {
  const times = [row.started_at, ...(row.turns ?? []).flatMap((t) => [t.created_at, t.answered_at])]
    .filter((t): t is string => !!t)
    .map((t) => Date.parse(t));
  return Math.max(...times);
}

// Failure cases: "AI service error or timeout: tell the user in plain words and retry once. If it fails again,
// save the interview as failed with what was captured. A failed interview does not count toward the daily cap."
// The AI helper has already retried once when this is called.
export async function failInterview(interviewId: string, what: string): Promise<Response> {
  await finishInterview(interviewId, "failed");
  return Response.json(
    {
      error:
        `${what} (the AI service failed twice). Your interview was saved as failed, with the answers you gave. ` +
        "It does not count toward your daily limit.",
      code: "interview_failed",
    },
    { status: 502 },
  );
}

