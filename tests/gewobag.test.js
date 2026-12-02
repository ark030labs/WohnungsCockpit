import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OFFER_FIELDS } from "../lib/offer.js";
import { externalIdFromUrl, parseDetailPage, parseSearchPage, SEARCH_URL } from "../providers/gewobag.js";

// Echte Seiten von gewobag.de, gespeichert am 2026-11-12 (nur Team-Postfächer und Service-Nummer).
// search-1.html: Seite 1 von 6 · search-last.html: Seite 6 (4 Angebote)
const fixture = (name) => readFileSync(new URL(`./fixtures/gewobag/${name}`, import.meta.url), "utf8");
const DETAIL = "https://www.gewobag.de/fuer-mietinteressentinnen/mietangebote/";
const MEDIA = "https://www.gewobag.de/wp-content/uploads/gewo-immo-media/";

const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]));

test("Kennung aus dem Link", () => {
  assert.equal(externalIdFromUrl(`${DETAIL}0100-01008-0202-0042/`), "0100-01008-0202-0042");
  assert.equal(externalIdFromUrl("/fuer-mietinteressentinnen/mietangebote/1000-00177-0103-0061"), "1000-00177-0103-0061");
  assert.equal(externalIdFromUrl(SEARCH_URL), null);
});

test("Kennungen mit Endung (seit 27.11.: „-vms“, „-deal“), aber keine Menü-Links", () => {
  assert.equal(externalIdFromUrl(`${DETAIL}6027-32595-0101-0001-vms/`), "6027-32595-0101-0001-vms");
  assert.equal(externalIdFromUrl(`${DETAIL}6011-31045-0252-deal/`), "6011-31045-0252-deal");
  const html = ["6027-32595-0101-0001-vms", "6011-31045-0252-deal", "0100-01008-0202-0042", "wohnung", "gewerbe", "parken"]
    .map((path) => `<a href="${DETAIL}${path}/">x</a>`).join("");
  assert.deepEqual(parseSearchPage(html).detailUrls.map(externalIdFromUrl),
    ["6027-32595-0101-0001-vms", "6011-31045-0252-deal", "0100-01008-0202-0042"]);
});

test("Trefferliste Seite 1: 20 Angebote, nächste Seite, Gesamtzahl", () => {
  const page = parseSearchPage(fixture("search-1.html"));
  assert.equal(page.detailUrls.length, 20);
  for (const url of page.detailUrls) assert.match(url, /^https:\/\/www\.gewobag\.de\/fuer-mietinteressentinnen\/mietangebote\/[\d-]+\/$/);
  assert.equal(page.totalCount, 104);
  // Der Link der Seite ist leicht kaputt („…sort-by#038;…“) – der Teil ab # fällt weg.
  assert.equal(page.nextPageUrl, "https://www.gewobag.de/fuer-mietinteressentinnen/suche/wohnung/page/2/"
    + "?gesamtmiete_von&gesamtmiete_bis&zimmer_von&zimmer_bis&sort-by");
});

test("Trefferliste letzte Seite: keine nächste Seite", () => {
  const page = parseSearchPage(fixture("search-last.html"));
  assert.equal(page.detailUrls.length, 4);
  assert.equal(page.nextPageUrl, null);
  assert.equal(page.totalCount, 104);
});

test("Angebot ohne WBS: alle Felder, Bezirk und Ortsteil von Gewobag", () => {
  const url = `${DETAIL}0100-01031-0501-0097/`;
  const offer = parseDetailPage(url, fixture("detail-ohne-wbs.html"));
  assert.deepEqual(Object.keys(offer), OFFER_FIELDS);
  assert.deepEqual(offer, {
    id: "Gewobag:0100-01031-0501-0097",
    provider: "Gewobag",
    externalId: "0100-01031-0501-0097",
    url,
    title: "Helle 2-Zimmer-Wohnung mit Tageslichtbad – barrierefreie Objektgestaltung - provisionsfrei",
    street: "Daumstr. 123",
    postalCode: "13599",
    city: "Berlin",
    district: "Spandau",
    locality: "Haselhorst",
    rentCold: 838.95,
    operatingCosts: 200,
    heatingCosts: 200,
    rentWarm: 1238.95,
    rooms: 2,
    area: 55.93,
    floor: 0, // "Erdgeschoss"
    buildYear: 2020,
    wbsRequired: false,
    availableFrom: "2026-11-01",
    imageUrl: `${MEDIA}0100-01031-0501-0097/gewobag_ce2137b8-b61c-43a4-aadd-98f8c69b6a5d.jpg` // Foto, nicht Grundriss
  });
});

test("Angebot mit WBS (Wohnungstyp „wbs“)", () => {
  const offer = parseDetailPage(`${DETAIL}0100-01036-0301-0180/`, fixture("detail-mit-wbs.html"));
  assert.deepEqual(
    pick(offer, ["street", "rentCold", "operatingCosts", "heatingCosts", "rentWarm", "rooms", "area", "floor", "buildYear", "wbsRequired"]),
    {
      street: "Daumstr. 74", rentCold: 846.06, operatingCosts: 183.93, heatingCosts: 177.68, rentWarm: 1207.67,
      rooms: 3, area: 73.57, floor: 2, buildYear: 2025, wbsRequired: true
    });
});

test("Geförderte Wohnung für mittlere Einkommen: WBS unklar, kein Baujahr angegeben", () => {
  const offer = parseDetailPage(`${DETAIL}0100-01008-0202-0042/`, fixture("detail-wbs-unklar.html"));
  assert.equal(offer.wbsRequired, null);
  assert.equal(offer.buildYear, null);
  assert.equal(offer.availableFrom, "2026-06-01");
  assert.equal(offer.rentWarm, 526.97);
});

test("Nur eine Betriebskosten-Summe: kalt/warm bleiben leer, Titel „ohne WBS“", () => {
  const offer = parseDetailPage(`${DETAIL}1000-00177-0103-0061/`, fixture("detail-nk-summe.html"));
  assert.deepEqual(
    pick(offer, ["street", "district", "locality", "rentCold", "operatingCosts", "heatingCosts", "rentWarm", "buildYear", "wbsRequired"]),
    {
      street: "Schieritzstr. 18", district: "Pankow", locality: "Prenzlauer Berg",
      rentCold: 526.26, operatingCosts: null, heatingCosts: null, rentWarm: 699.26, buildYear: 1930, wbsRequired: false
    });
});

test("Reihenhaus ohne Etage", () => {
  const offer = parseDetailPage(`${DETAIL}0100-02558-2405-0208/`, fixture("detail-reihenhaus.html"));
  assert.equal(offer.floor, null);
  assert.equal(offer.rooms, 5);
  assert.equal(offer.rentWarm, 2108.88);
});

test("Kaputte oder leere Seite: Lücken statt geratener Werte", () => {
  const offer = parseDetailPage(`${DETAIL}0000-00000-0000-0000/`, "<html><body><h1>Nicht gefunden</h1></body></html>");
  assert.equal(offer.id, "Gewobag:0000-00000-0000-0000");
  for (const field of ["street", "district", "rentCold", "rentWarm", "rooms", "area", "floor", "wbsRequired", "imageUrl"]) {
    assert.equal(offer[field], null, field);
  }
});
