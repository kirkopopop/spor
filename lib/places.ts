import { destinationOf } from "./destination";
import type { Trip } from "./types";

/** A country or city someone has been to: logged by hand (with an id) or counted from a trip. */
export type Place = {
  id?: string;
  userId?: string;
  kind: "country" | "city";
  country: string; // ISO 3166 alpha-2
  name: string;
  lat?: number;
  lng?: number;
  fromTrip?: string; // the trip's name, when it was counted from one
  fromFlight?: boolean; // a country flown to (lib/flights.ts)
};

export type Been = { countries: Set<string>; cities: Place[] };

const titleCase = (slug: string) => slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const first = (name: string) => name.trim().split(/\s+/)[0].toLowerCase();

/** A trip lists people by first name ("Kirill"); an account often has the full one ("Kirill Kopytov"). */
export const samePerson = (a: string, b: string) => first(a) === first(b);

/** Someone, by account when we know it (the trip then says which traveller they are) or by name. */
export type Person = string | { id?: string; name?: string };

/**
 * Which of a trip's people an account is: who they said they are, or, until they say, whoever
 * shares their first name. Nobody when they follow along without travelling.
 */
export function travellerOf(trip: Pick<Trip, "people" | "members">, userId?: string, name?: string): string | undefined {
  const m = trip.members?.find((x) => x.userId === userId);
  if (m?.traveller === "") return undefined;
  const said = m?.traveller && trip.people.find((p) => samePerson(p, m.traveller!));
  if (said) return said;
  const known = m?.name || name;
  const same = known ? trip.people.find((p) => samePerson(p, known)) : undefined;
  // Two people can share a first name: not if someone else already said it's them.
  return same && trip.members?.some((x) => x !== m && x.traveller && samePerson(x.traveller, same)) ? undefined : same;
}

export function isOnTrip(trip: Pick<Trip, "people" | "members">, who?: Person): boolean {
  if (!who) return true;
  if (typeof who === "string") return trip.people.some((p) => samePerson(p, who));
  return who.name === undefined && !who.id ? true : !!travellerOf(trip, who.id, who.name);
}

/**
 * What a person's ended trips add: each trip's country and every city it stayed in, with a dot
 * where a stop that day has a place. A trip counts only for the people on it.
 */
export function tripPlaces(trips: Trip[], today: string, who?: Person): Place[] {
  const out: Place[] = [];
  for (const t of trips) {
    const ended = t.stage === "memory" || (!!t.endDate && t.endDate < today);
    const country = destinationOf(t).country;
    if (!ended || !isOnTrip(t, who) || !country) continue;
    out.push({ kind: "country", country, name: country, fromTrip: t.name });
    const seen = new Set<string>();
    for (const d of t.days) {
      if (!d.city || seen.has(d.city)) continue;
      seen.add(d.city);
      const at = d.stops.find((s) => s.lat != null && s.lng != null && !s.offMap);
      out.push({ kind: "city", country, name: titleCase(d.city), lat: at?.lat, lng: at?.lng, fromTrip: t.name });
    }
  }
  return out;
}

/** Everywhere one person has been: what they logged plus their ended trips, each place once. */
export function beenBy(userId: string | undefined, logged: Place[], fromTrips: Place[]): Been {
  const mine = logged.filter((p) => p.userId === userId);
  const cities: Place[] = [];
  for (const p of [...mine, ...fromTrips]) {
    if (p.kind === "city" && !cities.some((c) => c.country === p.country && sameName(c.name, p.name))) cities.push(p);
  }
  // A city's country counts even when the country wasn't logged on its own.
  const countries = new Set([...mine, ...fromTrips].map((p) => p.country));
  return { countries, cities };
}
