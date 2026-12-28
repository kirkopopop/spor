"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Trip } from "@/lib/types";
import { changeLines, unseen, type Change, type ChangeLine } from "@/lib/changes";
import { hasSharing } from "@/lib/access";
import { fetchChanges, undoChanges, useCanEdit, usePeople } from "@/lib/store";
import { ChevronRight } from "../icons";

const seenKey = (tripId: string) => `tur-seen:${tripId}`;
const readSeen = (tripId: string) => {
  try {
    return localStorage.getItem(seenKey(tripId)) ?? undefined;
  } catch {
    return undefined;
  }
};
const saveSeen = (tripId: string, at: string) => {
  try {
    localStorage.setItem(seenKey(tripId), at);
  } catch {
    // Private mode: the line comes back next time, which does no harm.
  }
};

/** The trip's latest edits, read again whenever the trip changes, and which of them are news to you. */
export function useChanges(trip: Trip | undefined) {
  const { me } = usePeople();
  const [rows, setRows] = useState<{ tripId: string; list: Change[] }>();
  const [since, setSince] = useState<string>();
  const id = trip && hasSharing(trip) ? trip.id : undefined;
  const revision = trip?.revision;
  const spent = trip?.expenses?.length;

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const list = await fetchChanges(id);
      setRows({ tripId: id, list });
      const seen = readSeen(id);
      if (seen) setSince(seen);
      // The first visit starts the clock: nothing before it is news.
      else saveSeen(id, list[0]?.at ?? new Date(0).toISOString());
    } catch {
      // Offline: no news.
    }
  }, [id]);
  useEffect(() => {
    // The log lives on the server only.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load, revision, spent]);

  const lines = useMemo(() => (trip && rows?.tripId === trip.id ? changeLines(rows.list, trip, me) : []), [rows, trip, me]);
  const fresh = useMemo(() => unseen(lines, since, me), [lines, since, me]);
  const markSeen = useCallback(() => {
    const at = rows?.list[0]?.at;
    if (!id || !at) return;
    saveSeen(id, at);
    setSince(at);
  }, [id, rows]);
  return { lines, fresh, markSeen, reload: load };
}

/** One line at the top of the plan: what someone else did since you last looked. */
export function News({ fresh, onOpen }: { fresh: ChangeLine[]; onOpen: () => void }) {
  if (!fresh.length) return null;
  return (
    <button onClick={onOpen} className="press mx-5 mb-2 flex min-h-11 w-[calc(100%-40px)] items-center gap-2 rounded-xl bg-accent-soft px-3.5 py-2 text-left text-[14px] text-ink">
      <span className="line-clamp-2 min-w-0 flex-1">
        <b className="font-semibold">{fresh[0].who}</b> {fresh[0].text}
      </span>
      {fresh.length > 1 && <span className="shrink-0 font-semibold text-accent-ink">+{fresh.length - 1}</span>}
      <ChevronRight size={16} className="shrink-0 text-accent-ink" />
    </button>
  );
}

export function ChangesSheet({ trip, lines, fresh, reload }: { trip: Trip; lines: ChangeLine[]; fresh: ChangeLine[]; reload: () => Promise<void> }) {
  const canEdit = useCanEdit(trip);
  const [isNew] = useState(() => new Set(fresh.map((l) => l.ids[0]))); // as it was on opening: seeing them clears the news
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState<string>();
  const when = (at: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(at));

  async function undo(l: ChangeLine) {
    setBusy(l.ids[0]);
    setError(undefined);
    try {
      await undoChanges(l.ids);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
    await reload();
    setBusy(undefined);
  }

  return (
    <div>
      <h3 className="pr-12 text-[22px] font-bold tracking-[-0.02em]">Changes</h3>
      {error && <p role="alert" className="mt-2 text-[14px] text-danger">{error}</p>}
      {lines.length === 0 ? (
        <p className="mt-3 text-[15px] text-muted">None yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-divider">
          {lines.map((l) => (
            <li key={l.ids[0]} className="flex items-center gap-3 py-2.5">
              <span className="min-w-0 flex-1">
                <span className={`block text-[15px] leading-snug ${l.undone ? "text-muted line-through" : ""}`}>
                  <b className="font-semibold">{l.who}</b> {l.text}
                </span>
                <span className="tnum block text-[13px] text-muted">
                  {isNew.has(l.ids[0]) && <b className="font-semibold text-accent-ink">New · </b>}
                  {when(l.at)}
                  {l.undone && " · Undone"}
                </span>
              </span>
              {canEdit && l.undoable && !l.undone && (
                <button disabled={busy !== undefined} onClick={() => undo(l)} aria-label={`Undo: ${l.who} ${l.text}`} className="press min-h-11 shrink-0 px-2 text-[15px] font-medium text-accent disabled:opacity-40">
                  Undo
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
