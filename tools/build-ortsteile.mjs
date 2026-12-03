// Baut lib/berlin-ortsteile-geo.js aus den amtlichen Ortsteil-Grenzen.
//
// Quelle: Geoportal Berlin / ALKIS Ortsteile, als GeoJSON (WGS84) aufbereitet von der
// Technologiestiftung Berlin. Lizenz: Datenlizenz Deutschland – Zero – Version 2.0.
// Aufruf: node tools/build-ortsteile.mjs [datei.geojson]
// Ohne Datei wird die Quelle heruntergeladen. Ergebnis ist reine Daten-Datei, nicht von Hand ändern.
import { readFile, writeFile } from "node:fs/promises";

const SOURCE = "https://tsb-opendata.s3.eu-central-1.amazonaws.com/ortsteile/lor_ortsteile.geojson";
// Vereinfachung: Punkte, die weniger als ~2 m von der Linie abweichen, fallen weg.
const TOLERANCE = 0.00002;
const DIGITS = 5; // ~1 m

const file = process.argv[2];
const geo = JSON.parse(file ? await readFile(file, "utf8") : await (await fetch(SOURCE)).text());

function perpendicular([x, y], [x1, y1], [x2, y2]) {
  const dx = x2 - x1;
  const dy = (y2 - y1) * 1.64; // Breitengrad in Berlin: 1° Länge ≈ 0,61° Breite
  const px = x - x1;
  const py = (y - y1) * 1.64;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(px, py);
  return Math.abs(dx * py - dy * px) / len;
}

function simplify(points) {
  if (points.length <= 4) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let max = 0;
    let index = -1;
    for (let i = a + 1; i < b; i++) {
      const d = perpendicular(points[i], points[a], points[b]);
      if (d > max) { max = d; index = i; }
    }
    if (max > TOLERANCE * 1.64) {
      keep[index] = 1;
      stack.push([a, index], [index, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

// Ringe als flache Zahlenliste [lon, lat, lon, lat, …], gerundet.
const round = (n) => Number(n.toFixed(DIGITS));
const ring = (points) => simplify(points).flatMap(([lon, lat]) => [round(lon), round(lat)]);

const out = {};
for (const feature of geo.features) {
  const name = feature.properties.OTEIL;
  const { type, coordinates } = feature.geometry;
  const polygons = type === "Polygon" ? [coordinates] : coordinates;
  out[name] = polygons.map((polygon) => polygon.map(ring));
}

const header = `// Grenzen der Berliner Ortsteile, vereinfacht (Abweichung höchstens ~2 m).
// Erzeugt von tools/build-ortsteile.mjs – nicht von Hand ändern.
// Quelle: Geoportal Berlin / ALKIS Ortsteile (über Technologiestiftung Berlin),
// Datenlizenz Deutschland – Zero – Version 2.0. Stand der Quelle: vor der Teilung von Nikolassee,
// Schlachtensee liegt hier noch in Nikolassee.
//
// Format: Ortsteil → Polygone → Ringe (erster = Außenrand, weitere = Löcher) → [lon, lat, lon, lat, …].
// Reine Daten, keine Importe: läuft in Node, im Browser und in Supabase (Deno).

export const ORTSTEIL_POLYGONS = Object.freeze(${JSON.stringify(out)});
`;
await writeFile(new URL("../lib/berlin-ortsteile-geo.js", import.meta.url), header);
console.log(`${Object.keys(out).length} Ortsteile, ${Buffer.byteLength(header)} Bytes`);
