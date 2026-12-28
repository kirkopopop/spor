"use client";

import { useSyncExternalStore } from "react";
import { createStore, get, set } from "idb-keyval";
import { applyOps, opToRpc, type BookingDraft, type Op, type StopDraft, type StopPatch } from "./ops";
import { rowsToTrip, TRIP_SELECT, type TripRow } from "./db";
import { setClockFormat } from "./format";
import { applyTheme, readThemePref, type ThemePref } from "./theme";
import { hasSupabase } from "./supabase/env";
import { supabase } from "./supabase/client";
import { canEdit, canJoinIn } from "./access";
import type { Change } from "./changes";
import { deleteTripPhotos } from "./journalStore";
import { patchToRow, planDates, type TripPatch } from "./tripEdit";
import type { Expense, Member, Note, Role, Trip } from "./types";

/**
 * Local-first trip store. Screens read from the phone's copy (IndexedDB),
 * so every tap is instant and the plan works offline; the network only
 * refreshes snapshots and pushes queued edits in the background.
 *
 * Day 2 replaces `fetchSnapshots`/`pushOps` with Supabase; nothing else changes.
 */

type State = {
  loaded: boolean; // the phone's copy has been read
  online: boolean;
  syncedAt?: number; // last successful refresh from the server
  snapshots: Trip[];
  outbox: Op[]; // edits not yet confirmed by the server
  refused: Refused[]; // edits the server said no to: shown until retried or dismissed, so nothing is lost silently
  members: Member[]; // you and everyone you share a trip with: names on notes, flights and expenses
  me?: string; // signed-in user id
  email?: string;
  prefs: Prefs;
};

/** Home, for "furthest from home" in the travel stats. */
export type HomeCity = { name: string; country: string; lat: number; lng: number };
export type Prefs = { timeFormat: "24h" | "12h"; homeCurrency: Trip["currency"]; theme: ThemePref; cityMarks: "dot" | "flag"; home?: HomeCity | null };
const DEFAULT_PREFS: Prefs = { timeFormat: "24h", homeCurrency: "EUR", theme: "system", cityMarks: "dot" };

export type Refused = { op: Op; message: string };

const EMPTY: State = { loaded: false, online: true, snapshots: [], outbox: [], refused: [], members: [], prefs: DEFAULT_PREFS };
let state: State = EMPTY;
const listeners = new Set<() => void>();
// On-device store keys keep the app's original name (spor) so a rename never wipes the phones' cache.
const idb = typeof indexedDB === "undefined" ? undefined : createStore("spor", "kv");

function setState(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

async function fetchSnapshots(): Promise<Trip[]> {
  if (hasSupabase) {
    const { data, error } = await supabase().from("trips").select(TRIP_SELECT).order("start_date");
    if (error) throw error;
    return withRefs((data as TripRow[]).map(rowsToTrip));
  }
  const res = await fetch("/api/trips", { cache: "no-store" });
  if (!res.ok) throw new Error(`trips: ${res.status}`);
  return res.json();
}

/** Booking references live apart, readable only by people who can edit. None to read: the trips go without. */
async function withRefs(trips: Trip[]): Promise<Trip[]> {
  if (!trips.some((t) => t.viewersSeeMoney !== undefined && t.bookings.length)) return trips;
  const { data } = await supabase().from("booking_refs").select("booking_id, ref");
  if (!data?.length) return trips;
  const refs = new Map(data.map((r) => [r.booking_id as string, r.ref as string]));
  return trips.map((t) => ({ ...t, bookings: t.bookings.map((b) => (refs.has(b.id) ? { ...b, ref: refs.get(b.id) } : b)) }));
}

/**
 * Sends queued edits in order and returns the ids that are finished with: applied,
 * or refused by the server (a refusal won't change on retry by itself, so it mustn't block
 * the queue; it moves to `refused`, where the person sees it and can retry).
 * Stops at the first network failure; the rest go next time.
 */
async function pushOps(ops: Op[]): Promise<{ done: string[]; refused: Refused[] }> {
  if (!hasSupabase) return { done: [], refused: [] }; // seed mode: edits stay queued and applied on this phone
  const done: string[] = [];
  const refused: Refused[] = [];
  for (const op of ops) {
    const { error } = await supabase().rpc("apply_op", opToRpc(op));
    if (error && !error.code) break; // no answer from the server: offline or flaky
    if (error) refused.push({ op, message: error.message });
    done.push(op.id);
  }
  return { done, refused };
}

async function fetchMembers(): Promise<Member[]> {
  if (!hasSupabase) return [];
  // The database shows only you and the people you're on a trip with.
  const { data, error } = await supabase().from("profiles").select("user_id, display_name");
  if (error) throw error;
  return data.map((m) => ({ userId: m.user_id, name: m.display_name }));
}

// The other phone's edits (and Claude's writes) arrive as change events; refetch shortly after.
function listenForChanges() {
  if (!hasSupabase) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(sync, 400);
  };
  const channel = supabase().channel("tur-trips");
  for (const table of ["trips", "trip_members", "days", "stops", "bookings", "expenses", "notes", "budget_lines", "spare_ideas"]) {
    channel.on("postgres_changes", { event: "*", schema: "public", table }, later);
  }
  channel.subscribe();
}

// The phone's copy belongs to whoever is signed in: keys are prefixed with their user id.
let owner = "local";
const key = (k: string) => `${owner}:${k}`;

async function persist() {
  if (!idb) return;
  try {
    await Promise.all([
      set(key("snapshots"), state.snapshots, idb),
      set(key("outbox"), state.outbox, idb),
      set(key("members"), state.members, idb),
      set(key("refused"), state.refused, idb),
    ]);
  } catch {
    // Private mode or storage full: the session still works from memory.
  }
}

export async function sync() {
  if (typeof navigator !== "undefined" && !navigator.onLine) return setState({ online: false });
  try {
    const pushed = await pushOps(state.outbox);
    const acked = new Set(pushed.done);
    const [snapshots, members] = await Promise.all([fetchSnapshots(), fetchMembers()]);
    setState({
      snapshots,
      members,
      outbox: state.outbox.filter((o) => !acked.has(o.id)),
      refused: [...state.refused, ...pushed.refused],
      online: true,
      syncedAt: Date.now(),
    });
    await persist();
  } catch {
    setState({ online: false });
  }
}

let started = false;
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  setState({ prefs: { ...state.prefs, theme: readThemePref() } }); // what this phone painted with
  (async () => {
    try {
      if (hasSupabase) {
        // Reads the session from cookies on the phone: works offline.
        const { data } = await supabase().auth.getSession();
        if (data.session) {
          owner = data.session.user.id;
          const meta = data.session.user.user_metadata ?? {};
          const saved = meta.prefs as Partial<Prefs> | undefined;
          const prefs = { ...DEFAULT_PREFS, ...saved };
          setClockFormat(prefs.timeFormat);
          // The account follows the person to a new phone; this phone painted from its own copy.
          if (saved?.theme) applyTheme(saved.theme);
          setState({ me: owner, email: data.session.user.email, prefs });
        }
      }
      if (idb) {
        const [snapshots, outbox, members, refused] = await Promise.all([
          get<Trip[]>(key("snapshots"), idb),
          get<Op[]>(key("outbox"), idb),
          get<Member[]>(key("members"), idb),
          get<Refused[]>(key("refused"), idb),
        ]);
        setState({ snapshots: snapshots ?? [], outbox: outbox ?? [], members: members ?? [], refused: refused ?? [] });
      }
    } catch {
      // Unreadable storage: fall through to the network.
    }
    if (state.snapshots.length) setState({ loaded: true });
    await sync();
    setState({ loaded: true });
  })();
  listenForChanges();
  window.addEventListener("online", () => sync());
  window.addEventListener("offline", () => setState({ online: false }));
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && sync());
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}

const useStore = () => useSyncExternalStore(subscribe, () => state, () => EMPTY);

// Derived trips are memoised per (snapshots, outbox, refused) so React sees stable objects.
// A refused edit stays on screen as a draft until it is retried or dismissed.
let derivedFor: { snapshots: Trip[]; outbox: Op[]; refused: Refused[]; trips: Trip[] } | undefined;
function derive(s: State): Trip[] {
  if (derivedFor?.snapshots !== s.snapshots || derivedFor.outbox !== s.outbox || derivedFor.refused !== s.refused) {
    const ops = s.refused.length ? [...s.refused.map((r) => r.op), ...s.outbox] : s.outbox;
    derivedFor = { snapshots: s.snapshots, outbox: s.outbox, refused: s.refused, trips: s.snapshots.map((t) => applyOps(t, ops)) };
  }
  return derivedFor.trips;
}

export function useTrips() {
  const s = useStore();
  return { trips: derive(s), loaded: s.loaded };
}

export function useTrip(id: string) {
  const s = useStore();
  return { trip: derive(s).find((t) => t.id === id), loaded: s.loaded };
}

/** Edits the server refused, newest last. */
export function useRefused() {
  return useStore().refused;
}

/** Sends a refused edit again (as a new edit), or lets it go. */
export function retryRefused(opId: string) {
  const r = state.refused.find((x) => x.op.id === opId);
  if (!r) return;
  const op = { ...r.op, id: crypto.randomUUID(), at: Date.now() } as Op;
  setState({ refused: state.refused.filter((x) => x.op.id !== opId), outbox: [...state.outbox, op] });
  void persist().then(sync);
}
export function dismissRefused(opId: string) {
  setState({ refused: state.refused.filter((x) => x.op.id !== opId) });
  void persist();
}

export function useSyncStatus() {
  const s = useStore();
  return { online: s.online, pending: s.outbox.length, syncedAt: s.syncedAt };
}

/** Who is signed in, and the people they travel with: names for notes, flights and who paid. */
export function usePeople() {
  const s = useStore();
  return { members: s.members, me: s.me, email: s.email };
}

/** Whether the signed-in person can change this trip (owner or editor), not only view it. */
export function useCanEdit(trip: Trip | undefined) {
  return canEdit(trip, useStore().me);
}

/** Whether they can add expenses, notes and photos (editors, and people who only join in). */
export function useCanJoinIn(trip: Trip | undefined) {
  return canJoinIn(trip, useStore().me);
}

export function usePrefs() {
  return useStore().prefs;
}

/** Saved on the account (user metadata), so they follow the person to every phone. */
export async function savePrefs(next: Partial<Prefs>) {
  const prefs = { ...state.prefs, ...next };
  setClockFormat(prefs.timeFormat);
  if (next.theme) applyTheme(next.theme);
  setState({ prefs });
  if (hasSupabase) {
    const { error } = await supabase().auth.updateUser({ data: { prefs } });
    if (error) throw error;
  }
}

/** Your name or a trip's sharing changed: refresh now rather than at the next sync. */
export const refreshPeople = () => sync();

/**
 * A new trip, yours: an idea without dates, a planning trip with them (one day per date).
 * Share it from the trip afterwards. Needs a connection; returns the new trip's id.
 */
export async function createTrip(input: { name: string; startDate?: string; endDate?: string; currency: Trip["currency"] }) {
  if (!hasSupabase) throw new Error("Sign in to create trips.");
  const sb = supabase();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Copenhagen";
  const myName = state.members.find((m) => m.userId === state.me)?.name;
  const { data: trip, error } = await sb
    .from("trips")
    .insert({
      name: input.name,
      stage: input.startDate ? "planning" : "idea",
      start_date: input.startDate ?? null,
      end_date: input.endDate ?? null,
      timezone,
      currency: input.currency,
      people: myName ? [myName] : [],
    })
    .select("id")
    .single();
  if (error) throw error;
  if (input.startDate && input.endDate) {
    const days: { trip_id: string; date: string }[] = [];
    for (let d = new Date(`${input.startDate}T00:00:00Z`); d <= new Date(`${input.endDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      days.push({ trip_id: trip.id, date: d.toISOString().slice(0, 10) });
    }
    const { error: dErr } = await sb.from("days").insert(days);
    if (dErr) throw dErr;
  }
  await sync();
  return trip.id as string;
}

const tripError = (e: { message: string }, offline: string) =>
  new Error(typeof navigator !== "undefined" && !navigator.onLine ? offline : e.message.charAt(0).toUpperCase() + e.message.slice(1) + ".");

/**
 * Renames a trip or changes its dates, stage or currency. Needs a connection.
 * New dates add empty days and remove the days outside them, stops and all:
 * the caller asks first when any of those days has stops (planDates().lost).
 */
export async function updateTrip(tripId: string, patch: TripPatch) {
  if (!hasSupabase) throw new Error("Sign in to change trips.");
  const trip = state.snapshots.find((t) => t.id === tripId);
  if (!trip) throw new Error("Trip not found.");
  const sb = supabase();
  const offline = "Changing a trip needs a connection.";
  const datesChange = patch.startDate !== undefined || patch.endDate !== undefined;
  const plan = datesChange ? planDates(applyOps(trip, state.outbox), patch.startDate ?? trip.startDate, patch.endDate ?? trip.endDate) : undefined;
  const { error } = await sb.from("trips").update(patchToRow(patch)).eq("id", tripId);
  if (error) throw tripError(error, offline);
  if (plan?.add.length) {
    const { error: aErr } = await sb
      .from("days")
      .upsert(plan.add.map((date) => ({ trip_id: tripId, date })), { onConflict: "trip_id,date", ignoreDuplicates: true });
    if (aErr) throw tripError(aErr, offline);
  }
  if (plan?.drop.length) {
    const { error: dErr } = await sb.from("days").delete().eq("trip_id", tripId).in("id", plan.drop.map((d) => d.id));
    if (dErr) throw tripError(dErr, offline);
  }
  await sync();
}

/** The owner deletes a trip, with everything in it, for everyone on it. Needs a connection. */
export async function deleteTrip(tripId: string) {
  if (!hasSupabase) throw new Error("Sign in to delete trips.");
  if (state.snapshots.find((t) => t.id === tripId)?.ownerId === state.me) await deleteTripPhotos(tripId);
  const { data, error } = await supabase().from("trips").delete().eq("id", tripId).select("id");
  if (error) throw tripError(error, "Deleting a trip needs a connection.");
  if (!data?.length) throw new Error("Only the trip's owner can delete it.");
  setState({ snapshots: state.snapshots.filter((t) => t.id !== tripId), outbox: state.outbox.filter((o) => o.tripId !== tripId) });
  await persist();
  await sync();
}

// ── Sharing: each change needs a connection and refreshes the trip ────
const sharingError = (e: { message: string }) =>
  new Error(navigator.onLine ? e.message.charAt(0).toUpperCase() + e.message.slice(1) + "." : "Sharing needs a connection.");

/** Shares a trip by email. 'added' when they have an account; 'invited' when it waits for them to sign up. */
export async function shareTrip(tripId: string, email: string, role: Exclude<Role, "owner">): Promise<"added" | "invited"> {
  const { data, error } = await supabase().rpc("share_trip", { p_trip: tripId, p_email: email, p_role: role });
  if (error) throw sharingError(error);
  await sync();
  return data as "added" | "invited";
}

export async function setTripRole(tripId: string, userId: string, role: Exclude<Role, "owner">) {
  const { error } = await supabase().rpc("set_trip_role", { p_trip: tripId, p_user: userId, p_role: role });
  if (error) throw sharingError(error);
  await sync();
}

/** The owner removes someone, or you take yourself off a trip someone shared with you. */
export async function removeFromTrip(tripId: string, userId: string) {
  const { error } = await supabase().rpc("remove_from_trip", { p_trip: tripId, p_user: userId });
  if (error) throw sharingError(error);
  if (userId === state.me) setState({ snapshots: state.snapshots.filter((t) => t.id !== tripId) });
  await sync();
}

/** The trip's invite link: the same one while it lasts, a new one for another role. */
export async function makeTripLink(tripId: string, role: Exclude<Role, "owner">): Promise<string> {
  const { data, error } = await supabase().rpc("make_trip_link", { p_trip: tripId, p_role: role });
  if (error) throw sharingError(error);
  return `${window.location.origin}/join/${data}`;
}

export type TripLink = { role: Exclude<Role, "owner">; expiresAt: string };
export async function activeTripLink(tripId: string): Promise<TripLink | undefined> {
  if (!hasSupabase) return undefined;
  const { data } = await supabase().from("trip_links").select("role, expires_at").eq("trip_id", tripId).gt("expires_at", new Date().toISOString()).maybeSingle();
  return data ? { role: data.role, expiresAt: data.expires_at } : undefined;
}

export async function endTripLink(tripId: string) {
  const { error } = await supabase().rpc("end_trip_link", { p_trip: tripId });
  if (error) throw sharingError(error);
}

/** Which of the trip's people an account is; "" when they're not travelling. */
export async function setTraveller(tripId: string, userId: string, name: string) {
  const { error } = await supabase().rpc("set_traveller", { p_trip: tripId, p_user: userId, p_name: name });
  if (error) throw sharingError(error);
  await sync();
}

/** The owner decides whether people who only view see expenses and the budget. */
export async function setViewersSeeMoney(tripId: string, on: boolean) {
  const { error } = await supabase().from("trips").update({ viewers_see_money: on }).eq("id", tripId);
  if (error) throw sharingError(error);
  await sync();
}

/** The latest edits to a trip, for "what changed". */
export async function fetchChanges(tripId: string): Promise<Change[]> {
  if (!hasSupabase) return [];
  const { data, error } = await supabase()
    .from("activity_log")
    .select("id, at, actor, kind, target_id, patch, prev, undoable, undone_at")
    .eq("trip_id", tripId)
    .order("id", { ascending: false })
    .limit(80);
  if (error) throw error;
  return data.map((r) => ({ id: r.id, at: r.at, actor: r.actor ?? undefined, kind: r.kind, targetId: r.target_id ?? undefined, patch: r.patch, prev: r.prev, undoable: r.undoable, undoneAt: r.undone_at }));
}

/** Takes edits back, newest first. */
export async function undoChanges(ids: number[]) {
  for (const id of [...ids].sort((a, b) => b - a)) {
    const { error } = await supabase().rpc("undo_change", { p_id: id });
    if (error) throw new Error(navigator.onLine ? error.message.charAt(0).toUpperCase() + error.message.slice(1) + "." : "Undo needs a connection.");
  }
  await sync();
}

export type Invite = { email: string; role: Exclude<Role, "owner"> };
/** Emails a trip is shared with that have no account yet (the owner's eyes only). */
export async function listInvites(tripId: string): Promise<Invite[]> {
  if (!hasSupabase) return [];
  const { data, error } = await supabase().from("trip_invites").select("email, role").eq("trip_id", tripId).order("created_at");
  if (error) throw sharingError(error);
  return data as Invite[];
}

export async function revokeInvite(tripId: string, email: string) {
  const { error } = await supabase().rpc("revoke_trip_invite", { p_trip: tripId, p_email: email });
  if (error) throw sharingError(error);
}

// Every edit: queue it, show it at once, send it when there's signal.
type OpBody = Op extends infer T ? (T extends Op ? Omit<T, "id" | "tripId" | "at"> : never) : never;
function queue(tripId: string, body: OpBody) {
  // Never queue an edit the server would refuse: viewers change nothing, and people who join in
  // add expenses and notes only.
  const trip = state.snapshots.find((t) => t.id === tripId);
  if (!(/^(note|expense)\./.test(body.kind) ? canJoinIn(trip, state.me) : canEdit(trip, state.me))) return;
  const op = { ...body, id: crypto.randomUUID(), tripId, at: Date.now() } as Op;
  setState({ outbox: [...state.outbox, op] });
  void persist().then(sync);
}

export const editStop = (tripId: string, stopId: string, patch: StopPatch) =>
  queue(tripId, { kind: "stop.patch", stopId, patch });

export const saveStop = (tripId: string, stop: StopDraft) => queue(tripId, { kind: "stop.upsert", stop });

export const deleteStop = (tripId: string, stopId: string) => queue(tripId, { kind: "stop.delete", stopId });

export const addNote = (tripId: string, note: Pick<Note, "body" | "stopId" | "dayId">) =>
  queue(tripId, {
    kind: "note.add",
    note: { ...note, id: crypto.randomUUID(), authorId: state.me, createdAt: new Date().toISOString() },
  });

export const deleteNote = (tripId: string, noteId: string) => queue(tripId, { kind: "note.delete", noteId });

/** A new expense, or an edit of one (same id). */
export const saveExpense = (tripId: string, expense: Omit<Expense, "id" | "spentAt"> & { id?: string; spentAt?: string }) =>
  queue(tripId, { kind: "expense.upsert", expense: { createdBy: state.me, ...expense, id: expense.id ?? crypto.randomUUID(), spentAt: expense.spentAt ?? new Date().toISOString() } });

export const deleteExpense = (tripId: string, expenseId: string) =>
  queue(tripId, { kind: "expense.delete", expenseId });

export const saveBooking = (tripId: string, booking: BookingDraft) => queue(tripId, { kind: "booking.upsert", booking });

export const deleteBooking = (tripId: string, bookingId: string) => queue(tripId, { kind: "booking.delete", bookingId });
