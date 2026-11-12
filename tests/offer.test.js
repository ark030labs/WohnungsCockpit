import { test } from "node:test";
import assert from "node:assert/strict";
import { createOffer, mergeOffers, OFFER_FIELDS } from "../lib/offer.js";

const base = { provider: "degewo", url: "https://www.degewo.de/immosuche/details/abc-123" };

test("liefert immer alle Felder, Unbekanntes ist null", () => {
  const offer = createOffer(base);
  assert.deepEqual(Object.keys(offer), OFFER_FIELDS);
  assert.equal(offer.rooms, null);
  assert.equal(offer.wbsRequired, null);
  assert.equal(offer.availableFrom, null);
});

test("id aus Anbieter und Kennung, ersatzweise aus der URL", () => {
  assert.equal(createOffer({ ...base, externalId: "abc-123" }).id, "degewo:abc-123");
  assert.equal(createOffer(base).id, `degewo:${base.url}`);
});

test("ohne Anbieter oder URL ist es ein Fehler", () => {
  assert.throws(() => createOffer({ url: base.url }), /provider/);
  assert.throws(() => createOffer({ provider: "degewo" }), /url/);
});

test("unplausible Zahlen werden zu null", () => {
  const offer = createOffer({ ...base, rooms: 0, area: 2, rentCold: 50000, floor: 2.5, buildYear: 1200 });
  assert.equal(offer.rooms, null);
  assert.equal(offer.area, null);
  assert.equal(offer.rentCold, null);
  assert.equal(offer.floor, null);
  assert.equal(offer.buildYear, null);
});

test("Text statt Zahl wird nicht still umgewandelt", () => {
  assert.equal(createOffer({ ...base, rooms: "2" }).rooms, null);
});

test("Erdgeschoss (0) und 0 € Heizkosten bleiben erhalten", () => {
  const offer = createOffer({ ...base, floor: 0, heatingCosts: 0 });
  assert.equal(offer.floor, 0);
  assert.equal(offer.heatingCosts, 0);
});

test("Warmmiete wird berechnet, wenn alle drei Teile bekannt sind", () => {
  const offer = createOffer({ ...base, rentCold: 500.1, operatingCosts: 120.2, heatingCosts: 80.3 });
  assert.equal(offer.rentWarm, 700.6);
});

test("Warmmiete wird nicht geraten, wenn ein Teil fehlt", () => {
  assert.equal(createOffer({ ...base, rentCold: 500, operatingCosts: 120 }).rentWarm, null);
});

test("angegebene Warmmiete wird nicht überschrieben", () => {
  const offer = createOffer({ ...base, rentCold: 500, operatingCosts: 100, heatingCosts: 50, rentWarm: 655 });
  assert.equal(offer.rentWarm, 655);
});

test("PLZ nur fünfstellig, Texte ohne überflüssige Leerzeichen", () => {
  const offer = createOffer({ ...base, postalCode: "1011", street: "  Musterstraße   12 ", title: "" });
  assert.equal(offer.postalCode, null);
  assert.equal(offer.street, "Musterstraße 12");
  assert.equal(offer.title, null);
  assert.equal(createOffer({ ...base, postalCode: "10115" }).postalCode, "10115");
});

test("frei ab: nur echtes Datum oder 'sofort'", () => {
  assert.equal(createOffer({ ...base, availableFrom: "2026-12-01" }).availableFrom, "2026-12-01");
  assert.equal(createOffer({ ...base, availableFrom: "sofort" }).availableFrom, "sofort");
  assert.equal(createOffer({ ...base, availableFrom: "2026-02-30" }).availableFrom, null);
  assert.equal(createOffer({ ...base, availableFrom: "01.12.2026" }).availableFrom, null);
});

test("WBS nur als echtes Ja/Nein", () => {
  assert.equal(createOffer({ ...base, wbsRequired: false }).wbsRequired, false);
  assert.equal(createOffer({ ...base, wbsRequired: "ja" }).wbsRequired, null);
});

test("mergeOffers: bekannte Werte gewinnen, Lücken löschen nichts", () => {
  const list = createOffer({ ...base, externalId: "x", rentWarm: 900, wbsRequired: false });
  const detail = createOffer({ ...base, externalId: "x", rentCold: 700, wbsRequired: null });
  const merged = mergeOffers(list, detail);
  assert.equal(merged.rentWarm, 900);
  assert.equal(merged.rentCold, 700);
  assert.equal(merged.wbsRequired, false);
  assert.throws(() => mergeOffers(list, createOffer({ ...base, externalId: "y" })), /verschiedene/);
});
