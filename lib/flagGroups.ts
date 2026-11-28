/** A city shown as its country's flag on the globe. */
export type FlagCity = { lat: number; lng: number; country: string };

/** One flag on the globe at a zoom band: a city, or nearby cities sharing the flag most of them fly. */
export type FlagGroup = { lat: number; lng: number; country: string; count: number; band: number };

/** Bands 0…FLAG_BANDS-1 group cities at that zoom; from FLAG_BANDS on, every city has its own flag. */
export const FLAG_BANDS = 6;
const RADIUS = 26; // px: about a flag's width, so flags in a band don't sit on each other

/**
 * Groups the cities for each zoom band, so flags don't pile up over Europe on the whole globe and
 * split apart as you zoom in. Distances are on the globe's surface (longitude shrinks towards the
 * poles), in pixels at the band's lowest zoom (MapLibre's world is 512 px around at zoom 0).
 */
export function groupFlags(cities: FlagCity[], bands = FLAG_BANDS, radius = RADIUS): FlagGroup[] {
  const out: FlagGroup[] = [];
  for (let band = 0; band < bands; band++) {
    const pxPerDeg = (512 * 2 ** band) / 360;
    const groups: { lat: number; lng: number; members: FlagCity[] }[] = [];
    for (const c of cities) {
      const near = groups.find((g) => {
        const dLng = ((c.lng - g.lng + 540) % 360) - 180;
        const dx = dLng * Math.cos((((c.lat + g.lat) / 2) * Math.PI) / 180) * pxPerDeg;
        const dy = (c.lat - g.lat) * pxPerDeg;
        return Math.hypot(dx, dy) < radius;
      });
      if (!near) {
        groups.push({ lat: c.lat, lng: c.lng, members: [c] });
        continue;
      }
      near.members.push(c);
      const n = near.members.length;
      near.lat += (c.lat - near.lat) / n;
      near.lng += (((c.lng - near.lng + 540) % 360) - 180) / n;
    }
    for (const g of groups) out.push({ lat: g.lat, lng: ((g.lng + 540) % 360) - 180, country: topCountry(g.members), count: g.members.length, band });
  }
  for (const c of cities) out.push({ lat: c.lat, lng: c.lng, country: c.country, count: 1, band: bands });
  return out;
}

/** The country most of the cities are in; on a tie, the first one listed. */
function topCountry(cities: FlagCity[]) {
  const n = new Map<string, number>();
  for (const c of cities) n.set(c.country, (n.get(c.country) ?? 0) + 1);
  let best = cities[0].country;
  for (const [k, v] of n) if (v > n.get(best)!) best = k;
  return best;
}
