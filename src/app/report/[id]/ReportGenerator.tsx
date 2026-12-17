"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

// Asks the server for the report and shows progress (F1: it should appear within 60 seconds).
// If it cannot be produced, says so and offers Retry (Failure cases). Never shows a report that was not made.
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
      <div className="flex items-center gap-3 rounded-lg border p-6" aria-live="polite">
        <span className="h-3 w-3 animate-pulse rounded-full bg-amber-500" />
        <p>
          Writing your report… <span className="text-zinc-500 dark:text-zinc-300">({seconds} s, usually under a minute)</span>
        </p>
      </div>
    );
  }
  return (
    <div role="alert" className="rounded-md border border-red-300 dark:border-red-700 bg-red-50 dark:bg-red-950 p-4 text-red-900 dark:text-red-200">
      <p className="font-semibold">The report could not be produced.</p>
      <p className="mt-1">{error}</p>
      <button onClick={run} className="mt-3 rounded-md bg-black dark:bg-white dark:text-black px-5 py-2 text-white">
        Retry
      </button>
    </div>
  );
}
