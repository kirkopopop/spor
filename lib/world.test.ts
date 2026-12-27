import { describe, expect, it } from "vitest";
import type { Airport, Flight } from "./flights";
import type { Trip } from "./types";
import { arc, facing, flightRoutes, scopeFlights, scopeTrips } from "./world";

const f = (id: string, date: string, from: string, to: string): Flight => ({ id, date, from, to, fromCountry: "DK", toCountry: "DE", km: 800 });
const flights = [f("1", "2025-05-28", "CPH", "MUC"), f("2", "2025-06-01", "MUC", "CPH"), f("3", "2026-12-21", "CPH", "MUC"), f("4", "2027-03-05", "CPH", "BLQ")];
const ids = (l: { id: string }[]) => l.map((x) => x.id);

describe("scopes", () => {
  it("splits flights into flown and still to fly", () => {
    expect(ids(scopeFlights(flights, "all", "2026-12-20"))).toEqual(["1", "2"]);
    expect(ids(scopeFlights(flights, "ahead", "2026-12-20"))).toEqual(["3", "4"]);
    expect(ids(scopeFlights(flights, "2025", "2026-12-20"))).toEqual(["1", "2"]);
    expect(ids(scopeFlights(flights, "2026", "2026-12-20"))).toEqual([]);
  });

  it("takes trips by stage ahead, by year behind", () => {
    const t = (id: string, startDate: string) => ({ id, startDate }) as Trip;
    const g = { now: [t("n", "2026-12-20")], upcoming: [t("u", "2027-03-05")], ideas: [t("i", "")], past: [t("b", "2026-11-19"), t("a", "2025-05-28")] };
    expect(ids(scopeTrips(g, "ahead"))).toEqual(["n", "u", "i"]);
    expect(ids(scopeTrips(g, "all"))).toEqual(["b", "a"]);
    expect(ids(scopeTrips(g, "2025"))).toEqual(["a"]);
  });
});

describe("on the globe", () => {
  const airports = new Map<string, Airport>([
    ["CPH", ["CPH", "Kastrup", "Copenhagen", "DK", 55.6, 12.6]],
    ["MUC", ["MUC", "Munich", "Munich", "DE", 48.4, 11.8]],
  ]);

  it("draws a route once, there and back, and skips airports it doesn't know", () => {
    const r = flightRoutes(flights, airports);
    expect(r).toHaveLength(1);
    expect(r[0].n).toBe(3);
  });

  it("keeps a route's longitudes continuous across the date line", () => {
    const p = arc([35, 140], [37, -122]);
    expect(p.slice(1).every((x, i) => Math.abs(x[1] - p[i][1]) < 90)).toBe(true);
  });

  it("faces the middle of the places, across the date line too", () => {
    expect(facing([])).toBeUndefined();
    const [lat, lng] = facing([[0, 170], [0, -170]])!;
    expect(lat).toBeCloseTo(0);
    expect(Math.abs(lng)).toBeCloseTo(180);
  });
});
