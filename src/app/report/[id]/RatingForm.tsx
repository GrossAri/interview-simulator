"use client";

import { useActionState, useState } from "react";
import { rateReport } from "./actions";

// F5: rate the report from 1 to 5, optional comment. Shows the saved rating when there is one.
export default function RatingForm({
  reportId,
  saved,
}: {
  reportId: string;
  saved: { score: number; comment: string | null } | null;
}) {
  const [score, setScore] = useState<number | null>(saved?.score ?? null);
  const [result, action, pending] = useActionState(rateReport, null);

  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="report_id" value={reportId} />
      <fieldset>
        <legend className="text-zinc-700 dark:text-zinc-200">How useful was this report?</legend>
        <div className="mt-2 flex items-center gap-2">
          <span className="text-sm text-zinc-500 dark:text-zinc-300">Not useful</span>
          {[1, 2, 3, 4, 5].map((n) => (
            <label
              key={n}
              className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-md border text-lg ${
                score === n ? "border-black dark:border-white bg-black dark:bg-white dark:text-black text-white" : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
              }`}
            >
              <input
                type="radio"
                name="score"
                value={n}
                checked={score === n}
                onChange={() => setScore(n)}
                className="sr-only"
              />
              {n}
            </label>
          ))}
          <span className="text-sm text-zinc-500 dark:text-zinc-300">Very useful</span>
        </div>
      </fieldset>
      <textarea
        name="comment"
        defaultValue={saved?.comment ?? ""}
        maxLength={2000}
        rows={3}
        placeholder="Comment (optional)"
        className="rounded-md border px-3 py-2"
      />
      <div className="flex items-center gap-3">
        <button
          disabled={!score || pending}
          className="rounded-md bg-black dark:bg-white dark:text-black px-5 py-2 text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          {pending ? "Saving…" : saved ? "Update rating" : "Save rating"}
        </button>
        {result?.ok && !pending && <span className="text-green-700 dark:text-green-300">Saved. Thank you.</span>}
        {result?.error && (
          <span role="alert" className="text-red-800 dark:text-red-300">
            {result.error}
          </span>
        )}
      </div>
    </form>
  );
}
