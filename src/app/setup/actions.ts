"use server";

import { redirect } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import { capStatus } from "@/lib/cap";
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

  const { data, error } = await createAdminClient()
    .from("interviews")
    .insert({ owner_id: account.id, target_role: role || null, length })
    .select("id")
    .single();
  if (error || !data) return { error: `Could not start the interview: ${error?.message}` };

  redirect(`/interview/${data.id}`);
}
