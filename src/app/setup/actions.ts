"use server";

import { redirect } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import { capStatus } from "@/lib/cap";
import { cleanJobDescription, JD_MAX_LENGTH } from "@/lib/jobDescription";
import { createAdminClient } from "@/lib/supabase/admin";

// Only async functions may be exported from a "use server" file. SetupForm uses the same limit (maxLength).
const MAX_ROLE_LENGTH = 100;

// Start: creates the interview row (status in_progress) and opens the Interview screen.
// The owner comes from the signed-in session, never from the form. The daily cap is checked here too (A3),
// so a disabled button cannot be worked around.
export async function startInterview(
  _prev: { error: string } | null,
  form: FormData,
): Promise<{ error: string }> {
  const account = await requireAccount();

  const cap = await capStatus(account);
  if (!cap.exempt && cap.left === 0) {
    return { error: "You have used all of today's interviews. The limit resets at midnight Eastern Time." };
  }

  const length = form.get("length");
  if (length !== "short" && length !== "standard") return { error: "Pick Short or Standard." };

  const role = String(form.get("target_role") ?? "").trim();
  if (role.length > MAX_ROLE_LENGTH) {
    return { error: `Keep the target role under ${MAX_ROLE_LENGTH} characters.` };
  }

  // Job description (extra): sent only after Setup's AI check accepted it.
  const jd = cleanJobDescription(form.get("job_description"));
  if (jd.length > JD_MAX_LENGTH) return { error: `Keep the job description under ${JD_MAX_LENGTH} characters.` };

  const { data, error } = await createAdminClient()
    .from("interviews")
    .insert({ owner_id: account.id, target_role: role || null, length, ...(jd ? { job_description: jd } : {}) })
    .select("id")
    .single();
  if (error?.message.includes("job_description")) {
    return { error: "Job descriptions need a database update first (migration 006). Remove it to start without one." };
  }
  if (error || !data) return { error: `Could not start the interview: ${error?.message}` };

  redirect(`/interview/${data.id}`);
}
