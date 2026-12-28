import { leaveBy, shiftTime } from "./format";
import { dayMinute } from "./ops";
import type { Stop } from "./types";

export type Shift = {
  moves: { stop: Stop; to: string }[];
  /** The fixed stop the move runs up against: it stays put, so everything after it does too. */
  until?: Stop;
  /** Minutes short of getting to that fixed stop in time; 0 when it still works. */
  short: number;
  /** Past the end of the travel day, or before the stop that comes first: not a move we can make. */
  impossible: boolean;
};

const open = (s: Stop) => !s.skippedAt && !s.doneAt;

/**
 * Moves a stop, alone or with what follows it. Fixed stops never move: the shift ends at the first
 * one, which soaks up the delay, and says when there's no longer time to get there.
 */
export function shiftDay(stops: Stop[], fromId: string, delta: number, rest: boolean): Shift {
  const start = stops.findIndex((s) => s.id === fromId);
  const none: Shift = { moves: [], short: 0, impossible: true };
  if (start < 0 || stops[start].kind === "fixed") return none;
  const after = stops.slice(start + 1).filter((s) => !s.skippedAt);
  const until = after.find((s) => s.kind === "fixed");
  const chain = [stops[start], ...(rest ? after.slice(0, until ? after.indexOf(until) : undefined).filter(open) : [])];
  const moves = chain.map((stop) => ({ stop, to: shiftTime(stop.time, delta) }));
  const wrapped = moves.some((m) => dayMinute(m.to) - dayMinute(m.stop.time) !== delta);
  const before = stops.slice(0, start).findLast((s) => !s.skippedAt);
  const early = !!before && dayMinute(moves[0].to) < dayMinute(before.time);
  const last = moves.at(-1)!;
  const nextUp = after.find((s) => !chain.includes(s));
  const deadline = until && nextUp === until ? dayMinute(leaveBy(until) ?? until.time) : undefined;
  return { moves, until, short: deadline === undefined ? 0 : Math.max(0, dayMinute(last.to) - deadline), impossible: wrapped || early };
}

/** Where "Running late" starts: the next stop that can still move, unless a fixed one comes first. */
export function lateFrom(stops: Stop[], now: string): Stop | undefined {
  const next = stops.find((s) => open(s) && dayMinute(s.time) > dayMinute(now));
  return next?.kind === "fixed" ? undefined : next;
}
