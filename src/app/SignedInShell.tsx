import Link from "next/link";
import { requireAccount } from "@/lib/auth";

// Top bar for signed-in screens. Also the gate: signed out -> sign-in page, notice not accepted -> /notice.
export default async function SignedInShell({ children }: { children: React.ReactNode }) {
  const account = await requireAccount();
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center gap-4 border-b px-6 py-3 text-sm">
        <span className="font-semibold">Interview Simulator</span>
        <Link href="/setup">Setup</Link>
        <Link href="/history">History</Link>
        {account.isStaff && <Link href="/team">Team view</Link>}
        <span className="ml-auto text-zinc-500 dark:text-zinc-300">
          {account.email}
          {account.isStaff && ` (${account.role})`}
        </span>
        <form action="/auth/signout" method="post">
          <button className="underline">Sign out</button>
        </form>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 p-6">{children}</main>
    </div>
  );
}
