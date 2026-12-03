import { test } from "node:test";
import assert from "node:assert/strict";
import { localityAt } from "../lib/berlin-geo.js";
import { ORTSTEIL_POLYGONS } from "../lib/berlin-ortsteile-geo.js";
import { DISTRICT_LOCALITIES } from "../lib/berlin-areas.js";
import { findCoordinates } from "../lib/parse-helpers.js";

test("Grenzdaten: alle Ortsteile bekannt (Schlachtensee fehlt in der Quelle)", () => {
  const all = Object.values(DISTRICT_LOCALITIES).flat();
  const names = Object.keys(ORTSTEIL_POLYGONS);
  assert.equal(names.length, 96);
  for (const name of names) assert.ok(all.includes(name), name);
  assert.deepEqual(all.filter((name) => !names.includes(name)), ["Schlachtensee"]);
});

test("Koordinate → Ortsteil", () => {
  assert.equal(localityAt(52.5199278, 13.6414443), "Mahlsdorf"); // Stralsunder Straße 16, 12623
  assert.equal(localityAt(52.5163, 13.3777), "Mitte"); // Brandenburger Tor
  assert.equal(localityAt("52.4150962", "13.3208604"), "Lichterfelde"); // als Text
  assert.equal(localityAt(52.5575355, 13.0935687), null); // Falkensee
  assert.equal(localityAt(0, 0), null);
  assert.equal(localityAt(null, 13.4), null);
  assert.equal(localityAt("", ""), null);
});

test("Koordinaten aus der Kartenansicht", () => {
  assert.deepEqual(findCoordinates('<div class="c-gmap__map" data-lat="52.5199278" data-long="13.6414443"'), { latitude: 52.5199278, longitude: 13.6414443 });
  assert.deepEqual(findCoordinates('<div data-lat="52.55" data-lng="13.22">'), { latitude: 52.55, longitude: 13.22 });
  assert.deepEqual(findCoordinates('<div data-location-lat="52.55642" data-location-lng="13.395745">'), { latitude: 52.55642, longitude: 13.395745 });
  assert.deepEqual(findCoordinates('{"lat":0,"lon":0},{"type":"point","lat":52.45,"lon":13.52}'), { latitude: 52.45, longitude: 13.52 });
  assert.deepEqual(findCoordinates("<p>keine Karte</p>"), { latitude: null, longitude: null });
});
