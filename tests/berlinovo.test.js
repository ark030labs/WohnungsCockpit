import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OFFER_FIELDS } from "../lib/offer.js";
import { externalIdFromUrl, parseDetailPage, parseSearchPage, SEARCH_URL } from "../providers/berlinovo.js";

// Echte Seiten von berlinovo.de, gespeichert am 2026-11-12 (nur Zentrale und Team-Postfach).
// search-1.html: Seite 1 von 14 · search-last.html: Seite 14 (6 Angebote)
const fixture = (name) => readFileSync(new URL(`./fixtures/berlinovo/${name}`, import.meta.url), "utf8");
const DETAIL = "https://www.berlinovo.de/wohnung-id/";
const IMAGES = "https://www.berlinovo.de/sites/default/files/styles/object_details_main/public/images/wohnungen/";

const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]));

test("Kennung aus dem Link", () => {
  assert.equal(externalIdFromUrl(`${DETAIL}3012-2151-53`), "3012-2151-53");
  assert.equal(externalIdFromUrl("/wohnung-id/1100-146-2073/"), "1100-146-2073");
  assert.equal(externalIdFromUrl(SEARCH_URL), null);
});

test("Trefferliste Seite 1: 10 Angebote, nächste Seite, Gesamtzahl", () => {
  const page = parseSearchPage(fixture("search-1.html"));
  assert.equal(page.detailUrls.length, 10);
  for (const url of page.detailUrls) assert.match(url, /^https:\/\/www\.berlinovo\.de\/wohnung-id\/[\d-]+$/);
  assert.equal(page.nextPageUrl, "https://www.berlinovo.de/de/wohnungen/suche?page=1");
  assert.equal(page.totalCount, 136);
});

test("Trefferliste letzte Seite: keine nächste Seite", () => {
  const page = parseSearchPage(fixture("search-last.html"), `${SEARCH_URL}?page=13`);
  assert.equal(page.detailUrls.length, 6);
  assert.equal(page.nextPageUrl, null);
  assert.equal(page.totalCount, 136);
});

test("Angebot ohne Servicepauschale: alle Felder", () => {
  const url = `${DETAIL}1100-146-2073`;
  const offer = parseDetailPage(url, fixture("detail-ohne-pauschale.html"));
  assert.deepEqual(Object.keys(offer), OFFER_FIELDS);
  assert.deepEqual(offer, {
    id: "berlinovo:1100-146-2073",
    provider: "berlinovo",
    externalId: "1100-146-2073",
    url,
    title: "Seniorenwohnung in Kaulsdorf Nord!",
    street: "Tollensestraße 22",
    postalCode: "12619",
    city: "Berlin",
    district: "Marzahn-Hellersdorf", // aus der PLZ (Hellersdorf/Kaulsdorf → Ortsteil offen)
    locality: null,
    rentCold: 491.95,
    operatingCosts: 110,
    heatingCosts: 111, // "111.00 €" – Punkt statt Komma
    rentWarm: 712.95,
    rooms: 2, // "2,0"
    area: 59.87,
    floor: 2,
    buildYear: 1982,
    wbsRequired: null, // berlinovo sagt nichts zum WBS
    availableFrom: "sofort", // "Bezug: ab sofort"
    imageUrl: `${IMAGES}berlinovo_f5a726cf-677c-4531-b7ab-c9a7b0f485b5.jpg?itok=MJ9I53tt`
  });
});

test("Servicepauschale: rentWarm ist die Bruttogesamtmiete (Warmmiete 752,01 € + 20 €)", () => {
  const offer = parseDetailPage(`${DETAIL}1100-2501-17`, fixture("detail-servicepauschale.html"));
  assert.deepEqual(pick(offer, ["street", "rentCold", "operatingCosts", "heatingCosts", "rentWarm"]), {
    street: "Ringslebenstraße 2b", rentCold: 534.6, operatingCosts: 137.02, heatingCosts: 80.39, rentWarm: 772.01
  });
});

test("WBS nur aus „Zusätzliche Information“ („* mit passendem WBS *“)", () => {
  const offer = parseDetailPage(`${DETAIL}3012-2151-53`, fixture("detail-mit-wbs.html"));
  assert.deepEqual(pick(offer, ["street", "rooms", "rentWarm", "wbsRequired"]), {
    street: "Schnellerstr. 102a", rooms: 1.5, rentWarm: 569, wbsRequired: true
  });
});

test("Dachgeschoss ohne Etagenangabe, „Verfügbar ab“ mit Datum", () => {
  const offer = parseDetailPage(`${DETAIL}3015-2067-13`, fixture("detail-dachgeschoss.html"));
  assert.deepEqual(pick(offer, ["street", "floor", "availableFrom", "rentWarm"]), {
    street: "Cunistr. 41", floor: null, availableFrom: "2027-01-01", rentWarm: 1035
  });
});

test("Kaputte oder leere Seite: Lücken statt geratener Werte", () => {
  const offer = parseDetailPage(`${DETAIL}0-0-0`, "<html><body><p>Nicht gefunden</p></body></html>");
  assert.equal(offer.id, "berlinovo:0-0-0");
  for (const field of ["title", "street", "rentCold", "rentWarm", "rooms", "area", "floor", "wbsRequired", "imageUrl"]) {
    assert.equal(offer[field], null, field);
  }
});
