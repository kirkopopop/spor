import { describe, expect, it } from "vitest";
import { averageOf, cameraTime, exifTime, journalPlaces, photoPlace, pickPhotos, placeName, type Photo } from "./journal";
import type { Stop, Trip } from "./types";

const stop = (id: string, time: string, name: string, more: Partial<Stop> = {}): Stop => ({ id, time, name, kind: "normal", ...more });
const trip = {
  timezone: "Europe/Copenhagen",
  days: [
    { id: "d1", date: "2026-11-19", title: "", city: "", place: "", rain: [], stops: [
      stop("land", "08:00", "Land at Gatwick, Thameslink to London Bridge"),
      stop("hotel", "10:00", "DoubleTree by Hilton Tower of London: drop the bags"),
      stop("dinner", "19:30", "Dinner at Tatar Bunar, 152 Curtain Rd"),
      stop("clutha", "22:00", "The Clutha, Stockwell St", { body: "Old riverside pub by the Clyde." }),
      stop("bed", "00:30", "Back to the DoubleTree"),
    ] },
    { id: "d2", date: "2026-11-20", title: "", city: "", place: "", rain: [], stops: [
      stop("train", "06:30", "LNER", { journey: "train" }),
      stop("market", "17:30", "Christmas market, East Princes Street Gardens", { doneAt: "x" }),
      stop("shop", "18:30", "Harry Potter Shop, 134 Oxford St"),
      stop("bags", "19:00", "Waverley: collect the bags", { doneAt: "x" }),
    ] },
  ],
} as unknown as Trip;

describe("journalPlaces", () => {
  const places = journalPlaces(trip);
  it("keeps places, drops errands and journeys, and lists a hotel once", () => {
    expect(places.map((p) => [p.name, p.kind])).toEqual([
      ["DoubleTree by Hilton Tower of London", "stay"],
      ["Tatar Bunar", "eat"],
      ["The Clutha", "drink"],
      ["Christmas market, East Princes Street Gardens", "do"],
      ["Harry Potter Shop", "do"],
    ]);
    expect(places[0].stops.map((s) => s.id)).toEqual(["hotel", "bed"]);
  });

  it("went: everything on a day nobody ticked, only the ticked on one somebody did", () => {
    expect(places.filter((p) => !p.went).map((p) => p.stop.id)).toEqual(["shop"]);
  });

  it("averages everyone's stars, whichever of its stops they're on", () => {
    expect(averageOf(places[0], [{ stopId: "hotel", userId: "a", stars: 5 }, { stopId: "bed", userId: "b", stars: 2 }])).toBe(3.5);
    expect(averageOf(places[1], [])).toBeUndefined();
  });

  it("shortens names to the place", () => {
    expect(placeName("One cocktail at Blue Dog, West George St")).toBe("Blue Dog");
    expect(placeName("Noodles at Chapstix on the way back")).toBe("Chapstix");
    expect(placeName("Johnnie Walker Princes Street: Journey of Flavour")).toBe("Johnnie Walker Princes Street: Journey of Flavour");
  });
});

describe("photos", () => {
  it("finds the day and the stop that had started, in the trip's own time", () => {
    expect(photoPlace(trip, "2026-11-19T18:22:00Z")).toEqual({ day: "2026-11-19", stopId: "dinner" }); // 19:22, ten minutes' grace
    expect(photoPlace(trip, "2026-11-19T06:00:00Z")).toEqual({ day: "2026-11-19", stopId: undefined });
    expect(photoPlace(trip, "2026-12-24T12:00:00Z")).toEqual({});
    expect(photoPlace(trip)).toEqual({});
  });

  it("reads the camera's clock in the trip's time zone, summer and winter", () => {
    expect(cameraTime("2026:11:20 17:42:10", "Europe/Copenhagen")).toBe("2026-11-20T16:42:10.000Z");
    expect(cameraTime("2026:07:20 17:42:10", "Europe/Copenhagen")).toBe("2026-07-20T15:42:10.000Z");
    expect(cameraTime("0000:00:00", "Europe/Copenhagen")).toBeUndefined();
  });

  it("finds the time a JPEG was taken, and gives up quietly on anything else", () => {
    // SOI, APP1 "Exif", little-endian TIFF: IFD0 points to an Exif IFD holding DateTimeOriginal.
    const b = new Uint8Array(90);
    const v = new DataView(b.buffer);
    v.setUint16(0, 0xffd8); v.setUint16(2, 0xffe1); v.setUint16(4, 80); v.setUint32(6, 0x45786966);
    const t = 12;
    v.setUint16(t, 0x4949); v.setUint16(t + 2, 42, true); v.setUint32(t + 4, 8, true);
    v.setUint16(t + 8, 1, true); v.setUint16(t + 10, 0x8769, true); v.setUint32(t + 18, 26, true);
    v.setUint16(t + 26, 1, true); v.setUint16(t + 28, 0x9003, true); v.setUint32(t + 36, 44, true);
    b.set(new TextEncoder().encode("2026:11:20 17:42:10"), t + 44);
    expect(exifTime(b.buffer)).toBe("2026:11:20 17:42:10");
    expect(exifTime(new Uint8Array(10).buffer)).toBeUndefined();
    expect(exifTime(b.buffer.slice(0, 30))).toBeUndefined();
  });

  it("picks the starred first and spreads the rest", () => {
    const photo = (id: string, star = false) => ({ id, star }) as Photo;
    const list = [photo("1"), photo("2"), photo("3", true), photo("4"), photo("5")];
    expect(pickPhotos(list, 3).map((p) => p.id)).toEqual(["3", "1", "4"]);
    expect(pickPhotos([], 3)).toEqual([]);
  });
});
