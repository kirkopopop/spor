"use client";

import { useState } from "react";
import { dayMonth, money, plannedTotal, todayIn } from "@/lib/format";
import { balances, categoryInfo, dayOf, expensesByDay, isPayback, partsOf, PAYBACK, payerOf, plannedByCategory, settleUp, spending, type Transfer, tripPeople, type ToShown } from "@/lib/money";
import { travellerOf } from "@/lib/places";
import { convert, CURRENCIES } from "@/lib/fx";
import { useRates, useTripChoice } from "@/lib/useRates";
import { canChangeExpense, canSeeMoney } from "@/lib/access";
import { deleteExpense, deleteNote, saveBooking, saveExpense, useCanJoinIn, usePeople } from "@/lib/store";
import type { Booking, Expense, Note, Trip } from "@/lib/types";
import { Check, Chevron } from "./icons";
import { Sheet } from "./Sheet";
import { ExpenseForm, primaryButton } from "./Forms";
import { CopyRef } from "./CopyRef";

const Empty = ({ children }: { children: string }) => (
  <div className="rounded-2xl bg-bg px-3.5 py-4 text-sm text-muted">{children}</div>
);

export function BookingList({ bookings, trip, onOpen }: { bookings: Booking[]; trip: Trip; onOpen?: (b: Booking) => void }) {
  const { me } = usePeople();
  const showCost = canSeeMoney(trip, me);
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
            {b.estCost != null && showCost && <span className="text-[13px] text-muted">~{money(b.estCost, trip.currency)}</span>}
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
            {b.ref && <CopyRef value={b.ref} label="booking reference" />}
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
export function MoneyTab({ trip }: { trip: Trip }) {
  const { members: accounts, me } = usePeople();
  const people = tripPeople(trip, trip.members ?? accounts);
  const myName = people.nameOfUser(me);
  const canJoin = useCanJoinIn(trip);
  const [settling, setSettling] = useState<Transfer>();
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
                    <div key={`${t.from}-${t.to}`} className="mt-1 flex items-center gap-3">
                      <p className="tnum flex-1 text-[20px] leading-snug font-bold tracking-[-0.02em]">
                        {nameOf(t.from)} {t.from === myName ? "owe" : "owes"} {t.to === myName ? "you" : t.to} {money(t.amount, cur)}
                      </p>
                      {canJoin && unconverted === 0 && (
                        <button onClick={() => setSettling(t)} className="press min-h-11 shrink-0 rounded-full bg-card px-4 text-[15px] font-medium text-accent shadow-[var(--shadow-card)]">
                          Settle
                        </button>
                      )}
                    </div>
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

        {canJoin && (
          <button onClick={() => setForm({})} className={primaryButton}>
            Add expense
          </button>
        )}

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
                    const info = isPayback(e) ? { icon: "↩", label: "Settled" } : categoryInfo(e.category);
                    const payer = payerOf(e, people);
                    const to = [...partsOf(e, people).keys()][0];
                    const body = (
                      <>
                        <span aria-hidden="true" className="w-6 shrink-0 text-center text-[17px]">{info.icon}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px]">{e.note || info.label}</span>
                          <span className="block truncate text-[13px] text-muted">
                            {isPayback(e) ? `${nameOf(payer)} paid ${to === myName ? "you" : to} back` : `${payer ? `${nameOf(payer)} paid` : "Paid"} · ${splitText(e)}`}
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
                        {canChangeExpense(trip, me, e) ? (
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
        {form?.expense && isPayback(form.expense) && (
          <div className="flex flex-col gap-3">
            <h3 className="pr-12 text-[22px] font-bold tracking-[-0.02em]">{money(form.expense.amount, form.expense.currency)} settled</h3>
            <p className="text-[15px] text-ink-2">Deleting this puts the balance back.</p>
            <button onClick={() => (deleteExpense(trip.id, form.expense!.id), window.history.back())} className="press h-12 rounded-xl bg-danger text-[15px] font-semibold text-on-fill">
              Delete
            </button>
          </div>
        )}
        {form && !(form.expense && isPayback(form.expense)) && <ExpenseForm key={form.expense?.id ?? "new"} trip={trip} expense={form.expense} onDone={() => window.history.back()} />}
      </Sheet>
      <Sheet open={!!settling} onClose={() => setSettling(undefined)} label="Settle">
        {settling && (
          <div className="flex flex-col gap-4">
            <div className="pr-12">
              <h3 className="text-[22px] leading-tight font-bold tracking-[-0.02em]">Settle {money(settling.amount, cur)}</h3>
              <p className="mt-1 text-[15px] text-ink-2">
                {nameOf(settling.from)} paid {settling.to === myName ? "you" : settling.to} back. tur only keeps track; the money moves in your own bank app.
              </p>
            </div>
            <button
              onClick={() => {
                saveExpense(trip.id, {
                  amount: settling.amount, currency: cur, category: PAYBACK, payer: settling.from, paidBy: people.userOf(settling.from),
                  split: { mode: "equal", parts: { [settling.to]: 1 } }, day: today, note: "Settled",
                });
                window.history.back();
              }}
              className={primaryButton}
            >
              Mark as settled
            </button>
          </div>
        )}
      </Sheet>
    </>
  );
}

/** One note row: who, when, where, what. */
export function NoteItem({ note, trip, showWhere = true }: { note: Note; trip: Trip; showWhere?: boolean }) {
  const { members, me } = usePeople();
  const person = note.authorId === me ? "You" : (travellerOf(trip, note.authorId, members.find((m) => m.userId === note.authorId)?.name) ?? members.find((m) => m.userId === note.authorId)?.name ?? "Someone");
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
