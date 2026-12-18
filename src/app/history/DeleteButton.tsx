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
      <button onClick={() => setConfirming(true)} className="rounded-lg px-3 py-2 text-sm text-slate-400 hover:bg-rose-500/10 hover:text-rose-300">
        Delete
      </button>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-slate-300">Remove from your History? The team keeps a copy.</span>
      <button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await deleteInterview(id);
            if (res.error) setError(res.error);
          })
        }
        className="btn-danger px-3 py-1.5"
      >
        {pending ? "Deleting…" : "Yes, delete"}
      </button>
      <button onClick={() => setConfirming(false)} className="btn-secondary px-3 py-1.5">
        Cancel
      </button>
      {error && <span role="alert" className="text-red-800 dark:text-red-300">{error}</span>}
    </span>
  );
}
