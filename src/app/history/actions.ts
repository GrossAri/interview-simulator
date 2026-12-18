"use server";

import { revalidatePath } from "next/cache";
import { requireAccount } from "@/lib/auth";
import { getOwnInterview } from "@/lib/interviews";
import { finishInterview } from "@/lib/lifecycle";
import { createAdminClient } from "@/lib/supabase/admin";

// H3: delete only hides the interview from the owner's History. Nothing is erased: Team view still shows it,
// marked as deleted by the user. Only the owner can delete, and only their own interview (from the session).
export async function deleteInterview(id: string): Promise<{ error?: string }> {
  const account = await requireAccount();
  const interview = await getOwnInterview(account.id, id);
  if (!interview) return { error: "That interview was not found." };
  if (interview.status === "in_progress") await finishInterview(id, "ended_early");

  const { error } = await createAdminClient()
    .from("interviews")
    .update({ deleted_by_user_at: new Date().toISOString() })
    .eq("id", id)
    .eq("owner_id", account.id)
    .is("deleted_by_user_at", null);
  if (error) return { error: `Could not delete the interview: ${error.message}` };
  revalidatePath("/history");
  return {};
}
