"use client";

import { useState } from "react";
import { dayMonth, money, plannedTotal, todayIn } from "@/lib/format";
import { balances, categoryInfo, dayOf, expensesByDay, partsOf, payerOf, plannedByCategory, settleUp, spending, tripPeople, type ToShown } from "@/lib/money";
import { convert, CURRENCIES } from "@/lib/fx";
import { useRates, useTripChoice } from "@/lib/useRates";
import { deleteNote, saveBooking, useCanEdit, usePeople } from "@/lib/store";
import type { Booking, Expense, Note, Trip } from "@/lib/types";
import { Back, ChatIcon, Check, Chevron } from "./icons";
import { Fold } from "./Fold";
import { Sheet } from "./Sheet";
import { BookingForm, ExpenseForm, NoteForm } from "./Forms";

function TabHeader({ trip, onBack }: { trip: Trip; onBack: () => void }) {
  return (
    <header className="flex items-center gap-3 px-5 pt-13">
      <button
        onClick={onBack}
        aria-label="Back to plan"
        className="press flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-card"
      >
        <Back size={18} />
      </button>
      <h1 className="text-[22px] leading-tight font-bold tracking-[-0.02em]">{trip.name}</h1>
    </header>
  );
}

const tripWords = (trip: Trip) => `${trip.name}${trip.startDate ? ` (${trip.startDate} to ${trip.endDate})` : ""}`;

/** Each tab's own add action, and Claude for the rest, asked about this tab. */
function TabActions({ add, onAdd, ask }: { add: string; onAdd?: () => void; ask: string }) {
  return (
    <div className="flex gap-2">
      {onAdd && (
        <button onClick={onAdd} className="press h-12 flex-1 rounded-xl bg-accent text-[16px] font-semibold text-on-fill">
          {add}
        </button>
      )}
      <a
        href={`https://claude.ai/new?q=${encodeURIComponent(ask)}`}
        target="_blank"
        rel="noreferrer"
        className={`press flex h-12 items-center justify-center gap-2 rounded-xl bg-soft px-4 text-[15px] font-medium text-ink-2 ${onAdd ? "" : "flex-1"}`}
      >
        <ChatIcon size={17} />
        Ask Claude
      </a>
    </div>
  );
}

const Empty = ({ children }: { children: string }) => (
  <div className="rounded-2xl bg-bg px-3.5 py-4 text-sm text-muted">{children}</div>
);

export function BookTab({ trip, onBack }: { trip: Trip; onBack?: () => void }) {
  const canEdit = useCanEdit(trip);
  const [form, setForm] = useState<{ booking?: Booking }>();
  const toBook = trip.bookings.filter((b) => b.status === "to_book");
  const booked = trip.bookings.filter((b) => b.status === "booked");
  const onOpen = canEdit ? (b: Booking) => setForm({ booking: b }) : undefined;
  return (
    <>
      {onBack && <TabHeader trip={trip} onBack={onBack} />}
      <main className="flex flex-col gap-5 px-5 pt-1 pb-8">
        <section>
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-[15px] font-semibold">To book</h2>
            {toBook.length > 0 && <span className="text-[13px] font-semibold text-fixed">{toBook.length} left</span>}
          </div>
          {toBook.length === 0 ? (
            <Empty>{trip.bookings.length === 0 ? "None yet." : "All booked."}</Empty>
          ) : (
            <BookingList bookings={toBook} trip={trip} onOpen={onOpen} />
          )}
          {booked.length > 0 && (
            <Fold label={`${booked.length} booked`}>
              <BookingList bookings={booked} trip={trip} onOpen={onOpen} />
            </Fold>
          )}
        </section>
        <TabActions
          add="Add booking"
          onAdd={canEdit ? () => setForm({}) : undefined}
          ask={`In tur, look at what is left to book for ${tripWords(trip)}. `}
        />
      </main>
      <Sheet open={!!form} onClose={() => setForm(undefined)} label={form?.booking ? "Edit booking" : "New booking"}>
        {form && <BookingForm key={form.booking?.id ?? "new"} trip={trip} booking={form.booking} onDone={() => window.history.back()} />}
      </Sheet>
    </>
  );
}

function BookingList({ bookings, trip, onOpen }: { bookings: Booking[]; trip: Trip; onOpen?: (b: Booking) => void }) {
  return (
    <ul className="divide-y divide-divider rounded-2xl bg-bg pr-3.5 pl-1">
      {bookings.map((b) => {
        const box =
          b.status === "booked" ? (
            <span className="flex size-[22px] items-center justify-center rounded-md bg-ok text-on-fill">
              <Check size={14} />
            </span>
          ) : (
            <span className="block size-[22px] rounded-md border-[1.5px] border-faint" />
          );
        const body = (
          <>
            <div className="min-w-0 flex-1">
              <div className="text-[15px]">{b.title}</div>
              {b.note && <div className="truncate text-xs text-muted">{b.note}</div>}
            </div>
            {b.estCost != null && <span className="text-[13px] text-muted">~{money(b.estCost, trip.currency)}</span>}
          </>
        );
        return (
          <li key={b.id} className="flex items-center gap-1">
            {onOpen ? (
              <button
                onClick={() => saveBooking(trip.id, { id: b.id, title: b.title, note: b.note, estCost: b.estCost, status: b.status === "booked" ? "to_book" : "booked" })}
                aria-label={b.status === "booked" ? `Mark ${b.title} as to book` : `Mark ${b.title} as booked`}
                aria-pressed={b.status === "booked"}
                className="press flex size-11 shrink-0 items-center justify-center"
              >
                {box}
              </button>
            ) : (
              <span className="flex size-11 shrink-0 items-center justify-center">{box}</span>
            )}
            {onOpen ? (
              <button onClick={() => onOpen(b)} className="press flex min-w-0 flex-1 items-center gap-3 py-3 text-left">
                {body}
              </button>
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-3 py-3">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const GROUP = "group";

/**
 * The trip's money in one currency of your choice (each expense converted at its day's rate): who
 * owes whom, where it went (for the group or one person: shared and individual, by category and by
 * day), and every expense by day, each one tappable to edit.
 */
export function MoneyTab({ trip, onBack }: { trip: Trip; onBack?: () => void }) {
  const { members: accounts, me } = usePeople();
  const people = tripPeople(trip, trip.members ?? accounts);
  const myName = people.nameOfUser(me);
  const canEdit = useCanEdit(trip);
  const [form, setForm] = useState<{ expense?: Expense }>();
  const [who, setWho] = useState(GROUP);
  const [shownIn, setShownIn] = useTripChoice(trip.id, "shown-in", trip.currency);
  const expenses = trip.expenses ?? [];
  const today = todayIn(trip.timezone);
  const foreign = expenses.filter((e) => e.currency !== shownIn);
  const rates = useRates(foreign.map((e) => dayOf(e, trip.timezone)), today, foreign.length > 0 || trip.currency !== shownIn);
  const unconverted = rates ? foreign.filter((e) => convert(1, e.currency, shownIn, dayOf(e, trip.timezone), rates) == null).length : foreign.length;
  const shown: ToShown = (a, e) => (rates ? (convert(a, e.currency, shownIn, dayOf(e, trip.timezone), rates) ?? 0) : e.currency === shownIn ? a : 0);
  const cur = shownIn;
  const nameOf = (n?: string) => (n && n === myName ? "You" : (n ?? "Someone"));
  const bals = balances(expenses, people, shown);
  const transfers = settleUp(bals);
  const names = bals.map((b) => b.name);
  const shownWho = who === GROUP || names.includes(who) ? who : GROUP;
  const view = spending(expenses, people, trip.timezone, shown, shownWho === GROUP ? undefined : shownWho);
  const plannedIn = (n: number) => (trip.currency === shownIn ? n : rates ? (convert(n, trip.currency, shownIn, today, rates) ?? 0) : 0);
  const planned = plannedIn(plannedTotal(trip));
  const plannedCat = plannedByCategory(trip.budget);
  const byDay = expensesByDay(expenses, trip.timezone, shown);
  const dayDates = [...new Set([...trip.days.map((d) => d.date), ...Object.keys(view.byDay)])].sort();
  const maxDay = Math.max(1, ...Object.values(view.byDay));
  const splitText = (e: Expense) => {
    const parts = [...partsOf(e, people).keys()];
    if (parts.length === 1) return parts[0] === payerOf(e, people) ? "not split" : `for ${parts[0] === myName ? "you" : parts[0]}`;
    const how = e.split && "mode" in e.split && e.split.mode !== "equal" ? "unevenly" : "evenly";
    return `split ${how}, ${parts.length} people`;
  };

  return (
    <>
      {onBack && <TabHeader trip={trip} onBack={onBack} />}
      <main className="flex flex-col gap-5 px-5 pt-1 pb-8">
        {expenses.length === 0 ? (
          <Empty>None yet.</Empty>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 px-1">
              <span className="text-[13px] text-muted">
                {unconverted > 0 ? `${unconverted} ${unconverted === 1 ? "expense isn't" : "expenses aren't"} converted yet: rates load when online.` : "Each expense at its day's rate."}
              </span>
              <label className="flex shrink-0 items-center gap-1.5 text-[13px] text-muted">
                Shown in
                <select value={shownIn} onChange={(e) => setShownIn(e.target.value)} className="hit rounded-lg bg-soft px-2 py-1 text-[14px] font-semibold text-ink outline-none">
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            {names.length > 1 && (
              <section aria-label="Balance" className="rounded-2xl bg-bg px-3.5 py-4">
                <h2 className="text-[13px] font-medium tracking-[0.02em] text-muted uppercase">Balance</h2>
                {transfers.length === 0 ? (
                  <p className="mt-1 text-[20px] font-bold tracking-[-0.02em]">All square</p>
                ) : (
                  transfers.map((t) => (
                    <p key={`${t.from}-${t.to}`} className="tnum mt-1 text-[20px] leading-snug font-bold tracking-[-0.02em]">
                      {nameOf(t.from)} {t.from === myName ? "owe" : "owes"} {t.to === myName ? "you" : t.to} {money(t.amount, cur)}
                    </p>
                  ))
                )}
                <ul className="tnum mt-3 flex flex-col gap-1 text-[14px] text-ink-2">
                  {bals.map((b) => (
                    <li key={b.name} className="flex justify-between gap-3">
                      <span>{nameOf(b.name)}</span>
                      <span>
                        paid <b className="font-semibold text-ink">{money(b.paid, cur)}</b> · share {money(b.share, cur)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        <TabActions add="Add expense" onAdd={canEdit ? () => setForm({}) : undefined} ask={`In tur, look at the budget and spending for ${tripWords(trip)}. `} />

        {expenses.length > 0 && (
          <section aria-label="Spending" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold">Spending</h2>
              {names.length > 1 && (
                <div role="radiogroup" aria-label="Whose spending" className="flex flex-wrap gap-1.5">
                  {[GROUP, ...names].map((id) => (
                    <button key={id} type="button" role="radio" aria-checked={shownWho === id} onClick={() => setWho(id)}
                      className={`hit rounded-full px-3 py-1 text-[13px] transition-colors ${shownWho === id ? "bg-ink font-semibold text-on-ink" : "bg-soft text-ink-2"}`}>
                      {id === GROUP ? "Group" : id === myName ? "Me" : id}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-bg px-3.5 py-4">
              <div className="tnum flex items-baseline gap-1.5">
                <span className="text-[26px] font-bold tracking-[-0.02em]">{money(view.total, cur)}</span>
                {shownWho === GROUP && planned > 0 && <span className="text-sm text-muted">of {money(Math.round(planned), cur)} planned</span>}
              </div>
              {shownWho === GROUP && planned > 0 && (
                <div className="mt-3 h-2 overflow-hidden rounded bg-divider">
                  <div className="h-full bg-ink" style={{ width: `${Math.min(100, (view.total / planned) * 100)}%` }} />
                </div>
              )}
              {names.length > 1 && (
                <p className="tnum mt-2 text-[14px] text-ink-2">
                  Shared {money(view.shared, cur)} · Individual {money(view.individual, cur)}
                </p>
              )}
              <ul className="mt-4 flex flex-col gap-3">
                {view.byCategory.map((c) => {
                  const info = categoryInfo(c.category);
                  const plan = shownWho === GROUP ? plannedIn(plannedCat[c.category] ?? 0) : 0;
                  return (
                    <li key={c.category} className="tnum">
                      <div className="flex justify-between text-[15px]">
                        <span>
                          <span aria-hidden="true" className="mr-1.5">{info.icon}</span>
                          {info.label}
                        </span>
                        <span>
                          <b className="font-semibold">{money(c.total, cur)}</b>
                          {plan > 0 && <span className="text-muted"> / {money(Math.round(plan), cur)}</span>}
                        </span>
                      </div>
                      {names.length > 1 && (
                        <div className="pl-6 text-[13px] text-muted">
                          {[c.shared > 0 && `Shared ${money(c.shared, cur)}`, c.individual > 0 && `Individual ${money(c.individual, cur)}`].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {dayDates.length > 1 && (
              <ul aria-label="By day" className="flex flex-col gap-2 rounded-2xl bg-bg px-3.5 py-3.5">
                {dayDates.map((d) => (
                  <li key={d} className="tnum flex items-center gap-3 text-[14px]">
                    <span className="w-16 shrink-0 text-ink-2">{dayMonth(d)}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-divider">
                      <span className="block h-full rounded-full bg-accent" style={{ width: `${((view.byDay[d] ?? 0) / maxDay) * 100}%` }} />
                    </span>
                    <span className="w-16 shrink-0 text-right font-medium">{view.byDay[d] ? money(view.byDay[d], cur) : "–"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {byDay.length > 0 && (
          <section aria-label="All expenses" className="flex flex-col gap-3">
            <h2 className="text-[15px] font-semibold">All expenses</h2>
            {byDay.map((d) => (
              <div key={d.date}>
                <div className="tnum mb-1.5 flex justify-between px-1 text-[13px] font-medium tracking-[0.02em] text-muted uppercase">
                  <span>{dayMonth(d.date)}</span>
                  <span>{money(d.total, cur)}</span>
                </div>
                <ul className="divide-y divide-divider rounded-2xl bg-bg px-3.5">
                  {d.expenses.map((e) => {
                    const info = categoryInfo(e.category);
                    const payer = payerOf(e, people);
                    const body = (
                      <>
                        <span aria-hidden="true" className="w-6 shrink-0 text-center text-[17px]">{info.icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px]">{e.note || info.label}</span>
                          <span className="block truncate text-[13px] text-muted">
                            {payer ? `${nameOf(payer)} paid` : "Paid"} · {splitText(e)}
                          </span>
                        </span>
                        <span className="tnum shrink-0 text-right">
                          <span className="block text-[15px] font-semibold">{money(e.amount, e.currency)}</span>
                          {e.currency !== cur && rates && convert(e.amount, e.currency, cur, d.date, rates) != null && (
                            <span className="block text-[12px] text-muted">≈ {money(Math.round(shown(e.amount, e) * 100) / 100, cur)}</span>
                          )}
                        </span>
                      </>
                    );
                    return (
                      <li key={e.id}>
                        {canEdit ? (
                          <button onClick={() => setForm({ expense: e })} aria-label={`Edit ${e.note || info.label}, ${money(e.amount, e.currency)}`} className="press flex min-h-14 w-full items-center gap-3 py-2.5 text-left">
                            {body}
                            <Chevron size={16} className="-mr-1 -ml-1 shrink-0 -rotate-90 text-faint" />
                          </button>
                        ) : (
                          <div className="flex min-h-14 items-center gap-3 py-2.5">{body}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        )}
      </main>
      <Sheet open={!!form} onClose={() => setForm(undefined)} label={form?.expense ? "Edit expense" : "Add expense"}>
        {form && <ExpenseForm key={form.expense?.id ?? "new"} trip={trip} expense={form.expense} onDone={() => window.history.back()} />}
      </Sheet>
    </>
  );
}

/** One note row: who, when, where, what. */
export function NoteItem({ note, trip, showWhere = true }: { note: Note; trip: Trip; showWhere?: boolean }) {
  const { members, me } = usePeople();
  const person = note.authorId === me ? "You" : (members.find((m) => m.userId === note.authorId)?.name ?? "Someone");
  const who = note.via === "claude" ? "Claude" : person;
  const stop = note.stopId ? trip.days.flatMap((d) => d.stops).find((s) => s.id === note.stopId) : undefined;
  const day = note.dayId ? trip.days.find((d) => d.id === note.dayId) : undefined;
  const where = stop ? stop.name : day ? day.title || day.date : undefined;
  const when = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: trip.timezone }).format(new Date(note.createdAt));
  return (
    <li className="py-3">
      <div className="flex items-baseline justify-between gap-3 text-xs text-muted">
        <span>
          <b className="font-semibold text-ink-2">{who}</b>
          {showWhere && where && ` · ${where}`}
        </span>
        <span className="shrink-0">{when}</span>
      </div>
      <p className="mt-1 text-[15px] leading-snug whitespace-pre-wrap">{note.body}</p>
      {note.authorId === me && note.via !== "claude" && (
        <button onClick={() => deleteNote(trip.id, note.id)} className="mt-1 text-xs text-muted">
          Delete
        </button>
      )}
    </li>
  );
}

export function NotesTab({ trip, onBack }: { trip: Trip; onBack?: () => void }) {
  const notes = trip.notes ?? [];
  const canEdit = useCanEdit(trip);
  const [adding, setAdding] = useState(false);
  return (
    <>
      {onBack && <TabHeader trip={trip} onBack={onBack} />}
      <main className="flex flex-col gap-4 px-5 pt-1 pb-8">
        {notes.length === 0 ? (
          <Empty>None yet.</Empty>
        ) : (
          <ul className="divide-y divide-divider rounded-2xl bg-bg px-3.5">
            {notes.map((n) => <NoteItem key={n.id} note={n} trip={trip} />)}
          </ul>
        )}
        <TabActions add="Add note" onAdd={canEdit ? () => setAdding(true) : undefined} ask={`In tur, read the notes on ${tripWords(trip)} and `} />
      </main>
      <Sheet open={adding} onClose={() => setAdding(false)} label="Note">
        <div className="flex flex-col gap-3 pr-10">
          <h3 className="text-[22px] font-bold tracking-[-0.02em]">Note</h3>
          <NoteForm tripId={trip.id} onDone={() => window.history.back()} />
        </div>
      </Sheet>
    </>
  );
}
