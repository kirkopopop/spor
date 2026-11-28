// Exchange rates: the European Central Bank's daily reference rates (via Frankfurter, no key; only
// dates and currency codes are sent). An expense converts at the rate of its own day, so a trip's
// summary doesn't drift as rates move afterwards.

/** Currencies with a daily ECB rate, the usual ones first. */
export const CURRENCIES = [
  "EUR", "GBP", "USD", "DKK", "SEK", "NOK", "CHF", "PLN", "CZK", "HUF", "ISK", "RON", "BGN", "TRY",
  "JPY", "CNY", "HKD", "KRW", "SGD", "THB", "MYR", "IDR", "PHP", "INR", "ILS",
  "AUD", "NZD", "CAD", "MXN", "BRL", "ZAR",
] as const;

/** Units of each currency per 1 EUR, by date (YYYY-MM-DD). Weekends and holidays have no entry. */
export type Rates = Record<string, Record<string, number>>;

/** The rate in force on a day: that day's, else the last one before it, else the first one after. */
export function rateOn(rates: Rates, date: string, cur: string): number | undefined {
  if (cur === "EUR") return 1;
  const dates = Object.keys(rates).filter((d) => rates[d][cur] != null).sort();
  if (!dates.length) return undefined;
  let pick = dates[0];
  for (const d of dates) if (d <= date) pick = d;
  return rates[pick][cur];
}

/** An amount in another currency at the day's rate; undefined while that rate isn't known. */
export function convert(amount: number, from: string, to: string, date: string, rates: Rates): number | undefined {
  if (from === to) return amount;
  const f = rateOn(rates, date, from);
  const t = rateOn(rates, date, to);
  return f && t ? (amount / f) * t : undefined;
}

const KEY = "tur:fx";
type Cache = { rates: Rates; ranges: { from: string; to: string; at: string }[] };

function readCache(): Cache {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as Cache;
  } catch {
    // Private mode or a bad entry: start over.
  }
  return { rates: {}, ranges: [] };
}

/**
 * Rates covering these dates, from this device's copy when it has them (a range fetched after it
 * ended won't change), else fetched once and remembered. Offline: whatever is remembered.
 */
export async function loadRates(dates: string[], today: string): Promise<Rates> {
  const cache = readCache();
  if (!dates.length) return cache.rates;
  const sorted = [...dates].sort();
  // A few days before the first, so a weekend start still finds Friday's rate.
  const from = shift(sorted[0], -6);
  const to = sorted[sorted.length - 1] > today ? today : sorted[sorted.length - 1];
  const settled = cache.ranges.some((r) => r.from <= from && r.to >= to && r.at > r.to);
  if (settled) return cache.rates;
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/${from}..${to > from ? to : from}?base=EUR`);
    if (!res.ok) return cache.rates;
    const body = (await res.json()) as { rates: Rates };
    const next: Cache = { rates: { ...cache.rates, ...body.rates }, ranges: [...cache.ranges.slice(-20), { from, to, at: today }] };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Full or private: still use them this visit.
    }
    return next.rates;
  } catch {
    return cache.rates;
  }
}

function shift(date: string, days: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
