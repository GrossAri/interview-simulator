"use client";

import { useState } from "react";

// Job description (extra): optional text pasted on Setup. It is checked once, when Start is pressed (one AI call,
// so typing never costs anything). Controlled, so the text survives a failed Start.
const MAX = 8000;

export default function JobDescriptionField() {
  const [text, setText] = useState("");
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="jd" className="text-sm font-medium">
        Job description <span className="font-normal text-zinc-500 dark:text-zinc-400">(optional)</span>
      </label>
      <textarea
        id="jd"
        name="job_description"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={MAX}
        rows={text ? 7 : 3}
        placeholder="Paste a job posting. The interviewer will ask about what that job involves."
        className="field resize-y text-sm"
      />
      <p className="text-xs text-zinc-500 dark:text-zinc-400">
        {text ? `${text.length.toLocaleString()} / ${MAX.toLocaleString()} characters · checked when you start` : "We check it's a real job description when you start."}
      </p>
    </div>
  );
}
