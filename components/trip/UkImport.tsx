"use client";

import { useState } from "react";
import type { Trip } from "@/lib/types";
import { usePeople } from "@/lib/store";
import { importUkTrip } from "@/lib/ukImport";
import { field, primaryButton } from "../Forms";

/** One-off, on the UK trip only: its photos, stars and picks from the old page, by the trip code. */
export function UkImport({ trip }: { trip: Trip }) {
  const { me } = usePeople();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setBusy("Reading the old page");
    try {
      const r = await importUkTrip(trip, me ?? "", code.trim(), setBusy);
      if (r.missing.length) setError(`Everything else is in, but these places weren't found here: ${r.missing.join(", ")}`);
    } catch (x) {
      setError(x instanceof Error ? x.message : "That didn't work. Try again.");
    }
    setBusy(undefined);
  }
  return (
    <form onSubmit={go} className="mb-5 flex flex-col gap-3 rounded-2xl bg-bg p-4">
      <h4 className="text-[17px] font-semibold">Bring over the old trip page</h4>
      <label>
        <span className="mb-1 block text-[14px] text-muted">Trip code</span>
        <input value={code} onChange={(e) => setCode(e.target.value)} required autoComplete="off" autoCapitalize="none" className={field} />
      </label>
      {error && <p role="alert" className="text-[14px] text-danger">{error}</p>}
      <button type="submit" disabled={!!busy || !code.trim()} className={primaryButton}>
        <span aria-live="polite">{busy ?? "Bring over photos and stars"}</span>
      </button>
    </form>
  );
}
