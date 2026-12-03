import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OFFER_FIELDS } from "../lib/offer.js";
import { externalIdFromUrl, parseDetailPage, parseSearchPage, SEARCH_URL } from "../providers/degewo.js";

// Echte Seiten von degewo.de, gespeichert am 2026-11-12 (keine Personendaten).
// search-1.html: Seite 1 ohne Sortierung · search-last.html: letzte Seite (11), nach Warmmiete sortiert
const fixture = (name) => readFileSync(new URL(`./fixtures/degewo/${name}`, import.meta.url), "utf8");
const DETAIL = "https://www.degewo.de/immosuche/details/";

const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]));

test("Kennung aus dem Link", () => {
  assert.equal(externalIdFromUrl(`${DETAIL}familienwohnung-mit-wbs-1`), "familienwohnung-mit-wbs-1");
  assert.equal(externalIdFromUrl("/immosuche/details/neubauwohnung/"), "neubauwohnung");
  assert.equal(externalIdFromUrl(SEARCH_URL), null);
  assert.equal(externalIdFromUrl("kein link"), null);
});

test("Trefferliste Seite 1: 10 Angebote, nächste Seite, Sortier-Link, Gesamtzahl", () => {
  const page = parseSearchPage(fixture("search-1.html"));
  assert.equal(page.detailUrls.length, 10);
  assert.ok(page.detailUrls.includes(`${DETAIL}1-zimmer-wohnung-in-koepenick`));
  for (const url of page.detailUrls) assert.ok(url.startsWith(DETAIL), url);
  assert.equal(page.totalCount, 107);

  // Fertige Links vom Server (mit cHash), Entities entschlüsselt, ohne #-Anker.
  assert.match(page.nextPageUrl, /^https:\/\/www\.degewo\.de\/immosuche\?.*%5Bpage%5D=2&.*&cHash=[0-9a-f]+$/);
  assert.match(page.sortByRentUrl,
    /^https:\/\/www\.degewo\.de\/immosuche\?.*%5BsortBy%5D=immobilie_preise_warmmiete&cHash=[0-9a-f]+$/);
});

test("Trefferliste letzte Seite: keine nächste Seite", () => {
  const page = parseSearchPage(fixture("search-last.html"));
  assert.equal(page.detailUrls.length, 7);
  assert.equal(page.nextPageUrl, null);
  assert.equal(page.totalCount, 107);
});

test("Trefferliste: leere Seite", () => {
  assert.deepEqual(parseSearchPage(""), { detailUrls: [], nextPageUrl: null, sortByRentUrl: null, totalCount: null });
});

test("Angebot ohne WBS: alle Felder", () => {
  const url = `${DETAIL}1-zimmer-wohnung-in-koepenick`;
  const offer = parseDetailPage(url, fixture("detail-ohne-wbs.html"));
  assert.deepEqual(Object.keys(offer), OFFER_FIELDS);
  assert.deepEqual(offer, {
    id: "degewo:1-zimmer-wohnung-in-koepenick",
    provider: "degewo",
    externalId: "1-zimmer-wohnung-in-koepenick",
    url,
    title: "1-Zimmer-Wohnung in Köpenick",
    street: "Zur Nachtheide 4",
    postalCode: "12557",
    city: "Berlin",
    district: "Treptow-Köpenick", // aus der PLZ, eindeutig
    locality: "Köpenick",
    rentCold: 843.03,
    operatingCosts: 59.17,
    heatingCosts: 67.82,
    rentWarm: 970.02, // steht als "970,02" + "Euro Warmmiete" auf der Seite
    rooms: 1,
    area: 45.52,
    floor: 5, // "5 von 5"
    buildYear: 2024,
    wbsRequired: false, // kein Feld „WBS-Pflicht“
    availableFrom: "sofort",
    imageUrl: "https://www.degewo.de/fileadmin/user_upload/tx_openimmo/connection-1/images/"
      + "5661-degewo_c8e01e5c-463c-4f1b-b207-25aa6f346ef0.jpg"
  });
});

test("Angebot mit WBS", () => {
  const offer = parseDetailPage(`${DETAIL}familienwohnung-mit-wbs-1`, fixture("detail-mit-wbs.html"));
  assert.deepEqual(
    pick(offer, ["title", "street", "postalCode", "rentCold", "operatingCosts", "heatingCosts", "rentWarm",
      "rooms", "area", "floor", "buildYear", "wbsRequired"]),
    {
      title: "Familienwohnung mit WBS", street: "Blochmannstraße 56B", postalCode: "12209",
      rentCold: 524.17, operatingCosts: 159.07, heatingCosts: 109.36, rentWarm: 792.6,
      rooms: 3, area: 76.48, floor: 2, buildYear: 1987, wbsRequired: true
    });
});

test("Angebot außerhalb Berlins (Falkensee)", () => {
  const offer = parseDetailPage(`${DETAIL}3-zimmer-in-falkensee-2`, fixture("detail-falkensee.html"));
  assert.deepEqual(pick(offer, ["street", "postalCode", "city", "rentWarm", "rooms", "area", "floor"]), {
    street: "Schwartzkopffstraße 26", postalCode: "14612", city: "Falkensee",
    rentWarm: 1489.64, rooms: 3, area: 84.09, floor: 4
  });
});

test("Angebot mit Einzugsdatum statt „sofort“", () => {
  const offer = parseDetailPage(`${DETAIL}nachmieter-zum-naechstmoeglichen-zeitpunkt-gesucht`,
    fixture("detail-frei-ab-datum.html"));
  assert.equal(offer.availableFrom, "2027-01-01");
  assert.equal(offer.rentWarm, 674.07);
});

test("Warmmiete = Kaltmiete + Betriebskosten kalt + warm (alle Beispielseiten)", () => {
  for (const name of ["detail-ohne-wbs.html", "detail-mit-wbs.html", "detail-falkensee.html", "detail-frei-ab-datum.html"]) {
    const offer = parseDetailPage(`${DETAIL}x`, fixture(name));
    const sum = Math.round((offer.rentCold + offer.operatingCosts + offer.heatingCosts) * 100) / 100;
    assert.equal(sum, offer.rentWarm, name);
  }
});

test("Kaputte oder leere Seite: Lücken statt geratener Werte, WBS unbekannt", () => {
  const offer = parseDetailPage(`${DETAIL}weg`, "<html><body><h1>Seite nicht gefunden</h1></body></html>");
  assert.equal(offer.id, "degewo:weg");
  assert.equal(offer.wbsRequired, null);
  for (const field of ["street", "rentCold", "rentWarm", "rooms", "area", "floor", "availableFrom"]) {
    assert.equal(offer[field], null, field);
  }
});

test("Grenz-PLZ 12623: Bezirk und Ortsteil aus der Kartenposition", () => {
  const url = "https://www.degewo.de/immosuche/details/neubau-familienfreundlich-wohnen-mahlsdorf-4-zimmer-wohnung-mit-terrasse";
  const offer = parseDetailPage(url, fixture("detail-grenz-plz.html"));
  assert.equal(offer.postalCode, "12623"); // Kaulsdorf, Köpenick oder Mahlsdorf
  assert.equal(offer.district, "Marzahn-Hellersdorf");
  assert.equal(offer.locality, "Mahlsdorf");
  assert.equal(offer.rentWarm, 1826.69);
});
