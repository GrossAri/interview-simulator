import "server-only";
import type { Interview } from "./interviews";

type Status = Interview["status"];
import { createClient } from "./supabase/server";

// Team view data (T1–T3). Read with the staff member's own session: RLS gives staff every row, deleted
// interviews included, and gives anyone else only their own (so a non-staff caller learns nothing extra).
// Supabase returns at most 1000 rows per request, so every table is read in pages.

const PAGE = 1000;

export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

export type TeamRow = {
  id: string;
  started_at: string;
  ended_at: string | null;
  target_role: string | null;
  length: "short" | "standard";
  status: Status;
  deleted_by_user_at: string | null;
  owner: { email: string; name: string | null } | null;
  answers: number;
  rating: number | null;
  costUsd: number;
  aiErrors: number;
};

export type TeamSummary = {
  started: number;
  completed: number;
  endedEarly: number;
  failed: number;
  inProgress: number;
  deleted: number;
  ratingCount: number;
  averageRating: number | null;
  totalCostUsd: number;
  averageCostUsd: number | null;
};

type InterviewRow = Omit<TeamRow, "answers" | "rating" | "costUsd" | "aiErrors" | "owner"> & {
  owner: { email: string; name: string | null } | { email: string; name: string | null }[] | null;
};

export async function loadTeam(): Promise<{ rows: TeamRow[]; summary: TeamSummary }> {
  const supabase = await createClient();
  const [interviews, turns, ratings, calls] = await Promise.all([
    fetchAll<InterviewRow>((a, b) =>
      supabase
        .from("interviews")
        .select("id, started_at, ended_at, target_role, length, status, deleted_by_user_at, owner:accounts(email, name)")
        .order("started_at", { ascending: false })
        .range(a, b),
    ),
    fetchAll<{ interview_id: string }>((a, b) =>
      supabase.from("turns").select("interview_id").not("answered_at", "is", null).order("id").range(a, b),
    ),
    fetchAll<{ score: number; created_at: string; report: { interview_id: string } | { interview_id: string }[] | null }>(
      (a, b) => supabase.from("report_ratings").select("score, created_at, report:reports(interview_id)").order("id").range(a, b),
    ),
    fetchAll<{ interview_id: string | null; cost_usd: number | null; error: string | null }>((a, b) =>
      supabase.from("ai_calls").select("interview_id, cost_usd, error").order("id").range(a, b),
    ),
  ]);

  const answers = new Map<string, number>();
  for (const t of turns) answers.set(t.interview_id, (answers.get(t.interview_id) ?? 0) + 1);
  // The newest rating of the newest rated report stands for the interview.
  const rating = new Map<string, { score: number; at: string }>();
  for (const r of ratings) {
    const report = Array.isArray(r.report) ? r.report[0] : r.report;
    if (!report) continue;
    const prev = rating.get(report.interview_id);
    if (!prev || prev.at < r.created_at) rating.set(report.interview_id, { score: r.score, at: r.created_at });
  }
  const cost = new Map<string, number>();
  const errors = new Map<string, number>();
  let totalCostUsd = 0;
  for (const c of calls) {
    const usd = Number(c.cost_usd ?? 0);
    totalCostUsd += usd;
    if (!c.interview_id) continue;
    cost.set(c.interview_id, (cost.get(c.interview_id) ?? 0) + usd);
    if (c.error) errors.set(c.interview_id, (errors.get(c.interview_id) ?? 0) + 1);
  }

  const rows: TeamRow[] = interviews.map((i) => ({
    ...i,
    owner: Array.isArray(i.owner) ? (i.owner[0] ?? null) : i.owner,
    answers: answers.get(i.id) ?? 0,
    rating: rating.get(i.id)?.score ?? null,
    costUsd: cost.get(i.id) ?? 0,
    aiErrors: errors.get(i.id) ?? 0,
  }));

  const count = (s: Status) => rows.filter((r) => r.status === s).length;
  const scores = ratings.map((r) => r.score);
  return {
    rows,
    summary: {
      started: rows.length,
      completed: count("completed"),
      endedEarly: count("ended_early"),
      failed: count("failed"),
      inProgress: count("in_progress"),
      deleted: rows.filter((r) => r.deleted_by_user_at).length,
      ratingCount: scores.length,
      averageRating: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      totalCostUsd,
      averageCostUsd: rows.length ? totalCostUsd / rows.length : null,
    },
  };
}
