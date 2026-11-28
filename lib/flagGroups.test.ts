import { describe, expect, it } from "vitest";
import { FLAG_BANDS, groupFlags } from "./flagGroups";

const cph = { lat: 55.68, lng: 12.57, country: "DK" };
const aarhus = { lat: 56.16, lng: 10.21, country: "DK" };
const malmo = { lat: 55.6, lng: 13.0, country: "SE" };
const tokyo = { lat: 35.68, lng: 139.69, country: "JP" };
const fiji = { lat: -18.14, lng: 178.44, country: "FJ" };
const samoa = { lat: -13.83, lng: -171.76, country: "WS" };

const band = (groups: ReturnType<typeof groupFlags>, b: number) => groups.filter((g) => g.band === b);

describe("groupFlags", () => {
  it("puts nearby cities under one flag, the country most of them are in, with a count", () => {
    const g = band(groupFlags([malmo, cph, aarhus, tokyo]), 0);
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ country: "DK", count: 3 });
    expect(g[1]).toMatchObject({ country: "JP", count: 1 });
  });

  it("splits them as you zoom in, down to one flag per city", () => {
    const g = groupFlags([cph, aarhus, malmo]);
    expect(band(g, 4).length).toBeGreaterThan(1);
    expect(band(g, FLAG_BANDS)).toEqual([
      { ...cph, count: 1, band: FLAG_BANDS },
      { ...aarhus, count: 1, band: FLAG_BANDS },
      { ...malmo, count: 1, band: FLAG_BANDS },
    ]);
  });

  it("keeps far-apart cities apart at every zoom", () => {
    const g = groupFlags([cph, tokyo]);
    for (let b = 0; b <= FLAG_BANDS; b++) expect(band(g, b)).toHaveLength(2);
  });

  it("measures across the date line", () => {
    const [only] = band(groupFlags([fiji, samoa], FLAG_BANDS, 60), 0);
    expect(only.count).toBe(2);
    expect(Math.abs(only.lng)).toBeGreaterThan(170);
  });
});
