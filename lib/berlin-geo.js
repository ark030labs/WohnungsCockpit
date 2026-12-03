// Ortsteil zu einer Koordinate (Punkt-in-Polygon auf den amtlichen Ortsteil-Grenzen).
//
// Nur für den Abruf (Parser → createOffer), nicht für die App im Browser: Die Grenzdaten sind
// ~250 KB groß. Läuft in Node und in Supabase (Deno).

import { ORTSTEIL_POLYGONS } from "./berlin-ortsteile-geo.js";

/** Grob um Berlin herum; alles außerhalb wird gar nicht erst geprüft. */
const BOUNDS = { minLon: 13.05, maxLon: 13.8, minLat: 52.3, maxLat: 52.7 };

// Ray casting; ring = [lon, lat, lon, lat, …]
function inRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    const xi = ring[i], yi = ring[i + 1], xj = ring[j], yj = ring[j + 1];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(lon, lat, rings) {
  if (!inRing(lon, lat, rings[0])) return false;
  for (let i = 1; i < rings.length; i++) if (inRing(lon, lat, rings[i])) return false;
  return true;
}

/** Hüllrechtecke einmal vorberechnen, damit nicht jedes Polygon voll geprüft wird. */
const ENTRIES = Object.entries(ORTSTEIL_POLYGONS).map(([name, polygons]) => {
  let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const polygon of polygons) {
    const outer = polygon[0];
    for (let i = 0; i < outer.length; i += 2) {
      minLon = Math.min(minLon, outer[i]); maxLon = Math.max(maxLon, outer[i]);
      minLat = Math.min(minLat, outer[i + 1]); maxLat = Math.max(maxLat, outer[i + 1]);
    }
  }
  return { name, polygons, minLon, maxLon, minLat, maxLat };
});

/** Text oder Zahl → Koordinate, sonst null. */
function coordinate(value) {
  const n = typeof value === "number" ? value : Number(String(value ?? "").trim().replace(",", "."));
  return Number.isFinite(n) && String(value ?? "").trim() !== "" ? n : null;
}

/**
 * Ortsteil, in dem der Punkt liegt, oder null (außerhalb Berlins, unbrauchbare Werte).
 * @param {number|string|null} latitude
 * @param {number|string|null} longitude
 * @returns {string|null}
 */
export function localityAt(latitude, longitude) {
  const lat = coordinate(latitude);
  const lon = coordinate(longitude);
  if (lat === null || lon === null) return null;
  if (lon < BOUNDS.minLon || lon > BOUNDS.maxLon || lat < BOUNDS.minLat || lat > BOUNDS.maxLat) return null;
  for (const e of ENTRIES) {
    if (lon < e.minLon || lon > e.maxLon || lat < e.minLat || lat > e.maxLat) continue;
    if (e.polygons.some((rings) => inPolygon(lon, lat, rings))) return e.name;
  }
  return null;
}
