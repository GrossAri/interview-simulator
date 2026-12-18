import "server-only";
import type { Word } from "./measures";
import { isUuid, type Interview } from "./interviews";

type Status = Interview["status"];
import type { AnswerNote, Fix } from "./report";
import { createClient } from "./supabase/server";
import type { VoiceSummary } from "./voice";

// Everything the Report screen shows for one interview (H2, T1): read with the viewer's own session, so RLS
// decides: the owner while not deleted, or staff (P1). Audio plays through short-lived signed URLs that are
// also made with the viewer's session, so storage RLS decides who may hear it (P2).

export type ViewTurn = {
  id: string;
  position: number;
  kind: "question" | "follow_up" | "your_questions"; // your_questions: "any questions for me?" (migration 007)
  question_text: string;
  transcript: string | null;
  audio_path: string | null;
  answer_length_ms: number | null;
  time_to_start_ms: number | null;
  answered_at: string | null;
  voice?: VoiceSummary | null; // extra; absent until migration 005 is run
  reply_text?: string | null; // your_questions turns: the interviewer's answer (migration 007)
  words?: Word[] | null; // word timestamps from speech-to-text (for the highlighted transcript and player)
  audioUrl: string | null;
};

export type AiCall = {
  id: string;
  created_at: string;
  step: string;
  model: string;
  prompt_version: string | null;
  response_ms: number | null;
  cost_usd: number | null;
  error: string | null;
  input: unknown;
  output: unknown;
};

export type InterviewView = {
  interview: {
    id: string;
    owner_id: string;
    target_role: string | null;
    length: "short" | "standard";
    status: Status;
    started_at: string;
    ended_at: string | null;
    deleted_by_user_at: string | null;
    owner: { email: string; name: string | null } | null;
  };
  turns: ViewTurn[];
  report: {
    id: string;
    answer_notes: AnswerNote[];
    top_fixes: Fix[];
    prompt_version: string;
    model: string;
    created_at: string;
  } | null;
  reportCount: number;
  rating: { score: number; comment: string | null; created_at: string } | null;
  aiCalls: AiCall[] | null; // staff only
};

export async function loadInterviewView(id: string, opts: { withAiCalls: boolean }): Promise<InterviewView | null> {
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  const { data: interview, error } = await supabase
    .from("interviews")
    .select(
      "id, owner_id, target_role, length, status, started_at, ended_at, deleted_by_user_at, owner:accounts(email, name)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load the interview: ${error.message}`);
  if (!interview) return null;

  const [turnsRes, reportsRes, callsRes] = await Promise.all([
    supabase
      .from("turns")
      .select("*") // "*" so the optional voice column (extra) is read when it exists
      .eq("interview_id", id)
      .order("position"),
    supabase
      .from("reports")
      .select("id, answer_notes, top_fixes, prompt_version, model, created_at")
      .eq("interview_id", id)
      .order("created_at", { ascending: false }),
    opts.withAiCalls
      ? supabase
          .from("ai_calls")
          .select("id, created_at, step, model, prompt_version, response_ms, cost_usd, error, input, output")
          .eq("interview_id", id)
          .order("created_at")
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (turnsRes.error) throw new Error(`Could not load the answers: ${turnsRes.error.message}`);
  if (reportsRes.error) throw new Error(`Could not load the report: ${reportsRes.error.message}`);
  if (callsRes.error) throw new Error(`Could not load the AI call log: ${callsRes.error.message}`);

  const turns = (turnsRes.data ?? []) as Omit<ViewTurn, "audioUrl">[];
  const paths = turns.map((t) => t.audio_path).filter((p): p is string => !!p);
  const urls = new Map<string, string>();
  if (paths.length) {
    const { data: signed } = await supabase.storage.from("answers").createSignedUrls(paths, 60 * 60);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  const report = (reportsRes.data?.[0] ?? null) as InterviewView["report"];
  let rating: InterviewView["rating"] = null;
  if (report) {
    const { data } = await supabase
      .from("report_ratings")
      .select("score, comment, created_at")
      .eq("report_id", report.id)
      .maybeSingle();
    rating = data;
  }

  const owner = Array.isArray(interview.owner) ? interview.owner[0] : interview.owner;
  return {
    interview: { ...interview, owner: owner ?? null } as InterviewView["interview"],
    turns: turns.map((t) => ({ ...t, audioUrl: t.audio_path ? (urls.get(t.audio_path) ?? null) : null })),
    report,
    reportCount: reportsRes.data?.length ?? 0,
    rating,
    aiCalls: (callsRes.data as AiCall[] | null) ?? null,
  };
}

const ET = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatDateET(iso: string | null): string {
  return iso ? `${ET.format(new Date(iso))} ET` : "–";
}

export const STATUS_LABEL: Record<Status, string> = {
  in_progress: "In progress",
  completed: "Completed",
  ended_early: "Ended early",
  failed: "Failed",
};

export const STATUS_STYLE: Record<Status, string> = {
  in_progress: "pill border-info/40 text-info",
  completed: "pill border-success/50 text-success",
  ended_early: "pill border-accent text-accent",
  failed: "pill border-danger-fg/50 text-danger-fg",
};
