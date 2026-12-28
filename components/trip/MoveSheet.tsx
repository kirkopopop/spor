"use client";

import { useState } from "react";
import type { Day, Stop, Trip } from "@/lib/types";
import { clockTime, showTime } from "@/lib/format";
import { shiftDay } from "@/lib/shift";
import { editStop } from "@/lib/store";
import { primaryButton, Segmented } from "../Forms";

const STEPS = [-30, -15, 15, 30, 45, 60];

/**
 * Moves a stop, on its own or with what follows it. Fixed times stay where they are, and the sheet
 * shows the new times, and any clash with the next fixed one, before anything is saved.
 */
export function MoveSheet({ trip, day, stop, late, onDone }: { trip: Trip; day: Day; stop: Stop; late?: boolean; onDone: () => void }) {
  const [delta, setDelta] = useState(15);
  const [rest, setRest] = useState(true);
  const follows = shiftDay(day.stops, stop.id, delta, true).moves.length > 1;
  const plan = shiftDay(day.stops, stop.id, delta, rest && follows);
  const steps = late ? STEPS.filter((s) => s > 0) : STEPS;

  return (
    <div className="flex flex-col gap-4">
      <div className="pr-12">
        <h3 className="text-[22px] leading-tight font-bold tracking-[-0.02em]">{late ? "Running late" : `Move ${stop.name}`}</h3>
        {!late && <p className="tnum mt-0.5 text-[14px] text-muted">Now at {showTime(stop)}</p>}
      </div>
      <div role="radiogroup" aria-label="Minutes" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={m === delta}
            aria-label={`${Math.abs(m)} minutes ${m < 0 ? "earlier" : "later"}`}
            onClick={() => setDelta(m)}
            className={`press tnum h-12 rounded-xl text-[15px] font-semibold ${m === delta ? "bg-ink text-on-ink" : "bg-soft"}`}
          >
            {m < 0 ? `−${-m}` : `+${m}`}
          </button>
        ))}
      </div>
      {follows && !late && (
        <Segmented label="What moves" value={rest ? "rest" : "one"} onChange={(v) => setRest(v === "rest")} options={[{ value: "rest", label: "And what follows" }, { value: "one", label: "Only this" }]} />
      )}
      <ul className="tnum divide-y divide-divider rounded-2xl bg-bg px-3.5">
        {plan.moves.map(({ stop: s, to }) => (
          <li key={s.id} className="flex items-baseline gap-3 py-2.5 text-[15px]">
            <span className="w-12 shrink-0 text-muted line-through">{clockTime(s.time)}</span>
            <span className="w-12 shrink-0 font-semibold">{clockTime(to)}</span>
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
          </li>
        ))}
        {plan.until && (
          <li className="flex items-baseline gap-3 py-2.5 text-[15px]">
            <span className="w-12 shrink-0 font-semibold text-fixed">{clockTime(plan.until.time)}</span>
            <span className="w-12 shrink-0 text-[13px] text-fixed">Fixed</span>
            <span className="min-w-0 flex-1 truncate">{plan.until.name}</span>
          </li>
        )}
      </ul>
      {plan.impossible ? (
        <p role="alert" className="text-[14px] text-danger">{delta < 0 ? "That's before the stop ahead of it." : "That runs past the end of the day."}</p>
      ) : (
        plan.short > 0 && (
          <p role="alert" className="text-[14px] text-fixed">
            {plan.short} min too late to reach {plan.until!.name} on time. Skip something, or cut a stop short.
          </p>
        )
      )}
      <button
        disabled={plan.impossible}
        onClick={() => {
          plan.moves.forEach((m) => editStop(trip.id, m.stop.id, { time: m.to }));
          onDone();
        }}
        className={primaryButton}
      >
        {plan.moves.length > 1 ? `Move ${plan.moves.length} stops` : "Move"}
      </button>
    </div>
  );
}
