import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { OFFER_FIELDS } from "../lib/offer.js";
import { externalIdFromUrl, parseDetailPage, parseSearchPage, SEARCH_URL } from "../providers/gesobau.js";

// Echte Seiten von gesobau.de, gespeichert am 2026-11-12 (nur Zentrale und Team-Postfach).
// search-1.html: Seite 1 von 4 · search-last.html: Seite 4 (4 Angebote)
const fixture = (name) => readFileSync(new URL(`./fixtures/gesobau/${name}`, import.meta.url), "utf8");
const DETAIL = "https://www.gesobau.de/mieten/wohnungssuche/detailseite/";

const pick = (object, keys) => Object.fromEntries(keys.map((key) => [key, object[key]]));

test("Kennung aus dem Link", () => {
  const slug = "dietzgenstrasse-10-01598-00003-1057-07b25e8a-e57f-4580-bc95-3df0675ba528";
  assert.equal(externalIdFromUrl(`${DETAIL}${slug}/`), slug);
  assert.equal(externalIdFromUrl(SEARCH_URL), null);
});

test("Trefferliste Seite 1: 6 Angebote, Link zu Seite 2", () => {
  const page = parseSearchPage(fixture("search-1.html"));
  assert.equal(page.detailUrls.length, 6);
  for (const url of page.detailUrls) assert.ok(url.startsWith(DETAIL), url);
  assert.equal(page.nextPageUrl, "https://www.gesobau.de/mieten/wohnungssuche/?tx_solr%5Bpage%5D=2");
  assert.equal(page.totalCount, null); // nennt GESOBAU nicht
});

test("Trefferliste letzte Seite: keine nächste Seite (Links zu Seite 1–3 zählen nicht)", () => {
  const page = parseSearchPage(fixture("search-last.html"), `${SEARCH_URL}?tx_solr%5Bpage%5D=4`);
  assert.equal(page.detailUrls.length, 4);
  assert.equal(page.nextPageUrl, null);
});

test("Angebot ohne WBS: alle Felder", () => {
  const slug = "alte-hellersdorfer-strasse-10-03242-00007-1127-9bb67068-c4fc-422b-b796-475363716ff5";
  const url = `${DETAIL}${slug}/`;
  const offer = parseDetailPage(url, fixture("detail-ohne-wbs.html"));
  assert.deepEqual(Object.keys(offer), OFFER_FIELDS);
  assert.deepEqual(offer, {
    id: `GESOBAU:${slug}`,
    provider: "GESOBAU",
    externalId: slug,
    url,
    title: "Ihr neues Zuhause zu zweit",
    street: "Alte Hellersdorfer Straße 108P",
    postalCode: "12629",
    city: "Berlin",
    district: "Marzahn-Hellersdorf", // „Mehr Informationen zum Bezirk …“
    locality: "Hellersdorf",
    rentCold: 891.52, // Beträge ohne €-Zeichen, „€“ steht in der nächsten Zeile
    operatingCosts: 133.73,
    heatingCosts: 83.58,
    rentWarm: 1108.83,
    rooms: 2, // "2,00"
    area: 55.72,
    floor: 2,
    buildYear: 2021,
    wbsRequired: false, // "WBS: nein"
    availableFrom: "sofort",
    imageUrl: "https://www.gesobau.de/fileadmin/Immomio/10-03242-00007-1127-9bb67068-c4fc-422b-b796-475363716ff5/Grundriss.JPG"
  });
});

test("Erdgeschoss, „ab sofort“, Seite ohne Bezirkshinweis", () => {
  const offer = parseDetailPage(`${DETAIL}gruentaler-strasse-x/`, fixture("detail-erdgeschoss.html"));
  assert.deepEqual(pick(offer, ["title", "street", "postalCode", "district", "locality", "floor", "availableFrom", "rentWarm"]), {
    title: "Geräumige 2 Zimmer im freifinanzierten Neubau in Berlin-Wedding",
    street: "Grüntaler Straße 50B", postalCode: "13359", district: "Mitte", locality: "Gesundbrunnen",
    floor: 0, availableFrom: "sofort", rentWarm: 1478.09
  });
});

test("WG-Zimmer mit WBS: Schlagworte vor dem Titel, Betriebskosten 0 €", () => {
  const offer = parseDetailPage(`${DETAIL}roedernallee-x/`, fixture("detail-wg-mit-wbs.html"));
  assert.deepEqual(
    pick(offer, ["title", "street", "locality", "rentCold", "operatingCosts", "heatingCosts", "rentWarm", "rooms", "area", "wbsRequired", "availableFrom"]),
    {
      title: "Exklusiv für Studis/Azubis - helles Zimmer in einer 4er-WG",
      street: "Roedernallee 118C", locality: "Wittenau",
      rentCold: 380, operatingCosts: 0, heatingCosts: 72.76, rentWarm: 452.76,
      rooms: 1, area: 21.4, wbsRequired: true, availableFrom: "2026-12-01"
    });
});

test("Einzugsdatum statt „sofort“", () => {
  const offer = parseDetailPage(`${DETAIL}harzburger-strasse-x/`, fixture("detail-frei-ab-datum.html"));
  assert.equal(offer.availableFrom, "2027-02-01");
  assert.equal(offer.street, "Harzburger Straße 1");
});

test("Kaputte oder leere Seite: Lücken statt geratener Werte", () => {
  const offer = parseDetailPage(`${DETAIL}weg/`, "<html><body><h1>Nicht gefunden</h1></body></html>");
  assert.equal(offer.id, "GESOBAU:weg");
  for (const field of ["title", "street", "locality", "rentCold", "rentWarm", "rooms", "area", "floor", "wbsRequired"]) {
    assert.equal(offer[field], null, field);
  }
});
