import type { Expense, Role, Trip } from "./types";
import { hasSupabase } from "./supabase/env";

type Who = Pick<Trip, "members" | "ownerId"> | undefined;

/** Your role on a trip; a trip on this phone without member rows (seed mode) is yours. */
export function roleOn(trip: Who, me: string | undefined): Role | undefined {
  if (!trip) return undefined;
  if (!trip.members) return "owner";
  if (!me) return undefined;
  return trip.members.find((m) => m.userId === me)?.role ?? (trip.ownerId === me ? "owner" : undefined);
}

export const canEdit = (trip: Who, me: string | undefined) => {
  const r = roleOn(trip, me);
  return r === "owner" || r === "editor";
};

/** Adds expenses, notes and photos. */
export const canJoinIn = (trip: Who, me: string | undefined) => canEdit(trip, me) || roleOn(trip, me) === "contributor";

/** People who only view get the money when the owner says so. */
export const canSeeMoney = (trip: (Who & Pick<Trip, "viewersSeeMoney">) | undefined, me: string | undefined) =>
  canJoinIn(trip, me) || trip?.viewersSeeMoney !== false;

/** Editors change any expense; someone who joins in, their own. */
export const canChangeExpense = (trip: Who, me: string | undefined, e: Pick<Expense, "createdBy">) =>
  canEdit(trip, me) || (canJoinIn(trip, me) && !!me && e.createdBy === me);

/** Whether the database has links, travellers, skipping and undo (supabase/migrations/20261228120000). */
export const hasSharing = (trip: Pick<Trip, "viewersSeeMoney">) => trip.viewersSeeMoney !== undefined || !hasSupabase;

export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", editor: "Can edit", contributor: "Can join in", viewer: "Can view" };
export const ROLE_HINT: Record<Exclude<Role, "owner">, string> = {
  editor: "Changes the plan, bookings and money.",
  contributor: "Adds expenses, notes and photos. Doesn't change the plan.",
  viewer: "Sees the plan, notes and photos.",
};
