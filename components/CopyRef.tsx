"use client";

import { useState } from "react";
import { Check, CopyIcon } from "./icons";

/** Something to paste at a desk or in another app: a booking reference, a link. One tap copies it. */
export function CopyRef({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1600);
        } catch {
          // No clipboard here: the value is on screen to read or select.
        }
      }}
      aria-label={`Copy ${label} ${value}`}
      className="press inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl bg-soft px-3 text-[15px] font-semibold"
    >
      <span className="tnum truncate select-text">{value}</span>
      {done ? <Check size={16} className="shrink-0 text-ok" /> : <CopyIcon size={16} className="shrink-0 text-muted" />}
      <span className="sr-only" aria-live="polite">{done ? "Copied" : ""}</span>
    </button>
  );
}
