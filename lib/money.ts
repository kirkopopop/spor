import { todayIn } from "./format";
import type { Expense, Split } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Categories offered for an expense, in this order; a trip's budget may add its own. */
export const EXPENSE_CATEGORIES = ["food", "drinks", "transport", "tickets", "stay", "shopping", "other"];

/** A split as stored: {"kind": "for" | "own"}, else even (also the first rows' {"even": true}). */
export function splitOf(raw: unknown): Split | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as { kind?: unknown; userId?: unknown };
  if (r.kind === "for" && typeof r.userId === "string") return { kind: "for", userId: r.userId };
  if (r.kind === "own") return { kind: "own" };
  return undefined;
}

/** Shared among everyone, or one person's alone. */
export const isShared = (e: Expense) => !e.split || e.split.kind === "even";

/** The trip day an expense counts on: the one picked, else the day it was added, in the trip's timezone. */
export const dayOf = (e: Expense, timeZone: string) => e.day ?? todayIn(timeZone, new Date(e.spentAt));

/** Each person's part of one expense: even among `people`, or all of it on one person. */
export function sharesOf(e: Expense, people: string[]): Map<string, number> {
  const out = new Map<string, number>();
  const s = e.split;
  if (s?.kind === "for") out.set(s.userId, e.amount);
  else if (s?.kind === "own") {
    if (e.paidBy) out.set(e.paidBy, e.amount);
  } else for (const p of people) out.set(p, e.amount / people.length);
  return out;
}

export type Balance = { userId: string; paid: number; share: number; net: number }; // net > 0: is owed money

/** What each person paid, what was theirs, and the difference. */
export function balances(expenses: Expense[], people: string[]): Balance[] {
  const paid = new Map(people.map((p) => [p, 0]));
  const share = new Map(people.map((p) => [p, 0]));
  for (const e of expenses) {
    if (e.paidBy && paid.has(e.paidBy)) paid.set(e.paidBy, paid.get(e.paidBy)! + e.amount);
    for (const [p, n] of sharesOf(e, people)) if (share.has(p)) share.set(p, share.get(p)! + n);
  }
  return people.map((userId) => {
    const pd = round2(paid.get(userId)!);
    const sh = round2(share.get(userId)!);
    return { userId, paid: pd, share: sh, net: round2(pd - sh) };
  });
}

export type Transfer = { from: string; to: string; amount: number };

/** The fewest payments that settle everyone: whoever owes most pays whoever is owed most, and so on. */
export function settleUp(bals: Balance[]): Transfer[] {
  const cents = bals.map((b) => ({ id: b.userId, c: Math.round(b.net * 100) }));
  const out: Transfer[] = [];
  for (;;) {
    const owes = cents.reduce((a, x) => (x.c < a.c ? x : a), cents[0]);
    const owed = cents.reduce((a, x) => (x.c > a.c ? x : a), cents[0]);
    if (!owes || owes.c >= -1 || owed.c <= 1) return out; // a penny of rounding settles nothing
    const c = Math.min(-owes.c, owed.c);
    out.push({ from: owes.id, to: owed.id, amount: c / 100 });
    owes.c += c;
    owed.c -= c;
  }
}

export type CategorySpend = { category: string; total: number; shared: number; individual: number };
export type Spending = { total: number; shared: number; individual: number; byCategory: CategorySpend[]; byDay: Record<string, number> };

/**
 * Where the money went: for the group (every expense in full) or for one person (their part of
 * each). Shared is what was split evenly; individual, what was one person's.
 */
export function spending(expenses: Expense[], people: string[], timeZone: string, who?: string): Spending {
  const cats = new Map<string, CategorySpend>();
  const byDay: Record<string, number> = {};
  let shared = 0;
  let individual = 0;
  for (const e of expenses) {
    const n = who ? (sharesOf(e, people).get(who) ?? 0) : e.amount;
    if (!n) continue;
    const c = cats.get(e.category) ?? { category: e.category, total: 0, shared: 0, individual: 0 };
    c.total += n;
    if (isShared(e)) {
      c.shared += n;
      shared += n;
    } else {
      c.individual += n;
      individual += n;
    }
    cats.set(e.category, c);
    const d = dayOf(e, timeZone);
    byDay[d] = (byDay[d] ?? 0) + n;
  }
  for (const d in byDay) byDay[d] = round2(byDay[d]);
  return {
    total: round2(shared + individual),
    shared: round2(shared),
    individual: round2(individual),
    byCategory: [...cats.values()]
      .map((c) => ({ ...c, total: round2(c.total), shared: round2(c.shared), individual: round2(c.individual) }))
      .sort((a, b) => b.total - a.total),
    byDay,
  };
}

/** Expenses by trip day, latest day first and latest added first within a day, with each day's total. */
export function expensesByDay(expenses: Expense[], timeZone: string) {
  const days = new Map<string, Expense[]>();
  for (const e of expenses) {
    const d = dayOf(e, timeZone);
    days.set(d, [...(days.get(d) ?? []), e]);
  }
  return [...days]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, list]) => ({
      date,
      total: round2(list.reduce((n, e) => n + e.amount, 0)),
      expenses: [...list].sort((a, b) => b.spentAt.localeCompare(a.spentAt)),
    }));
}

/** Spent on one trip day. */
export function spentOn(expenses: Expense[], date: string, timeZone: string) {
  return round2(expenses.filter((e) => dayOf(e, timeZone) === date).reduce((n, e) => n + e.amount, 0));
}
