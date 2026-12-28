"use client";

import { useState } from "react";
import type { Booking, Day, Trip } from "@/lib/types";
import { dayTab } from "@/lib/format";
import { openItems } from "@/lib/tripView";
import { useCanEdit, useCanJoinIn } from "@/lib/store";
import { ChevronRight, Plus } from "../icons";
import { Fold } from "../Fold";
import { Sheet } from "../Sheet";
import { BookingForm, NoteForm } from "../Forms";
import { BookingList, NoteItem } from "../TripTabs";

const heading = "text-[13px] font-medium tracking-[0.02em] text-muted uppercase";
const add = "hit press inline-flex items-center gap-1 text-[15px] font-medium text-accent";
type Modal = { kind: "booking"; booking?: Booking } | { kind: "note" };

/** The whole trip on one page: what's still open, every day in a line, then bookings and notes. */
export function WholeTrip({ trip, onDay, onOpen }: { trip: Trip; onDay: (d: Day) => void; onOpen: (stopId: string) => void }) {
  const canEdit = useCanEdit(trip);
  const canJoin = useCanJoinIn(trip);
  const [modal, setModal] = useState<Modal>();
  const { toBook, picks } = openItems(trip);
  const booked = trip.bookings.filter((b) => b.status === "booked");
  const notes = trip.notes ?? [];
  const general = notes.filter((n) => !n.stopId && !n.dayId);
  const placed = notes.filter((n) => n.stopId || n.dayId);
  const onBooking = canEdit ? (booking: Booking) => setModal({ kind: "booking", booking }) : undefined;

  return (
    <div className="flex flex-col gap-6 px-5 pt-1">
      {toBook.length + picks.length > 0 && (
        <section>
          <h3 className={`mb-1.5 ${heading}`}>Still open</h3>
          {toBook.length > 0 && <BookingList bookings={toBook} trip={trip} onOpen={onBooking} />}
          {picks.length > 0 && (
            <ul className="mt-2 divide-y divide-divider rounded-2xl bg-bg px-3.5">
              {picks.map(({ day, stop }) => (
                <li key={stop.id}>
                  <button onClick={() => onOpen(stop.id)} className="press flex min-h-12 w-full items-center gap-3 py-2 text-left text-[15px]">
                    <span className="min-w-0 flex-1">
                      {stop.name}
                      <span className="tnum block text-[13px] text-muted">{dayTab(day.date)}</span>
                    </span>
                    <span className="shrink-0 font-semibold text-accent">Pick one</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section>
        <h3 className={heading}>Days</h3>
        <ul className="divide-y divide-divider">
          {trip.days.map((d) => (
            <li key={d.id}>
              <button onClick={() => onDay(d)} className="press flex min-h-12 w-full items-center gap-3 py-2 text-left">
                <span className="tnum w-14 shrink-0 text-[14px] font-semibold">{dayTab(d.date)}</span>
                <span className="min-w-0 flex-1 truncate text-[16px]">{d.title || d.place || "Nothing planned"}</span>
                <span className="tnum shrink-0 text-[14px] text-muted">{d.stops.length || ""}</span>
                <ChevronRight size={16} className="text-faint" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {(canEdit || booked.length > 0) && (
        <section>
          <div className="flex min-h-11 items-center justify-between">
            <h3 className={heading}>Bookings</h3>
            {canEdit && (
              <button onClick={() => setModal({ kind: "booking" })} aria-label="Add booking" className={add}>
                <Plus size={16} />
                Add
              </button>
            )}
          </div>
          {booked.length > 0 ? <BookingList bookings={booked} trip={trip} onOpen={onBooking} /> : <p className="text-[15px] text-muted">Nothing booked yet.</p>}
        </section>
      )}

      {(canJoin || notes.length > 0) && (
        <section>
          <div className="flex min-h-11 items-center justify-between">
            <h3 className={heading}>Notes</h3>
            {canJoin && (
              <button onClick={() => setModal({ kind: "note" })} aria-label="Add note" className={add}>
                <Plus size={16} />
                Add
              </button>
            )}
          </div>
          {general.length > 0 && (
            <ul className="divide-y divide-divider">
              {general.map((n) => <NoteItem key={n.id} note={n} trip={trip} showWhere={false} />)}
            </ul>
          )}
          {placed.length > 0 && (
            <Fold label={`${placed.length} on days and stops`}>
              <ul className="divide-y divide-divider">
                {placed.map((n) => <NoteItem key={n.id} note={n} trip={trip} />)}
              </ul>
            </Fold>
          )}
        </section>
      )}

      <Sheet open={!!modal} onClose={() => setModal(undefined)} label={modal?.kind === "note" ? "Note" : "Booking"}>
        {modal?.kind === "booking" && <BookingForm key={modal.booking?.id ?? "new"} trip={trip} booking={modal.booking} onDone={() => window.history.back()} />}
        {modal?.kind === "note" && (
          <div className="flex flex-col gap-3 pr-10">
            <h3 className="text-[22px] font-bold tracking-[-0.02em]">Note</h3>
            <NoteForm tripId={trip.id} onDone={() => window.history.back()} />
          </div>
        )}
      </Sheet>
    </div>
  );
}
