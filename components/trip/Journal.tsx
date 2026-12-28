"use client";
/* eslint-disable @next/next/no-img-element -- private pictures behind short-lived links: nothing for the image optimizer */

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Trip } from "@/lib/types";
import { AWARDS, averageOf, isRecorded, pickPhotos, PLACE_KINDS, type AwardKey, type JournalPlace, type Photo } from "@/lib/journal";
import { addPhoto, deletePhoto, giveAward, rate, starPhoto, unrate, type Journal } from "@/lib/journalStore";
import { editStop, useCanEdit, usePeople } from "@/lib/store";
import { hasSharing } from "@/lib/access";
import { clockTime, dayMonth, dayTab, showTime } from "@/lib/format";
import { Segmented, primaryButton } from "../Forms";
import { Sheet } from "../Sheet";
import { Check, Chevron, Close, Plus, StarIcon, TrashIcon } from "../icons";

const heading = "text-[13px] font-medium tracking-[0.02em] text-muted uppercase";
const words = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Try again.");
const closeSheet = (fallback: () => void) => (window.history.state?.turSheet ? window.history.back() : fallback());

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  const shown = Math.round(value * 2) / 2;
  return (
    <span role="img" aria-label={`${Number(value.toFixed(1))} out of 5 stars`} className="inline-flex gap-px text-ink">
      {[0, 1, 2, 3, 4].map((i) => (
        <StarIcon key={i} size={size} fill={Math.min(1, Math.max(0, shown - i))} />
      ))}
    </span>
  );
}

/** The trip's own photos as its cover: one big, up to three beside it. */
export function PhotoCover({ photos, onOpen }: { photos: Photo[]; onOpen: (p: Photo) => void }) {
  const [main, ...rest] = pickPhotos(photos, 4);
  return (
    <div className={`mb-5 grid h-[220px] gap-1 overflow-hidden rounded-2xl ${rest.length ? "grid-cols-[2fr_1fr]" : ""}`}>
      <PhotoButton photo={main} big onOpen={onOpen} />
      {rest.length > 0 && (
        <div className="grid min-h-0 gap-1" style={{ gridTemplateRows: `repeat(${rest.length}, minmax(0, 1fr))` }}>
          {rest.map((p) => (
            <PhotoButton key={p.id} photo={p} onOpen={onOpen} />
          ))}
        </div>
      )}
    </div>
  );
}

function PhotoButton({ photo, onOpen, big, className = "" }: { photo: Photo; onOpen: (p: Photo) => void; big?: boolean; className?: string }) {
  return (
    <button onClick={() => onOpen(photo)} aria-label={`Photo from ${dayMonth(photo.day)}`} className={`press block min-h-0 min-w-0 overflow-hidden bg-soft ${className}`}>
      {photo.small && <img src={big ? (photo.full ?? photo.small) : photo.small} alt="" loading="lazy" className="size-full object-cover" />}
    </button>
  );
}

export function PhotoStrip({ photos, onOpen, size = 84 }: { photos: Photo[]; onOpen: (p: Photo) => void; size?: number }) {
  if (!photos.length) return null;
  return (
    <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none]">
      {photos.map((p) => (
        <span key={p.id} className="shrink-0" style={{ width: size, height: size }}>
          <PhotoButton photo={p} onOpen={onOpen} className="size-full rounded-xl" />
        </span>
      ))}
    </div>
  );
}

/** Adds photos from this phone; each finds its own day and place by when it was taken. */
export function AddPhotos({ trip }: { trip: Trip }) {
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  async function add(files: File[]) {
    setError(undefined);
    let failed = 0;
    let last = "";
    for (const [i, f] of files.entries()) {
      setBusy(`Adding ${i + 1} of ${files.length}`);
      try {
        await addPhoto(trip, f, trip.startDate);
      } catch (e) {
        failed++;
        last = words(e);
      }
    }
    setBusy(undefined);
    if (failed) setError(files.length === 1 ? last : `${failed} of ${files.length} didn't go in. ${last}`);
  }
  return (
    <div>
      <label className={`press inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-soft px-4 text-[15px] font-medium has-focus-visible:outline-2 has-focus-visible:outline-accent ${busy ? "opacity-60" : ""}`}>
        <Plus size={16} />
        <span aria-live="polite">{busy ?? "Photos"}</span>
        <input
          type="file"
          accept="image/*"
          multiple
          disabled={!!busy}
          className="sr-only"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) void add(files);
          }}
        />
      </label>
      {error && <p role="alert" className="mt-2 text-[14px] text-danger">{error}</p>}
    </div>
  );
}

/** Every place by kind, best first, with stars, comments and its photos. Tap one to rate it. */
export function Places({ trip, places, journal, onOpen }: { trip: Trip; places: JournalPlace[]; journal: Journal; onOpen: (p: Photo) => void }) {
  const { me, members } = usePeople();
  const [open, setOpen] = useState<string>();
  const went = places.filter((p) => p.went);
  const mine = (p: JournalPlace) => journal.ratings.find((r) => r.userId === (me ?? "") && p.stops.some((s) => s.id === r.stopId));
  const unrated = went.filter((p) => !mine(p));
  const place = places.find((p) => p.stop.id === open);
  const nameOf = (id: string) => (id === (me ?? "") ? "You" : (members.find((m) => m.userId === id)?.name.split(" ")[0] ?? "Someone"));

  return (
    <section className="mt-7">
      <div className="mb-1 flex min-h-11 items-center justify-between gap-3">
        <h4 className={heading}>Places</h4>
        {unrated.length > 0 && (
          <button onClick={() => setOpen(unrated[0].stop.id)} className="hit press text-[15px] font-medium text-accent">
            {unrated.length === went.length ? "Rate them" : `Rate ${unrated.length} more`}
          </button>
        )}
      </div>
      {PLACE_KINDS.map((k) => {
        const list = went
          .filter((p) => p.kind === k.key)
          .map((p) => ({ p, avg: averageOf(p, journal.ratings) }))
          .sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
        if (!list.length) return null;
        return (
          <div key={k.key} className="mb-5">
            <h5 className="mb-1 text-[17px] font-semibold">{k.label}</h5>
            <ul className="divide-y divide-divider">
              {list.map(({ p, avg }) => (
                <li key={p.stop.id} className="py-3">
                  <button onClick={() => setOpen(p.stop.id)} className="press flex w-full items-center gap-3 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] leading-snug">{p.name}</span>
                      <span className="tnum block text-[13px] text-muted">
                        {dayTab(p.day.date)}
                        {p.kind !== "stay" && ` · ${showTime(p.stop)}`}
                      </span>
                    </span>
                    {avg ? <Stars value={avg} size={15} /> : <span className="text-[14px] text-accent">Rate</span>}
                    <Chevron size={16} className="-rotate-90 text-faint" />
                  </button>
                  {journal.ratings
                    .filter((r) => r.comment && p.stops.some((s) => s.id === r.stopId))
                    .map((r) => (
                      <p key={r.userId} className="mt-1 text-[15px] leading-snug text-ink-2">
                        <b className="font-semibold text-ink">{nameOf(r.userId)}</b> {r.comment}
                      </p>
                    ))}
                  <div className="mt-2 empty:hidden">
                    <PhotoStrip photos={journal.photos.filter((x) => p.stops.some((s) => s.id === x.stopId))} onOpen={onOpen} size={72} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      <Sheet open={!!place} onClose={() => setOpen(undefined)} label={place ? `Rate ${place.name}` : "Rate"}>
        {place && (
          <RateForm
            key={place.stop.id}
            trip={trip}
            place={place}
            journal={journal}
            left={unrated.filter((p) => p !== place).length}
            onNext={() => {
              const next = unrated.find((p) => p !== place);
              if (next) setOpen(next.stop.id);
              else closeSheet(() => setOpen(undefined));
            }}
            onDone={() => closeSheet(() => setOpen(undefined))}
          />
        )}
      </Sheet>
    </section>
  );
}

/** Went, or didn't. A place that was skipped says so itself; before that existed, ticks on the rest of its day told it. */
export function setWent(trip: Trip, place: JournalPlace, went: boolean) {
  const now = new Date().toISOString();
  const ids = new Set(place.stops.map((s) => s.id));
  if (hasSharing(trip)) {
    for (const s of place.stops) {
      // On a day nobody ticked, "not skipped" is enough; a tick would turn the rest of it into misses.
      const ticked = trip.days.some((d) => d.stops.includes(s) && isRecorded(d));
      editStop(trip.id, s.id, went ? { skippedAt: null, ...(ticked ? { doneAt: s.doneAt ?? now } : {}) } : { doneAt: null, skippedAt: now });
    }
    return;
  }
  if (!went)
    for (const d of trip.days) {
      if (!d.stops.some((s) => ids.has(s.id)) || isRecorded(d)) continue;
      for (const s of d.stops) if (!ids.has(s.id)) editStop(trip.id, s.id, { doneAt: now });
    }
  for (const s of place.stops) if (!!s.doneAt !== went) editStop(trip.id, s.id, { doneAt: went ? now : null });
}

function RateForm({ trip, place, journal, left, onNext, onDone }: { trip: Trip; place: JournalPlace; journal: Journal; left: number; onNext: () => void; onDone: () => void }) {
  const { me = "" } = usePeople();
  const canEdit = useCanEdit(trip);
  const had = journal.ratings.find((r) => r.userId === me && place.stops.some((s) => s.id === r.stopId));
  const [stars, setStars] = useState(had?.stars ?? 0);
  const [comment, setComment] = useState(had?.comment ?? "");
  const [went, setGo] = useState(place.went);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const next = !had && left > 0;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      if (went && stars) await rate(trip.id, { stopId: had?.stopId ?? place.stop.id, userId: me, stars, comment: comment.trim() || undefined });
      if (canEdit && went !== place.went) setWent(trip, place, went);
      if (next) onNext();
      else onDone();
    } catch (x) {
      setError(words(x));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4">
      <div className="pr-12">
        <h3 className="text-[22px] leading-tight font-bold tracking-[-0.02em]">{place.name}</h3>
        <p className="tnum mt-0.5 text-[14px] text-muted">
          {dayMonth(place.day.date)}
          {place.kind !== "stay" && ` · ${showTime(place.stop)}`}
        </p>
      </div>
      {canEdit && (
        <Segmented label="Did you go?" value={went ? "went" : "not"} onChange={(v) => setGo(v === "went")} options={[{ value: "went", label: "Went" }, { value: "not", label: "Didn't go" }]} />
      )}
      {went && (
        <>
          <div role="radiogroup" aria-label="Stars" className="flex justify-between">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} ${n === 1 ? "star" : "stars"}`} onClick={() => setStars(n)} className="press flex size-14 items-center justify-center text-ink">
                <StarIcon size={36} fill={n <= stars ? 1 : 0} />
              </button>
            ))}
          </div>
          <label>
            <span className="sr-only">Comment</span>
            <textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Comment" rows={2} maxLength={1000} className="w-full rounded-xl border border-line bg-card px-4 py-3 text-[16px] outline-none focus:border-accent" />
          </label>
        </>
      )}
      {error && <p role="alert" className="text-[14px] text-danger">{error}</p>}
      <button type="submit" disabled={busy || (went && !stars && went === place.went)} className={primaryButton}>
        {next ? `Save, ${left} more` : "Save"}
      </button>
      {had ? (
        <button type="button" onClick={() => unrate(trip.id, place.stops.map((s) => s.id), me).then(onDone, (x) => setError(words(x)))} className="h-11 text-[15px] text-danger">
          Clear my stars
        </button>
      ) : (
        next && (
          <button type="button" onClick={onDone} className="h-11 text-[15px] text-muted">
            Stop here
          </button>
        )
      )}
    </form>
  );
}

/** Five picks each. When two or more people pick the same place, it shows once, as everyone's. */
export function Awards({ trip, places, journal }: { trip: Trip; places: JournalPlace[]; journal: Journal }) {
  const { me = "", members } = usePeople();
  const [open, setOpen] = useState<AwardKey>();
  const [error, setError] = useState<string>();
  const went = places.filter((p) => p.went);
  const at = (stopId: string) => places.find((p) => p.stops.some((s) => s.id === stopId));
  const award = AWARDS.find((a) => a.key === open);
  const nameOf = (id: string) => (id === me ? "You" : (members.find((m) => m.userId === id)?.name.split(" ")[0] ?? "Someone"));
  if (!went.length) return null;
  return (
    <section className="mt-7">
      <h4 className={`mb-1 ${heading}`}>Awards</h4>
      <ul className="divide-y divide-divider">
        {AWARDS.map((a) => {
          const picks = journal.awards.filter((x) => x.award === a.key).flatMap((x) => (at(x.stopId) ? [{ who: x.userId, place: at(x.stopId)! }] : []));
          const agreed = picks.length > 1 && picks.every((p) => p.place === picks[0].place);
          return (
            <li key={a.key}>
              <button onClick={() => (setError(undefined), setOpen(a.key))} className="press flex min-h-14 w-full items-center gap-3 py-2.5 text-left">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] text-muted">{a.label}</span>
                  {picks.length === 0 ? (
                    <span className="block text-[16px] text-accent">Pick</span>
                  ) : agreed ? (
                    <span className="block text-[16px] font-semibold">{picks[0].place.name}</span>
                  ) : (
                    picks.map((p) => (
                      <span key={p.who} className="block text-[16px] font-semibold">
                        {p.place.name}
                        {journal.awards.some((x) => x.userId !== me) && <span className="font-normal text-muted"> · {nameOf(p.who)}</span>}
                      </span>
                    ))
                  )}
                </span>
                <Chevron size={16} className="-rotate-90 text-faint" />
              </button>
            </li>
          );
        })}
      </ul>
      <Sheet open={!!award} onClose={() => setOpen(undefined)} label={award?.label ?? "Award"}>
        {award && (
          <>
            <h3 className="pr-12 text-[22px] font-bold tracking-[-0.02em]">{award.label}</h3>
            {error && <p role="alert" className="mt-2 text-[14px] text-danger">{error}</p>}
            <ul className="mt-2 divide-y divide-divider">
              {(went.some((p) => p.kind === award.kind) ? went.filter((p) => p.kind === award.kind) : went).map((p) => {
                const on = journal.awards.some((x) => x.award === award.key && x.userId === me && p.stops.some((s) => s.id === x.stopId));
                return (
                  <li key={p.stop.id}>
                    <button
                      aria-pressed={on}
                      onClick={() => giveAward(trip.id, { award: award.key, userId: me, stopId: p.stop.id }).then(() => closeSheet(() => setOpen(undefined)), (x) => setError(words(x)))}
                      className="press flex min-h-12 w-full items-center gap-3 py-2 text-left text-[16px]"
                    >
                      <span className={`flex-1 ${on ? "font-semibold" : ""}`}>{p.name}</span>
                      {on && <Check size={18} className="text-accent" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Sheet>
    </section>
  );
}

/** One photo at a time, full screen: swipe through, star it for the cover, or delete it. Back closes. */
export function PhotoViewer({ trip, photos, startId, places, onClose }: { trip: Trip; photos: Photo[]; startId: string; places: JournalPlace[]; onClose: () => void }) {
  const canEdit = useCanEdit(trip);
  const { me } = usePeople();
  const row = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(() => Math.max(0, photos.findIndex((p) => p.id === startId)));
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string>();
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    window.history.pushState({ ...window.history.state, turSheet: true }, "");
    const pop = () => close.current();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") window.history.back();
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") row.current?.scrollBy({ left: (e.key === "ArrowRight" ? 1 : -1) * row.current.clientWidth, behavior: "smooth" });
    };
    window.addEventListener("popstate", pop);
    document.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("popstate", pop);
      document.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    // Open on the photo that was tapped.
    const el = row.current;
    if (el) el.scrollLeft = Math.max(0, photos.findIndex((p) => p.id === startId)) * el.clientWidth;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const photo = photos[Math.min(i, photos.length - 1)];
  if (!photo) return null;
  const place = places.find((p) => p.went && p.stops.some((s) => s.id === photo.stopId)); // never a place you skipped
  const time = photo.takenAt && new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: trip.timezone }).format(new Date(photo.takenAt));
  const icon = "press flex size-11 items-center justify-center rounded-full bg-white/15 text-white";

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Photo" className="fixed inset-0 z-[60] flex flex-col bg-black text-white [animation:fade-in_150ms_ease-out]">
      <div className="flex items-center justify-between px-4 pt-[max(12px,env(safe-area-inset-top))] pb-2">
        <span className="tnum text-[14px] text-white/75">{Math.min(i, photos.length - 1) + 1} of {photos.length}</span>
        <button autoFocus onClick={() => window.history.back()} aria-label="Close" className={icon}>
          <Close size={16} />
        </button>
      </div>
      <div
        ref={row}
        onScroll={(e) => {
          const n = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth);
          if (n !== i) {
            setI(n);
            setConfirm(false);
            setError(undefined);
          }
        }}
        className="flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overscroll-contain [scrollbar-width:none]"
      >
        {photos.map((p, n) => (
          <div key={p.id} className="flex h-full w-full shrink-0 snap-center items-center justify-center">
            {Math.abs(n - i) < 3 && <img src={p.full ?? p.small} alt="" className="max-h-full max-w-full object-contain" />}
          </div>
        ))}
      </div>
      <div className="flex min-h-20 items-center gap-2 px-4 pt-2 pb-[max(16px,env(safe-area-inset-bottom))]">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] font-semibold">{place?.name ?? dayMonth(photo.day)}</p>
          <p role="status" className="tnum text-[14px] text-white/75">{error ?? [place && dayMonth(photo.day), time && clockTime(time)].filter(Boolean).join(" · ")}</p>
        </div>
        {(canEdit || (!!me && photo.by === me)) &&
          (confirm ? (
            <button
              onClick={() => {
                const last = photos.length === 1;
                deletePhoto(trip.id, photo.id).then(() => (last ? window.history.back() : setConfirm(false)), (x) => (setConfirm(false), setError(words(x))));
              }}
              className="press min-h-11 rounded-full bg-danger px-4 text-[15px] font-semibold text-on-fill"
            >
              Delete photo?
            </button>
          ) : (
            <>
              {canEdit && (
                <button onClick={() => starPhoto(trip.id, photo.id, !photo.star).catch((x) => setError(words(x)))} aria-pressed={photo.star} aria-label="On the cover" className={`${icon} ${photo.star ? "bg-white text-black" : ""}`}>
                  <StarIcon size={19} fill={1} />
                </button>
              )}
              <button onClick={() => setConfirm(true)} aria-label="Delete photo" className={icon}>
                <TrashIcon size={19} />
              </button>
            </>
          ))}
      </div>
    </div>,
    document.body,
  );
}
