"use server";

import { redirect } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import { capStatus } from "@/lib/cap";
import { debugAllowed } from "@/lib/debug";
import { checkJobDescription, cleanJobDescription } from "@/lib/jobDescription";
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

  let role = String(form.get("target_role") ?? "").trim();
  if (role.length > MAX_ROLE_LENGTH) {
    return { error: `Keep the target role under ${MAX_ROLE_LENGTH} characters.` };
  }

  // Job description (extra): checked once, here on Start (one AI call), so typing never runs up AI calls.
  // Not a job description -> the interview does not start and the user is told why.
  const jd = cleanJobDescription(form.get("job_description"));
  if (jd) {
    let check: Awaited<ReturnType<typeof checkJobDescription>>;
    try {
      check = await checkJobDescription(jd);
    } catch (e) {
      if (String(e).includes("ai_calls_step_check")) {
        return { error: "Job descriptions need a database update first (migration 006). Clear the box to start without one." };
      }
      return { error: "The job description could not be checked just now (the AI service failed). Try again, or clear the box." };
    }
    if (!check.ok) return { error: `${check.reason} Fix it or clear the box to start without one.` };
    if (!role) role = check.title;
  }

  const { data, error } = await createAdminClient()
    .from("interviews")
    .insert({ owner_id: account.id, target_role: role || null, length, ...(jd ? { job_description: jd } : {}) })
    .select("id")
    .single();
  if (error?.message.includes("job_description")) {
    return { error: "Job descriptions need a database update first (migration 006). Remove it to start without one." };
  }
  if (error || !data) return { error: `Could not start the interview: ${error?.message}` };

  // Debug interviews (staff, localhost): no microphone, typed answers.
  const debug = form.get("debug") === "1" && debugAllowed(account);
  redirect(`/interview/${data.id}${debug ? "?debug=1" : ""}`);
}
