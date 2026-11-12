import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DISTRICT_LOCALITIES, POSTAL_CODE_LOCALITIES,
  areasForPostalCode, districtOfLocality, officialLocality, resolveArea
} from "../lib/berlin-areas.js";

test("Tabelle: 12 Bezirke, 97 Ortsteile, 190 PLZ, jeder PLZ-Ortsteil ist bekannt", () => {
  assert.equal(Object.keys(DISTRICT_LOCALITIES).length, 12);
  const localities = Object.values(DISTRICT_LOCALITIES).flat();
  assert.equal(localities.length, 97);
  assert.equal(new Set(localities).size, 97, "kein Ortsteil in zwei Bezirken");
  assert.equal(Object.keys(POSTAL_CODE_LOCALITIES).length, 190);
  for (const [postalCode, list] of Object.entries(POSTAL_CODE_LOCALITIES)) {
    assert.match(postalCode, /^1[0-4]\d{3}$/);
    assert.ok(list.length > 0, postalCode);
    for (const locality of list) assert.ok(localities.includes(locality), `${postalCode}: ${locality}`);
  }
});

test("Ortsteilnamen: Schreibweise egal, Bezirk eindeutig", () => {
  assert.equal(officialLocality("prenzlauer berg"), "Prenzlauer Berg");
  assert.equal(officialLocality("Koepenick"), "Köpenick");
  assert.equal(officialLocality("Neu Hohenschönhausen"), "Neu-Hohenschönhausen");
  assert.equal(officialLocality("Kaulsdorf Nord"), null);
  assert.equal(districtOfLocality("Wedding"), "Mitte");
  assert.equal(districtOfLocality("Märkisches Viertel"), "Reinickendorf");
});

test("PLZ-Kandidaten, auch über Bezirksgrenzen", () => {
  assert.deepEqual(areasForPostalCode("10115"), { districts: ["Mitte"], localities: ["Mitte"] });
  assert.deepEqual(areasForPostalCode("10119"), { districts: ["Mitte", "Pankow"], localities: ["Mitte", "Prenzlauer Berg"] });
  assert.deepEqual(areasForPostalCode("16341"), { districts: [], localities: [] });
  assert.deepEqual(areasForPostalCode(null), { districts: [], localities: [] });
});

test("resolveArea: eindeutige PLZ füllt beides", () => {
  assert.deepEqual(resolveArea({ postalCode: "12557", city: "Berlin" }), { district: "Treptow-Köpenick", locality: "Köpenick" });
});

test("resolveArea: mehrere Ortsteile im selben Bezirk → nur Bezirk", () => {
  assert.deepEqual(resolveArea({ postalCode: "13359" }), { district: "Mitte", locality: null });
});

test("resolveArea: Grenz-PLZ über zwei Bezirke → nichts geraten", () => {
  assert.deepEqual(resolveArea({ postalCode: "10179", city: "Berlin" }), { district: null, locality: null });
});

test("resolveArea: Ortsteil vom Anbieter gilt und liefert den Bezirk", () => {
  assert.deepEqual(resolveArea({ postalCode: "10179", locality: "friedrichshain" }),
    { district: "Friedrichshain-Kreuzberg", locality: "Friedrichshain" });
  // PLZ 13359 hätte auch Wedding – der Anbieter sagt Gesundbrunnen, das gilt.
  assert.deepEqual(resolveArea({ postalCode: "13359", locality: "Gesundbrunnen" }), { district: "Mitte", locality: "Gesundbrunnen" });
});

test("resolveArea: unbekannte Anbieter-Namen bleiben stehen", () => {
  assert.deepEqual(resolveArea({ postalCode: "12619", locality: "Kaulsdorf-Nord" }),
    { district: "Marzahn-Hellersdorf", locality: "Kaulsdorf-Nord" });
  assert.deepEqual(resolveArea({ postalCode: "12619", district: "Marzahn" }), { district: "Marzahn", locality: null });
});

test("resolveArea: außerhalb Berlins kein Nachschlagen", () => {
  assert.deepEqual(resolveArea({ postalCode: "10115", city: "Falkensee" }), { district: null, locality: null });
  assert.deepEqual(resolveArea({ postalCode: "16341", city: "Panketal", locality: "Zepernick" }), { district: null, locality: "Zepernick" });
});
