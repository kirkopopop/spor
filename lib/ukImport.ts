"use client";

import { rate, giveAward, savePhoto } from "./journalStore";
import { photoPlace, type AwardKey } from "./journal";
import { addNote, deleteNote, editStop } from "./store";
import type { Trip } from "./types";

// One-off: brings the journal of the Nov 2026 UK trip over from its old page (kirkopopop/UkTrip),
// which keeps it behind a trip code. The code is typed in, used here and not kept. Can go once done.

export const UK_TRIP = "52265fb6-4375-4740-b711-ac75be9b4a12";
const OLD = "https://iggxntoqfywensvwulod.supabase.co/rest/v1/rpc/";
const KEY = "sb_publishable_1RdETP5Xyo5HaVqGJAwidw_5jjMPuYO"; // public: it is in the old page itself

type Row = { k: string; who: number; v: { r?: number; c?: string; key?: string; t?: string } | null };
type OldPhoto = { id: number; day: string; taken: string | null; by: number; star: boolean; w: number; h: number; thumb: string };

async function old<T>(fn: string, body: object): Promise<T> {
  const res = await fetch(OLD + fn, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {
    throw new Error("Couldn't reach the old trip page. Check your connection.");
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.message ? `The old trip page said: ${data.message}` : "The old trip page didn't answer.");
  return data as T;
}

/** The old page names a place by its words ("waltz"); tur by its stop. */
const slug = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export function stopFor(trip: Trip, key: string): string | undefined {
  const k = key.replace(/^stay-/, "");
  const stops = trip.days.flatMap((d) => d.stops);
  return stops.find((s) => slug(s.name).includes(k))?.id;
}

const blob = async (dataUrl: string) => (await fetch(dataUrl)).blob();
// The same photo always gets the same id, so running this again adds only what's missing.
const photoId = (n: number) => `52265fb6-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

export async function importUkTrip(trip: Trip, me: string, code: string, progress: (text: string) => void) {
  progress("Reading the old page");
  const rows = (await old<Row[] | null>("uktrip_journal_get", { p_code: code })) ?? [];
  const photos = (await old<OldPhoto[] | null>("uktrip_photo_list", { p_code: code, p_day: null })) ?? [];

  const missing: string[] = [];
  const skipped = new Set(rows.filter((r) => r.k.startsWith("skip:")).map((r) => r.k.slice(5)));
  // Only the first person on the old page (Kirill) is on this account; nobody else's stars are signed as his.
  for (const r of rows.filter((x) => x.who === 0 && x.v)) {
    const [what, key] = [r.k.slice(0, r.k.indexOf(":")), r.k.slice(r.k.indexOf(":") + 1)];
    if (what === "rate" && r.v!.r && !skipped.has(key)) {
      const stopId = stopFor(trip, key);
      if (stopId) await rate(trip.id, { stopId, userId: me, stars: r.v!.r, comment: r.v!.c || undefined });
      else missing.push(key);
    } else if (what === "award" && r.v!.key) {
      const stopId = stopFor(trip, r.v!.key);
      if (stopId) await giveAward(trip.id, { award: key as AwardKey, userId: me, stopId });
      else missing.push(r.v!.key);
    } else if ((what === "next" || what === "day") && r.v!.t && !(trip.notes ?? []).some((n) => n.body.endsWith(r.v!.t!))) {
      addNote(trip.id, { body: what === "next" ? `Next time: ${r.v!.t}` : r.v!.t, dayId: what === "day" ? trip.days.find((d) => d.date === key)?.id : undefined });
    }
  }

  for (const [i, p] of photos.entries()) {
    progress(`Photo ${i + 1} of ${photos.length}`);
    const full = await old<string>("uktrip_photo_get", { p_code: code, p_id: p.id });
    const at = photoPlace(trip, p.taken ?? undefined);
    await savePhoto(trip.id, { id: photoId(p.id), full: await blob(full), small: await blob(p.thumb), width: p.w, height: p.h, day: p.day, stopId: at.stopId, takenAt: p.taken ?? undefined, star: p.star });
  }

  // Ticks: everywhere but the places skipped on the old page.
  progress("Ticking the places");
  const not = new Set([...skipped].map((k) => stopFor(trip, k)));
  const now = new Date().toISOString();
  for (const s of trip.days.flatMap((d) => d.stops)) if (!s.doneAt && !not.has(s.id)) editStop(trip.id, s.id, { doneAt: now });

  // The stars that came over as notes are real stars now.
  for (const n of trip.notes ?? []) if (n.via === "claude" && (/^[★☆]{5}/.test(n.body) || n.body.startsWith("Kirill's awards."))) deleteNote(trip.id, n.id);
  return { ratings: rows.filter((r) => r.who === 0 && r.k.startsWith("rate:") && !skipped.has(r.k.slice(5))).length, photos: photos.length, missing };
}
