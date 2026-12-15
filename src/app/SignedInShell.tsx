import Link from "next/link";
import { createClient } from "@/lib/supabase/server";

// Top bar for signed-in screens.
export default async function SignedInShell({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = data?.claims?.email as string | undefined;
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center gap-4 border-b px-6 py-3 text-sm">
        <span className="font-semibold">Interview Simulator</span>
        <Link href="/setup">Setup</Link>
        <Link href="/history">History</Link>
        <span className="ml-auto text-zinc-500">{email}</span>
        <form action="/auth/signout" method="post">
          <button className="underline">Sign out</button>
        </form>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 p-6">{children}</main>
    </div>
  );
}
