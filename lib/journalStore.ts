"use client";

import { useSyncExternalStore } from "react";
import { createStore, get, set } from "idb-keyval";
import { hasSupabase } from "./supabase/env";
import { supabase } from "./supabase/client";
import { cameraTime, exifTime, photoPlace, type Award, type AwardKey, type Photo, type Rating } from "./journal";
import type { Trip } from "./types";

// A trip's journal (stars, picks, photos), read when Memory opens and kept apart from the trip:
// until the journal's tables exist in the database, `ready` is false and Memory goes without them.
// Changes show at once, need a connection, and roll back with a message if the server says no.

export type Journal = { loaded: boolean; ready: boolean; ratings: Rating[]; awards: Award[]; photos: Photo[] };
const EMPTY: Journal = { loaded: false, ready: false, ratings: [], awards: [], photos: [] };
const BUCKET = "trip-photos";
const LINK_S = 3600;

const all = new Map<string, Journal>();
const listeners = new Set<() => void>();
const idb = typeof indexedDB === "undefined" ? undefined : createStore("tur-journal", "trips");
const of = (tripId: string) => all.get(tripId) ?? EMPTY;
function put(tripId: string, next: Partial<Journal>) {
  all.set(tripId, { ...of(tripId), ...next });
  listeners.forEach((l) => l());
}

type PhotoRow = { id: string; day: string; stop_id: string | null; taken_at: string | null; star: boolean; width: number; height: number; created_by?: string | null };
const path = (tripId: string, id: string, small = false) => `${tripId}/${id}${small ? "-small" : ""}.jpg`;

async function withLinks(tripId: string, photos: Photo[]): Promise<Photo[]> {
  if (!photos.length) return photos;
  const { data } = await supabase().storage.from(BUCKET).createSignedUrls(photos.flatMap((p) => [path(tripId, p.id, true), path(tripId, p.id)]), LINK_S);
  const links = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return photos.map((p) => ({ ...p, small: links.get(path(tripId, p.id, true)) ?? undefined, full: links.get(path(tripId, p.id)) ?? undefined }));
}

const fetchedAt = new Map<string, number>();
const loading = new Map<string, Promise<void>>();
export function loadJournal(tripId: string, force = false): Promise<void> {
  const busy = loading.get(tripId);
  if (busy) return busy;
  // Links last an hour; well before that, or when the app comes back, read again.
  if (!force && Date.now() - (fetchedAt.get(tripId) ?? 0) < 60_000) return Promise.resolve();
  const run = (async () => {
    if (!hasSupabase) return put(tripId, { loaded: true, ready: true });
    const { data: auth } = await supabase().auth.getSession();
    const key = `${auth.session?.user.id ?? "anon"}:${tripId}`;
    if (!of(tripId).loaded && idb) {
      const saved = await get<Journal>(key, idb).catch(() => undefined);
      if (saved) put(tripId, { ...saved, photos: [] }); // the links have run out; stars and picks show offline
    }
    const sb = supabase();
    const [r, a, p] = await Promise.all([
      sb.from("ratings").select("stop_id, user_id, stars, comment").eq("trip_id", tripId),
      sb.from("awards").select("award, user_id, stop_id").eq("trip_id", tripId),
      sb.from("trip_photos").select("id, day, stop_id, taken_at, star, width, height, created_by").eq("trip_id", tripId).order("taken_at", { nullsFirst: false }),
    ]);
    if (r.error || a.error || p.error) return put(tripId, { loaded: true });
    const photos = (p.data as PhotoRow[]).map((x): Photo => ({ id: x.id, day: x.day, stopId: x.stop_id ?? undefined, takenAt: x.taken_at ?? undefined, star: x.star, width: x.width, height: x.height, by: x.created_by ?? undefined }));
    put(tripId, {
      loaded: true,
      ready: true,
      ratings: r.data.map((x) => ({ stopId: x.stop_id, userId: x.user_id, stars: x.stars, comment: x.comment ?? undefined })),
      awards: a.data.map((x) => ({ award: x.award as AwardKey, userId: x.user_id, stopId: x.stop_id })),
      photos: await withLinks(tripId, photos),
    });
    fetchedAt.set(tripId, Date.now());
    if (idb) void set(key, of(tripId), idb).catch(() => {});
  })()
    .catch(() => put(tripId, { loaded: true }))
    .finally(() => loading.delete(tripId));
  loading.set(tripId, run);
  return run;
}

export function useJournal(tripId: string): Journal {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      void loadJournal(tripId);
      const back = () => document.visibilityState === "visible" && void loadJournal(tripId);
      document.addEventListener("visibilitychange", back);
      return () => {
        listeners.delete(l);
        document.removeEventListener("visibilitychange", back);
      };
    },
    () => of(tripId),
    () => EMPTY,
  );
}

const failed = (what: string) => new Error(typeof navigator !== "undefined" && !navigator.onLine ? `${what} needs a connection.` : `${what} didn't work. Try again.`);

/** Shows a change at once, sends it, and takes it back if the server refuses. */
async function change(tripId: string, next: Partial<Journal>, what: string, send: () => PromiseLike<{ error: unknown }>) {
  const before = of(tripId);
  put(tripId, next);
  if (!hasSupabase) return;
  const { error } = await send();
  if (!error) return;
  put(tripId, before);
  throw failed(what);
}

export function rate(tripId: string, r: Rating) {
  const rest = of(tripId).ratings.filter((x) => x.stopId !== r.stopId || x.userId !== r.userId);
  return change(tripId, { ratings: [...rest, r] }, "Saving your stars", () =>
    supabase().from("ratings").upsert({ trip_id: tripId, stop_id: r.stopId, user_id: r.userId, stars: r.stars, comment: r.comment || null, updated_at: new Date().toISOString() }),
  );
}

export function unrate(tripId: string, stopIds: string[], userId: string) {
  return change(tripId, { ratings: of(tripId).ratings.filter((x) => x.userId !== userId || !stopIds.includes(x.stopId)) }, "Clearing your stars", () =>
    supabase().from("ratings").delete().eq("trip_id", tripId).eq("user_id", userId).in("stop_id", stopIds),
  );
}

export function giveAward(tripId: string, a: Award) {
  const rest = of(tripId).awards.filter((x) => x.award !== a.award || x.userId !== a.userId);
  return change(tripId, { awards: [...rest, a] }, "Saving your pick", () =>
    supabase().from("awards").upsert({ trip_id: tripId, user_id: a.userId, award: a.award, stop_id: a.stopId }),
  );
}

export function starPhoto(tripId: string, id: string, star: boolean) {
  return change(tripId, { photos: of(tripId).photos.map((p) => (p.id === id ? { ...p, star } : p)) }, "Changing the photo", () =>
    supabase().from("trip_photos").update({ star }).eq("id", id),
  );
}

export async function deletePhoto(tripId: string, id: string) {
  await change(tripId, { photos: of(tripId).photos.filter((p) => p.id !== id) }, "Deleting the photo", () => supabase().from("trip_photos").delete().eq("id", id));
  if (hasSupabase) await supabase().storage.from(BUCKET).remove([path(tripId, id, true), path(tripId, id)]);
}

/** Before a trip goes, its pictures: the database only clears their rows. */
export async function deleteTripPhotos(tripId: string) {
  if (!hasSupabase) return;
  const { data } = await supabase().from("trip_photos").select("id").eq("trip_id", tripId);
  if (data?.length) await supabase().storage.from(BUCKET).remove(data.flatMap((p) => [path(tripId, p.id, true), path(tripId, p.id)]));
}

export type NewPhoto = { id?: string; full: Blob; small: Blob; width: number; height: number; day: string; stopId?: string; takenAt?: string; star?: boolean };

/** Uploads one photo, already shrunk. An id that is there already counts as saved, so a stopped import can go again. */
export async function savePhoto(tripId: string, p: NewPhoto) {
  const id = p.id ?? crypto.randomUUID();
  if (of(tripId).photos.some((x) => x.id === id)) return;
  const photo: Photo = { id, day: p.day, stopId: p.stopId, takenAt: p.takenAt, star: !!p.star, width: p.width, height: p.height };
  if (hasSupabase) {
    const sb = supabase();
    const box = sb.storage.from(BUCKET);
    for (const [name, blob] of [[path(tripId, id), p.full], [path(tripId, id, true), p.small]] as const) {
      const { error } = await box.upload(name, blob, { contentType: "image/jpeg", cacheControl: "31536000" });
      if (error && !/exists/i.test(error.message)) throw failed("Adding a photo");
    }
    photo.by = (await sb.auth.getSession()).data.session?.user.id;
    const { error } = await sb.from("trip_photos").insert({ id, trip_id: tripId, day: p.day, stop_id: p.stopId ?? null, taken_at: p.takenAt ?? null, star: !!p.star, width: p.width, height: p.height });
    if (error && error.code !== "23505") {
      await box.remove([path(tripId, id), path(tripId, id, true)]);
      throw failed("Adding a photo");
    }
  }
  const shown = { ...photo, small: URL.createObjectURL(p.small), full: URL.createObjectURL(p.full) };
  put(tripId, { photos: [...of(tripId).photos, shown].sort((a, b) => (a.takenAt ?? `${a.day}T99`).localeCompare(b.takenAt ?? `${b.day}T99`)) });
}

async function shrink(img: ImageBitmap, max: number, quality: number): Promise<Blob> {
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * s);
  c.height = Math.round(img.height * s);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't read that photo."))), "image/jpeg", quality));
}

/** A photo from this phone: shrunk here (which also drops where it was taken), put on its day and place by its clock. */
export async function addPhoto(trip: Trip, file: File, fallbackDay: string) {
  const takenAt = cameraTime(exifTime(await file.slice(0, 262144).arrayBuffer()), trip.timezone);
  const img = await createImageBitmap(file).catch(() => {
    throw new Error("Couldn't read that photo.");
  });
  const at = photoPlace(trip, takenAt);
  await savePhoto(trip.id, {
    full: await shrink(img, 1600, 0.82), small: await shrink(img, 480, 0.72), width: img.width, height: img.height,
    day: at.day ?? fallbackDay, stopId: at.stopId, takenAt: at.day ? takenAt : undefined,
  });
  img.close();
}
