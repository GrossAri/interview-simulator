import { redirect } from "next/navigation";
import { getAccount } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

// Reads the session per request: opt out of instant-navigation validation (Next docs: authentication-with-cache-
// components). The root layout's instant = false does not cover child pages.
export const instant = false;

// A4: recording notice. Must be accepted once before Setup or any other signed-in screen.
async function accept() {
  "use server";
  // The user id comes from the signed-in session, never from the form.
  const account = await getAccount();
  if (!account) redirect("/");
  if (!account.noticeAcceptedAt) {
    const { error } = await createAdminClient()
      .from("accounts")
      .update({ notice_accepted_at: new Date().toISOString() })
      .eq("id", account.id)
      .is("notice_accepted_at", null);
    if (error) throw new Error(`Could not save your acceptance: ${error.message}`);
  }
  redirect("/setup");
}

export default async function Notice() {
  const account = await getAccount();
  if (!account) redirect("/");
  if (account.noticeAcceptedAt) redirect("/setup");

  return (
    <main className="mx-auto flex max-w-xl flex-1 flex-col justify-center gap-6 p-8">
      <h1 className="text-2xl font-semibold">Before you start: recording notice</h1>
      <ul className="list-disc space-y-2 pl-5 text-zinc-700">
        <li>Your voice and transcript are recorded and saved.</li>
        <li>The team and the instructor can read and hear them to improve the product.</li>
        <li>Deleting an interview removes it from your History, but the team keeps its copy.</li>
      </ul>
      <div className="flex items-center gap-4">
        <form action={accept}>
          <button className="rounded-md bg-black px-5 py-3 text-white hover:bg-zinc-800">I accept</button>
        </form>
        <form action="/auth/signout" method="post">
          <button className="text-sm underline">Sign out</button>
        </form>
      </div>
      <p className="text-sm text-zinc-500">Signed in as {account.email}</p>
    </main>
  );
}
