"use client";

import { useState } from "react";
import type { Trip } from "@/lib/types";
import { hasSharing } from "@/lib/access";
import { travellerOf } from "@/lib/places";
import { setTraveller, usePeople } from "@/lib/store";

/** The trip's people nobody's account is yet. */
export const freeTravellers = (trip: Trip) => {
  const taken = new Set((trip.members ?? []).map((m) => travellerOf(trip, m.userId)));
  return trip.people.filter((p) => !taken.has(p));
};

/**
 * Asked once, when your account's name isn't one of the trip's people: "Ekaterina" is Katya.
 * Until it's answered, what you paid and where you've been can't count as yours.
 */
export function WhoAreYou({ trip }: { trip: Trip }) {
  const { me } = usePeople();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const mine = trip.members?.find((m) => m.userId === me);
  const free = freeTravellers(trip);
  if (!me || !mine || !hasSharing(trip) || mine.traveller != null || travellerOf(trip, me) || !free.length) return null;

  async function say(name: string) {
    setBusy(true);
    setError(undefined);
    try {
      await setTraveller(trip.id, me!, name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't work. Try again.");
    }
    setBusy(false);
  }

  return (
    <section aria-label="Which traveller are you?" className="mx-5 mb-3 rounded-2xl bg-bg p-3.5">
      <h3 className="text-[15px] font-semibold">Which traveller are you?</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {[...free.map((n) => [n, n] as const), ["", "Not travelling"] as const].map(([value, label]) => (
          <button key={value} disabled={busy} onClick={() => say(value)} className="press min-h-11 rounded-full bg-card px-4 text-[15px] font-medium shadow-[var(--shadow-card)] disabled:opacity-50">
            {label}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="mt-2 text-[14px] text-danger">{error}</p>}
    </section>
  );
}
