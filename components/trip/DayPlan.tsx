"use client";

import { useState } from "react";
import type { Booking, Day, Stop, Trip } from "@/lib/types";
import { clockTime, dayTab, leaveBy, MODE_LABEL, showTime, travelMinutes } from "@/lib/format";
import { Check, Chevron, Mode, NoteIcon, Plus, RainIcon } from "../icons";
import { NoteItem } from "../TripTabs";
import { usePrefs } from "@/lib/store";
import { openItems } from "@/lib/tripView";
import { WholeTrip } from "./WholeTrip";

/** The Plan tab: the whole trip or one day, picked in the pills; a day is numbered stops matching the map's pins. */
export function DayPlan({
  trip,
  day,
  whole,
  numbers,
  selectedId,
  onDay,
  onWhole,
  onOpen,
  onAdd,
  onNote,
  onRain,
}: {
  trip: Trip;
  day?: Day;
  whole?: boolean; // the Trip pill: every day at once
  numbers: Map<string, number>;
  selectedId?: string;
  onDay: (d: Day) => void;
  onWhole: () => void;
  onOpen: (stopId: string) => void;
  onAdd?: () => void; // absent when you can only view the trip
  onNote?: () => void;
  onRain: () => void;
}) {
  const bookings = new Map(trip.bookings.map((b) => [b.id, b]));
  const { toBook, picks } = openItems(trip);
  const open = toBook.length + picks.length;
  const dayNotes = (trip.notes ?? []).filter((n) => n.dayId === day?.id);

  // A container, not the viewport, decides the row shape: the same list is a phone sheet or a laptop panel.
  return (
    <div className="@container pb-6">
      {trip.days.length > 0 && (
        <div className="sticky top-0 z-10 bg-card/95 px-5 pt-1 pb-3 backdrop-blur" role="tablist" aria-label="Days">
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
            <DayPill on={!!whole} onClick={onWhole}>
              Trip
              {open > 0 && <span aria-label={`${open} still open`} className={`ml-1.5 ${whole ? "" : "text-fixed"}`}>{open}</span>}
            </DayPill>
            {trip.days.map((d) => (
              <DayPill key={d.id} on={!whole && d.id === day?.id} onClick={() => onDay(d)}>
                {dayTab(d.date)}
              </DayPill>
            ))}
          </div>
        </div>
      )}

      {whole ? (
        <WholeTrip trip={trip} onDay={onDay} onOpen={onOpen} />
      ) : day ? (
        <div className="px-5">
          <div className="flex items-start justify-between gap-3">
            <h3 className="py-1 text-[19px] leading-snug font-bold tracking-[-0.02em] text-balance">{day.title || dayTab(day.date)}</h3>
            {day.rain.length > 0 && (
              <button onClick={onRain} aria-label="If it rains" className="hit press flex size-9 shrink-0 items-center justify-center rounded-full bg-soft text-ink-2">
                <RainIcon size={18} />
              </button>
            )}
          </div>

          {day.stops.length === 0 ? (
            <p className="mt-6 text-[15px] text-muted">None yet.</p>
          ) : (
            <ol className="mt-1">
              {day.stops.map((s, i) => (
                <li key={s.id}>
                  <StopRow stop={s} n={numbers.get(s.id) ?? i + 1} booking={s.bookingId ? bookings.get(s.bookingId) : undefined} selected={s.id === selectedId} onOpen={onOpen} />
                </li>
              ))}
            </ol>
          )}

          {(onAdd || onNote) && (
            <div className="mt-2 flex gap-6 text-[15px] font-medium text-accent">
              {onAdd && (
                <button onClick={onAdd} className="press inline-flex min-h-11 items-center gap-1.5">
                  <Plus size={17} />
                  Add stop
                </button>
              )}
              {onNote && (
                <button onClick={onNote} className="press inline-flex min-h-11 items-center gap-1.5">
                  <NoteIcon size={16} />
                  Add note
                </button>
              )}
            </div>
          )}

          {dayNotes.length > 0 && (
            <section className="mt-4">
              <h4 className="mb-1 text-[13px] font-medium tracking-[0.02em] text-muted uppercase">Notes</h4>
              <ul className="divide-y divide-divider">
                {dayNotes.map((n) => <NoteItem key={n.id} note={n} trip={trip} showWhere={false} />)}
              </ul>
            </section>
          )}
          <SpareIdeas trip={trip} day={day} />
        </div>
      ) : (
        <p className="px-5 pt-2 text-[15px] text-muted">No days yet.</p>
      )}
    </div>
  );
}

function DayPill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button role="tab" aria-selected={on} onClick={onClick} className={`hit press h-9 shrink-0 rounded-full px-3.5 text-[14px] font-semibold ${on ? "bg-ink text-on-ink" : "bg-soft text-ink"}`}>
      {children}
    </button>
  );
}

function StopRow({
  stop,
  n,
  booking,
  selected,
  onOpen,
}: {
  stop: Stop;
  n: number;
  booking?: Booking;
  selected?: boolean;
  onOpen: (id: string) => void;
}) {
  const fixed = stop.kind === "fixed";
  const optional = stop.kind === "optional";
  const picked = stop.options?.find((o) => o.id === stop.pickedOptionId);
  const leave = stop.go && fixed ? leaveBy(stop) : undefined;
  const skipped = !!stop.skippedAt;
  const wideClock = usePrefs().timeFormat === "12h";
  // One quiet line under the name, only when there's something to say: how to get here, what's open.
  const under = [
    stop.go && (
      <span key="go" className="inline-flex items-center gap-1">
        <Mode mode={stop.go.mode} size={14} aria-label={MODE_LABEL[stop.go.mode] ?? stop.go.mode} />
        {stop.go.est ? "~" : ""}
        {travelMinutes(stop.go.min)}
        {leave && <span className="font-medium text-fixed">· leave {clockTime(leave)}</span>}
      </span>
    ),
    booking?.status === "to_book" && <span key="book" className="font-semibold text-fixed">To book</span>,
    stop.pickOne && (picked ? <span key="pick" className="text-ink-2">{picked.name}</span> : <span key="pick" className="font-semibold text-accent">Pick one</span>),
  ].filter(Boolean);
  return (
    <button
      onClick={() => onOpen(stop.id)}
      aria-current={selected || undefined}
      className={`press -mx-2 flex min-h-12 w-[calc(100%+16px)] items-start gap-2.5 rounded-xl px-2 py-1.5 text-left transition-colors ${selected ? "bg-accent-soft" : "@min-[560px]:hover:bg-bg"} ${skipped ? "opacity-55" : ""}`}
    >
      <span className={`tnum ${wideClock ? "w-[70px]" : "w-[50px]"} shrink-0 pt-[3px] text-[14px] whitespace-nowrap ${fixed ? "font-semibold text-fixed" : "text-ink-2"}`}>{showTime(stop)}</span>
      <span
        className={`tnum flex size-[26px] shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
          stop.doneAt ? "bg-ok text-on-fill" : fixed ? "bg-fixed-soft text-fixed" : "bg-accent-soft text-accent-ink"
        } ${optional && !stop.doneAt ? "bg-card text-muted outline-[1.5px] outline-faint outline-dashed" : ""}`}
      >
        {stop.doneAt ? <Check size={13} /> : n}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block pt-0.5 text-[16px] leading-snug ${optional ? "text-muted" : "text-ink"} ${skipped ? "line-through" : ""}`}>
          {stop.name}
          {booking?.status === "booked" && <Check size={15} className="ml-1.5 inline-block align-[-2px] text-ok" aria-label="Booked" />}
        </span>
        {skipped ? (
          <span className="block text-[13px] text-muted">Skipped</span>
        ) : (
          under.length > 0 && <span className="tnum mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[13px] text-muted">{under}</span>
        )}
      </span>
    </button>
  );
}

function SpareIdeas({ trip, day }: { trip: Trip; day: Day }) {
  const [open, setOpen] = useState(false);
  const ideas = trip.spare.filter((s) => s.city === day.city);
  if (ideas.length === 0) return null;
  return (
    <section className="mt-5 border-t border-divider pt-2">
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex w-full items-center justify-between py-2.5 text-[15px] font-medium">
        <span>Spare time · {ideas.length} ideas</span>
        <Chevron size={17} className={`text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <ul className="divide-y divide-divider">
          {ideas.map((s) => (
            <li key={s.id} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-[16px]">{s.name}</span>
                <span className="tnum shrink-0 text-[13px] text-muted">
                  {s.indoor ? "Indoors" : "Outdoors"} · {travelMinutes(s.minutes)}
                </span>
              </div>
              {s.note && <p className="mt-0.5 text-[14px] text-muted">{s.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
