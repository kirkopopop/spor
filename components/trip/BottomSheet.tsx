"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";

export type Snap = "peek" | "half" | "full";
const FRACTION: Record<Snap, number> = { peek: 0.3, half: 0.66, full: 0.92 };
const ORDER: Snap[] = ["peek", "half", "full"];

const WIDE = "(min-width: 900px)";
/** Laptop layout: the plan as a left half, the map as the right half. */
export function useWide() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(WIDE).matches,
    () => false,
  );
}

/**
 * The sheet over the map, Apple Maps style: drag the top edge between peek, half and
 * full; the content scrolls inside. On wide screens it becomes a side panel instead.
 * Reports its visible height so the map can keep pins clear of it.
 */
export function BottomSheet({
  header,
  children,
  snap,
  onSnap,
  onHeight,
}: {
  header: ReactNode;
  children: ReactNode;
  snap: Snap;
  onSnap: (s: Snap) => void;
  onHeight?: (px: number) => void;
}) {
  const [vh, setVh] = useState(0);
  const wide = useWide();
  const [drag, setDrag] = useState<number | null>(null); // live height while dragging
  const dragged = useRef(false); // a drag that ends over a button isn't a click on it
  // Scrolled into the content, the header folds to its title and tabs (see group-data-folded in it).
  const [folded, setFolded] = useState(false);
  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    if (!folded && el.scrollTop > 32 && el.scrollHeight - el.clientHeight > 160) setFolded(true);
    else if (folded && el.scrollTop <= 0) setFolded(false);
  };

  useEffect(() => {
    const read = () => setVh(window.innerHeight);
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);

  const height = drag ?? Math.round(vh * FRACTION[snap]);
  useEffect(() => {
    if (vh) onHeight?.(wide ? 0 : height);
  }, [height, vh, wide, onHeight]);

  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);

  // The rest of the drag is followed on the window: a quick one leaves the thin top edge at once.
  // Nothing is captured, so a plain click still reaches the tabs and buttons in the header.
  const onDown = (e: React.PointerEvent) => {
    if (wide || (e.pointerType === "mouse" && e.button !== 0)) return;
    stop.current?.();
    dragged.current = false;
    const { clientY: y, timeStamp: t, pointerId } = e;
    const h = height;
    const move = (m: PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      if (!dragged.current && Math.abs(m.clientY - y) < 5) return;
      dragged.current = true;
      setDrag(Math.min(vh * 0.95, Math.max(vh * 0.18, h + (y - m.clientY))));
    };
    const end = (u: PointerEvent) => {
      if (u.pointerId !== pointerId) return;
      stop.current?.();
      setDrag(null);
      if (!dragged.current) return;
      const at = h + (y - u.clientY);
      const velocity = (y - u.clientY) / Math.max(1, u.timeStamp - t); // px/ms, up is positive
      if (Math.abs(velocity) > 0.5) {
        const next = ORDER.indexOf(snap) + (velocity > 0 ? 1 : -1);
        onSnap(ORDER[Math.min(ORDER.length - 1, Math.max(0, next))]);
      } else onSnap(ORDER.reduce((best, k) => (Math.abs(vh * FRACTION[k] - at) < Math.abs(vh * FRACTION[best] - at) ? k : best), snap));
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    stop.current = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      stop.current = undefined;
    };
  };

  if (wide) {
    return (
      <section aria-label="Trip" className="group/sheet absolute top-4 bottom-4 left-4 z-20 flex w-[calc(50%-24px)] flex-col overflow-hidden rounded-[22px] bg-card shadow-[var(--shadow-float)]">
        <div className="shrink-0 px-5 pt-5">{header}</div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </section>
    );
  }

  return (
    <section
      aria-label="Trip"
      data-folded={folded || undefined}
      className="group/sheet absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-[22px] bg-card shadow-[var(--shadow-sheet)]"
      style={{
        height: vh ? height : "56dvh",
        transition: drag == null ? "height 380ms cubic-bezier(.2,.9,.25,1)" : "none",
      }}
    >
      <div
        onPointerDown={onDown}
        onClickCapture={(e) => {
          if (!dragged.current) return;
          dragged.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
        className="shrink-0 cursor-grab touch-none select-none px-5 pt-2 active:cursor-grabbing"
      >
        <button
          type="button"
          aria-label={snap === "full" ? "Shrink the sheet" : "Expand the sheet"}
          onClick={() => onSnap(snap === "full" ? "half" : ORDER[ORDER.indexOf(snap) + 1])}
          className="hit mx-auto mb-1.5 block h-5 w-16"
        >
          <span className="mx-auto block h-[5px] w-9 rounded-full bg-line" />
        </button>
        {header}
      </div>
      <div onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(16px,env(safe-area-inset-bottom))]">{children}</div>
    </section>
  );
}
