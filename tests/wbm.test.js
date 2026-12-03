import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OFFER_FIELDS } from "../lib/offer.js";
import { externalIdFromUrl, parseDetailPage, parseSearchPage, SEARCH_URL } from "../providers/wbm.js";

// Echte Seiten von wbm.de, gespeichert am 2026-11-12 (nur Team-Postfach info@wbm.de, Fotonachweis).
// Zu dem Zeitpunkt hatte WBM nur 3 Wohnungen, also nur eine Seite ohne Blättern.
const fixture = (name) => readFileSync(new URL(`./fixtures/wbm/${name}`, import.meta.url), "utf8");
const DETAIL = "https://www.wbm.de/wohnungen-berlin/angebote/details/";

const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]));

test("Kennung aus dem Link", () => {
  assert.equal(externalIdFromUrl(`${DETAIL}exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte/`),
    "exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte");
  assert.equal(externalIdFromUrl("/wohnungen-berlin/angebote/details/abc"), "abc");
  assert.equal(externalIdFromUrl(SEARCH_URL), null);
});

test("Trefferliste: 3 Angebote, keine weitere Seite, Gesamtzahl", () => {
  const page = parseSearchPage(fixture("search.html"));
  assert.deepEqual(page, {
    detailUrls: [
      `${DETAIL}1-zimmer-wohnung-in-neukoelln-wbs-160-180-220-erforderlich/`,
      `${DETAIL}exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte/`,
      `${DETAIL}wbs-160-180-220-perfekt-fuer-kleine-familien-3-zimmer-wohnung-mit-balkon/`
    ],
    nextPageUrl: null,
    totalCount: 3,
    areaByUrl: {
      [`${DETAIL}1-zimmer-wohnung-in-neukoelln-wbs-160-180-220-erforderlich/`]: "Neukölln",
      [`${DETAIL}exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte/`]: "Mitte",
      [`${DETAIL}wbs-160-180-220-perfekt-fuer-kleine-familien-3-zimmer-wohnung-mit-balkon/`]: "Spandau"
    }
  });
});

test("Gebietsname aus der Trefferliste klärt Grenz-PLZ (10179: Mitte oder Friedrichshain)", () => {
  const url = `${DETAIL}exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte/`;
  const withHint = parseDetailPage(url, fixture("detail-ohne-wbs.html"), { areaHints: ["Mitte"] });
  assert.equal(withHint.postalCode, "10179");
  assert.equal(withHint.district, "Mitte");
  const without = parseDetailPage(url, fixture("detail-ohne-wbs.html"));
  assert.equal(without.district, null);
  // Passt der Name nicht zur PLZ, wird er ignoriert.
  assert.equal(parseDetailPage(url, fixture("detail-ohne-wbs.html"), { areaHints: ["Spandau"] }).district, null);
});

test("Trefferliste: Blätter-Widget wie bei degewo", () => {
  const html = `<p>25 Mietwohnungen in Berlin</p>
    <a class="c-pagination__link c-pagination__link--next" href="/wohnungen-berlin/angebote/?tx_openimmo_immobilie%5Bpage%5D&#x3D;2&amp;cHash&#x3D;abc#liste">weiter</a>`;
  const page = parseSearchPage(html);
  assert.equal(page.totalCount, 25);
  assert.equal(page.nextPageUrl, "https://www.wbm.de/wohnungen-berlin/angebote/?tx_openimmo_immobilie%5Bpage%5D=2&cHash=abc");
  const last = parseSearchPage('<a class="c-pagination__link--next is-disabled" aria-disabled="true">weiter</a>');
  assert.equal(last.nextPageUrl, null);
});

test("Angebot ohne WBS: alle Felder", () => {
  const url = `${DETAIL}exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte/`;
  const offer = parseDetailPage(url, fixture("detail-ohne-wbs.html"));
  assert.deepEqual(Object.keys(offer), OFFER_FIELDS);
  assert.deepEqual(offer, {
    id: "WBM:exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte",
    provider: "WBM",
    externalId: "exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte",
    url,
    title: "Exklusive 4-Zimmer-Wohnung mit Dachterrasse in Mitte",
    street: "Köpenicker Strasse 107",
    postalCode: "10179",
    city: "Berlin",
    district: null, // Grenz-PLZ 10179: Mitte oder Friedrichshain-Kreuzberg
    locality: null,
    rentCold: 2081.73,
    operatingCosts: null, // WBM nennt nur die Summe „Nebenkosten“ (416,34 €)
    heatingCosts: null,
    rentWarm: 2498.07,
    rooms: 4,
    area: 99.13, // "Größe: ca. 99.13 m²" – Punkt als Komma
    floor: 2,
    buildYear: 2026,
    wbsRequired: false, // "WBS erforderlich: Nein"
    availableFrom: "sofort",
    imageUrl: "https://www.wbm.de/fileadmin/user_upload/tx_openimmo/connection-3/images/"
      + "79002-f325047a299714d19d2230996e0ab870.jpg"
  });
});

test("Angebot mit WBS (Formular „WBS vorhanden: ja/nein“ zählt nicht)", () => {
  const offer = parseDetailPage(`${DETAIL}1-zimmer-wohnung-in-neukoelln-wbs-160-180-220-erforderlich/`,
    fixture("detail-mit-wbs.html"));
  assert.deepEqual(
    pick(offer, ["street", "postalCode", "rentCold", "rentWarm", "rooms", "area", "floor", "buildYear", "wbsRequired"]),
    {
      street: "Christoph-Ruden-Strasse 12", postalCode: "12349", rentCold: 541.97, rentWarm: 761.97,
      rooms: 1, area: 51.7, floor: 7, buildYear: 1975, wbsRequired: true
    });
});

test("Kaputte oder leere Seite: Lücken statt geratener Werte", () => {
  const offer = parseDetailPage(`${DETAIL}weg/`, "<html><body><h1>Seite nicht gefunden</h1></body></html>");
  assert.equal(offer.id, "WBM:weg");
  for (const field of ["street", "rentCold", "rentWarm", "rooms", "area", "floor", "wbsRequired", "availableFrom"]) {
    assert.equal(offer[field], null, field);
  }
});
