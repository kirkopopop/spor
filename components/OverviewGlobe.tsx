"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Trip } from "@/lib/types";
import { dateRange, daysUntil } from "@/lib/format";
import { destinationOf, tripPlace } from "@/lib/destination";
import { tripRoutes, tripStage } from "@/lib/tripView";
import { tripPlaces, type Place } from "@/lib/places";
import { flightPlaces, travelStats, type Airport } from "@/lib/flights";
import { loadAirports } from "@/lib/flightsStore";
import { addPlace, removePlaces } from "@/lib/placesStore";
import { facing, flightRoutes, scopeFlights, scopeYear, type Scope } from "@/lib/world";
import { usePrefs } from "@/lib/store";
import { Globe, type GlobeBeen, type GlobePin } from "./map/Globe";
import { TripTile } from "./Destination";
import { AddSheet } from "./AddSheet";
import { Sheet } from "./Sheet";
import { airTime, km, TravelSheet, YearPicker, type Travel } from "./TravelStats";
import { Chevron, Close, Plus } from "./icons";

type Layer = "countries" | "flights";

/**
 * Your world, in one card: Ahead or Been (all time or a year) picked at the top, the globe showing it, and
 * under the globe what it adds up to. Ahead, that's the next trip (`next`); so far or in a year,
 * the countries and flights, which are also the globe's legend: tap one to see only that.
 */
export function OverviewGlobe({
  trips,
  today,
  travel,
  scope,
  years,
  onScope,
  next,
}: {
  trips: Trip[]; // the ones in this scope
  today: string;
  travel: Travel;
  scope: Scope;
  years: string[]; // with something to show, newest first
  onScope: (s: Scope) => void;
  next: React.ReactNode;
}) {
  const prefs = usePrefs();
  const { me, rows, beenOf, flightsOf, nameOf, trips: allTrips } = travel;
  const ahead = scope === "ahead";
  const year = scopeYear(scope);
  const mine = beenOf(me);
  const myFlights = flightsOf(me);

  const [lastBeen, setLastBeen] = useState<Scope>(ahead ? "all" : scope); // where Been goes back to
  const [layer, setLayer] = useState<Layer>();
  const [selectedId, setSelectedId] = useState<string>();
  const [asked, setAsked] = useState<{ iso: string; name: string }>(); // the country just tapped
  const [open, setOpen] = useState<"add" | "stats">();
  const [toast, setToast] = useState<{ text: string; undo?: () => void }>();
  const toastTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [airports, setAirports] = useState<Map<string, Airport>>();
  const hasFlights = myFlights.length > 0;
  const needAirports = hasFlights || open === "add";
  useEffect(() => {
    if (!needAirports) return;
    let live = true;
    loadAirports().then(
      (all) => live && setAirports(new Map(all.map((a) => [a[0], a]))),
      () => {}, // offline and not cached: the globe goes without its flights
    );
    return () => {
      live = false;
    };
  }, [needAirports]);

  const stats = useMemo(
    () => travelStats({ flights: myFlights, trips: allTrips, today, personName: nameOf(me), beenCountries: mine.countries, year }),
    [myFlights, allTrips, today, nameOf, me, mine, year],
  );

  const pins = useMemo<GlobePin[]>(
    () =>
      layer
        ? []
        : trips.flatMap((t) => {
            const at = tripPlace(t);
            const stage = tripStage(t, today);
            return at ? [{ id: t.id, lat: at[0], lng: at[1], destination: destinationOf(t), done: stage === "memory", stage, name: t.name }] : [];
          }),
    [trips, today, layer],
  );
  const routes = useMemo(() => (layer ? [] : tripRoutes(trips, today)), [trips, today, layer]);
  const flown = useMemo(() => (airports ? flightRoutes(scopeFlights(myFlights, scope, today), airports) : []), [airports, myFlights, scope, today]);
  const been = useMemo<GlobeBeen | undefined>(() => {
    if (ahead || layer === "flights") return undefined;
    const cities = year ? tripPlaces(trips, today, nameOf(me)).filter((p) => p.kind === "city") : mine.cities;
    return {
      shading: Object.fromEntries(stats.countryCodes.map((c) => [c, 1])),
      people: 1,
      cities: cities.filter((c): c is Place & { lat: number; lng: number } => c.lat != null && c.lng != null),
    };
  }, [ahead, layer, year, trips, today, nameOf, me, mine, stats]);

  // Ahead faces the next trip; the past, the middle of where you went.
  const focus = useMemo(() => {
    const at = trips.map(tripPlace).filter((p) => p != null);
    if (ahead) return at[0];
    return facing([...at, ...flown.flatMap((r) => [r.a, r.b].map((a): [number, number] => [a[4], a[5]]))]);
  }, [ahead, trips, flown]);

  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const say = (text: string, undo?: () => void) => {
    clearTimeout(toastTimer.current);
    setToast({ text, undo });
    toastTimer.current = setTimeout(() => setToast(undefined), 4500);
  };

  // With countries alone on the globe, a tap on one says whether and why it counts, and offers to
  // add or remove it. The tap itself changes nothing: a tap meant to zoom must never log a country.
  const logging = scope === "all" && layer === "countries";
  const askedRows = asked ? rows.filter((r) => r.userId === me && r.country === asked.iso) : [];
  const counted = asked
    ? [...tripPlaces(allTrips, today, nameOf(me)), ...flightPlaces(scopeFlights(myFlights, "all", today))].filter((p) => p.country === asked.iso)
    : [];
  const askedCities = askedRows.filter((r) => r.kind === "city").map((r) => r.name);
  const why = !asked
    ? ""
    : counted.some((p) => p.fromTrip)
      ? `Been, from your trip ${counted.find((p) => p.fromTrip)!.fromTrip}`
      : counted.length
        ? "Been, from a flight"
        : askedCities.length
          ? `Been, from ${askedCities.join(", ")}`
          : askedRows.length
            ? "Been, added by hand"
            : "Not been";
  async function changeAsked() {
    if (!asked) return;
    const { iso, name } = asked;
    const gone = askedRows;
    setAsked(undefined);
    try {
      if (!gone.length) {
        const saved = await addPlace({ kind: "country", country: iso, name }, me);
        say(`Added ${name}`, () => saved.id && removePlaces([saved.id]));
      } else {
        await removePlaces(gone.flatMap((r) => (r.id ? [r.id] : [])));
        say(`Removed ${name}`, async () => {
          for (const r of gone) await addPlace({ kind: r.kind, country: r.country, name: r.name, lat: r.lat, lng: r.lng }, me);
        });
      }
    } catch (e) {
      say(e instanceof Error ? e.message : "Couldn't change that place.");
    }
  }

  const selected = trips.find((t) => t.id === selectedId && pins.some((p) => p.id === t.id));
  const pick = (s: Scope) => {
    onScope(s);
    if (s !== "ahead") setLastBeen(s);
    setLayer(undefined);
    setSelectedId(undefined);
    setAsked(undefined);
  };
  const toggle = (l: Layer) => {
    setLayer(layer === l ? undefined : l);
    setSelectedId(undefined);
    setAsked(undefined);
  };

  return (
    <section
      aria-label="Your world"
      className="flex flex-col overflow-hidden rounded-[22px] bg-card shadow-[var(--shadow-card)] min-[1024px]:h-full"
    >
      <div className="relative h-[320px] shrink-0 overflow-hidden bg-[radial-gradient(circle_at_50%_46%,#f7f9fc,#dde5ee)] min-[640px]:h-[420px] min-[1024px]:h-auto min-[1024px]:min-h-0 min-[1024px]:flex-1 min-[1024px]:shrink dark:bg-[radial-gradient(circle_at_50%_46%,#121a24,#04070b)]">
        <Globe
          pins={pins}
          routes={routes}
          arcs={layer === "countries" ? undefined : flown}
          selectedId={selected?.id}
          onSelect={setSelectedId}
          focus={focus}
          been={been}
          cityMarks={prefs.cityMarks}
          onCountryTap={logging ? (iso, name) => (setToast(undefined), setAsked({ iso, name })) : undefined}
          className="absolute inset-0"
        />

        <div className="absolute top-3 left-3 flex items-center gap-2">
          <div role="radiogroup" aria-label="Show" className="flex rounded-full bg-card/88 p-0.5 shadow-[var(--shadow-float)] backdrop-blur-md">
            {(["ahead", "been"] as const).map((v) => {
              const on = (v === "ahead") === ahead;
              return (
                <button
                  key={v}
                  role="radio"
                  aria-checked={on}
                  onClick={() => !on && pick(v === "ahead" ? "ahead" : lastBeen)}
                  className={`hit rounded-full px-3.5 py-1 text-[13px] transition-colors ${on ? "bg-ink font-semibold text-on-ink" : "text-ink-2 hover:text-ink"}`}
                >
                  {v === "ahead" ? "Ahead" : "Been"}
                </button>
              );
            })}
          </div>
          {!ahead && years.length > 0 && (
            <YearPicker value={scope} years={years} onChange={pick} className="bg-card/88 shadow-[var(--shadow-float)] backdrop-blur-md" />
          )}
        </div>

        {!ahead && !selected && !asked && (
          <button
            onClick={() => setOpen("add")}
            className="press absolute right-3 bottom-3 inline-flex min-h-11 items-center gap-1.5 rounded-full bg-accent pr-4 pl-3.5 text-[15px] font-semibold text-on-fill shadow-[var(--shadow-float)]"
          >
            <Plus size={17} />
            Add
          </button>
        )}
        {asked && (
          <div
            role="status"
            className="absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-2xl bg-card/95 py-2.5 pr-2 pl-4 shadow-[var(--shadow-float)] backdrop-blur-md [animation:rise_240ms_cubic-bezier(.16,1,.3,1)_both]"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-semibold">{asked.name}</span>
              <span className="block truncate text-[14px] text-muted">{why}</span>
            </span>
            {counted.length === 0 && (
              <button
                onClick={changeAsked}
                className={`press min-h-11 shrink-0 rounded-full px-4 text-[15px] font-semibold ${askedRows.length ? "bg-soft text-danger" : "bg-accent text-on-fill"}`}
              >
                {askedRows.length ? "Remove" : "Add"}
              </button>
            )}
            <button onClick={() => setAsked(undefined)} aria-label="Close" className="press flex size-11 shrink-0 items-center justify-center rounded-full text-muted">
              <Close size={14} />
            </button>
          </div>
        )}
        {selected && (
          <Link
            key={selected.id}
            href={`/trips/${selected.id}`}
            className="press absolute inset-x-3 bottom-3 flex items-center gap-3 rounded-2xl bg-card/95 p-3 pr-2 shadow-[var(--shadow-float)] backdrop-blur-md [animation:rise_320ms_cubic-bezier(.16,1,.3,1)_both]"
          >
            <TripTile trip={selected} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-semibold">{selected.name}</span>
              <span className="tnum block truncate text-[14px] text-muted">{when(selected, today)}</span>
            </span>
            <Chevron size={18} className="shrink-0 -rotate-90 text-faint" />
          </Link>
        )}

        {toast && (
          <div
            role="status"
            className="absolute inset-x-3 bottom-[68px] mx-auto flex max-w-sm items-center justify-between gap-3 rounded-2xl bg-ink px-4 py-2.5 text-[14px] text-on-ink shadow-[var(--shadow-float)] [animation:rise_240ms_cubic-bezier(.16,1,.3,1)_both]"
          >
            <span>{toast.text}</span>
            {toast.undo && (
              <button
                onClick={() => {
                  toast.undo?.();
                  setToast(undefined);
                }}
                className="press font-semibold text-accent-soft"
              >
                Undo
              </button>
            )}
          </div>
        )}
      </div>

      {ahead ? (
        next
      ) : (
        <div className="p-2">
          <div role="group" aria-label="Show on the globe" className="grid grid-cols-2 gap-1">
            <Figure
              value={stats.countries}
              label={stats.countries === 1 ? "country" : "countries"}
              detail={!year && mine.cities.length > 0 ? `${mine.cities.length} ${mine.cities.length === 1 ? "city" : "cities"}` : undefined}
              mark={<span className="size-2.5 rounded-full bg-ok" />}
              on={layer === "countries"}
              dim={layer === "flights"}
              onClick={() => toggle("countries")}
            />
            <Figure
              value={stats.flights}
              label={stats.flights === 1 ? "flight" : "flights"}
              detail={stats.flights > 0 ? `${airTime(stats)} in the air` : undefined}
              mark={<span className="h-[3px] w-3.5 rounded-full bg-accent" />}
              on={layer === "flights"}
              dim={layer === "countries"}
              onClick={() => toggle("flights")}
            />
          </div>
          <button onClick={() => setOpen("stats")} className="press mt-1 flex min-h-12 w-full items-center gap-2.5 border-t border-divider px-3 pt-1 text-left">
            <span className="flex-1 text-[16px] font-semibold">All travel stats</span>
            {stats.km > 0 && <span className="tnum text-[15px] text-muted">{km(stats.km)} km</span>}
            <Chevron size={18} className="shrink-0 -rotate-90 text-faint" />
          </button>
        </div>
      )}

      {/* Out of the globe's panel (fixed on wide screens), so a sheet covers the whole page. */}
      {open &&
        createPortal(
          open === "add" ? (
            <Sheet open onClose={() => setOpen(undefined)} label="Add">
              <AddSheet
                start={layer === "flights" ? "flight" : "place"}
                travel={travel}
                airports={airports}
                today={today}
                onFlight={(f) => {
                  if (window.history.state?.turSheet) window.history.back(); // closes the sheet, as Back does
                  else setOpen(undefined);
                  say(`Added ${f.from} → ${f.to}${f.date > today ? ". It's under Ahead." : ""}`);
                }}
              />
            </Sheet>
          ) : (
            <Sheet open onClose={() => setOpen(undefined)} label="Travel">
              <TravelSheet today={today} travel={travel} range={ahead ? "all" : scope} onRange={pick} />
            </Sheet>
          ),
          document.body,
        )}
    </section>
  );
}

/** A total that is also a legend entry: its mark is how it's drawn on the globe, a tap shows it alone. */
function Figure({
  value,
  label,
  detail,
  mark,
  on,
  dim,
  onClick,
}: {
  value: number;
  label: string;
  detail?: string;
  mark: React.ReactNode;
  on: boolean;
  dim: boolean;
  onClick: () => void;
}) {
  return (
    <button
      aria-pressed={on}
      onClick={onClick}
      className={`press rounded-2xl px-3 py-2.5 text-left ${on ? "bg-soft" : ""}`}
    >
      <span className={`block transition-opacity ${dim ? "opacity-55" : ""}`}>
        <span className="tnum block text-[24px] leading-tight font-bold tracking-[-0.02em]">{value}</span>
        <span className="flex items-center gap-1.5 text-[15px] text-ink-2">
          {mark}
          {label}
        </span>
        <span className="tnum block min-h-[18px] text-[13px] text-muted">{detail}</span>
      </span>
    </button>
  );
}

/** One line for the selected trip: when it is, in the terms that matter for its stage. */
function when(t: Trip, today: string) {
  const stage = tripStage(t, today);
  if (stage === "idea") return "Idea · no dates yet";
  const range = dateRange(t.startDate, t.endDate);
  if (stage === "memory") return `${range} ${t.startDate.slice(0, 4)} · Memory`;
  if (stage === "live") return `Live · ${range}`;
  const days = daysUntil(t.startDate, t.timezone);
  return `In ${days} ${days === 1 ? "day" : "days"} · ${range}`;
}
