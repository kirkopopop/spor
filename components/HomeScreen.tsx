"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { usePeople, useTrips } from "@/lib/store";
import { dateRange, daysUntil, monthYear, todayIn } from "@/lib/format";
import { groupTrips, tripCardChips } from "@/lib/tripView";
import type { Trip } from "@/lib/types";
import { Group, Row, Screen } from "./shell/TabBar";
import { OverviewGlobe } from "./OverviewGlobe";
import { DestinationMark, DestinationPhoto, LandmarkIcon, TripTile } from "./Destination";
import { destinationOf } from "@/lib/destination";
import { ChatIcon } from "./icons";
import { travellerOf, type Person } from "@/lib/places";
import { travelYears } from "@/lib/flights";
import { scopeTrips, scopeYear, type Scope } from "@/lib/world";
import { useTravel } from "@/lib/useTravel";
import { useClaudeConnected } from "@/lib/useClaudeConnected";

/**
 * Overview: one stretch of time at once. What's picked on the globe (Ahead, or Been: all time or a year)
 * decides the globe, the numbers under it and the trips below. It opens on what's ahead, or, with
 * nothing planned, on everywhere you've been.
 */
export function HomeScreen() {
  const { trips, loaded } = useTrips();
  const { members, me } = usePeople();
  const today = todayIn("Europe/Copenhagen");
  const travel = useTravel(today);
  const groups = useMemo(() => groupTrips(trips, today), [trips, today]);
  const [picked, setPicked] = useState<Scope>();
  const myName = members.find((m) => m.userId === me)?.name;

  const next = groups.now[0] ?? groups.upcoming[0];
  const flights = travel.flightsOf(me);
  const years = useMemo(() => travelYears(flights, trips, today, travel.person), [flights, trips, today, travel.person]);
  const travelled = groups.past.length > 0 || years.length > 0 || travel.beenOf(me).countries.size > 0;
  const scope = picked ?? (next || !travelled ? "ahead" : "all");
  const shown = useMemo(() => scopeTrips(groups, scope), [groups, scope]);

  if (!loaded) return <div className="min-h-dvh" aria-busy="true" />;

  const later = [...groups.now, ...groups.upcoming].filter((t) => t !== next);
  const year = scopeYear(scope);

  return (
    <Screen
      title="Overview"
      aside={
        <OverviewGlobe
          trips={shown}
          today={today}
          travel={travel}
          scope={scope}
          years={years}
          onScope={setPicked}
          next={next ? <NextTrip trip={next} live={groups.now.includes(next)} me={travel.person} /> : <EmptyNext />}
        />
      }
      action={
        <Link
          href="/settings"
          aria-label="Settings"
          className="press mb-1.5 flex size-9 items-center justify-center rounded-full bg-ink text-[15px] font-semibold text-on-ink"
        >
          {(myName ?? "tur")[0].toUpperCase()}
        </Link>
      }
    >
      {scope === "ahead" ? (
        <>
          {later.length > 0 && <TripGroup title="Upcoming" trips={later} />}
          {groups.ideas.length > 0 && <TripGroup title="Ideas" trips={groups.ideas} />}
          {/* Nothing else ahead: the past trips, so the page never ends at one card. */}
          {later.length + groups.ideas.length === 0 && groups.past.length > 0 && <TripGroup title="Past trips" trips={groups.past} />}
        </>
      ) : (
        shown.length > 0 && <TripGroup title={year ? `Trips in ${year}` : "Past trips"} trips={shown} />
      )}
    </Screen>
  );
}

function NextTrip({ trip, live, me }: { trip: Trip; live: boolean; me: Exclude<Person, string> }) {
  const days = daysUntil(trip.startDate, trip.timezone);
  const empty = trip.days.every((d) => d.stops.length === 0);
  const others = trip.people.filter((p) => p !== travellerOf(trip, me.id, me.name));

  const dest = destinationOf(trip);
  const countdown = live ? (
    <div className="text-[17px] font-semibold">Now</div>
  ) : (
    <>
      <div className="text-[52px] leading-none font-semibold tracking-[-0.03em]">{days}</div>
      <div className="mt-1 text-[13px] opacity-80">{days === 1 ? "day to go" : "days to go"}</div>
    </>
  );
  const meta = (
    <>
      {dateRange(trip.startDate, trip.endDate)}
      {others.length > 0 && ` · ${others.join(", ")}`}
    </>
  );

  return (
    <div>
      {dest.photo ? (
        // Where you're going, before anything is read: the place, its name, the days left.
        <Link href={`/trips/${trip.id}`} className="press group relative block h-[196px] overflow-hidden text-white">
          <DestinationPhoto
            photo={dest.photo}
            sizes="(min-width: 640px) 608px, 100vw"
            eager
            className="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-[linear-gradient(to_top,rgb(0_0_0/0.62),rgb(0_0_0/0.08)_55%,transparent)]" />
          <span className="absolute top-3.5 left-3.5 inline-flex items-center gap-1.5 rounded-full bg-black/35 px-2.5 py-1 text-[12px] font-semibold backdrop-blur-md">
            <LandmarkIcon landmark={dest.key} size={14} />
            {dest.label}
          </span>
          <div className="absolute inset-x-5 bottom-4 flex items-end gap-4 [text-shadow:0_1px_10px_rgb(0_0_0/0.3)]">
            <div className="min-w-0 flex-1">
              <h2 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-balance">{trip.name}</h2>
              <p className="mt-0.5 text-[15px] opacity-90">{meta}</p>
            </div>
            <div className="tnum shrink-0 text-right">{countdown}</div>
          </div>
        </Link>
      ) : (
        <Link href={`/trips/${trip.id}`} className="press flex items-center gap-4 p-5">
          <DestinationMark destination={dest} size={52} />
          <div className="min-w-0 flex-1">
            <h2 className="text-[22px] leading-tight font-bold tracking-[-0.02em]">{trip.name}</h2>
            <p className="mt-1 text-[15px] text-ink-2">{meta}</p>
          </div>
          <div className="tnum shrink-0 text-center text-ink">{countdown}</div>
        </Link>
      )}
      <div className="flex flex-wrap gap-2 border-t border-divider px-5 py-3.5">
        {empty ? (
          <PlanWithClaude ask={`Let's plan ${trip.name} in tur (${trip.startDate} to ${trip.endDate}, ${trip.people.join(", ")}).`} />
        ) : (
          tripCardChips(trip, live ? "live" : "planning", todayIn(trip.timezone)).map((c) => (
            <Chip key={c.text} tone={c.tone}>
              {c.text}
            </Chip>
          ))
        )}
      </div>
    </div>
  );
}

function EmptyNext() {
  return (
    <div className="p-5">
      <h2 className="text-[20px] font-bold tracking-[-0.02em]">No trip coming up</h2>
      <div className="mt-3">
        <PlanWithClaude ask="Let's plan a new trip in tur." />
      </div>
    </div>
  );
}

/**
 * Opens Claude with the trip asked about. Until Claude is connected to tur it can't see the
 * trip, so the same button first leads to Settings → How to connect.
 */
function PlanWithClaude({ ask }: { ask: string }) {
  const connected = useClaudeConnected();
  const cls = "press inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-[15px] font-semibold text-on-fill";
  if (connected === false) {
    return (
      <Link href="/settings?sheet=connect" className={cls}>
        <ChatIcon size={17} />
        Connect Claude
      </Link>
    );
  }
  return (
    <a href={`https://claude.ai/new?q=${encodeURIComponent(ask)}`} target="_blank" rel="noreferrer" className={cls}>
      <ChatIcon size={17} />
      Plan with Claude
    </a>
  );
}

function Chip({ children, tone }: { children: React.ReactNode; tone?: "fixed" | "ok" }) {
  const cls = tone === "fixed" ? "bg-fixed-soft text-fixed" : tone === "ok" ? "bg-ok-soft text-ok" : "bg-soft text-ink-2";
  return <span className={`rounded-full px-3 py-1.5 text-[13px] font-medium ${cls}`}>{children}</span>;
}

export function TripGroup({ title, trips }: { title: string; trips: Trip[] }) {
  return (
    <Group title={title}>
      {trips.map((t) => (
        <Row key={t.id} href={`/trips/${t.id}`} label={`${t.name}, ${t.startDate ? dateRange(t.startDate, t.endDate) : "no dates yet"}`} chevron>
          <div className="flex items-center gap-3.5">
            <TripTile trip={t} />
            <div className="min-w-0">
              <div className="truncate text-[16px] font-semibold">{t.name}</div>
              <div className="text-[14px] text-muted">
                {t.startDate ? `${dateRange(t.startDate, t.endDate)} · ${monthYear(t.startDate).slice(-4)}` : "No dates yet"}
              </div>
            </div>
          </div>
        </Row>
      ))}
    </Group>
  );
}
