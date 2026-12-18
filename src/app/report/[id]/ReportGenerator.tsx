"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

// Asks the server for the report and shows progress (F1: it should appear within 60 seconds).
// If it cannot be produced, says so and offers Retry (Failure cases). Never shows a report that was not made.
// Fills quickly at first, then slows, never reaching 100% until the report is there.
function progress(seconds: number): number {
  return 95 * (1 - Math.exp(-seconds / 22));
}

export default function ReportGenerator({ interviewId }: { interviewId: string }) {
  const router = useRouter();
  const [state, setState] = useState<"working" | "failed">("working");
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const started = useRef(false);

  const run = useCallback(async () => {
    setState("working");
    setError(null);
    setSeconds(0);
    const res = await fetch(`/api/interviews/${interviewId}/report`, { method: "POST" }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    if (res?.ok && body.reportId) {
      router.refresh();
      return;
    }
    setError(body.error ?? "Connection lost while writing the report.");
    setState("failed");
  }, [interviewId, router]);

  useEffect(() => {
    if (!started.current) {
      started.current = true;
      run();
    }
  }, [run]);

  useEffect(() => {
    if (state !== "working") return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [state]);

  if (state === "working") {
    return (
      <div className="card card-pad" aria-live="polite">
        <p className="text-ink">Writing your report…</p>
        {/* A bar, not a clock: it eases toward the end over about a minute and finishes when the report arrives. */}
        <div
          className="mt-4 h-1.5 overflow-hidden rounded-full bg-ink/10"
          role="progressbar"
          aria-label="Writing your report"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress(seconds))}
        >
          <div className="h-full bg-amber transition-[width] duration-1000 ease-linear" style={{ width: `${progress(seconds)}%` }} />
        </div>
      </div>
    );
  }
  return (
    <div role="alert" className="rounded-sm bg-[#c2513f]/15 p-4 text-[#f08a78] ">
      <p className="font-semibold">The report could not be produced.</p>
      <p className="mt-1">{error}</p>
      <button onClick={run} className="btn-primary mt-3">
        Retry
      </button>
    </div>
  );
}
