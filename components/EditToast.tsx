"use client";

import { dismissRefused, retryRefused, useRefused, useTrips } from "@/lib/store";
import { opLabel } from "@/lib/ops";
import { Close } from "./icons";

/**
 * An edit the server refused (no longer allowed to edit, a stop Claude removed meanwhile…):
 * said once, with Retry. Until then the edit stays on screen as a draft, so nothing is lost silently.
 */
export function EditToast({ overTabBar }: { overTabBar?: boolean }) {
  const refused = useRefused();
  const { trips } = useTrips();
  const last = refused.at(-1);
  if (!last) return null;
  const { verb, what } = opLabel(last.op, trips.find((t) => t.id === last.op.tripId));
  const more = refused.length - 1;
  return (
    <div
      role="alert"
      className={`fixed inset-x-3 ${overTabBar ? "bottom-[calc(env(safe-area-inset-bottom)+92px)]" : "bottom-[max(16px,env(safe-area-inset-bottom))]"} z-[60] mx-auto flex max-w-sm items-center gap-3 rounded-2xl bg-ink py-2 pr-2 pl-4 text-[14px] text-on-ink shadow-[var(--shadow-float)] [animation:rise_240ms_cubic-bezier(.16,1,.3,1)_both]`}
    >
      <span className="min-w-0 flex-1">
        Couldn&apos;t {verb} &ldquo;<span className="font-semibold">{what}</span>&rdquo;
        {more > 0 && <span className="opacity-70"> · {more} more</span>}
      </span>
      <button onClick={() => retryRefused(last.op.id)} className="press h-11 shrink-0 rounded-xl px-3 font-semibold text-accent-soft">
        Retry
      </button>
      <button onClick={() => dismissRefused(last.op.id)} aria-label="Dismiss" className="press flex size-11 shrink-0 items-center justify-center rounded-xl opacity-70">
        <Close size={14} />
      </button>
    </div>
  );
}
