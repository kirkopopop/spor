import { todayIn } from "./format";
import { travellerOf } from "./places";
import type { Expense, Member, Split, Trip } from "./types";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Money handed back to settle up. It moves the balance but nothing was spent, so totals leave it out. */
export const PAYBACK = "payback";
export const isPayback = (e: Pick<Expense, "category">) => e.category === PAYBACK;

/** The categories an expense can have, always these: what kind of spending, not where or what exactly. */
export const CATEGORIES = [
  { key: "food", label: "Food", icon: "🍔" },
  { key: "drinks", label: "Drinks", icon: "🍺" },
  { key: "transport", label: "Transport", icon: "🚆" },
  { key: "tickets", label: "Tickets", icon: "🎟️" },
  { key: "stay", label: "Stay", icon: "🛏️" },
  { key: "shopping", label: "Shopping", icon: "🛍️" },
  { key: "other", label: "Other", icon: "•" },
] as const;
export type Category = (typeof CATEGORIES)[number]["key"];

// Budget lines and older expenses may use other words; each counts under one of the seven.
const ALIAS: Record<string, Category> = { flights: "transport", flight: "transport", travel: "transport", hotel: "stay", gifts: "shopping", activities: "tickets" };
export const categoryOf = (c: string): Category => (CATEGORIES.some((x) => x.key === c) ? (c as Category) : (ALIAS[c] ?? "other"));
export const categoryInfo = (c: string) => CATEGORIES.find((x) => x.key === categoryOf(c))!;

/** The trip day an expense counts on: the one picked, else the day it was added, in the trip's timezone. */
export const dayOf = (e: Expense, timeZone: string) => e.day ?? todayIn(timeZone, new Date(e.spentAt));

/**
 * Who's who in a trip's money: everyone by first name, the travellers without the app included.
 * App accounts map onto the traveller they are, so "Ekaterina"'s account and Katya's expenses are one person.
 */
export type People = { names: string[]; canon: (name: string) => string; nameOfUser: (userId?: string) => string | undefined; userOf: (name?: string) => string | undefined };

export function tripPeople(trip: Pick<Trip, "people" | "expenses" | "members">, members: Member[]): People {
  const first = (s: string) => s.trim().split(/\s+/)[0] ?? s;
  const byUser = new Map(members.map((m) => [m.userId, first(travellerOf({ ...trip, members }, m.userId) ?? m.name)]));
  // An expense logged under an account's own name, before it was known who that is.
  const own = new Map(members.map((m) => [first(m.name).toLowerCase(), byUser.get(m.userId)!]));
  const listed = new Set(trip.people.map((p) => first(p).toLowerCase()));
  const canon = (n: string) => (listed.has(n.toLowerCase()) ? n : (own.get(n.toLowerCase()) ?? n));
  const names: string[] = [];
  const add = (n?: string) => n && !names.some((x) => x.toLowerCase() === n.toLowerCase()) && names.push(n);
  trip.people.forEach((p) => add(first(p)));
  // Someone following along isn't part of the money.
  members.forEach((m) => (m.role !== "viewer" && m.traveller !== "" ? add(byUser.get(m.userId)) : undefined));
  for (const e of trip.expenses ?? []) {
    if (e.payer) add(canon(e.payer));
    if (e.split && "parts" in e.split) Object.keys(e.split.parts).forEach((n) => add(canon(n)));
  }
  return {
    names,
    canon,
    nameOfUser: (id) => (id ? byUser.get(id) : undefined),
    userOf: (name) => (name ? [...byUser].find(([, n]) => n.toLowerCase() === name.toLowerCase())?.[0] : undefined),
  };
}

/** A split as stored. Old shapes ({"even": true}, {"kind": "for" | "own"}) are read by partsOf. */
export function splitOf(raw: unknown): Expense["split"] {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as { mode?: unknown; parts?: unknown; kind?: unknown; userId?: unknown };
  if (typeof r.mode === "string" && ["equal", "exact", "percent", "shares"].includes(r.mode) && r.parts && typeof r.parts === "object") {
    const parts: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.parts as Record<string, unknown>)) if (typeof v === "number" && v >= 0) parts[k] = v;
    return { mode: r.mode as Split["mode"], parts };
  }
  if (r.kind === "for" && typeof r.userId === "string") return { kind: "for", userId: r.userId };
  if (r.kind === "own") return { kind: "own" };
  return undefined;
}

/** Who paid, by name. */
export const payerOf = (e: Expense, people: People) => (e.payer && people.canon(e.payer)) ?? people.nameOfUser(e.paidBy);

/**
 * Each person's part of an expense, in its own currency. Kept exact (a third is a third), so totals
 * over many expenses don't drift a penny towards whoever is listed first; screens round.
 */
export function partsOf(e: Expense, people: People): Map<string, number> {
  const s = e.split;
  let weights: [string, number][];
  if (!s || ("kind" in s && s.kind === "even")) weights = people.names.map((n) => [n, 1]);
  else if ("kind" in s) {
    const who = s.kind === "for" ? people.nameOfUser(s.userId) : payerOf(e, people);
    weights = who ? [[who, 1]] : people.names.map((n) => [n, 1]);
  } else {
    const by = new Map<string, number>();
    for (const [k, v] of Object.entries(s.parts)) if (v > 0) by.set(people.canon(k), (by.get(people.canon(k)) ?? 0) + v);
    const entries = [...by];
    weights = s.mode === "equal" ? entries.map(([k]) => [k, 1]) : entries;
  }
  const sum = weights.reduce((n, [, w]) => n + w, 0);
  return new Map(sum > 0 ? weights.map(([k, w]) => [k, (e.amount * w) / sum]) : []);
}

/** Shared among several, or one person's alone. */
export const isShared = (e: Expense, people: People) => partsOf(e, people).size > 1;

/**
 * How far a split is from adding up, in the split's own unit: amount for exact, percent for
 * percent. Zero when it adds up (equal and shares always do, given anyone at all).
 */
export function splitGap(split: Split, amount: number): number {
  const sum = Object.values(split.parts).reduce((n, v) => n + v, 0);
  if (split.mode === "exact") return round2(amount - sum);
  if (split.mode === "percent") return round2(100 - sum);
  return sum > 0 ? 0 : 1;
}

/** Converts an expense's amount (or a part of it) into the summary's currency. */
export type ToShown = (amount: number, e: Expense) => number;

export type Balance = { name: string; paid: number; share: number; net: number }; // net > 0: is owed money

/** What each person paid, what was theirs, and the difference, in the summary's currency. */
export function balances(expenses: Expense[], people: People, shown: ToShown): Balance[] {
  const paid = new Map<string, number>();
  const share = new Map<string, number>();
  for (const e of expenses) {
    const p = payerOf(e, people);
    if (p) paid.set(p, (paid.get(p) ?? 0) + shown(e.amount, e));
    // Money handed back takes from what the other had paid; nobody's share of the trip grows.
    const to = isPayback(e) ? paid : share;
    for (const [n, a] of partsOf(e, people)) to.set(n, (to.get(n) ?? 0) + (isPayback(e) ? -1 : 1) * shown(a, e));
  }
  const names = [...people.names, ...[...paid.keys(), ...share.keys()].filter((n) => !people.names.includes(n))];
  return names
    .map((name) => {
      const pd = round2(paid.get(name) ?? 0);
      const sh = round2(share.get(name) ?? 0);
      return { name, paid: pd, share: sh, net: round2(pd - sh) };
    })
    .filter((b) => b.paid || b.share);
}

export type Transfer = { from: string; to: string; amount: number };

/** The fewest payments that settle everyone: whoever owes most pays whoever is owed most, and so on. */
export function settleUp(bals: Balance[]): Transfer[] {
  const cents = bals.map((b) => ({ id: b.name, c: Math.round(b.net * 100) }));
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

export type CategorySpend = { category: Category; total: number; shared: number; individual: number };
export type Spending = { total: number; shared: number; individual: number; byCategory: CategorySpend[]; byDay: Record<string, number> };

/**
 * Where the money went, in the summary's currency: for the group (every expense in full) or for one
 * person (their part of each). Shared is what several people split; individual, what was one person's.
 */
export function spending(expenses: Expense[], people: People, timeZone: string, shown: ToShown, who?: string): Spending {
  const cats = new Map<Category, CategorySpend>();
  const byDay: Record<string, number> = {};
  let shared = 0;
  let individual = 0;
  for (const e of expenses) {
    if (isPayback(e)) continue;
    const parts = partsOf(e, people);
    const own = who ? parts.get(who) : e.amount;
    if (!own) continue;
    const n = shown(own, e);
    const key = categoryOf(e.category);
    const c = cats.get(key) ?? { category: key, total: 0, shared: 0, individual: 0 };
    c.total += n;
    if (parts.size > 1) {
      c.shared += n;
      shared += n;
    } else {
      c.individual += n;
      individual += n;
    }
    cats.set(key, c);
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

/** The budget planned per category, its lines folded into the seven. */
export function plannedByCategory(budget: Trip["budget"]): Partial<Record<Category, number>> {
  const out: Partial<Record<Category, number>> = {};
  for (const b of budget) out[categoryOf(b.category)] = (out[categoryOf(b.category)] ?? 0) + b.planned;
  return out;
}

/** Expenses by trip day, latest day first and latest added first within a day, with each day's total. */
export function expensesByDay(expenses: Expense[], timeZone: string, shown: ToShown) {
  const days = new Map<string, Expense[]>();
  for (const e of expenses) {
    const d = dayOf(e, timeZone);
    days.set(d, [...(days.get(d) ?? []), e]);
  }
  return [...days]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, list]) => ({
      date,
      total: round2(list.reduce((n, e) => n + (isPayback(e) ? 0 : shown(e.amount, e)), 0)),
      expenses: [...list].sort((a, b) => b.spentAt.localeCompare(a.spentAt)),
    }));
}

/** Spent on one trip day, in the expenses' own amounts (the Today card, one currency in practice). */
export function spentOn(expenses: Expense[], date: string, timeZone: string) {
  return round2(expenses.filter((e) => !isPayback(e) && dayOf(e, timeZone) === date).reduce((n, e) => n + e.amount, 0));
}
