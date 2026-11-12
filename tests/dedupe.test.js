import { test } from "node:test";
import assert from "node:assert/strict";
import { createOffer } from "../lib/offer.js";
import { dedupeOffers } from "../lib/dedupe.js";

const flat = (overrides) => createOffer({
  provider: "degewo", url: "https://example.org/a", externalId: "a",
  street: "Musterstraße 1", postalCode: "12557", area: 60, rooms: 2, rentWarm: 900, floor: 2,
  ...overrides
});

test("gleiche Kennung → zusammengeführt, Lücken gefüllt", () => {
  const { offers, merged, possibleDuplicates } = dedupeOffers([
    flat({ buildYear: null }),
    flat({ buildYear: 1975, url: "https://example.org/a?sort=miete" })
  ]);
  assert.equal(offers.length, 1);
  assert.equal(merged, 1);
  assert.equal(offers[0].buildYear, 1975);
  assert.deepEqual(possibleDuplicates, []);
});

test("verschiedene Kennung, gleiche Merkmale → nur gemeldet", () => {
  const { offers, possibleDuplicates } = dedupeOffers([
    flat({}),
    flat({ externalId: "b", url: "https://example.org/b", street: "Musterstr. 1" })
  ]);
  assert.equal(offers.length, 2);
  assert.deepEqual(possibleDuplicates, [["degewo:a", "degewo:b"]]);
});

test("andere Etage oder fehlende Merkmale → kein Verdacht", () => {
  assert.deepEqual(dedupeOffers([flat({}), flat({ externalId: "b", url: "https://example.org/b", floor: 3 })]).possibleDuplicates, []);
  assert.deepEqual(dedupeOffers([
    flat({ area: null }), flat({ externalId: "b", url: "https://example.org/b", area: null })
  ]).possibleDuplicates, []);
});
