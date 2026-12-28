// Domain model. Mirrors the Supabase schema planned for day 2, so the
// seed-data reader in lib/data.ts can be swapped for queries without
// touching the screens.

export type Stage = "idea" | "planning" | "live" | "memory";
export type StopKind = "fixed" | "normal" | "optional";
export type TravelMode = "walk" | "tube" | "train" | "bus" | "taxi" | "bike" | "plane" | "car";

export type Travel = {
  mode: TravelMode;
  min: number;
  text?: string;
  leave?: string; // "HH:MM", overrides the computed leave-by
  est?: boolean;
};

export type StopOption = {
  id: string;
  name: string;
  body?: string;
  mapsQuery?: string;
};

export type Stop = {
  id: string; // uuid; never derived from position, so ticks and picks survive reordering
  time: string; // "HH:MM", local to the trip's timezone
  approx?: boolean; // shown as "~HH:MM"
  name: string;
  kind: StopKind;
  body?: string;
  more?: string; // plan B, phone numbers, tips; **bold** and blank-line paragraphs
  lat?: number;
  lng?: number;
  mapsQuery?: string;
  go?: Travel; // how you get here from the previous stop
  journey?: "train" | "bus" | "plane"; // the stop itself is a journey
  offMap?: boolean;
  who?: string;
  fee?: { label: string; paid: boolean };
  bookingId?: string;
  options?: StopOption[];
  pickOne?: boolean;
  pickedOptionId?: string;
  doneAt?: string | null; // null = unticked (must survive JSON, unlike undefined)
  skippedAt?: string | null; // left out on the day; null = back in
};

export type Day = {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  city: string;
  place: string;
  intro?: string;
  rain: string[];
  stops: Stop[];
};

export type Booking = {
  id: string;
  title: string;
  note?: string;
  status: "to_book" | "booked";
  estCost?: number;
  ref?: string; // the booking reference: only people who can edit the trip get it
};

export type BudgetLine = {
  category: string;
  label: string;
  planned: number;
};

export type SpareIdea = {
  id: string;
  name: string;
  city: string;
  area?: string;
  note?: string;
  indoor: boolean;
  minutes: number;
  lat?: number;
  lng?: number;
  mapsQuery?: string;
};

export type Note = {
  id: string;
  body: string;
  authorId?: string; // set by the database; missing on a note still queued on this phone
  via?: "claude"; // written by someone's Claude through the connector
  stopId?: string;
  dayId?: string;
  createdAt: string;
};

/**
 * How an expense is shared among the people named (by first name, app or not), as Splitwise does:
 * equally, exact amounts, percentages, or shares (2 for a couple, 1 for one person).
 */
export type Split = { mode: "equal" | "exact" | "percent" | "shares"; parts: Record<string, number> };
/** Splits saved before named people: everyone on the trip evenly, one account entirely, or only whoever paid. */
export type OldSplit = { kind: "even" } | { kind: "for"; userId: string } | { kind: "own" };

export type Expense = {
  id: string;
  amount: number;
  currency: string; // what it was paid in; summaries convert at the day's rate
  category: string;
  payer?: string; // who paid, by first name
  paidBy?: string; // their user id, when they have the app (older expenses have only this)
  split?: Split | OldSplit; // absent: everyone evenly
  day?: string; // the trip day it counts on (YYYY-MM-DD); absent: the day it was added
  stopId?: string;
  note?: string; // what it was: "Fish and chips"
  spentAt: string;
  createdBy?: string; // whose entry it is; someone who only joins in can change their own
};

/** contributor: adds expenses, notes and photos, without changing the plan. */
export type Role = "owner" | "editor" | "contributor" | "viewer";
/** Someone with a tur account: on a trip (with their role there) or a travel companion. */
export type Member = { userId: string; name: string; role?: Role; traveller?: string | null }; // traveller: which of the trip's people they are; "" = not travelling, null = not said

export type Trip = {
  id: string;
  revision?: number; // bumps on every change inside the trip; Claude's writes must quote it
  name: string;
  stage: Stage;
  startDate: string;
  endDate: string;
  timezone: string;
  currency: "EUR" | "GBP" | "DKK" | "USD";
  people: string[];
  summary?: string;
  ownerId?: string;
  viewersSeeMoney?: boolean; // absent: the database doesn't have joining, skipping and undo yet
  members?: Member[]; // accounts the trip is shared with, owner included
  days: Day[];
  bookings: Booking[];
  budget: BudgetLine[];
  spare: SpareIdea[];
  notes?: Note[];
  expenses?: Expense[];
};
