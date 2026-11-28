import { describe, expect, it } from "vitest";
import { balances, dayOf, expensesByDay, settleUp, sharesOf, spending, spentOn, splitOf } from "./money";
import type { Expense, Split } from "./types";

const TZ = "Europe/London";
const even: Split = { kind: "even" };
const own: Split = { kind: "own" };
let n = 0;
const e = (day: string, amount: number, paidBy: string, split: Split, category: string): Expense => ({
  id: String(++n), amount, currency: "GBP", category, paidBy, split, day, spentAt: `${day}T12:00:${String(n % 60).padStart(2, "0")}Z`,
});

// A real four-day trip for two (amounts only): what was split, what was one person's.
const trip: Expense[] = [
  ["2025-11-19", 175, "k", even, "food"], ["2025-11-19", 14.4, "k", own, "transport"], ["2025-11-19", 8.65, "k", own, "drinks"],
  ["2025-11-19", 14, "k", own, "food"], ["2025-11-19", 9.5, "k", own, "food"], ["2025-11-19", 4.59, "k", own, "transport"],
  ["2025-11-19", 35.5, "k", own, "other"], ["2025-11-19", 3.2, "k", own, "food"],
  ["2025-11-20", 83.05, "d", even, "food"], ["2025-11-20", 51.75, "d", even, "drinks"], ["2025-11-20", 30.12, "d", even, "tickets"],
  ["2025-11-20", 44.6, "d", even, "drinks"], ["2025-11-20", 46.43, "d", even, "food"], ["2025-11-20", 22.46, "k", even, "food"],
  ["2025-11-20", 9, "k", even, "drinks"], ["2025-11-20", 19, "k", even, "drinks"], ["2025-11-20", 13.95, "d", even, "transport"],
  ["2025-11-20", 4.59, "k", own, "transport"], ["2025-11-20", 4.9, "k", own, "transport"], ["2025-11-20", 46, "k", own, "shopping"],
  ["2025-11-20", 64, "k", own, "shopping"], ["2025-11-20", 10, "k", own, "other"], ["2025-11-20", 16.97, "d", even, "drinks"],
  ["2025-11-20", 31.67, "d", even, "drinks"], ["2025-11-20", 17.33, "d", even, "other"],
  ["2025-11-21", 70, "k", even, "tickets"], ["2025-11-21", 160, "k", even, "stay"], ["2025-11-21", 20, "k", even, "other"],
  ["2025-11-21", 66.99, "d", even, "food"], ["2025-11-21", 25, "k", even, "food"], ["2025-11-21", 45, "k", even, "transport"],
  ["2025-11-21", 19, "k", even, "food"], ["2025-11-21", 20.37, "k", even, "food"], ["2025-11-21", 39.4, "d", even, "drinks"],
  ["2025-11-21", 12, "d", even, "drinks"], ["2025-11-21", 14, "d", even, "food"], ["2025-11-21", 6, "d", even, "food"],
  ["2025-11-21", 10.5, "d", even, "drinks"],
  ["2025-11-22", 55, "k", even, "other"], ["2025-11-22", 62.15, "d", even, "food"], ["2025-11-22", 15, "k", even, "transport"],
  ["2025-11-22", 10, "k", even, "transport"], ["2025-11-22", 18.56, "k", even, "food"],
].map(([day, amount, by, split, cat]) => e(day as string, amount as number, by as string, split as Split, cat as string));
const people = ["k", "d"];

describe("balances and settling up", () => {
  it("matches the trip's own sums: paid, share, and who owes whom", () => {
    expect(balances(trip, people)).toEqual([
      { userId: "k", paid: 902.72, share: 834.48, net: 68.24 },
      { userId: "d", paid: 546.91, share: 615.15, net: -68.24 },
    ]);
    expect(settleUp(balances(trip, people))).toEqual([{ from: "d", to: "k", amount: 68.24 }]);
  });

  it("settles a bigger group in the fewest payments", () => {
    const four = ["a", "b", "c", "x"];
    const ex = [e("2026-12-21", 120, "a", even, "stay"), e("2026-12-21", 40, "b", even, "food")];
    const t = settleUp(balances(ex, four));
    expect(t).toEqual([
      { from: "c", to: "a", amount: 40 },
      { from: "x", to: "a", amount: 40 },
    ]);
  });

  it("puts all of it on one person, or on whoever paid", () => {
    expect([...sharesOf(e("2026-12-21", 30, "a", { kind: "for", userId: "b" }, "food"), ["a", "b"])]).toEqual([["b", 30]]);
    expect([...sharesOf(e("2026-12-21", 30, "a", own, "food"), ["a", "b"])]).toEqual([["a", 30]]);
    expect(settleUp(balances([e("2026-12-21", 30, "a", own, "food")], ["a", "b"]))).toEqual([]);
  });
});

describe("spending", () => {
  it("for the group: total, shared and individual, by category and by day", () => {
    const s = spending(trip, people, TZ);
    expect(s).toMatchObject({ total: 1449.63, shared: 1230.3, individual: 219.33 });
    expect(s.byCategory[0]).toEqual({ category: "food", total: 585.71, shared: 559.01, individual: 26.7 });
    expect(s.byCategory.find((c) => c.category === "shopping")).toEqual({ category: "shopping", total: 110, shared: 0, individual: 110 });
    expect(s.byDay).toEqual({ "2025-11-19": 264.84, "2025-11-20": 515.82, "2025-11-21": 508.26, "2025-11-22": 160.71 });
  });

  it("for one person: their part of each expense", () => {
    expect(spending(trip, people, TZ, "d")).toMatchObject({ total: 615.15, shared: 615.15, individual: 0 });
    expect(spending(trip, people, TZ, "k")).toMatchObject({ total: 834.48, individual: 219.33 });
  });
});

describe("days", () => {
  it("counts an expense on its picked day, else the day it was added there", () => {
    const added: Expense = { id: "x", amount: 4, currency: "EUR", category: "food", spentAt: "2026-12-21T23:30:00Z" };
    expect(dayOf(added, "Europe/Berlin")).toBe("2026-12-22");
    expect(dayOf({ ...added, day: "2026-12-21" }, "Europe/Berlin")).toBe("2026-12-21");
    expect(spentOn([added], "2026-12-22", "Europe/Berlin")).toBe(4);
  });

  it("lists by day, latest first, with each day's total", () => {
    const g = expensesByDay(trip, TZ);
    expect(g.map((d) => [d.date, d.total, d.expenses.length])).toEqual([
      ["2025-11-22", 160.71, 5],
      ["2025-11-21", 508.26, 13],
      ["2025-11-20", 515.82, 17],
      ["2025-11-19", 264.84, 8],
    ]);
  });
});

describe("splitOf", () => {
  it("reads what's stored, the first rows' even flag included", () => {
    expect(splitOf({ even: true })).toBeUndefined();
    expect(splitOf({ kind: "own" })).toEqual({ kind: "own" });
    expect(splitOf({ kind: "for", userId: "b" })).toEqual({ kind: "for", userId: "b" });
    expect(splitOf(null)).toBeUndefined();
  });
});
