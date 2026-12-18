"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// Top-bar links with the current page highlighted.
export default function NavLinks({ isStaff }: { isStaff: boolean }) {
  const path = usePathname();
  const links = [
    { href: "/setup", label: "New interview" },
    { href: "/history", label: "History" },
    ...(isStaff ? [{ href: "/team", label: "Team view" }] : []),
  ];
  return (
    <nav className="flex items-center gap-1">
      {links.map((l) => {
        const active = path === l.href || path.startsWith(`${l.href}/`);
        return (
          <Link
            key={l.href}
            href={l.href}
            className={`rounded-lg px-3 py-1.5 text-sm transition ${
              active ? "bg-ink/10 text-ink" : "text-ink/55 hover:bg-ink/[0.05] hover:text-ink"
            }`}
          >
            {l.label}
          </Link>
        );
      })}
    </nav>
  );
}
