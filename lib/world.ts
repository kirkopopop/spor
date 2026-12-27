import type { Airport, Flight } from "./flights";
import type { groupTrips } from "./tripView";
import type { Trip } from "./types";

/** The stretch of time Overview shows, on the globe, in the numbers and in the list alike: "ahead", "all" (so far) or a year. */
export type Scope = "ahead" | "all" | (string & {});

export const scopeYear = (s: Scope) => (s === "ahead" || s === "all" ? undefined : s);

/** Ahead is booked and not yet flown; everything else is flown (a flight counts from its day). */
export function scopeFlights(flights: Flight[], scope: Scope, today: string): Flight[] {
  if (scope === "ahead") return flights.filter((f) => f.date >= today);
  const year = scopeYear(scope);
  return flights.filter((f) => f.date <= today && (!year || f.date.startsWith(year)));
}

/** Ahead is under way, planned and ideas, soonest first; otherwise the trips that ended, latest first. */
export function scopeTrips(g: ReturnType<typeof groupTrips>, scope: Scope): Trip[] {
  if (scope === "ahead") return [...g.now, ...g.upcoming, ...g.ideas];
  const year = scopeYear(scope);
  return year ? g.past.filter((t) => t.startDate.startsWith(year)) : g.past;
}

type LatLng = [number, number];
const RAD = Math.PI / 180;
const vec = ([lat, lng]: LatLng) => [Math.cos(lat * RAD) * Math.cos(lng * RAD), Math.cos(lat * RAD) * Math.sin(lng * RAD), Math.sin(lat * RAD)];

/** Points along the great circle from a to b ([lat, lng]), longitudes kept continuous. */
export function arc(a: LatLng, b: LatLng, steps = 48): LatLng[] {
  const [p, q] = [vec(a), vec(b)];
  const w = Math.acos(Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (w < 1e-6) return [a, b];
  const out: LatLng[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const s1 = Math.sin((1 - t) * w) / Math.sin(w);
    const s2 = Math.sin(t * w) / Math.sin(w);
    const [x, y, z] = [s1 * p[0] + s2 * q[0], s1 * p[1] + s2 * q[1], s1 * p[2] + s2 * q[2]];
    let lng = Math.atan2(y, x) / RAD;
    const prev = out[out.length - 1];
    if (prev) while (lng - prev[1] > 180) lng -= 360;
    if (prev) while (prev[1] - lng > 180) lng += 360;
    out.push([Math.atan2(z, Math.hypot(x, y)) / RAD, lng]);
  }
  return out;
}

export type FlightRoute = { a: Airport; b: Airport; n: number; points: LatLng[] };

/** Each pair of airports flown between, once, either way round, with how many flights it saw. */
export function flightRoutes(flights: Flight[], airports: Map<string, Airport>): FlightRoute[] {
  const seen = new Map<string, FlightRoute>();
  for (const f of flights) {
    const a = airports.get(f.from);
    const b = airports.get(f.to);
    if (!a || !b) continue;
    const key = [f.from, f.to].sort().join("-");
    const r = seen.get(key);
    if (r) r.n++;
    else seen.set(key, { a, b, n: 1, points: arc([a[4], a[5]], [b[4], b[5]]) });
  }
  return [...seen.values()];
}

/**
 * The side of the globe to face to see these places: halfway between where most of them are and
 * the middle of the two furthest apart, so one far trip is in view and not on the rim.
 */
export function facing(points: LatLng[]): LatLng | undefined {
  let far: [LatLng, LatLng] | undefined;
  let least = Infinity;
  for (const [i, a] of points.entries())
    for (const b of points.slice(i + 1)) {
      const [p, q] = [vec(a), vec(b)];
      const dot = p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      if (dot < least) [least, far] = [dot, [a, b]];
    }
  return middle([middle(points), far && middle(far)].filter((p) => p != null));
}

function middle(points: LatLng[]): LatLng | undefined {
  if (!points.length) return undefined;
  const [x, y, z] = points.map(vec).reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
  if (Math.hypot(x, y, z) < 1e-6) return undefined; // spread evenly around: no side is better
  return [Math.atan2(z, Math.hypot(x, y)) / RAD, Math.atan2(y, x) / RAD];
}
