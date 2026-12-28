import { describe, expect, it } from "vitest";
import { lateFrom, shiftDay } from "./shift";
import type { Stop } from "./types";

const s = (id: string, time: string, x: Partial<Stop> = {}): Stop => ({ id, time, name: id, kind: "normal", ...x });
const day = [s("a", "09:00"), s("b", "10:00"), s("c", "11:00"), s("train", "12:40", { kind: "fixed", go: { mode: "walk", min: 10 } }), s("d", "15:00")];

describe("moving part of a day", () => {
  it("moves what follows, up to the next fixed stop, and leaves the rest alone", () => {
    const r = shiftDay(day, "b", 30, true);
    expect(r.moves.map((m) => [m.stop.id, m.to])).toEqual([["b", "10:30"], ["c", "11:30"]]);
    expect([r.until?.id, r.short, r.impossible]).toEqual(["train", 0, false]);
  });
  it("moves one stop alone", () => expect(shiftDay(day, "b", 30, false).moves).toHaveLength(1));
  it("says how late you'd be for the fixed stop, travel and slack included", () => {
    expect(shiftDay(day, "b", 90, true).short).toBe(15); // c at 12:30, but leave by 12:15
  });
  it("skips over stops already done or skipped", () => {
    const d = [s("a", "09:00"), s("b", "10:00", { skippedAt: "x" }), s("c", "11:00", { doneAt: "x" }), s("e", "12:00")];
    expect(shiftDay(d, "a", 15, true).moves.map((m) => m.stop.id)).toEqual(["a", "e"]);
  });
  it("never moves a fixed stop, ahead of the one before, or into the next morning", () => {
    expect(shiftDay(day, "train", 15, true).impossible).toBe(true);
    expect(shiftDay(day, "b", -90, false).impossible).toBe(true);
    expect(shiftDay([s("x", "04:30")], "x", 60, false).impossible).toBe(true);
    expect(shiftDay([s("x", "23:50")], "x", 15, false).moves[0].to).toBe("00:05");
  });
  it("starts running late at the next stop, unless that one is fixed", () => {
    expect(lateFrom(day, "09:30")?.id).toBe("b");
    expect(lateFrom(day, "12:00")).toBeUndefined();
    expect(lateFrom(day, "16:00")).toBeUndefined();
  });
});
