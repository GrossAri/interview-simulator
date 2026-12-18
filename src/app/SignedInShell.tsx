import Link from "next/link";
import { requireAccount } from "@/lib/auth";
import Logo from "./components/Logo";
import NavLinks from "./components/NavLinks";

// Top bar for signed-in screens. Also the gate: signed out -> sign-in page, notice not accepted -> /notice.
// wide: the interview screen (a call layout) uses more of the screen.
export default async function SignedInShell({ children, wide = false }: { children: React.ReactNode; wide?: boolean }) {
  const account = await requireAccount();
  const initial = (account.name ?? account.email ?? "?").trim().charAt(0).toUpperCase();
  return (
    <div className="flex flex-1 flex-col">
      <header className="sticky top-0 z-20 border-b border-zinc-200 bg-[#f6f5f1]/90 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-7xl items-center gap-4 px-4 sm:px-6">
          <Link href="/setup" className="flex items-center gap-2.5 font-semibold text-zinc-900">
            <Logo size={30} />
            <span className="hidden sm:inline">Interview Simulator</span>
          </Link>
          <NavLinks isStaff={account.isStaff} />
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-right text-xs leading-tight md:block">
              <span className="block text-zinc-800">{account.name ?? account.email}</span>
              <span className="text-zinc-500">{account.isStaff ? `${account.role} account` : account.email}</span>
            </span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-teal-700 text-sm font-semibold text-white">
              {initial}
            </span>
            <form action="/auth/signout" method="post">
              <button className="rounded-lg px-2.5 py-1.5 text-sm text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className={`mx-auto w-full flex-1 px-4 py-8 sm:px-6 ${wide ? "max-w-7xl" : "max-w-5xl"}`}>{children}</main>
    </div>
  );
}
