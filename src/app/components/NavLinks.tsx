"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Top-bar links with the current page highlighted.
export default function NavLinks({ isStaff }: { isStaff: boolean }) {
  const path = usePathname();
  const links = [
    { href: "/setup", label: "New interview", short: "New" },
    { href: "/history", label: "History", short: "History" },
    ...(isStaff ? [{ href: "/team", label: "Team view", short: "Team" }, { href: "/design", label: "Design", short: "Design" }] : []),
  ];
  return (
    <nav className="flex min-w-0 items-center gap-0.5 sm:gap-1">
      {links.map((l) => {
        const active = path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`rounded-lg px-2 py-1.5 text-sm whitespace-nowrap transition sm:px-3 ${
              active ? "bg-fg/10 text-fg" : "text-fg/55 hover:bg-fg/[0.05] hover:text-fg"
            }`}
          >
            <span className="sm:hidden">{l.short}</span>
            <span className="hidden sm:inline">{l.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
