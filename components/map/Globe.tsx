"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ExpressionSpecification, GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import type { Destination } from "@/lib/destination";
import type { Stage } from "@/lib/types";
import { STAGE_LABEL } from "@/lib/tripEdit";
import { token, useTheme } from "@/lib/theme";
import { FLAGS, flagUrl } from "@/lib/flags";
import { FLAG_BANDS, groupFlags } from "@/lib/flagGroups";
import { DestinationMark } from "../Destination";
import type { FlightRoute } from "@/lib/world";
import type { MapRoute } from "./TripMap";

/** Places been, for the globe: countries shaded by how many of the people shown have been, city dots. */
export type GlobeBeen = { shading: Record<string, number>; people: number; cities: { lat: number; lng: number; name: string; country: string }[] };

export type GlobePin = { id: string; lat: number; lng: number; destination: Destination; done: boolean; stage?: Stage; name: string };

const STYLE = { light: "https://tiles.openfreemap.org/styles/positron", dark: "https://tiles.openfreemap.org/styles/dark" };
// Flag layers, one per zoom band: grouped on the whole globe, one per city close in (lib/flagGroups).
const FLAG_LAYERS = Array.from({ length: FLAG_BANDS + 1 }, (_, b) => `been-flags-${b}`);
const BEEN_LAYERS = ["been-fill", "been-line", "been-cities", ...FLAG_LAYERS];
const SPIN = 2.4; // degrees of longitude per second while idle: a slow turn, west to east like the Earth

/** The zoom at which the whole globe fills this share of the card's shorter side. */
function fitZoom(box: HTMLElement, share = 0.8) {
  const d = Math.min(box.clientWidth, box.clientHeight) * share;
  return Math.log2((d * Math.PI) / 512); // the equator is 512·2^z px around, so the disc is that over π
}

/**
 * Every trip on a globe you can turn: planned ones ringed blue, done ones green (the app's status
 * tones), each wearing its destination's landmark. It turns slowly until touched, then stays put.
 */
export function Globe({
  pins,
  routes = [],
  arcs,
  selectedId,
  onSelect,
  focus,
  been,
  cityMarks = "dot",
  onCountryTap,
  className = "",
}: {
  pins: GlobePin[];
  routes?: MapRoute[];
  arcs?: FlightRoute[]; // flights, as great circles
  selectedId?: string;
  onSelect: (id: string | undefined) => void;
  focus?: [number, number]; // the side to face; the globe turns there when it changes
  been?: GlobeBeen; // shown when set
  cityMarks?: "dot" | "flag"; // each city as a green dot or its country's flag
  onCountryTap?: (iso: string, name: string) => void;
  className?: string;
}) {
  const theme = useTheme();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [gen, setGen] = useState(0);
  const [readyGen, setReadyGen] = useState(0);
  const [faces, setFaces] = useState<{ id: string; el: HTMLElement }[]>([]);
  const leaned = useRef(false); // zoomed in on a selected trip
  const touched = useRef(false); // the person has moved the globe: stop turning it for them
  const onSelectRef = useRef(onSelect);
  const onCountryRef = useRef(onCountryTap);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onCountryRef.current = onCountryTap;
  });

  // Build the globe (again when the theme flips, for the matching style).
  useEffect(() => {
    let cancelled = false;
    let built = 0;
    (async () => {
      const ml = await import("maplibre-gl");
      await import("maplibre-gl/dist/maplibre-gl.css");
      ml.setWorkerUrl("/maplibre-worker.mjs");
      if (cancelled || !box.current) return;
      const m = new ml.Map({
        container: box.current,
        style: STYLE[theme],
        center: focus ? [focus[1], focus[0]] : [10, 48],
        zoom: fitZoom(box.current),
        minZoom: fitZoom(box.current, 0.55),
        maxZoom: 9,
        attributionControl: false, // added bottom-left below, clear of the years along the top
        // With a mouse or trackpad the wheel zooms; on a phone the page scrolls past it (pinch zooms there).
        scrollZoom: matchMedia("(hover: hover) and (pointer: fine)").matches,
        dragRotate: false,
        pitchWithRotate: false,
        fadeDuration: 0,
      });
      m.touchZoomRotate.disableRotation();
      // Zoom buttons for a mouse; on a phone, pinch does it and the buttons would crowd the filters.
      if (matchMedia("(min-width: 640px)").matches) m.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      m.addControl(new ml.AttributionControl({ compact: true }), "bottom-left");
      const stop = () => {
        touched.current = true;
      };
      m.on("mousedown", stop);
      m.on("touchstart", stop);
      m.on("wheel", stop);
      // style.load, not load: load waits until every visible tile is in at once, which a turning globe
      // may never reach on a slow connection. The projection and our layers need only the style.
      m.once("style.load", () => {
        if (cancelled) return;
        m.setProjection({ type: "globe" });
        // A thin atmosphere when the whole globe shows, gone as you zoom in.
        m.setSky({ "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0] });
        setReadyGen(built);
      });
      m.on("error", () => !cancelled && setReadyGen(built));
      // MapLibre opens the compact credit as each source's data arrives and folds it on the first drag.
      // Fold it to its ⓘ until the person touches the globe; after that, theirs to open.
      m.on("sourcedata", () => {
        if (!touched.current) box.current?.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show");
      });
      m.on("click", (e) => {
        // A tap on the globe itself (not a pin) puts the selection down.
        if (!(e.originalEvent.target as HTMLElement).closest("[data-globe-pin]")) onSelectRef.current(undefined);
      });
      map.current = m;
      setGen((g) => (built = g + 1));
      if (process.env.NODE_ENV !== "production") (window as unknown as { __turGlobe?: MlMap }).__turGlobe = m; // dev inspection
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
    };
    // focus only seeds the first view here; the effect below turns to a new one
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);

  // Pins: one marker per trip, its face rendered by React into the marker's element.
  useEffect(() => {
    const m = map.current;
    if (!gen || !m) return;
    let markers: Marker[] = [];
    let alive = true;
    (async () => {
      const ml = await import("maplibre-gl");
      if (!alive) return;
      const made = pins.map((p) => {
        const el = document.createElement("div");
        el.dataset.globePin = p.id;
        markers.push(new ml.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(m));
        return { id: p.id, el };
      });
      setFaces(made);
    })();
    return () => {
      alive = false;
      markers.forEach((mk) => mk.remove());
      markers = [];
    };
  }, [gen, pins]);

  // Past trips' routes, thin, in their tones.
  useEffect(() => {
    const m = map.current;
    if (!gen || readyGen !== gen || !m) return;
    const data = {
      type: "FeatureCollection" as const,
      features: routes
        .filter((r) => r.points.length > 1)
        .map((r) => ({
          type: "Feature" as const,
          properties: { color: token(r.tone === "past" ? "ok" : "accent") },
          geometry: { type: "LineString" as const, coordinates: r.points.map(([lat, lng]) => [lng, lat]) },
        })),
    };
    const src = m.getSource("globe-routes") as { setData?: (d: unknown) => void } | undefined;
    if (src?.setData) {
      src.setData(data);
      return;
    }
    try {
      m.addSource("globe-routes", { type: "geojson", data });
      m.addLayer({
        id: "globe-routes",
        type: "line",
        source: "globe-routes",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": ["get", "color"], "line-width": 2, "line-opacity": 0.75 },
      });
    } catch {
      // Offline: no style, no lines; the pins still show.
    }
  }, [gen, readyGen, routes]);

  // Flights, as thin blue great circles; a route flown more than once a little wider.
  useEffect(() => {
    const m = map.current;
    if (!gen || readyGen !== gen || !m) return;
    const data = {
      type: "FeatureCollection" as const,
      features: (arcs ?? []).map((r) => ({
        type: "Feature" as const,
        properties: { n: r.n },
        geometry: { type: "LineString" as const, coordinates: r.points.map(([lat, lng]) => [lng, lat]) },
      })),
    };
    const src = m.getSource<GeoJSONSource>("globe-flights");
    if (src) {
      src.setData(data);
      return;
    }
    try {
      m.addSource("globe-flights", { type: "geojson", data });
      m.addLayer({
        id: "globe-flights",
        type: "line",
        source: "globe-flights",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": token("accent"), "line-width": ["case", [">", ["get", "n"], 1], 2, 1.4], "line-opacity": 0.7 },
      });
    } catch {
      // Offline: no style, no lines.
    }
  }, [gen, readyGen, arcs]);

  // Places been: countries filled under the labels, a dot per city. The outlines load the first time.
  useEffect(() => {
    const m = map.current;
    if (!gen || readyGen !== gen || !m) return;
    const show = been ? "visible" : "none";
    if (!been) {
      for (const id of BEEN_LAYERS) if (m.getLayer(id)) m.setLayoutProperty(id, "visibility", "none");
      return;
    }
    let alive = true;
    (async () => {
      if (!m.getSource("been-countries")) {
        const geo = (await import("@/assets/geo/countries-50m.json")).default;
        if (!alive || m.getSource("been-countries")) return;
        const firstLabel = m.getStyle().layers.find((l) => l.type === "symbol")?.id; // fill under the place names
        try {
          m.addSource("been-countries", { type: "geojson", data: geo as GeoJSON.FeatureCollection });
          m.addLayer({ id: "been-fill", type: "fill", source: "been-countries", paint: { "fill-color": token("ok"), "fill-opacity": 0 } }, firstLabel);
          m.addLayer({ id: "been-line", type: "line", source: "been-countries", paint: { "line-color": token("ok"), "line-width": 0.8, "line-opacity": 0 } }, firstLabel);
          m.addSource("been-cities", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          m.addLayer({
            id: "been-cities",
            type: "circle",
            source: "been-cities",
            paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 2.5, 5, 4.5], "circle-color": token("ok"), "circle-stroke-color": token("card"), "circle-stroke-width": 1.5 },
          });
          // Flags: 72px images at pixel ratio 3, so 24px wide; smaller with the whole globe in view.
          // Each band shows its own grouping, with how many cities share a flag beside it.
          m.addSource("been-flags", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
          const font = m.getStyle().layers.find((l) => l.type === "symbol" && l.layout?.["text-font"]);
          const textFont = font?.type === "symbol" ? font.layout?.["text-font"] : undefined;
          FLAG_LAYERS.forEach((id, b) => {
            m.addLayer({
              id,
              type: "symbol",
              source: "been-flags",
              filter: ["==", ["get", "band"], b],
              ...(b > 0 && { minzoom: b }),
              ...(b < FLAG_BANDS && { maxzoom: b + 1 }),
              layout: {
                "icon-image": ["concat", "flag-", ["get", "country"]],
                "icon-size": ["interpolate", ["linear"], ["zoom"], 1, 0.7, 5, 1],
                "icon-allow-overlap": true,
                "icon-ignore-placement": true,
                ...(textFont && {
                  "text-field": ["case", [">", ["get", "count"], 1], ["to-string", ["get", "count"]], ""],
                  "text-font": textFont,
                  "text-size": 11,
                  "text-anchor": "left",
                  "text-offset": [0.85, 0.55],
                  "text-allow-overlap": true,
                  "text-ignore-placement": true,
                }),
              },
              paint: { "text-color": token("ink"), "text-halo-color": token("card"), "text-halo-width": 1.5 },
            });
          });
          m.on("click", "been-fill", (e) => {
            const p = e.features?.[0]?.properties as { iso?: string; name?: string } | undefined;
            if (p?.iso && m.getLayoutProperty("been-fill", "visibility") !== "none") onCountryRef.current?.(p.iso, p.name ?? p.iso);
          });
        } catch {
          return; // style gone (offline): nothing to shade on
        }
      }
      // One person: a single shade. Several: deeper where more of them have been.
      const codes = (n: number) => Object.keys(been.shading).filter((k) => been.shading[k] === n);
      const all = Object.keys(been.shading);
      const fill: unknown[] = ["match", ["get", "iso"]];
      if (been.people > 1) {
        const top = all.filter((k) => been.shading[k] >= been.people);
        const some = all.filter((k) => been.shading[k] < been.people);
        if (top.length) fill.push(top, 0.62);
        if (some.length) fill.push(some, 0.28);
      } else if (codes(1).length) fill.push(codes(1), 0.45);
      fill.push(0);
      m.setPaintProperty("been-fill", "fill-opacity", fill.length > 3 ? (fill as ExpressionSpecification) : 0);
      m.setPaintProperty("been-line", "line-opacity", all.length ? ["match", ["get", "iso"], all, 0.7, 0] : 0);
      // Flags load the first time each country needs one; a city whose flag can't load keeps its dot.
      const flagged = new Set<string>();
      if (cityMarks === "flag") {
        await Promise.all(
          [...new Set(been.cities.map((c) => c.country))].map(async (iso) => {
            if (!FLAGS.has(iso)) return;
            const id = `flag-${iso}`;
            if (!m.hasImage(id)) {
              try {
                const { data } = await m.loadImage(flagUrl(iso));
                if (!m.hasImage(id)) m.addImage(id, data, { pixelRatio: 3 });
              } catch {
                return; // offline and not cached: the dot stands in
              }
            }
            flagged.add(iso);
          }),
        );
        if (!alive) return;
      }
      m.getSource<GeoJSONSource>("been-cities")?.setData({
        type: "FeatureCollection",
        features: been.cities.map((c) => ({
          type: "Feature",
          properties: { name: c.name, country: c.country, flag: flagged.has(c.country) },
          geometry: { type: "Point", coordinates: [c.lng, c.lat] },
        })),
      });
      m.setFilter("been-cities", ["!=", ["get", "flag"], true]);
      m.getSource<GeoJSONSource>("been-flags")?.setData({
        type: "FeatureCollection",
        features: groupFlags(been.cities.filter((c) => flagged.has(c.country))).map((g) => ({
          type: "Feature",
          properties: { country: g.country, count: g.count, band: g.band },
          geometry: { type: "Point", coordinates: [g.lng, g.lat] },
        })),
      });
      for (const id of BEEN_LAYERS) m.setLayoutProperty(id, "visibility", show);
    })();
    return () => {
      alive = false;
    };
  }, [gen, readyGen, been, cityMarks]);

  // A new side to face (another year, or what's ahead): turn there, whole globe in view.
  const faced = useRef(focus);
  useEffect(() => {
    const m = map.current;
    if (!m || !focus || !box.current || (faced.current?.[0] === focus[0] && faced.current?.[1] === focus[1])) return;
    faced.current = focus;
    touched.current = true; // it has something to show now: stay on it
    leaned.current = false;
    m.easeTo({ center: [focus[1], focus[0]], zoom: fitZoom(box.current), duration: 1200, essential: false });
  }, [gen, focus]);

  // Selecting a trip turns the globe to it and leans in; putting it down pulls back to the whole globe.
  useEffect(() => {
    const m = map.current;
    if (!m || !box.current) return;
    const p = pins.find((x) => x.id === selectedId);
    if (p) {
      touched.current = true;
      leaned.current = true;
      m.flyTo({ center: [p.lng, p.lat], zoom: Math.max(m.getZoom(), 3.4), duration: 1400, essential: false });
    } else if (leaned.current) {
      leaned.current = false;
      m.easeTo({ zoom: fitZoom(box.current), duration: 1100, essential: false });
    }
  }, [selectedId, pins]);

  // The idle turn: until someone touches the globe, and never with reduced motion.
  useEffect(() => {
    const m = map.current;
    if (!gen || !m || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!touched.current && !m.isMoving()) {
        const c = m.getCenter();
        m.jumpTo({ center: [c.lng - SPIN * dt, c.lat] }); // the view drifts west, so the land moves east
      }
      raf = requestAnimationFrame(step); // pauses by itself when the tab is hidden
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [gen]);

  return (
    <div className={className}>
      <div ref={box} className="h-full w-full" aria-label="Globe of your trips" role="application" />
      {faces.map(({ id, el }) => {
        const p = pins.find((x) => x.id === id);
        if (!p) return null;
        const selected = p.id === selectedId;
        return createPortal(
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onSelect(selected ? undefined : p.id);
            }}
            aria-label={`${p.name}, ${p.stage ? STAGE_LABEL[p.stage] : p.done ? "Memory" : "Planning"}`}
            aria-pressed={selected}
            className={`block rounded-[14px] bg-card p-[3px] shadow-[0_3px_10px_rgb(0_0_0/0.28)] ring-2 transition-transform duration-300 ease-[cubic-bezier(.34,1.56,.64,1)] ${
              p.done ? "ring-ok" : "ring-accent"
            } ${selected ? "scale-[1.25]" : "hover:scale-110"}`}
          >
            <DestinationMark destination={p.destination} size={30} />
          </button>,
          el,
        );
      })}
    </div>
  );
}
