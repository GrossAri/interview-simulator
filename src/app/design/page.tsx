import { notFound } from "next/navigation";
import { requireAccount } from "@/lib/auth";
import SignedInShell from "../SignedInShell";
import ThemePreview from "./ThemePreview";

// Reads the session per request (see the other signed-in pages).
export const instant = false;

// The design language in one page (staff only): every colour token and component in the current palette.
// To re-theme: edit a palette in src/app/globals.css, or add one and set NEXT_PUBLIC_THEME to its name.
const TOKENS = [
  ["canvas", "page background"],
  ["surface", "inputs, inner panels"],
  ["raised", "cards"],
  ["fg", "text, primary buttons"],
  ["on-fg", "text on fg"],
  ["accent", "brand highlight, warnings"],
  ["info", "labels, interviewer"],
  ["success", "strengths, completed"],
  ["danger", "destructive, REC"],
  ["danger-fg", "error text"],
  ["stage", "the call stage"],
  ["edge", "thin panel borders"],
  ["violet", "second glow, AI orb"],
] as const;

// Literal class names, so Tailwind generates them.
const SWATCH: Record<(typeof TOKENS)[number][0], string> = {
  canvas: "bg-canvas",
  surface: "bg-surface",
  raised: "bg-raised",
  fg: "bg-fg",
  "on-fg": "bg-on-fg",
  accent: "bg-accent",
  info: "bg-info",
  success: "bg-success",
  danger: "bg-danger",
  "danger-fg": "bg-danger-fg",
  stage: "bg-stage",
  edge: "bg-edge",
  violet: "bg-violet",
};

export default async function Design() {
  const account = await requireAccount();
  if (!account.isStaff) notFound();
  return (
    <SignedInShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Design language</p>
          <h1 className="page-title mt-2">Tokens and components</h1>
        </div>
        <ThemePreview themes={["glass", "dark", "light"]} />
      </div>
      <p className="mt-4 max-w-2xl text-fg/70">
        Every colour comes from these tokens (<code className="font-mono text-sm">src/app/globals.css</code>). Use
        them as <code className="font-mono text-sm">bg-*</code>, <code className="font-mono text-sm">text-*</code>,{" "}
        <code className="font-mono text-sm">border-*</code> with <code className="font-mono text-sm">/opacity</code>.
        Never a hex value in a component.
      </p>

      <section className="card card-pad mt-8">
        <p className="eyebrow">Colour tokens</p>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TOKENS.map(([name, use]) => (
            <li key={name} className="flex items-center gap-3">
              <span className={`h-10 w-10 shrink-0 rounded-sm ring-1 ring-fg/15 ${SWATCH[name]}`} />
              <span>
                <span className="block font-mono text-sm text-fg">{name}</span>
                <span className="text-xs text-fg/55">{use}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card card-pad mt-6">
        <p className="eyebrow">Type</p>
        <p className="mt-3 text-4xl font-semibold tracking-tight">Geist for titles</p>
        <p className="mt-2 text-lg">Geist for text. The quick brown fox jumps over the lazy dog.</p>
        <p className="mt-2 font-mono text-sm">Geist Mono for numbers and times · 0:41 / 1:48 · 7.5 / 10</p>
        <p className="mt-4 text-fg">
          A <span className="marker">marker</span> highlight, and <span className="text-info">info text</span>,{" "}
          <span className="text-success">success text</span>, <span className="text-accent">accent text</span>,{" "}
          <span className="text-danger-fg">error text</span>.
        </p>
      </section>

      <section className="card card-pad mt-6">
        <p className="eyebrow">Components</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button className="btn-primary">btn-primary</button>
          <button className="btn-secondary">btn-secondary</button>
          <button className="btn-ghost">btn-ghost</button>
          <button className="btn-success">btn-success</button>
          <button className="btn-danger">btn-danger</button>
          <button className="btn-primary" disabled>
            disabled
          </button>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <span className="pill border-info/40 text-info">in progress</span>
          <span className="pill border-success/50 text-success">completed</span>
          <span className="pill border-accent text-accent">ended early</span>
          <span className="pill border-danger-fg/50 text-danger-fg">failed</span>
        </div>
        <input className="field mt-5 max-w-sm" placeholder="field" />
        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-sm bg-surface p-4 text-sm">surface panel</div>
          <div className="hatch h-12 rounded-sm" title="hatch" />
          <div className="flex h-12 items-center justify-center rounded-sm bg-stage text-xs text-white/60">stage</div>
        </div>
      </section>
    </SignedInShell>
  );
}
