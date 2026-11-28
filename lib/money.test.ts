import { describe, expect, it } from "vitest";
import {
  balances, categoryOf, dayOf, expensesByDay, partsOf, plannedByCategory, settleUp, spending, spentOn, splitGap, splitOf, tripPeople,
  type ToShown,
} from "./money";
import type { Expense, Split } from "./types";

const TZ = "Europe/London";
const same: ToShown = (a) => a;
const both: Split = { mode: "equal", parts: { K: 1, D: 1 } };
const k: Split = { mode: "equal", parts: { K: 1 } };
let n = 0;
const e = (day: string, amount: number, payer: string, split: Split, category: string): Expense => ({
  id: String(++n), amount, currency: "GBP", category, payer, split, day, spentAt: `${day}T12:00:${String(n % 60).padStart(2, "0")}Z`,
});
const people = tripPeople({ people: ["K", "D"], expenses: [] }, []);

// A real four-day trip for two (amounts only): what was split, what was one person's.
const trip: Expense[] = [
  ["2025-11-19", 175, "K", both, "food"], ["2025-11-19", 14.4, "K", k, "transport"], ["2025-11-19", 8.65, "K", k, "drinks"],
  ["2025-11-19", 14, "K", k, "food"], ["2025-11-19", 9.5, "K", k, "food"], ["2025-11-19", 4.59, "K", k, "transport"],
  ["2025-11-19", 35.5, "K", k, "other"], ["2025-11-19", 3.2, "K", k, "food"],
  ["2025-11-20", 83.05, "D", both, "food"], ["2025-11-20", 51.75, "D", both, "drinks"], ["2025-11-20", 30.12, "D", both, "tickets"],
  ["2025-11-20", 44.6, "D", both, "drinks"], ["2025-11-20", 46.43, "D", both, "food"], ["2025-11-20", 22.46, "K", both, "food"],
  ["2025-11-20", 9, "K", both, "drinks"], ["2025-11-20", 19, "K", both, "drinks"], ["2025-11-20", 13.95, "D", both, "transport"],
  ["2025-11-20", 4.59, "K", k, "transport"], ["2025-11-20", 4.9, "K", k, "transport"], ["2025-11-20", 46, "K", k, "shopping"],
  ["2025-11-20", 64, "K", k, "shopping"], ["2025-11-20", 10, "K", k, "other"], ["2025-11-20", 16.97, "D", both, "drinks"],
  ["2025-11-20", 31.67, "D", both, "drinks"], ["2025-11-20", 17.33, "D", both, "other"],
  ["2025-11-21", 70, "K", both, "tickets"], ["2025-11-21", 160, "K", both, "stay"], ["2025-11-21", 20, "K", both, "other"],
  ["2025-11-21", 66.99, "D", both, "food"], ["2025-11-21", 25, "K", both, "food"], ["2025-11-21", 45, "K", both, "transport"],
  ["2025-11-21", 19, "K", both, "food"], ["2025-11-21", 20.37, "K", both, "food"], ["2025-11-21", 39.4, "D", both, "drinks"],
  ["2025-11-21", 12, "D", both, "drinks"], ["2025-11-21", 14, "D", both, "food"], ["2025-11-21", 6, "D", both, "food"],
  ["2025-11-21", 10.5, "D", both, "drinks"],
  ["2025-11-22", 55, "K", both, "other"], ["2025-11-22", 62.15, "D", both, "food"], ["2025-11-22", 15, "K", both, "transport"],
  ["2025-11-22", 10, "K", both, "transport"], ["2025-11-22", 18.56, "K", both, "food"],
].map(([day, amount, by, split, cat]) => e(day as string, amount as number, by as string, split as Split, cat as string));

describe("balances and settling up", () => {
  it("matches the trip's own sums: paid, share, and who owes whom", () => {
    expect(balances(trip, people, same)).toEqual([
      { name: "K", paid: 902.72, share: 834.48, net: 68.24 },
      { name: "D", paid: 546.91, share: 615.15, net: -68.24 },
    ]);
    expect(settleUp(balances(trip, people, same))).toEqual([{ from: "D", to: "K", amount: 68.24 }]);
  });

  it("settles a bigger group in the fewest payments", () => {
    const four = tripPeople({ people: ["A", "B", "C", "X"], expenses: [] }, []);
    const all: Split = { mode: "equal", parts: { A: 1, B: 1, C: 1, X: 1 } };
    const ex = [e("2026-12-21", 120, "A", all, "stay"), e("2026-12-21", 40, "B", all, "food")];
    expect(settleUp(balances(ex, four, same))).toEqual([
      { from: "C", to: "A", amount: 40 },
      { from: "X", to: "A", amount: 40 },
    ]);
  });

  it("converts each expense into the summary's currency", () => {
    const eur = { ...e("2026-12-21", 100, "D", both, "food"), currency: "EUR" };
    const toGbp: ToShown = (a, x) => (x.currency === "EUR" ? a * 0.85 : a);
    expect(balances([eur], people, toGbp)).toEqual([
      { name: "K", paid: 0, share: 42.5, net: -42.5 },
      { name: "D", paid: 85, share: 42.5, net: 42.5 },
    ]);
  });
});

describe("splits", () => {
  it("equal among the people named, travellers without the app too", () => {
    const x = e("2026-12-21", 90, "K", { mode: "equal", parts: { K: 1, Oscar: 1, Emilia: 1 } }, "tickets");
    expect([...partsOf(x, people)]).toEqual([["K", 30], ["Oscar", 30], ["Emilia", 30]]);
  });

  it("exact amounts, percentages and shares", () => {
    expect([...partsOf(e("2026-12-21", 50, "K", { mode: "exact", parts: { K: 20, D: 30 } }, "food"), people)]).toEqual([["K", 20], ["D", 30]]);
    expect([...partsOf(e("2026-12-21", 80, "K", { mode: "percent", parts: { K: 25, D: 75 } }, "food"), people)]).toEqual([["K", 20], ["D", 60]]);
    // A couple and one person: shares 2 and 1.
    expect([...partsOf(e("2026-12-21", 90, "K", { mode: "shares", parts: { "K+T": 2, Masha: 1 } }, "food"), people)]).toEqual([["K+T", 60], ["Masha", 30]]);
  });

  it("says how far a split is from adding up", () => {
    expect(splitGap({ mode: "exact", parts: { K: 20, D: 25 } }, 50)).toBe(5);
    expect(splitGap({ mode: "percent", parts: { K: 60, D: 40 } }, 50)).toBe(0);
    expect(splitGap({ mode: "shares", parts: {} }, 50)).toBe(1);
  });

  it("reads splits saved before named people", () => {
    const ppl = tripPeople({ people: [], expenses: [] }, [{ userId: "u1", name: "Kirill Petrov" }, { userId: "u2", name: "Tanya" }]);
    const old = (split: Expense["split"]): Expense => ({ id: "o", amount: 10, currency: "EUR", category: "food", paidBy: "u1", split, spentAt: "2026-12-21T10:00:00Z" });
    expect([...partsOf(old(undefined), ppl)]).toEqual([["Kirill", 5], ["Tanya", 5]]);
    expect([...partsOf(old({ kind: "for", userId: "u2" }), ppl)]).toEqual([["Tanya", 10]]);
    expect([...partsOf(old({ kind: "own" }), ppl)]).toEqual([["Kirill", 10]]);
    expect(splitOf({ even: true })).toBeUndefined();
    expect(splitOf({ mode: "exact", parts: { A: 3, B: "x" } })).toEqual({ mode: "exact", parts: { A: 3 } });
  });

});

describe("people", () => {
  it("are the trip's travellers, app accounts by first name, and anyone named on an expense", () => {
    const p = tripPeople(
      { people: ["Kirill", "Tanya", "Oscar"], expenses: [e("2026-12-21", 5, "Masha", { mode: "equal", parts: { Masha: 1, Mark: 1 } }, "food")] },
      [{ userId: "u1", name: "Kirill Petrov" }, { userId: "u3", name: "Lena" }],
    );
    expect(p.names).toEqual(["Kirill", "Tanya", "Oscar", "Lena", "Masha", "Mark"]);
    expect(p.nameOfUser("u1")).toBe("Kirill");
  });
});

describe("spending", () => {
  it("for the group: total, shared and individual, by category and by day", () => {
    const s = spending(trip, people, TZ, same);
    expect(s).toMatchObject({ total: 1449.63, shared: 1230.3, individual: 219.33 });
    expect(s.byCategory[0]).toEqual({ category: "food", total: 585.71, shared: 559.01, individual: 26.7 });
    expect(s.byCategory.find((c) => c.category === "shopping")).toEqual({ category: "shopping", total: 110, shared: 0, individual: 110 });
    expect(s.byDay).toEqual({ "2025-11-19": 264.84, "2025-11-20": 515.82, "2025-11-21": 508.26, "2025-11-22": 160.71 });
  });

  it("for one person: their part of each expense", () => {
    expect(spending(trip, people, TZ, same, "D")).toMatchObject({ total: 615.15, shared: 615.15, individual: 0 });
    expect(spending(trip, people, TZ, same, "K")).toMatchObject({ total: 834.48, individual: 219.33 });
  });
});

describe("categories", () => {
  it("are always the seven; other words count under one of them", () => {
    expect(categoryOf("flights")).toBe("transport");
    expect(categoryOf("gifts")).toBe("shopping");
    expect(categoryOf("Bad Tölz lunch")).toBe("other");
    expect(plannedByCategory([{ category: "flights", label: "SAS", planned: 50 }, { category: "transport", label: "Trains", planned: 110 }])).toEqual({ transport: 160 });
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
    expect(expensesByDay(trip, TZ, same).map((d) => [d.date, d.total, d.expenses.length])).toEqual([
      ["2025-11-22", 160.71, 5],
      ["2025-11-21", 508.26, 13],
      ["2025-11-20", 515.82, 17],
      ["2025-11-19", 264.84, 8],
    ]);
  });
});
