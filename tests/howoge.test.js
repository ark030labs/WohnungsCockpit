import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergeOffers, OFFER_FIELDS } from "../lib/offer.js";
import { externalIdFromUrl, parseDetailPage, parseSearchList, searchUrl } from "../providers/howoge.js";

// Echte Antworten von howoge.de, gespeichert am 2026-11-12 (Liste auf 4 Einträge gekürzt).
const fixture = (name) => readFileSync(new URL(`./fixtures/howoge/${name}`, import.meta.url), "utf8");
const DETAIL = "https://www.howoge.de/immobiliensuche/wohnungssuche/detail/";

test("Such-URL und Kennung aus dem Link", () => {
  assert.match(searchUrl(), /tx_howrealestate_json_list\[action\]=immoList/);
  assert.match(searchUrl({ page: 2, limit: 50 }), /\[page\]=2&.*\[limit\]=50$/);
  assert.equal(externalIdFromUrl(`${DETAIL}1770-24035-55.html`), "1770-24035-55");
  assert.equal(externalIdFromUrl("https://www.howoge.de/"), null);
});

test("Trefferliste: alle Einträge mit Adresse, Warmmiete, WBS und Bild", () => {
  const offers = parseSearchList(fixture("list.json"));
  assert.equal(offers.length, 4);
  for (const offer of offers) assert.deepEqual(Object.keys(offer), OFFER_FIELDS);

  assert.deepEqual(
    pick(offers[0], ["id", "url", "street", "postalCode", "city", "locality", "rentWarm", "rooms", "area", "wbsRequired"]),
    {
      id: "HOWOGE:1770-24035-55",
      url: `${DETAIL}1770-24035-55.html`,
      street: "Franz-Schmidt-Straße 13", postalCode: "13125", city: "Berlin", locality: "Buch",
      rentWarm: 1053, rooms: 2, area: 55, wbsRequired: false
    });
  assert.equal(offers[0].rentCold, null);
  assert.match(offers[0].imageUrl, /^https:\/\/www\.howoge\.de\/fileadmin\/.+\.jpeg$/);
  assert.equal(offers.find((o) => o.externalId === "1770-24035-57").wbsRequired, true);
});

test("Trefferliste: außerhalb Berlins kein Ortsteil (dort steht das Bundesland)", () => {
  const panketal = parseSearchList(fixture("list.json")).find((o) => o.externalId === "1770-27695-72");
  assert.equal(panketal.city, "Panketal");
  assert.equal(panketal.postalCode, "16341");
  assert.equal(panketal.locality, null);
});

test("Trefferliste: leere oder kaputte Antwort", () => {
  assert.deepEqual(parseSearchList({}), []);
  assert.deepEqual(parseSearchList({ immoobjects: [{ title: "ohne Link" }] }), []);
  assert.throws(() => parseSearchList("<html>"), SyntaxError);
});

test("Detailseite ohne WBS: alle Felder", () => {
  const url = `${DETAIL}1770-24035-55.html`;
  const offer = parseDetailPage(url, fixture("detail-ohne-wbs.html"));
  assert.deepEqual(offer, {
    id: "HOWOGE:1770-24035-55",
    provider: "HOWOGE",
    externalId: "1770-24035-55",
    url,
    title: "Wohnung in Berlin",
    street: "Franz-Schmidt-Straße 13",
    postalCode: "13125",
    city: "Berlin",
    district: "Pankow", // aus dem Ortsteil
    locality: "Buch",
    rentCold: 825,
    operatingCosts: null, // HOWOGE nennt nur die Summe „Nebenkosten“ (228 €)
    heatingCosts: null,
    rentWarm: 1053,
    rooms: 2,
    area: 55,
    floor: 7,
    buildYear: 1978,
    wbsRequired: null, // „ohne WBS“ steht nur in der Trefferliste
    availableFrom: "sofort",
    imageUrl: null
  });
});

test("Detailseite mit WBS", () => {
  const offer = parseDetailPage(`${DETAIL}1770-24035-57.html`, fixture("detail-mit-wbs.html"));
  assert.deepEqual(pick(offer, ["rentCold", "rentWarm", "rooms", "area", "floor", "wbsRequired"]),
    { rentCold: 655.2, rentWarm: 935.2, rooms: 3, area: 78, floor: 8, wbsRequired: true });
});

test("Detailseite in Brandenburg", () => {
  const offer = parseDetailPage(`${DETAIL}1770-27695-72.html`, fixture("detail-brandenburg.html"));
  assert.deepEqual(pick(offer, ["title", "street", "postalCode", "city", "locality", "buildYear", "rentCold"]),
    { title: "Wohnung in Panketal", street: "Eichenring 42", postalCode: "16341", city: "Panketal",
      locality: null, buildYear: 2024, rentCold: 913.5 });
});

test("Liste + Detailseite zusammengeführt: nichts geht verloren", () => {
  const listOffer = parseSearchList(fixture("list.json"))[0];
  const detail = parseDetailPage(listOffer.url, fixture("detail-ohne-wbs.html"));
  const offer = mergeOffers(detail, listOffer); // Liste gewinnt (genauere Fläche)
  assert.equal(offer.wbsRequired, false); // aus der Liste
  assert.equal(offer.imageUrl, listOffer.imageUrl); // aus der Liste
  assert.equal(offer.rentCold, 825); // von der Detailseite
  assert.equal(offer.floor, 7);
  assert.equal(mergeOffers(detail, { ...listOffer, area: 55.04 }).area, 55.04); // genauere Fläche bleibt
});

test("leere Seite ergibt ein Angebot nur aus Lücken, keinen Fehler", () => {
  const offer = parseDetailPage(`${DETAIL}1-2-3.html`, "<html><body>Nicht gefunden</body></html>");
  assert.equal(offer.id, "HOWOGE:1-2-3");
  assert.equal(offer.rentWarm, null);
  assert.equal(offer.street, null);
});

function pick(object, keys) {
  return Object.fromEntries(keys.map((key) => [key, object[key]]));
}
