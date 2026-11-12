import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeOffers, OFFER_FIELDS } from "../lib/offer.js";
import {
  detailUrl, offerFromItem, parseDetailPage, parseSearchList, searchUrl
} from "../providers/stadtundland.js";

// Echte Antworten von stadtundland.de, gespeichert am 2026-11-12
// (Liste auf 3 Wohnungen + 1 Stellplatz gekürzt).
const fixture = (name) => readFileSync(new URL(`./fixtures/stadtundland/${name}`, import.meta.url), "utf8");

test("Such-URL und Link zur Angebotsseite", () => {
  assert.equal(searchUrl(), "https://d2396ha8oiavw0.cloudfront.net/sul-main/immoSearch?limit=500");
  assert.match(searchUrl({ limit: 10, offset: 20 }), /\?limit=10&offset=20$/);
  assert.equal(detailUrl("1001/5156/00090"), "https://stadtundland.de/wohnungssuche/1001%2F5156%2F00090");
});

test("Trefferliste: nur Wohnungen, Stellplätze fallen weg", () => {
  const offers = parseSearchList(fixture("list.json"));
  assert.equal(offers.length, 3);
  for (const offer of offers) assert.deepEqual(Object.keys(offer), OFFER_FIELDS);
  assert.ok(offers.every((offer) => offer.id.startsWith("STADT UND LAND:1001/")));
});

test("Trefferliste: Kosten in gemischter Schreibweise richtig gelesen", () => {
  const offer = parseSearchList(fixture("list.json")).find((o) => o.externalId === "1001/5156/00118");
  assert.deepEqual(
    pick(offer, ["street", "postalCode", "city", "locality", "rentCold", "operatingCosts", "heatingCosts", "rentWarm", "rooms", "area"]),
    {
      street: "Vereinsstr. 16", postalCode: "12487", city: "Berlin", locality: null,
      rentCold: 1486.87, operatingCosts: 205, heatingCosts: 108, rentWarm: 1799.87, rooms: 4, area: 87.36
    });
  // Diese Angaben gibt es nur auf der Angebotsseite:
  assert.deepEqual(pick(offer, ["floor", "buildYear", "wbsRequired", "availableFrom"]),
    { floor: null, buildYear: null, wbsRequired: null, availableFrom: null });
  assert.match(offer.imageUrl, /^https:\/\/d2396ha8oiavw0\.cloudfront\.net\/wohnungshelden\/.+\.jpg$/);
});

test("Angebotsseite Erdgeschoss: alle Felder", () => {
  const url = detailUrl("1001/5156/00118");
  const offer = parseDetailPage(url, fixture("detail-erdgeschoss.html"));
  assert.deepEqual(offer, {
    id: "STADT UND LAND:1001/5156/00118",
    provider: "STADT UND LAND",
    externalId: "1001/5156/00118",
    url,
    title: "Attraktive 4-Zimmer-Wohnung mit Gäste-WC und Abstellraum",
    street: "Vereinsstr. 16",
    postalCode: "12487",
    city: "Berlin",
    district: "Treptow-Köpenick", // aus der PLZ (Ortsteil offen)
    locality: null,
    rentCold: 1486.87,
    operatingCosts: 205,
    heatingCosts: 108,
    rentWarm: 1799.87,
    rooms: 4,
    area: 87.36,
    floor: 0,
    buildYear: 2024,
    wbsRequired: false,
    availableFrom: "2026-10-01",
    imageUrl: offer.imageUrl
  });
  assert.match(offer.imageUrl, /^https:\/\/d2396ha8oiavw0\.cloudfront\.net\/wohnungshelden\//);
});

test("Angebotsseite mit WBS", () => {
  const offer = parseDetailPage(detailUrl("1001/5276/00020"), fixture("detail-mit-wbs.html"));
  assert.deepEqual(pick(offer, ["wbsRequired", "floor", "buildYear", "availableFrom"]),
    { wbsRequired: true, floor: 2, buildYear: 2026, availableFrom: "2026-12-01" });
});

test("Angebotsseite Dachgeschoss: Etage unbekannt, frei ab sofort", () => {
  const offer = parseDetailPage(detailUrl("1001/5106/00088"), fixture("detail-dachgeschoss.html"));
  assert.equal(offer.floor, null);
  assert.equal(offer.availableFrom, "sofort");
});

test("Liste + Angebotsseite ergeben dasselbe, die Seite ergänzt nur", () => {
  const listOffer = parseSearchList(fixture("list.json")).find((o) => o.externalId === "1001/5156/00118");
  const detail = parseDetailPage(listOffer.url, fixture("detail-erdgeschoss.html"));
  assert.deepEqual(mergeOffers(listOffer, detail), detail);
});

test("Datensatz: Sonderfälle", () => {
  const item = (details, costs = {}) => ({
    address: { street: "Musterstr.", house_number: "1", postal_code: "12345", city: "Berlin" },
    details: { immoType: "wohnung", immoNumber: "1/2/3", ...details },
    costs
  });
  assert.equal(offerFromItem(item({ availableFrom: "00.00.0000" })).availableFrom, null);
  assert.equal(offerFromItem(item({}, { coldRent: "1.999", warmRent: "2.345,6" })).rentCold, 1999);
  assert.equal(offerFromItem(item({}, { warmRent: "2.345,6" })).rentWarm, 2345.6);
  assert.equal(offerFromItem(item({ floor: "-1" })).floor, -1);
  assert.equal(offerFromItem(item({ floor: "" })).floor, null);
  assert.equal(offerFromItem({ details: { immoType: "parken", immoNumber: "x" } }), null);
  assert.equal(offerFromItem(null), null);
});

test("Seite ohne Datensatz → null statt Fehler", () => {
  assert.equal(parseDetailPage("", "<html><body>Nicht gefunden</body></html>"), null);
  assert.equal(parseDetailPage("", 'self.__next_f.push([1,"{\\"immoItem\\":{kaputt"])'), null);
});

function pick(object, keys) {
  return Object.fromEntries(keys.map((key) => [key, object[key]]));
}
