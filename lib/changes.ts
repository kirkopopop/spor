import { clockTime, dayTab, money } from "./format";
import { travellerOf } from "./places";
import type { Trip } from "./types";

/** One row of a trip's activity log. */
export type Change = {
  id: number; at: string; actor?: string; kind: string; targetId?: string;
  patch?: Record<string, unknown> | null; prev?: Record<string, unknown> | null; undoable?: boolean; undoneAt?: string | null;
};
/** What the list shows: one edit, or several made in one go ("moved 4 stops"). */
export type ChangeLine = { ids: number[]; at: string; actor?: string; who: string; text: string; undoable: boolean; undone: boolean };

const quote = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

function words(c: Change, trip: Trip): string | undefined {
  const p = c.patch ?? {};
  const stops = trip.days.flatMap((d) => d.stops.map((s) => ({ s, d })));
  const stop = stops.find((x) => x.s.id === c.targetId);
  const name = quote(p.name) ?? stop?.s.name ?? quote(c.prev?.name) ?? "a stop";
  const listed = (key: string) => (Array.isArray(p[key]) ? (p[key] as Record<string, unknown>[]) : []);
  const some = (key: string, one: string, by = "name") => {
    const l = listed(key);
    return l.length === 1 ? (quote(l[0][by]) ?? count(1, one)) : count(l.length, one);
  };
  switch (c.kind) {
    case "stop.patch":
      if (quote(p.time)) return `moved ${name} to ${clockTime(p.time as string)}`;
      if ("skippedAt" in p) return p.skippedAt ? `skipped ${name}` : `put ${name} back`;
      if (quote(p.pickedOptionId)) return `picked ${stop?.s.options?.find((o) => o.id === p.pickedOptionId)?.name ?? "an option"} for ${name}`;
      return undefined; // ticks: the plan shows them, and they'd bury the rest
    case "stop.upsert": {
      const day = trip.days.find((d) => d.id === p.dayId);
      return c.prev ? `changed ${name}` : `added ${name}${day ? ` on ${dayTab(day.date)}` : ""}`;
    }
    case "stop.delete": return `deleted ${quote(c.prev?.name) ?? name}`;
    case "note.add": return `wrote “${String(p.body ?? "").slice(0, 80)}”`;
    case "expense.add":
    case "expense.upsert": {
      const what = `${quote(p.note) ?? "an expense"}${typeof p.amount === "number" ? `, ${money(p.amount, String(p.currency ?? trip.currency))}` : ""}`;
      if (p.category === "payback") return `settled ${money(Number(p.amount), String(p.currency ?? trip.currency))}`;
      return `${c.prev ? "changed" : "added"} ${what}`;
    }
    case "expense.delete": return `deleted ${quote(c.prev?.note) ?? "an expense"}`;
    case "booking.upsert": return c.prev ? (p.status === "booked" && c.prev.status !== "booked" ? `booked ${p.title}` : `changed ${p.title}`) : `added ${p.title}`;
    case "booking.delete": return `deleted ${quote(c.prev?.title) ?? "a booking"}`;
    case "claude.upsert_stops": return `set ${some("stops", "stop")}`;
    case "claude.delete_stops": return `deleted ${some("stops", "stop")}`;
    case "claude.upsert_bookings": return `set ${some("bookings", "booking", "title")}`;
    case "claude.upsert_days": return `changed ${count((p.dates as unknown[] | undefined)?.length ?? 1, "day")}`;
    case "claude.log_expenses": return `added ${some("expenses", "expense", "note")}`;
    case "claude.update_expenses": return `changed ${some("expenses", "expense", "note")}`;
    case "claude.set_budget": return "set the budget";
    case "claude.update_trip": return "changed the trip's details";
    case "claude.upsert_spare_ideas": return "added spare-time ideas";
    default: return undefined;
  }
}

/** The log in plain words, newest first; moves made in one go (Running late) read as one line. */
export function changeLines(changes: Change[], trip: Trip, me?: string): ChangeLine[] {
  const out: (ChangeLine & { moved?: boolean })[] = [];
  for (const c of [...changes].sort((a, b) => b.id - a.id)) {
    const text = words(c, trip);
    if (!text) continue;
    const m = trip.members?.find((x) => x.userId === c.actor);
    const person = c.actor && c.actor === me ? "You" : (travellerOf(trip, c.actor, m?.name) ?? m?.name.split(" ")[0] ?? "Someone");
    const moved = c.kind === "stop.patch" && !!c.patch?.time;
    const last = out.at(-1);
    if (moved && last?.moved && last.actor === c.actor && last.undone === !!c.undoneAt && Date.parse(last.at) - Date.parse(c.at) < 5000) {
      last.ids.push(c.id);
      last.undoable &&= !!c.undoable;
      last.text = `moved ${last.ids.length} stops: ${text.slice(6)}, and what follows`;
      continue;
    }
    out.push({
      ids: [c.id], at: c.at, actor: c.actor, who: c.kind.startsWith("claude.") ? `Claude (${person === "You" ? "you" : person})` : person,
      text, undoable: !!c.undoable, undone: !!c.undoneAt, moved,
    });
  }
  return out;
}

/** What others did since you last looked. */
export const unseen = (lines: ChangeLine[], since: string | undefined, me?: string) =>
  since ? lines.filter((l) => !l.undone && l.actor !== me && l.at > since) : [];
