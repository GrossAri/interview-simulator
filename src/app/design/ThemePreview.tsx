"use client";

import { useState } from "react";

// Switches the palette on this page only, to preview it. The site's theme is NEXT_PUBLIC_THEME.
export default function ThemePreview({ themes }: { themes: string[] }) {
  const [current, setCurrent] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm text-fg/55">Preview palette:</span>
      {themes.map((t) => (
        <button
          key={t}
          onClick={() => {
            document.documentElement.dataset.theme = t;
            setCurrent(t);
          }}
          className={current === t ? "btn-primary px-3 py-1.5" : "btn-secondary px-3 py-1.5"}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
