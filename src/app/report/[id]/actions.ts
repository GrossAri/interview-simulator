"use server";

import { revalidatePath } from "next/cache";
import { requireAccount } from "@/lib/auth";
import { isUuid } from "@/lib/interviews";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const MAX_COMMENT = 2000;

// F5: the owner rates the report 1–5 with an optional comment. One rating per report; a new one replaces it.
// The rater comes from the session; the report must belong to one of the rater's own interviews.
export async function rateReport(
  _prev: { ok?: boolean; error?: string } | null,
  form: FormData,
): Promise<{ ok?: boolean; error?: string }> {
  const account = await requireAccount();
  const reportId = String(form.get("report_id") ?? "");
  const score = Number(form.get("score"));
  const comment = String(form.get("comment") ?? "").trim();
  if (!isUuid(reportId)) return { error: "Unknown report." };
  if (!Number.isInteger(score) || score < 1 || score > 5) return { error: "Pick a rating from 1 to 5." };
  if (comment.length > MAX_COMMENT) return { error: `Keep the comment under ${MAX_COMMENT} characters.` };

  // Read through RLS, then require ownership: staff can read every report but only the owner rates it.
  const supabase = await createClient();
  const { data: report } = await supabase
    .from("reports")
    .select("id, interview:interviews(id, owner_id)")
    .eq("id", reportId)
    .maybeSingle();
  const interview = report ? (Array.isArray(report.interview) ? report.interview[0] : report.interview) : null;
  if (!report || interview?.owner_id !== account.id) return { error: "Only the person who was interviewed can rate this report." };

  const { error } = await createAdminClient()
    .from("report_ratings")
    .upsert(
      { report_id: reportId, rater_id: account.id, score, comment: comment || null, created_at: new Date().toISOString() },
      { onConflict: "report_id" },
    );
  if (error) return { error: `Your rating could not be saved: ${error.message}` };
  revalidatePath(`/report/${interview.id}`);
  return { ok: true };
}
