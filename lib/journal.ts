import type { Day, Stop, Trip } from "./types";
import { dayMinute } from "./ops";

/** Stars, picks and photos of a trip, as the Memory tab shows them. */
export type Rating = { stopId: string; userId: string; stars: number; comment?: string };
export type AwardKey = "meal" | "drink" | "moment" | "surprise" | "never";
export type Award = { award: AwardKey; userId: string; stopId: string };
export type Photo = {
  id: string; day: string; stopId?: string; takenAt?: string; star: boolean; width: number; height: number;
  by?: string; // who added it
  small?: string; full?: string; // links to the pictures, good for a while
};

export type PlaceKind = "eat" | "drink" | "do" | "stay";
export const PLACE_KINDS: { key: PlaceKind; label: string }[] = [
  { key: "eat", label: "Eat" },
  { key: "drink", label: "Drink" },
  { key: "do", label: "See & do" },
  { key: "stay", label: "Stay" },
];
export const AWARDS: { key: AwardKey; label: string; kind?: PlaceKind }[] = [
  { key: "meal", label: "Best meal", kind: "eat" },
  { key: "drink", label: "Best drink", kind: "drink" },
  { key: "moment", label: "Best moment" },
  { key: "surprise", label: "Biggest surprise" },
  { key: "never", label: "Never again" },
];

/** Somewhere you went (or meant to): one or more stops, since a hotel is a stop every time you're back. */
export type JournalPlace = { stop: Stop; stops: Stop[]; day: Day; name: string; kind: PlaceKind; went: boolean };

const STAY = /\b(hotel|inn|hostel|airbnb|apartment|guesthouse|doubletree|maldron)\b/i;
const ERRAND = /^(land at|land |pick up|back |taxi to|arrive|at .*airport|.*airport, bag|home\b|pack up|set off|settle in)|\bcollect\b|: (bags|bed|rest|check)|\b(drop|collect) the bags\b|\b(at home|to bed|at the airport|top-up)\b|^cook/i;
const EAT = /^(lunch|dinner|brunch|breakfast|noodles|fish and chips|coffee|café|cafe)\b|\b(coffee|restaurant|burgers?|pizza|food hall)\b/i;
const DRINK = /^nightcap\b|\b(pub|bars?|cocktails?|guinness|gl[uü]hwein|beers?)\b/i;

const hotel = (s: Stop) => s.name.replace(/^back (to|at) (the )?/i, "").replace(/^taxi to (the )?/i, "").split(/[:,]/)[0].trim();

function kindOf(s: Stop): PlaceKind {
  if (EAT.test(s.name)) return "eat";
  // "The Clutha" doesn't say what it is; the plan's first words do ("Old riverside pub…").
  if (DRINK.test(s.name) || /\b(pub|bars?)\b/i.test((s.body ?? "").slice(0, 60))) return "drink";
  return "do";
}

/** "Dinner at Heard Covent Garden, 33–35 Wellington St" → "Heard Covent Garden" */
export function placeName(name: string) {
  const short = name
    .replace(/^(dinner|lunch|brunch|breakfast|fish and chips|noodles|nightcap|one cocktail|£\d+ guinness) (at|in) (the )?/i, "")
    .replace(/ on the way back$/i, "")
    .replace(/: [a-z].*$/, "")
    .replace(/: T-shirts.*$/, "");
  const [head, ...rest] = short.split(", ");
  return rest.length && !/market$/i.test(head) ? head : short;
}

/** A day someone ticked on. */
export const isRecorded = (day: Day) => day.stops.some((s) => !s.journey && s.doneAt);
/** Reached: ticked on a recorded day, or planned on a day nobody recorded; never one that was skipped. */
export const wentTo = (day: Day, s: Stop) => !s.skippedAt && (!isRecorded(day) || !!s.doneAt);

/**
 * The places of a trip, in order: stops that are somewhere, not errands or journeys, each hotel
 * once. Went: ticked, or on a day nobody ticked anything, as planned.
 */
export function journalPlaces(trip: Trip): JournalPlace[] {
  const out: JournalPlace[] = [];
  for (const day of trip.days) {
    for (const s of day.stops) {
      if (s.journey) continue;
      const went = wentTo(day, s);
      if (STAY.test(s.name)) {
        const word = hotel(s).split(/\s+/)[0].toLowerCase();
        const seen = out.find((p) => p.kind === "stay" && p.name.toLowerCase().startsWith(word));
        if (seen) {
          seen.stops.push(s);
          seen.went ||= went;
        } else out.push({ stop: s, stops: [s], day, name: hotel(s), kind: "stay", went });
        continue;
      }
      if (ERRAND.test(s.name)) continue;
      out.push({ stop: s, stops: [s], day, name: placeName(s.name), kind: kindOf(s), went });
    }
  }
  return out;
}

/** Everyone's stars for a place, averaged. */
export function averageOf(place: JournalPlace, ratings: Rating[]): number | undefined {
  const mine = ratings.filter((r) => place.stops.some((s) => s.id === r.stopId));
  return mine.length ? mine.reduce((n, r) => n + r.stars, 0) / mine.length : undefined;
}

const parts = (at: Date, timeZone: string) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, utc: Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) };
};

/** Which day and stop a photo is from: the last stop that had started, by its clock (ten minutes' grace). */
export function photoPlace(trip: Trip, takenAt?: string): { day?: string; stopId?: string } {
  if (!takenAt) return {};
  const { date, time } = parts(new Date(takenAt), trip.timezone);
  const day = trip.days.find((d) => d.date === date);
  if (!day) return {};
  const at = dayMinute(time) + 10;
  const stop = day.stops.filter((s) => dayMinute(s.time) <= at).at(-1);
  return { day: date, stopId: stop?.id };
}

/** A camera writes "2026:11:20 17:42:10", the time on the wall: read it in the trip's time zone. */
export function cameraTime(s: string | undefined, timeZone: string): string | undefined {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s ?? "");
  if (!m) return undefined;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  if (Number.isNaN(wall)) return undefined;
  return new Date(wall - (parts(new Date(wall), timeZone).utc - wall)).toISOString();
}

/** When a JPEG was taken, from its EXIF, as the camera wrote it. */
export function exifTime(buf: ArrayBuffer): string | undefined {
  try {
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xffd8) return undefined;
    for (let o = 2; o < v.byteLength - 4; ) {
      const marker = v.getUint16(o);
      if (marker === 0xffe1 && v.getUint32(o + 4) === 0x45786966) {
        const t = o + 10;
        const le = v.getUint16(t) === 0x4949;
        const u16 = (x: number) => v.getUint16(x, le);
        const u32 = (x: number) => v.getUint32(x, le);
        const find = (ifd: number, tag: number) => {
          for (let i = 0, n = u16(t + ifd); i < n; i++) if (u16(t + ifd + 2 + i * 12) === tag) return u32(t + ifd + 2 + i * 12 + 8);
        };
        const text = (at?: number) => (at == null ? undefined : String.fromCharCode(...new Uint8Array(buf, t + at, 19)));
        const first = u32(t + 4);
        const exif = find(first, 0x8769);
        return text(exif == null ? undefined : find(exif, 0x9003)) ?? text(find(first, 0x0132));
      }
      if ((marker & 0xff00) !== 0xff00) return undefined;
      o += 2 + v.getUint16(o + 2);
    }
  } catch {
    // Cut short or odd: no time then.
  }
  return undefined;
}

/** Up to n photos for a strip or a cover: the starred ones first, the rest spread over what's left. */
export function pickPhotos(photos: Photo[], n: number): Photo[] {
  const stars = photos.filter((p) => p.star).slice(0, n);
  const rest = photos.filter((p) => !p.star);
  const k = Math.min(n - stars.length, rest.length);
  return [...stars, ...Array.from({ length: k }, (_, i) => rest[Math.floor((i * rest.length) / k)])];
}
