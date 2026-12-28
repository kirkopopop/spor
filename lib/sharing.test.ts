import { describe, expect, it } from "vitest";
import { canChangeExpense, canEdit, canJoinIn, canSeeMoney } from "./access";
import { changeLines, unseen, type Change } from "./changes";
import { journalPlaces } from "./journal";
import { nowNext } from "./live";
import { balances, PAYBACK, settleUp, spending, tripPeople } from "./money";
import { isOnTrip, travellerOf } from "./places";
import type { Expense, Member, Trip } from "./types";

const members: Member[] = [
  { userId: "a", name: "Anna Berg", role: "owner", traveller: "Anna" },
  { userId: "e", name: "Ekaterina Holm", role: "editor", traveller: "Katya" },
  { userId: "v", name: "Vera", role: "viewer", traveller: null },
];
const stop = { id: "s1", time: "10:00", name: "Museum", kind: "normal" as const };
const trip = {
  id: "t", name: "Rome", stage: "memory", startDate: "2026-05-01", endDate: "2026-05-02", timezone: "Europe/Rome", currency: "EUR", people: ["Anna", "Katya", "Leo"],
  members, days: [{ id: "d1", date: "2026-05-01", title: "", city: "rome", place: "Rome", rain: [], stops: [stop, { ...stop, id: "s2", name: "Castle", time: "12:00" }] }], bookings: [], budget: [], spare: [],
} as Trip;
const exp = (x: Partial<Expense>): Expense => ({ id: Math.random().toString(), amount: 90, currency: "EUR", category: "food", spentAt: "2026-05-01T10:00:00Z", ...x });
const same = (n: number) => n;

describe("who an account is on a trip", () => {
  it("is who they said, else whoever shares their first name, else nobody", () => {
    expect(travellerOf(trip, "e")).toBe("Katya");
    expect(travellerOf({ ...trip, members: [{ userId: "x", name: "Leo Ek" }] }, "x")).toBe("Leo");
    expect(travellerOf(trip, "v")).toBeUndefined();
    expect(travellerOf({ ...trip, members: [{ userId: "x", name: "Leo Ek", traveller: "" }] }, "x")).toBeUndefined();
  });
  it("doesn't give one traveller to two accounts", () => {
    expect(travellerOf({ ...trip, members: [{ userId: "x", name: "Leo Ek" }, { userId: "y", name: "L", traveller: "Leo" }] }, "x")).toBeUndefined();
  });
  it("counts the trip for them, by account or by name", () => {
    expect([isOnTrip(trip, { id: "e", name: "Ekaterina Holm" }), isOnTrip(trip, { id: "v", name: "Vera" }), isOnTrip(trip, "Leo"), isOnTrip(trip)]).toEqual([true, false, true, true]);
  });
});

describe("money", () => {
  const people = tripPeople({ ...trip, expenses: [exp({ payer: "Ekaterina" })] }, members);
  it("has each person once, viewers left out", () => expect(people.names).toEqual(["Anna", "Katya", "Leo"]));
  it("reads expenses logged under the account's own name as the traveller's", () => {
    const b = balances([exp({ payer: "Ekaterina", split: { mode: "equal", parts: { Anna: 1, Ekaterina: 1, Katya: 1 } } })], people, same);
    expect(b.find((x) => x.name === "Katya")).toMatchObject({ paid: 90 });
    expect(b.map((x) => x.name)).toEqual(["Anna", "Katya"]);
  });
  it("settles with a payback that isn't spending", () => {
    const e = exp({ payer: "Anna", split: { mode: "equal", parts: { Anna: 1, Katya: 1 } } });
    const [t] = settleUp(balances([e], people, same));
    expect(t).toEqual({ from: "Katya", to: "Anna", amount: 45 });
    const paid = exp({ amount: 45, category: PAYBACK, payer: "Katya", split: { mode: "equal", parts: { Anna: 1 } } });
    expect(settleUp(balances([e, paid], people, same))).toEqual([]);
    expect(balances([e, paid], people, same).map((b) => [b.name, b.paid, b.share])).toEqual([["Anna", 45, 45], ["Katya", 45, 45]]);
    expect(spending([e, paid], people, "Europe/Rome", same).total).toBe(90);
  });
});

describe("what each role can do", () => {
  const t = { ...trip, viewersSeeMoney: false, members: [...members, { userId: "c", name: "C", role: "contributor" as const }] };
  const all = ["a", "e", "c", "v", undefined];
  it("plan, joining in, money", () => {
    expect(all.map((u) => canEdit(t, u))).toEqual([true, true, false, false, false]);
    expect(all.map((u) => canJoinIn(t, u))).toEqual([true, true, true, false, false]);
    expect(all.map((u) => canSeeMoney(t, u))).toEqual([true, true, true, false, false]);
    expect(canSeeMoney({ ...t, viewersSeeMoney: true }, "v")).toBe(true);
  });
  it("lets someone who joins in change only their own expense", () => {
    expect([canChangeExpense(t, "c", { createdBy: "c" }), canChangeExpense(t, "c", { createdBy: "a" }), canChangeExpense(t, "a", { createdBy: "c" }), canChangeExpense(t, "v", { createdBy: "v" })]).toEqual([true, false, true, false]);
  });
});

describe("skipped stops", () => {
  const [a, b] = trip.days[0].stops;
  it("aren't next, and aren't places you went, without making the rest misses", () => {
    expect(nowNext([{ ...a, skippedAt: "x" }, b], "09:00").next?.id).toBe("s2");
    const t = { ...trip, days: [{ ...trip.days[0], stops: [{ ...a, skippedAt: "x" }, b] }] };
    expect(journalPlaces(t).map((p) => p.went)).toEqual([false, true]);
  });
});

describe("changes", () => {
  const c = (id: number, x: Partial<Change>): Change => ({ id, at: new Date(Date.UTC(2026, 4, 1, 10, 0, id)).toISOString(), actor: "e", kind: "stop.patch", targetId: "s1", patch: {}, undoable: true, ...x });
  it("reads as one line per action, by traveller name, without ticks", () => {
    const lines = changeLines([c(1, { patch: { time: "11:00" } }), c(2, { targetId: "s2", patch: { time: "13:00" } }), c(3, { patch: { doneAt: "x" } }), c(9, { kind: "stop.delete", prev: { name: "Pub" } })], trip, "a");
    expect(lines.map((l) => `${l.who} ${l.text}`)).toEqual(["Katya deleted Pub", "Katya moved 2 stops: Museum to 11:00, and what follows"]);
    expect(lines[1].ids).toEqual([2, 1]);
  });
  it("news is what others did since you looked, still standing", () => {
    const lines = changeLines([c(1, { patch: { skippedAt: "x" } }), c(20, { actor: "a", patch: { time: "12:00" } }), c(30, { patch: { time: "12:30" }, undoneAt: "x" })], trip, "a");
    expect(unseen(lines, "2026-04-30T00:00:00Z", "a").map((l) => l.text)).toEqual(["skipped Museum"]);
    expect(unseen(lines, undefined, "a")).toEqual([]);
  });
});
