import "server-only";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";
import { createAdminClient } from "./supabase/admin";

// A5: three roles. Team and Instructor are "staff": they see Team view and are exempt from the daily cap.
export type Role = "user" | "team" | "instructor";

export type Account = {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  isStaff: boolean;
  noticeAcceptedAt: string | null;
};

function emailList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

// A6: roles come from env lists, so they change without a code change.
export function roleFor(email: string): Role {
  const e = email.toLowerCase();
  if (emailList(process.env.INSTRUCTOR_EMAILS).includes(e)) return "instructor";
  if (emailList(process.env.TEAM_EMAILS).includes(e)) return "team";
  return "user";
}

// The signed-in user's account, or null if signed out.
// Creates the account row if it is missing and keeps the saved role in step with the env lists.
// The role is worked out on every request; the role column is only a copy.
export async function getAccount(): Promise<Account | null> {
  // Checking the session reads the clock (token expiry). io() tells Cache Components that this happens at request
  // time, so the dev overlay's "unstable value Date.now() while prerendering" does not fire. Resolves at once
  // during a real request.
  await io();
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub || !claims.email) return null;

  const id = claims.sub;
  const email = claims.email as string;
  const meta = (claims.user_metadata ?? {}) as Record<string, unknown>;
  const name = ((meta.full_name ?? meta.name) as string | undefined) ?? null;
  const role = roleFor(email);
  const admin = createAdminClient();

  // Read with the user's own session, so RLS ("read own row") applies.
  let { data: row, error } = await supabase
    .from("accounts")
    .select("email, role, notice_accepted_at")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`Could not load your account: ${error.message}`);

  if (!row) {
    // First sign-in (or signed in before this table existed). first_sign_in_at defaults to now()
    // and is never written again: ignoreDuplicates leaves an existing row alone.
    const { error: insertError } = await admin
      .from("accounts")
      .upsert({ id, email, name, role }, { onConflict: "id", ignoreDuplicates: true });
    if (insertError) throw new Error(`Could not create your account: ${insertError.message}`);
    ({ data: row, error } = await supabase
      .from("accounts")
      .select("email, role, notice_accepted_at")
      .eq("id", id)
      .single());
    if (error || !row) throw new Error(`Could not load your account: ${error?.message}`);
  } else if (row.role !== role || row.email !== email) {
    const { error: updateError } = await admin.from("accounts").update({ role, email }).eq("id", id);
    if (updateError) throw new Error(`Could not update your account: ${updateError.message}`);
  }

  return {
    id,
    email,
    name,
    role,
    isStaff: role !== "user",
    noticeAcceptedAt: row.notice_accepted_at,
  };
}

// For every signed-in screen (and later API routes): signed out -> sign-in page;
// notice not yet accepted -> notice page (A4).
export async function requireAccount(): Promise<Account> {
  const account = await getAccount();
  if (!account) redirect("/");
  if (!account.noticeAcceptedAt) redirect("/notice");
  return account;
}
