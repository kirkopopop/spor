"use client";

import { useEffect, useMemo, useState } from "react";
import type { Booking, Day, Expense, Split, Stop, Trip } from "@/lib/types";
import { addNote, deleteBooking, deleteExpense, saveExpense, deleteStop, saveBooking, saveStop, useCanEdit, useCanJoinIn, usePeople, useTrip } from "@/lib/store";
import { dayMonth, todayIn } from "@/lib/format";
import { CopyRef } from "./CopyRef";
import { canChangeExpense } from "@/lib/access";
import { CATEGORIES, categoryOf, dayOf, partsOf, payerOf, splitGap, tripPeople } from "@/lib/money";
import { CURRENCIES } from "@/lib/fx";
import { useTripChoice } from "@/lib/useRates";
import { tripPlace } from "@/lib/destination";
import { searchPlaces, type PlaceResult } from "@/lib/countries";
import { Check, Close, Pin, Plus } from "./icons";

// Small forms for edits made by hand on the phone. Planning stays with Claude;
// these cover the quick fixes: a stop, an expense, a note.

export const field = "h-12 w-full rounded-xl border border-line bg-card px-4 text-[16px] text-ink outline-none transition-colors focus:border-accent";
export const primaryButton = "press h-12 w-full rounded-xl bg-accent text-[16px] font-semibold text-on-fill disabled:opacity-40";
const TIME = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string; icon?: React.ReactNode }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-0.5 rounded-xl bg-soft p-0.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}
          className={`hit flex items-center justify-center gap-1.5 rounded-[10px] py-2 text-[13px] transition-colors ${o.value === value ? "bg-raised font-semibold text-ink shadow-[var(--shadow-card)]" : "text-ink-2"}`}>
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// The kinds as the plan draws them: the same number disc, and what each means for the day.
const KIND: Record<Stop["kind"], { label: string; hint: string }> = {
  fixed: { label: "Fixed", hint: "Can't move: a train, a booked time." },
  normal: { label: "Normal", hint: "Part of the plan; times can shift." },
  optional: { label: "Optional", hint: "First to drop if the day runs late." },
};

function KindDot({ kind }: { kind: Stop["kind"] }) {
  const cls = kind === "fixed" ? "bg-fixed-soft border-fixed" : kind === "optional" ? "border-dashed border-faint bg-card" : "bg-accent-soft border-accent-ink";
  return <span aria-hidden="true" className={`size-3 shrink-0 rounded-full border-[1.5px] ${cls}`} />;
}

type StopPlace = { name: string; lat: number; lng: number };

/** Where a stop is: a search (Photon, near the trip), the chosen place, or nothing. */
function PlaceField({ place, near, onChange }: { place: StopPlace | null; near?: [number, number]; onChange: (p: StopPlace | null) => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [searching, setSearching] = useState(false);

  // As you type: a short pause first, and each keystroke cancels the last request.
  useEffect(() => {
    if (q.trim().length < 2) return;
    const ctl = new AbortController();
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        setResults(await searchPlaces(q, near, ctl.signal));
      } catch {
        if (!ctl.signal.aborted) setResults([]);
      } finally {
        if (!ctl.signal.aborted) setSearching(false);
      }
    }, 280);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, near]);

  if (place) {
    return (
      <div className="flex h-12 items-center gap-2.5 rounded-xl border border-line bg-card pr-1.5 pl-4">
        <Pin size={18} className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate text-[16px]">{place.name}</span>
        <button type="button" onClick={() => onChange(null)} aria-label="Remove place" className="press flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:text-ink">
          <Close size={14} />
        </button>
      </div>
    );
  }
  const shown = q.trim().length >= 2 ? results : [];
  return (
    <div className="flex flex-col gap-1.5">
      <label className="relative block">
        <span className="sr-only">Place</span>
        <Pin size={18} className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Place" autoComplete="off" className={`${field} pl-11`} />
        {searching && <span className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin rounded-full border-2 border-line border-t-accent" aria-hidden="true" />}
      </label>
      {shown.length > 0 && (
        <ul aria-label="Places" className="divide-y divide-divider overflow-hidden rounded-xl border border-line">
          {shown.map((r) => (
            <li key={`${r.name}-${r.lat}-${r.lng}`}>
              <button type="button" onClick={() => (onChange({ name: r.name, lat: r.lat, lng: r.lng }), setQ(""))} className="press flex w-full flex-col px-4 py-2.5 text-left">
                <span className="truncate text-[15px]">{r.name}</span>
                {r.detail && <span className="truncate text-[13px] text-muted">{r.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Shown in place of a form on a trip someone shared with you to view. */
export function ViewOnly() {
  return <p className="pr-10 text-[15px] text-muted">You can view this trip. Ask its owner for edit access to change it.</p>;
}

export function StopForm({ trip, day, stop, onDone }: { trip: Trip; day: Day; stop?: Stop; onDone: () => void }) {
  const canEdit = useCanEdit(trip);
  const [time, setTime] = useState(stop?.time ?? "");
  const [name, setName] = useState(stop?.name ?? "");
  const [kind, setKind] = useState<Stop["kind"]>(stop?.kind ?? "normal");
  const [body, setBody] = useState(stop?.body ?? "");
  const [dayId, setDayId] = useState(day.id);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Where the stop is. Untouched, it keeps whatever place it had (Claude's stops keep theirs).
  const [place, setPlace] = useState<StopPlace | null>(stop?.lat != null && stop.lng != null ? { name: "On the map", lat: stop.lat, lng: stop.lng } : null);
  const [placeTouched, setPlaceTouched] = useState(false);
  const valid = TIME.test(time) && name.trim().length > 0;
  const near = useMemo(() => {
    const here = trip.days.find((d) => d.id === dayId)?.stops.find((s) => s.lat != null && s.lng != null);
    return here ? ([here.lat!, here.lng!] as [number, number]) : tripPlace(trip);
  }, [trip, dayId]);

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    saveStop(trip.id, {
      id: stop?.id ?? crypto.randomUUID(),
      dayId,
      time,
      name: name.trim(),
      kind,
      body: body.trim() || undefined,
      more: stop?.more,
      ...(placeTouched ? { lat: place?.lat ?? null, lng: place?.lng ?? null } : {}),
    });
    onDone();
  }

  if (!canEdit) return <ViewOnly />;
  return (
    <form onSubmit={save} className="flex flex-col gap-3 pr-10">
      <h3 className="text-xl font-bold tracking-[-0.02em]">{stop ? "Edit stop" : "New stop"}</h3>
      <div className="flex gap-2">
        <label className="w-28 shrink-0">
          <span className="sr-only">Time</span>
          <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} className={field} />
        </label>
        <label className="flex-1">
          <span className="sr-only">Day</span>
          <select value={dayId} onChange={(e) => setDayId(e.target.value)} className={field}>
            {trip.days.map((d) => (
              <option key={d.id} value={d.id}>{dayMonth(d.date)}{d.title ? ` · ${d.title}` : ""}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span className="sr-only">Name</span>
        <input required placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className={field} maxLength={200} />
      </label>
      <PlaceField
        place={place}
        near={near}
        onChange={(p) => {
          setPlace(p);
          setPlaceTouched(true);
          if (p && !name.trim()) setName(p.name);
        }}
      />
      <div className="flex flex-col gap-1.5">
        <Segmented label="Kind" value={kind} onChange={setKind}
          options={(["fixed", "normal", "optional"] as const).map((k) => ({ value: k, label: KIND[k].label, icon: <KindDot kind={k} /> }))} />
        <p className="px-1 text-[13px] text-muted">{KIND[kind].hint}</p>
      </div>
      <label>
        <span className="sr-only">Details</span>
        <textarea placeholder="Details" value={body} onChange={(e) => setBody(e.target.value)} rows={3}
          className="w-full rounded-xl border border-line bg-card px-4 py-3 text-[16px] outline-none focus:border-accent" />
      </label>
      <button type="submit" disabled={!valid} className={primaryButton}>Save</button>
      {stop &&
        (confirmDelete ? (
          <button type="button" onClick={() => { deleteStop(trip.id, stop.id); onDone(); }}
            className="press h-12 rounded-xl bg-danger text-[15px] font-semibold text-on-fill">
            Delete {stop.name}?
          </button>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="h-11 text-[15px] text-danger">Delete</button>
        ))}
    </form>
  );
}

const SPLIT_MODES: { value: Split["mode"]; label: string }[] = [
  { value: "equal", label: "Equally" },
  { value: "exact", label: "Amounts" },
  { value: "percent", label: "%" },
  { value: "shares", label: "Shares" },
];
const num = (s: string) => Number(s.replace(",", "."));
const two = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * An expense by hand, new or to edit: how much and in what currency, what it was, its category,
 * who paid, who it was for (anyone, with the app or not) and how it splits between them, as
 * Splitwise does: equally, exact amounts, percentages or shares. And the trip day it counts on.
 */
export function ExpenseForm({ trip, expense, stopId, onDone }: { trip: Trip; expense?: Expense; stopId?: string; onDone: () => void }) {
  const { members: accounts, me } = usePeople();
  const people = tripPeople(trip, trip.members ?? accounts);
  const myName = people.nameOfUser(me);
  const canJoin = useCanJoinIn(trip);
  const allowed = expense ? canChangeExpense(trip, me, expense) : canJoin;
  const today = todayIn(trip.timezone);
  const dates = trip.days.map((d) => d.date);
  const [lastCurrency, setLastCurrency] = useTripChoice(trip.id, "paid-in", trip.currency);
  const start = expense ? partsOf(expense, people) : undefined;
  const startSplit = expense?.split && "mode" in expense.split ? expense.split : undefined;

  const [amount, setAmount] = useState(expense ? String(expense.amount) : "");
  const [currency, setCurrency] = useState(expense?.currency ?? lastCurrency);
  const [note, setNote] = useState(expense?.note ?? "");
  const [category, setCategory] = useState<string>(expense ? categoryOf(expense.category) : "food");
  const [names, setNames] = useState(people.names);
  const [payer, setPayer] = useState(expense ? (payerOf(expense, people) ?? "") : (myName ?? people.names[0] ?? ""));
  const [mode, setMode] = useState<Split["mode"]>(startSplit?.mode ?? "equal");
  const [inSplit, setInSplit] = useState<string[]>(start ? [...start.keys()] : people.names);
  const [values, setValues] = useState<Record<string, string>>(() =>
    startSplit && startSplit.mode !== "equal" ? Object.fromEntries(Object.entries(startSplit.parts).map(([k, v]) => [k, String(v)])) : {},
  );
  const [adding, setAdding] = useState<"payer" | "split">();
  const [day, setDay] = useState(expense ? dayOf(expense, trip.timezone) : dates.includes(today) ? today : (dates[0] ?? ""));
  const [confirmDelete, setConfirmDelete] = useState(false);

  const total = num(amount);
  const amountOk = total > 0 && total < 1e7;
  const split: Split = {
    mode,
    parts: Object.fromEntries(
      inSplit.map((n) => [n, mode === "equal" ? 1 : num(values[n] ?? "")] as const).filter(([, v]) => v > 0 && Number.isFinite(v)),
    ),
  };
  const gap = amountOk ? splitGap(split, total) : 0;
  const preview = amountOk ? partsOf({ id: "", amount: total, currency, category, split, spentAt: "" }, people) : new Map<string, number>();
  const valid = amountOk && !!payer && Object.keys(split.parts).length > 0 && gap === 0;

  function toggle(n: string) {
    setInSplit(inSplit.includes(n) ? inSplit.filter((x) => x !== n) : [...inSplit, n]);
    if (mode === "shares" && !values[n]) setValues({ ...values, [n]: "1" });
  }
  function addPerson(name: string) {
    const n = name.trim().split(/\s+/)[0];
    if (!n) return;
    const known = names.find((x) => x.toLowerCase() === n.toLowerCase()) ?? n;
    if (!names.includes(known)) setNames([...names, known]);
    if (adding === "payer") setPayer(known);
    else if (!inSplit.includes(known)) toggle(known);
    setAdding(undefined);
  }
  function pickMode(m: Split["mode"]) {
    setMode(m);
    if (m === "shares") setValues(Object.fromEntries(inSplit.map((n) => [n, values[n] && num(values[n]) > 0 ? values[n] : "1"])));
    else if (m === "exact" || m === "percent") setValues({});
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setLastCurrency(currency);
    saveExpense(trip.id, {
      id: expense?.id,
      spentAt: expense?.spentAt,
      ...(expense ? { createdBy: expense.createdBy } : {}),
      amount: Math.round(total * 100) / 100,
      currency,
      category,
      payer,
      paidBy: people.userOf(payer),
      split,
      day: day || undefined,
      stopId: expense ? expense.stopId : stopId,
      note: note.trim() || undefined,
    });
    onDone();
  }

  if (!allowed) return <ViewOnly />;
  const label = "px-1 text-[13px] font-medium text-muted";
  return (
    <form onSubmit={save} className="flex flex-col gap-4 pr-10">
      <h3 className="text-xl font-bold tracking-[-0.02em]">{expense ? "Edit expense" : "Expense"}</h3>
      <div className="flex gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Amount</span>
          <input autoFocus={!expense} required inputMode="decimal" placeholder="Amount" value={amount}
            onChange={(e) => setAmount(e.target.value)} className={`${field} text-[22px] font-semibold`} />
        </label>
        <label className="w-28 shrink-0">
          <span className="sr-only">Currency</span>
          <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={`${field} px-3 text-[17px] font-semibold`}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span className="sr-only">What</span>
        <input placeholder="What, e.g. Fish and chips" value={note} onChange={(e) => setNote(e.target.value)} className={field} maxLength={200} />
      </label>

      <div className="flex flex-col gap-1.5">
        <span className={label}>Category</span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Category">
          {CATEGORIES.map((c) => (
            <button key={c.key} type="button" role="radio" aria-checked={c.key === category} onClick={() => setCategory(c.key)}
              className={`hit rounded-full px-3 py-2 text-[14px] ${c.key === category ? "bg-accent font-semibold text-on-fill" : "bg-soft text-ink-2"}`}>
              <span aria-hidden="true" className="mr-1">{c.icon}</span>
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className={label}>Paid by</span>
        <div role="radiogroup" aria-label="Paid by" className="flex flex-wrap gap-2">
          {names.map((n) => (
            <button key={n} type="button" role="radio" aria-checked={n === payer} onClick={() => setPayer(n)}
              className={`hit rounded-full px-3.5 py-2 text-[14px] transition-colors ${n === payer ? "bg-ink font-semibold text-on-ink" : "bg-soft text-ink-2"}`}>
              {n === myName ? "Me" : n}
            </button>
          ))}
          <AddPersonChip open={adding === "payer"} onOpen={() => setAdding("payer")} onAdd={addPerson} onCancel={() => setAdding(undefined)} />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <span className={label}>Split</span>
        <Segmented label="Split" value={mode} onChange={pickMode} options={SPLIT_MODES} />
        <ul className="divide-y divide-divider rounded-xl bg-soft/60 px-3">
          {names.map((n) => {
            const on = inSplit.includes(n);
            return (
              <li key={n} className="flex min-h-12 items-center gap-3">
                <button type="button" role="checkbox" aria-checked={on} onClick={() => toggle(n)} className="press flex min-h-12 flex-1 items-center gap-3 text-left">
                  <span className={`flex size-[22px] shrink-0 items-center justify-center rounded-md ${on ? "bg-accent text-on-fill" : "border-[1.5px] border-faint"}`}>
                    {on && <Check size={14} />}
                  </span>
                  <span className="text-[15px]">{n === myName ? "Me" : n}</span>
                </button>
                {on && mode !== "equal" && (
                  <label className="flex items-center gap-1 text-[14px] text-muted">
                    <span className="sr-only">{mode === "exact" ? `${n}'s amount` : mode === "percent" ? `${n}'s percent` : `${n}'s shares`}</span>
                    <input inputMode="decimal" value={values[n] ?? ""} placeholder="0" onChange={(e) => setValues({ ...values, [n]: e.target.value })}
                      className="h-9 w-20 rounded-lg border border-line bg-card px-2 text-right text-[15px] text-ink outline-none focus:border-accent" />
                    {mode === "percent" && "%"}
                  </label>
                )}
                {on && mode !== "exact" && preview.has(n) && (
                  <span className="tnum w-20 shrink-0 text-right text-[14px] text-muted">{two(preview.get(n)!)}</span>
                )}
              </li>
            );
          })}
          <li className="flex min-h-12 items-center">
            <AddPersonChip open={adding === "split"} onOpen={() => setAdding("split")} onAdd={addPerson} onCancel={() => setAdding(undefined)} />
          </li>
        </ul>
        {amountOk && gap !== 0 && (mode === "exact" || mode === "percent") && (
          <p className="tnum px-1 text-[14px] text-danger">
            {mode === "exact" ? `${currency} ${two(Math.abs(gap))}` : `${Math.abs(gap)}%`} {gap > 0 ? "left to split" : "too much"}
          </p>
        )}
      </div>

      {dates.length > 0 && (
        <label className="text-[13px] font-medium text-muted">
          <span className="px-1">Day</span>
          <select value={day} onChange={(e) => setDay(e.target.value)} className={`${field} mt-1`}>
            {dates.map((d) => (
              <option key={d} value={d}>{dayMonth(d)}</option>
            ))}
          </select>
        </label>
      )}
      <button type="submit" disabled={!valid} className={primaryButton}>{expense ? "Save" : "Add"}</button>
      {expense &&
        (confirmDelete ? (
          <button type="button" onClick={() => (deleteExpense(trip.id, expense.id), onDone())}
            className="press h-12 rounded-xl bg-danger text-[15px] font-semibold text-on-fill">
            Delete {expense.note || "this expense"}?
          </button>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="h-11 text-[15px] text-danger">Delete</button>
        ))}
    </form>
  );
}

/** "+ Someone": a name for a traveller who isn't on the list yet (no app needed). */
function AddPersonChip({ open, onOpen, onAdd, onCancel }: { open: boolean; onOpen: () => void; onAdd: (name: string) => void; onCancel: () => void }) {
  const [name, setName] = useState("");
  if (!open)
    return (
      <button type="button" onClick={onOpen} className="hit inline-flex items-center gap-1 rounded-full px-2 py-2 text-[14px] font-medium text-accent">
        <Plus size={15} /> Someone
      </button>
    );
  return (
    <span className="flex items-center gap-1.5">
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="First name" maxLength={40} aria-label="First name"
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onAdd(name);
            setName("");
          }
          if (e.key === "Escape") onCancel();
        }}
        className="h-9 w-32 rounded-full border border-line bg-card px-3 text-[14px] text-ink outline-none focus:border-accent" />
      <button type="button" onClick={() => (onAdd(name), setName(""))} disabled={!name.trim()} className="hit px-1 text-[14px] font-semibold text-accent disabled:opacity-40">
        Add
      </button>
    </span>
  );
}

export function NoteForm({ tripId, stopId, dayId, onDone, compact }: {
  tripId: string; stopId?: string; dayId?: string; onDone?: () => void; compact?: boolean;
}) {
  const [body, setBody] = useState("");
  const canJoin = useCanJoinIn(useTrip(tripId).trip);
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    addNote(tripId, { body: body.trim(), stopId, dayId });
    setBody("");
    onDone?.();
  }
  if (!canJoin) return null;
  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <label>
        <span className="sr-only">Note</span>
        <textarea placeholder={stopId ? "Note on this stop" : "Note"} value={body} onChange={(e) => setBody(e.target.value)}
          rows={compact ? 2 : 3} maxLength={4000}
          className="w-full rounded-xl border border-line bg-card px-4 py-3 text-[16px] outline-none focus:border-accent" />
      </label>
      {body.trim() && <button type="submit" className={primaryButton}>Add note</button>}
    </form>
  );
}

/** A booking by hand: what, a line of detail, a rough cost, and whether it's booked yet. */
export function BookingForm({ trip, booking, onDone }: { trip: Trip; booking?: Booking; onDone: () => void }) {
  const canEdit = useCanEdit(trip);
  const [title, setTitle] = useState(booking?.title ?? "");
  const [note, setNote] = useState(booking?.note ?? "");
  const [cost, setCost] = useState(booking?.estCost != null ? String(booking.estCost) : "");
  const [status, setStatus] = useState<Booking["status"]>(booking?.status ?? "to_book");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const estCost = cost.trim() ? Number(cost.replace(",", ".")) : undefined;
  const valid = title.trim().length > 0 && (estCost === undefined || (estCost >= 0 && estCost < 1_000_000));

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    saveBooking(trip.id, { id: booking?.id ?? crypto.randomUUID(), title: title.trim(), note: note.trim() || undefined, status, estCost });
    onDone();
  }

  if (!canEdit) return <ViewOnly />;
  return (
    <form onSubmit={save} className="flex flex-col gap-3 pr-10">
      <h3 className="text-xl font-bold tracking-[-0.02em]">{booking ? "Edit booking" : "New booking"}</h3>
      <label>
        <span className="sr-only">What</span>
        <input autoFocus={!booking} required placeholder="What to book" value={title} onChange={(e) => setTitle(e.target.value)} className={field} maxLength={200} />
      </label>
      <label>
        <span className="sr-only">Note</span>
        <input placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} className={field} maxLength={300} />
      </label>
      <label>
        <span className="sr-only">Rough cost in {trip.currency}</span>
        <input inputMode="decimal" placeholder={`Rough cost, ${trip.currency}`} value={cost} onChange={(e) => setCost(e.target.value)} className={field} />
      </label>
      {booking?.ref && (
        <div className="flex items-center justify-between gap-3 text-[14px] text-muted">
          Reference
          <CopyRef value={booking.ref} label="booking reference" />
        </div>
      )}
      <Segmented label="Status" value={status} onChange={setStatus} options={[{ value: "to_book", label: "To book" }, { value: "booked", label: "Booked" }]} />
      <button type="submit" disabled={!valid} className={primaryButton}>{booking ? "Save" : "Add"}</button>
      {booking &&
        (confirmDelete ? (
          <button type="button" onClick={() => { deleteBooking(trip.id, booking.id); onDone(); }}
            className="press h-12 rounded-xl bg-danger text-[15px] font-semibold text-on-fill">
            Delete {booking.title}?
          </button>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)} className="h-11 text-[15px] text-danger">Delete</button>
        ))}
    </form>
  );
}
