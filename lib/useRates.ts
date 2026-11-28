"use client";

import { useEffect, useState } from "react";
import { loadRates, type Rates } from "./fx";

/** Exchange rates for these days (undefined until loaded); refetches only when the days change. */
export function useRates(dates: string[], today: string, needed: boolean): Rates | undefined {
  const [rates, setRates] = useState<Rates>();
  const key = [...new Set(dates)].sort().join(",");
  useEffect(() => {
    if (!needed) return;
    let live = true;
    loadRates(key ? key.split(",") : [], today).then((r) => live && setRates(r));
    return () => {
      live = false;
    };
  }, [key, today, needed]);
  return needed ? rates : {};
}

/** A choice remembered on this device, per trip: the summary's currency, the last one paid in. */
export function useTripChoice(tripId: string, what: string, fallback: string): [string, (v: string) => void] {
  const storageKey = `tur:${what}:${tripId}`;
  const [value, setValue] = useState(() => {
    if (typeof window === "undefined") return fallback;
    try {
      return localStorage.getItem(storageKey) ?? fallback;
    } catch {
      return fallback;
    }
  });
  return [
    value,
    (v: string) => {
      setValue(v);
      try {
        localStorage.setItem(storageKey, v);
      } catch {
        // Kept for this visit.
      }
    },
  ];
}
