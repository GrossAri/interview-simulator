"use client";

import { useEffect, useRef, useState } from "react";

// Job description (extra): paste a posting; once the text stops changing, an AI check confirms it is a job
// description (✓ with the job title) or says it is not. Only an accepted text is sent with Start.
const MIN = 150;
const MAX = 8000;
const WAIT_MS = 900; // after the last keystroke or paste

type Check =
  | { state: "empty" }
  | { state: "short" }
  | { state: "checking" }
  | { state: "ok"; title: string }
  | { state: "no"; reason: string }
  | { state: "error"; message: string };

export default function JobDescriptionField({
  onTitle,
}: {
  onTitle: (title: string) => void;
}) {
  const [text, setText] = useState("");
  const [check, setCheck] = useState<Check>({ state: "empty" });
  const [attempt, setAttempt] = useState(0); // Try again after an error
  const latest = useRef(0);
  const onTitleRef = useRef(onTitle);
  useEffect(() => {
    onTitleRef.current = onTitle;
  }, [onTitle]);

  useEffect(() => {
    const trimmed = text.trim();
    const id = ++latest.current;
    const timer = window.setTimeout(
      async () => {
        if (!trimmed) return setCheck({ state: "empty" });
        if (trimmed.length < MIN) return setCheck({ state: "short" });
        setCheck({ state: "checking" });
        const res = await fetch("/api/job-description/check", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: trimmed }),
        }).catch(() => null);
        if (id !== latest.current) return; // the text changed meanwhile
        const body = await res?.json().catch(() => null);
        if (!res?.ok || !body) {
          setCheck({
            state: "error",
            message:
              body?.error ??
              "Connection lost while checking the job description.",
          });
        } else if (body.ok) {
          setCheck({ state: "ok", title: body.title });
          if (body.title) onTitleRef.current(body.title);
        } else setCheck({ state: "no", reason: body.reason });
      },
      trimmed ? WAIT_MS : 0,
    );
    return () => window.clearTimeout(timer);
  }, [text, attempt]);

  const border =
    check.state === "ok"
      ? "border-green-500 dark:border-green-400"
      : check.state === "no"
        ? "border-red-400 dark:border-red-500"
        : "";

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor="jd" className="font-medium">
        Job description{" "}
        <span className="font-normal text-zinc-500 dark:text-zinc-300">
          (optional)
        </span>
      </label>
      <p className="text-sm text-zinc-500 dark:text-zinc-300">
        Paste a job posting and the interviewer will ask about what that job
        involves.
      </p>
      <div className="relative">
        <textarea
          id="jd"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={MAX}
          rows={text ? 6 : 3}
          placeholder="Paste the job description here"
          className={`w-full rounded-md border px-3 py-2 text-sm ${border}`}
        />
        {check.state === "ok" && (
          <span
            className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-green-600 text-sm text-white"
            aria-hidden
          >
            ✓
          </span>
        )}
      </div>
      <p className="min-h-5 text-sm" aria-live="polite">
        {check.state === "short" && (
          <span className="text-zinc-500 dark:text-zinc-300">
            Keep pasting: that is too short to be a job description.
          </span>
        )}
        {check.state === "checking" && (
          <span className="text-zinc-500 dark:text-zinc-300">Checking…</span>
        )}
        {check.state === "ok" && (
          <span className="text-green-700 dark:text-green-300">
            Job description: {check.title || "accepted"}
          </span>
        )}
        {check.state === "no" && (
          <span className="text-red-700 dark:text-red-300">
            {check.reason} It will not be used.
          </span>
        )}
        {check.state === "error" && (
          <span className="text-red-700 dark:text-red-300">
            {check.message}{" "}
            <button
              type="button"
              className="underline"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Try again
            </button>
          </span>
        )}
      </p>
      {/* Sent with Start only when accepted. */}
      {check.state === "ok" && (
        <input type="hidden" name="job_description" value={text.trim()} />
      )}
    </div>
  );
}
