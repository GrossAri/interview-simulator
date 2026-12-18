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
      {/* Full width (no max width), so the profile sits at the far right edge at any window size. */}
      <header className="sticky top-0 z-20 border-b border-edge bg-canvas/60 backdrop-blur-lg">
        <div className="flex h-14 w-full items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <Link href="/setup" className="flex items-center gap-2.5 font-semibold text-fg">
            <Logo size={30} />
            <span className="hidden sm:inline">Interview Simulator</span>
          </Link>
          <NavLinks isStaff={account.isStaff} />
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="hidden text-right text-xs leading-tight md:block">
              <span className="block text-fg">{account.name ?? account.email}</span>
              <span className="text-fg/55">{account.isStaff ? `${account.role} account` : account.email}</span>
            </span>
            <span className="hidden h-8 w-8 items-center justify-center rounded-full bg-success text-sm font-semibold text-on-fg sm:flex">
              {initial}
            </span>
            <form action="/auth/signout" method="post">
              <button className="btn-ghost px-3 py-1.5 text-sm whitespace-nowrap">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className={`mx-auto w-full flex-1 px-4 py-6 sm:px-6 sm:py-8 ${wide ? "max-w-7xl" : "max-w-5xl"}`}>{children}</main>
    </div>
  );
}
