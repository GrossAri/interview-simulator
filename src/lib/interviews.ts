import "server-only";
import { createClient } from "./supabase/server";

export type Interview = {
  id: string;
  owner_id: string;
  target_role: string | null;
  length: "short" | "standard";
  status: "in_progress" | "completed" | "ended_early" | "failed";
};

// S3: Short = 3 questions, Standard = 5.
export const QUESTION_COUNT = { short: 3, standard: 5 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

// The interview if this user owns it and has not deleted it, else null (P1).
// Read with the user's own session, so RLS applies; the owner check also keeps staff out of
// the interview loop for other people's interviews (staff read them in Team view instead).
export async function getOwnInterview(ownerId: string, id: string): Promise<Interview | null> {
  if (!isUuid(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("interviews")
    .select("id, owner_id, target_role, length, status")
    .eq("id", id)
    .eq("owner_id", ownerId)
    .is("deleted_by_user_at", null)
    .maybeSingle();
  if (error) throw new Error(`Could not load the interview: ${error.message}`);
  return data as Interview | null;
}
