"use client";

import { useState } from "react";
import type { Day, Trip } from "@/lib/types";
import { dayTab, money } from "@/lib/format";
import { recap, recorded } from "@/lib/recap";
import type { Leg } from "@/lib/walkLegs";
import type { Photo } from "@/lib/journal";
import { useJournal } from "@/lib/journalStore";
import { useCanEdit, useCanJoinIn } from "@/lib/store";
import { Chevron } from "../icons";
import { DestinationPhoto, LandmarkIcon } from "../Destination";
import { destinationOf } from "@/lib/destination";
import { NoteItem } from "../TripTabs";
import { AddPhotos, setWent, Awards, PhotoCover, PhotoStrip, PhotoViewer, Places } from "./Journal";

/**
 * Memory: the trip after it ends. The cover (your own photos, once there are any), one big number
 * (places reached), the facts in a line, then the days with their photos, every place with its
 * stars and comments, the awards, the places you didn't reach, and the notes.
 */
export function Recap({ trip, legs, onDay, showMoney }: { trip: Trip; showMoney?: boolean; legs: Map<string, Leg>; onDay: (d: Day) => void }) {
  const r = recap(trip, legs);
  const journal = useJournal(trip.id);
  const canEdit = useCanEdit(trip);
  const canJoin = useCanJoinIn(trip);
  const [viewing, setViewing] = useState<string>();
  const photos = journal.photos;
  const facts = [
    `${trip.days.length} day${trip.days.length === 1 ? "" : "s"}`,
    r.cities > 1 && `${r.cities} cities`,
    photos.length > 0 && `${photos.length} photo${photos.length === 1 ? "" : "s"}`,
    r.walkedKm > 0 && `${r.walkedKm.toLocaleString("en-GB")} km on foot`,
    showMoney && r.spent > 0 && `${money(r.spent, trip.currency)} spent${r.plannedSpend > 0 ? ` of ${money(r.plannedSpend, trip.currency)}` : ""}`,
  ].filter(Boolean);
  const open = (p: Photo) => setViewing(p.id);

  const dest = destinationOf(trip);

  return (
    <div className="px-5 pb-8">
      {photos.length > 0 ? (
        <PhotoCover photos={photos} onOpen={open} />
      ) : (
        dest.photo && (
          <figure className="relative mb-5 h-[148px] overflow-hidden rounded-2xl bg-map">
            <DestinationPhoto photo={dest.photo} sizes="(min-width: 900px) 640px, 100vw" />
            <div className="absolute inset-0 bg-[linear-gradient(to_top,rgb(0_0_0/0.5),transparent_60%)]" />
            <figcaption className="absolute bottom-3 left-3.5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.4)]">
              <LandmarkIcon landmark={dest.key} size={15} />
              {dest.label}
            </figcaption>
          </figure>
        )
      )}
      <section className="flex items-end gap-4 pt-1">
        <div className="tnum text-[52px] leading-none font-semibold tracking-[-0.03em]">{r.visited}</div>
        <div className="pb-1 text-[15px] leading-snug">
          <div className="font-semibold">{r.visited === 1 ? "place" : "places"}</div>
          <div className="text-muted">
            {r.recordedDays === 0
              ? "planned; nothing was ticked on the way"
              : r.fromPlan > 0
                ? `of ${r.planned} planned · ${r.fromPlan} day${r.fromPlan === 1 ? "" : "s"} from the plan`
                : `of ${r.planned} planned`}
          </div>
        </div>
      </section>
      <p className="tnum mt-3 mb-5 text-[15px] text-ink-2">{facts.join(" · ")}</p>

      {journal.ready && canJoin && <AddPhotos trip={trip} />}

      <Section title="Day by day">
        <ul className="divide-y divide-divider">
          {trip.days.map((d) => {
            const places = r.places.filter((p) => p.day.id === d.id);
            const done = places.filter((p) => p.went).length;
            const ticked = recorded(d);
            const mine = photos.filter((p) => p.day === d.date);
            return (
              <li key={d.id} className={mine.length ? "pb-3" : ""}>
                <button onClick={() => onDay(d)} className="press flex w-full items-center gap-3 py-3 text-left">
                  <span className="tnum w-14 shrink-0 text-[14px] font-semibold">{dayTab(d.date)}</span>
                  <span className="min-w-0 flex-1 truncate text-[16px]">{d.title || d.place}</span>
                  <span className={`tnum shrink-0 text-[14px] ${ticked && done === places.length ? "text-ok" : "text-muted"}`}>
                    {ticked ? `${done}/${places.length}` : `${places.length} planned`}
                  </span>
                  <Chevron size={16} className="-rotate-90 text-faint" />
                </button>
                <PhotoStrip photos={mine} onOpen={open} />
              </li>
            );
          })}
        </ul>
      </Section>

      {journal.ready && (
        <>
          <Places trip={trip} places={r.places} journal={journal} onOpen={open} />
          <Awards trip={trip} places={r.places} journal={journal} />
        </>
      )}

      {r.missed.length > 0 && (
        <Section title="Didn't make it">
          <ul className="divide-y divide-divider">
            {r.missed.flatMap(({ day, places }) =>
              places.map((p) => (
                <li key={p.stop.id} className="flex min-h-12 items-center gap-3 text-[15px]">
                  <span className="tnum w-14 shrink-0 text-muted">{dayTab(day.date)}</span>
                  <span className="min-w-0 flex-1 text-ink-2">{p.name}</span>
                  {canEdit && (
                    <button onClick={() => setWent(trip, p, true)} aria-label={`We went to ${p.name}`} className="press min-h-11 shrink-0 px-1 font-medium text-accent">
                      We went
                    </button>
                  )}
                </li>
              )),
            )}
          </ul>
        </Section>
      )}

      {r.journal.length > 0 && (
        <Section title="Notes">
          <ul className="divide-y divide-divider">
            {r.journal.map((n) => (
              <NoteItem key={n.id} note={n} trip={trip} />
            ))}
          </ul>
        </Section>
      )}

      {viewing && (
        <PhotoViewer trip={trip} photos={photos} startId={viewing} places={r.places} onClose={() => setViewing(undefined)} />
      )}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-7">
      <h4 className="mb-1 text-[13px] font-medium tracking-[0.02em] text-muted uppercase">{title}</h4>
      {children}
    </section>
  );
}
