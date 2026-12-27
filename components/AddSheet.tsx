"use client";

import { useState } from "react";
import { airlineCounts, type Airport } from "@/lib/flights";
import { PlacesSheet } from "./PlacesSheet";
import { FlightForm, Segmented, type Travel } from "./TravelStats";

export type Adding = "place" | "flight";

/** Everywhere been and every flight is added here: a country or city, or a flight, one tap apart. */
export function AddSheet({
  start,
  travel,
  airports,
  today,
  onFlight,
}: {
  start: Adding;
  travel: Travel;
  airports?: Map<string, Airport>;
  today: string;
  onFlight: (f: { from: string; to: string; date: string }) => void;
}) {
  const { me, rows, beenOf, flightsOf, companions } = travel;
  const [kind, setKind] = useState<Adding>(start);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-h-9 items-center gap-3 pr-12">
        <h3 className="text-[22px] font-bold tracking-[-0.02em]">Add</h3>
        <Segmented
          label="What"
          value={kind}
          onChange={(v) => setKind(v as Adding)}
          options={[
            { value: "place", label: "Place" },
            { value: "flight", label: "Flight" },
          ]}
        />
      </div>
      {kind === "place" ? (
        <PlacesSheet me={me} logged={rows} been={beenOf(me)} bare />
      ) : (
        <FlightForm
          bare
          airports={airports}
          people={companions}
          defaultPerson={me ?? ""}
          knownAirlines={airlineCounts(flightsOf(me)).map(([a]) => a)}
          today={today}
          onDone={(f) => f && onFlight(f)}
        />
      )}
    </div>
  );
}
