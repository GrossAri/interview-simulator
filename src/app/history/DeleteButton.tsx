"use client";

import { useState, useTransition } from "react";
import { deleteInterview } from "./actions";

// H3: delete after confirming. The confirmation is on the page, not a browser dialog.
export default function DeleteButton({ id }: { id: string }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <button onClick={() => setConfirming(true)} className="text-sm text-red-700 dark:text-red-300 underline">
        Delete
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-zinc-700 dark:text-zinc-200">Remove from your History? The team keeps a copy.</span>
      <button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await deleteInterview(id);
            if (res.error) setError(res.error);
          })
        }
        className="rounded bg-red-700 px-3 py-1 text-white disabled:opacity-50"
      >
        {pending ? "Deleting…" : "Yes, delete"}
      </button>
      <button onClick={() => setConfirming(false)} className="rounded border px-3 py-1">
        Cancel
      </button>
      {error && <span role="alert" className="text-red-800 dark:text-red-300">{error}</span>}
    </span>
  );
}
