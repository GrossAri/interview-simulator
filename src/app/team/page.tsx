import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import { endStaleInterviews } from "@/lib/lifecycle";
import { loadTeam } from "@/lib/team";
import { formatDateET, STATUS_LABEL, STATUS_STYLE } from "@/lib/view";
import SignedInShell from "../SignedInShell";

// Reads the session per request: opt out of instant-navigation validation (Next docs: authentication-with-cache-
// components). The root layout's instant = false does not cover child pages.
export const instant = false;

// Team view (T1–T3): Team and Instructor accounts only (A5); everyone else gets a 404.
// Every user's interviews, including failed ones and ones the user deleted. Each opens the full interview
// (transcript, audio, report, rating, AI call log) on the Report screen.
export default async function Team() {
  const account = await requireAccount();
  if (!account.isStaff) notFound();
  await endStaleInterviews(null); // abandoned interviews show as ended early
  const { rows, summary: s } = await loadTeam();

  const tiles: [string, string, string?][] = [
    ["Started", String(s.started)],
    ["Completed", String(s.completed)],
    ["Ended early", String(s.endedEarly)],
    ["Failed", String(s.failed)],
    [
      "Average rating",
      s.averageRating == null ? "–" : `${s.averageRating.toFixed(2)} / 5`,
      `${s.ratingCount} ratings`,
    ],
    [
      "Average AI cost / interview",
      s.averageCostUsd == null ? "–" : `$${s.averageCostUsd.toFixed(4)}`,
      `$${s.totalCostUsd.toFixed(2)} in total`,
    ],
  ];

  return (
    <SignedInShell>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Team view</h1>
        <a
          href="/api/team/export"
          className="btn-primary"
          download
        >
          Export all interviews (JSON, no audio)
        </a>
      </div>

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="card p-4">
            <p className="text-xs text-slate-400 uppercase">
              {label}
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
            {sub && (
              <p className="text-xs text-slate-400">{sub}</p>
            )}
          </div>
        ))}
      </section>
      {(s.inProgress > 0 || s.deleted > 0) && (
        <p className="mt-2 text-sm text-slate-400">
          {s.inProgress} in progress · {s.deleted} deleted by their users (still
          counted and listed)
        </p>
      )}

      {/* T2: tick interviews and export only those (a plain GET form: ?id=..&id=..); the button above exports all. */}
      <form action="/api/team/export" method="get" className="mt-8">
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-sm text-slate-400">
            Click a date to open that interview. Tick rows to export only those.
          </p>
          <button
            type="submit"
            className="rounded-md border px-3 py-1 text-sm border-white/15 hover:bg-white/10"
          >
            Export selected
          </button>
        </div>
        <section className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-slate-400">
              <tr className="border-b">
                <th className="w-6 py-2 pr-2">
                  <span className="sr-only">Select</span>
                </th>
                <th className="py-2 pr-3">Started (ET)</th>
                <th className="pr-3">User</th>
                <th className="pr-3">Role · length</th>
                <th className="pr-3">Status</th>
                <th className="pr-3">Answers</th>
                <th className="pr-3">Rating</th>
                <th className="pr-3">AI cost</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className={`border-b align-top ${r.deleted_by_user_at ? "bg-white/[0.02] text-slate-400" : ""}`}
                >
                  <td className="py-2 pr-2">
                    <input
                      type="checkbox"
                      name="id"
                      value={r.id}
                      aria-label={`Select interview of ${formatDateET(r.started_at)}`}
                    />
                  </td>
                  <td className="py-2 pr-3 whitespace-nowrap">
                    <Link
                      href={`/report/${r.id}`}
                      className="font-medium underline"
                    >
                      {formatDateET(r.started_at)}
                    </Link>
                  </td>
                  <td className="pr-3">
                    {r.owner?.name ?? "–"}
                    <br />
                    <span className="text-xs text-slate-400">
                      {r.owner?.email}
                    </span>
                  </td>
                  <td className="max-w-56 pr-3">
                    <span
                      className="line-clamp-2"
                      title={r.target_role ?? undefined}
                    >
                      {r.target_role ?? "–"}
                    </span>
                    <span className="text-xs text-slate-400">
                      {r.length}
                    </span>
                  </td>
                  <td className="pr-3">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs whitespace-nowrap ${STATUS_STYLE[r.status]}`}
                    >
                      {STATUS_LABEL[r.status]}
                    </span>
                    {r.deleted_by_user_at && (
                      <span className="mt-1 block text-xs font-medium text-slate-300">
                        Deleted by user
                      </span>
                    )}
                    {r.aiErrors > 0 && (
                      <span className="mt-1 block text-xs text-red-700 dark:text-red-300">
                        {r.aiErrors} AI error{r.aiErrors > 1 ? "s" : ""}
                      </span>
                    )}
                  </td>
                  <td className="pr-3 tabular-nums">{r.answers}</td>
                  <td className="pr-3 tabular-nums">{r.rating ?? "–"}</td>
                  <td className="pr-3 tabular-nums">${r.costUsd.toFixed(4)}</td>
                  <td>
                    <Link href={`/report/${r.id}`} className="underline">
                      Open
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <p className="mt-4 text-slate-400">
              No interviews yet.
            </p>
          )}
        </section>
      </form>
    </SignedInShell>
  );
}
