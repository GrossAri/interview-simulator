import "server-only";
import type { Account } from "./auth";
import { createAdminClient } from "./supabase/admin";

// A3: each account may start at most 3 interviews per calendar day (America/New_York, ARCHITECTURE decision c).
// Failed interviews do not count (Failure cases). Deleted ones still count: deleting does not give a start back.
// Team and Instructor accounts are exempt (A5).
export const DAILY_CAP = 3;

const TZ = "America/New_York";

// Offset of New York from UTC at the given moment, in ms (negative: -5 h or -4 h).
function offsetMs(at: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: TZ,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  const wall = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

// Midnight that starts today in New York, as an instant.
export function startOfTodayET(now = new Date()): Date {
  const local = new Date(now.getTime() + offsetMs(now)); // New York wall clock, read with getUTC*
  const midnightWall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const guess = new Date(midnightWall - offsetMs(now));
  return new Date(midnightWall - offsetMs(guess)); // correct on days the clocks change
}

export type CapStatus = { exempt: true } | { exempt: false; used: number; left: number; resetsAt: string };

export async function capStatus(account: Account): Promise<CapStatus> {
  if (account.isStaff) return { exempt: true };
  const start = startOfTodayET();
  const { count, error } = await createAdminClient()
    .from("interviews")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", account.id)
    .gte("started_at", start.toISOString())
    .neq("status", "failed");
  if (error) throw new Error(`Could not check today's interviews: ${error.message}`);
  const used = count ?? 0;
  const tomorrow = startOfTodayET(new Date(start.getTime() + 26 * 60 * 60 * 1000));
  return { exempt: false, used, left: Math.max(0, DAILY_CAP - used), resetsAt: tomorrow.toISOString() };
}
