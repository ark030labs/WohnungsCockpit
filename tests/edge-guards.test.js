import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MIN_SECRET_LENGTH, checkCronSecret, fetchAllPages, knownOffers } from "../lib/edge-guards.js";

const GOOD = "x".repeat(MIN_SECRET_LENGTH);

test("checkCronSecret: richtiges Geheimnis → ok", () => {
  assert.deepEqual(checkCronSecret(GOOD, GOOD), { ok: true });
});

test("checkCronSecret: falsches oder fehlendes Geheimnis im Header → 401", () => {
  for (const sent of [null, undefined, "", "falsch", GOOD.slice(1), GOOD + "x", "y".repeat(MIN_SECRET_LENGTH)]) {
    const result = checkCronSecret(GOOD, sent);
    assert.equal(result.ok, false, `durchgelassen: ${sent}`);
    assert.equal(result.status, 401);
  }
});

test("checkCronSecret: CRON_SECRET fehlt → 500, auch mit Header", () => {
  for (const configured of [undefined, null, ""]) {
    const result = checkCronSecret(configured, "");
    assert.equal(result.status, 500);
    assert.match(result.error, /nicht gesetzt/);
  }
});

test("checkCronSecret: CRON_SECRET unter 32 Zeichen → 500, auch wenn der Header passt", () => {
  const short = "x".repeat(MIN_SECRET_LENGTH - 1);
  const result = checkCronSecret(short, short);
  assert.equal(result.ok, false);
  assert.equal(result.status, 500);
  assert.match(result.error, /zu kurz \(31 Zeichen, mindestens 32\)/);
});

test("checkCronSecret: Umlaute werden als Bytes verglichen", () => {
  const secret = "ä".repeat(MIN_SECRET_LENGTH);
  assert.equal(checkCronSecret(secret, secret).ok, true);
  assert.equal(checkCronSecret(secret, "a".repeat(MIN_SECRET_LENGTH)).ok, false);
});

// Tut so, als wäre es Supabase: liefert höchstens `cap` Zeilen pro Anfrage.
function fakeTable(total, cap = Infinity) {
  const all = Array.from({ length: total }, (_, i) => ({ id: i }));
  const calls = [];
  const fetchPage = async (from, to) => {
    calls.push([from, to]);
    return { data: all.slice(from, Math.min(to + 1, from + cap)), error: null };
  };
  return { all, calls, fetchPage };
}

test("fetchAllPages: holt alles über mehrere Seiten", async () => {
  const { all, calls, fetchPage } = fakeTable(2500);
  assert.deepEqual(await fetchAllPages(fetchPage, { pageSize: 1000 }), all);
  assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2999], [2500, 3499]]);
});

test("fetchAllPages: genau volle Seite und leere Tabelle", async () => {
  assert.equal((await fetchAllPages(fakeTable(1000).fetchPage, { pageSize: 1000 })).length, 1000);
  assert.deepEqual(await fetchAllPages(fakeTable(0).fetchPage), []);
});

test("fetchAllPages: Server kappt kleiner als pageSize → trotzdem nichts verloren", async () => {
  const { all, fetchPage } = fakeTable(2300, 500);
  assert.deepEqual(await fetchAllPages(fetchPage, { pageSize: 1000 }), all);
});

test("fetchAllPages: Fehler der Datenbank wird geworfen", async () => {
  const fetchPage = async (from) => (from === 0 ? { data: [{ id: 1 }], error: null } : { data: null, error: { message: "kaputt" } });
  await assert.rejects(fetchAllPages(fetchPage, { pageSize: 1 }), /kaputt/);
});

test("fetchAllPages: Notbremse bei zu vielen Zeilen", async () => {
  await assert.rejects(fetchAllPages(fakeTable(30).fetchPage, { pageSize: 10, maxRows: 25 }), /mehr als 25/);
});

test("fetch-offers nutzt die Bausteine und kein festes .range() mehr", () => {
  const source = readFileSync(new URL("../supabase/functions/fetch-offers/index.ts", import.meta.url), "utf8");
  assert.match(source, /checkCronSecret\(/);
  assert.match(source, /fetchAllPages\(/);
  assert.doesNotMatch(source, /\.range\(\s*\d/);
  assert.doesNotMatch(source, /!==\s*secret/);
});

test("knownOffers: unvollständig gelesene Angebote nach 30 Min. nochmal lesen, nur in der ersten Woche", () => {
  const now = Date.parse("2026-12-03T08:00:00Z");
  const at = (minutesAgo) => new Date(now - minutesAgo * 60_000).toISOString();
  const rows = [
    { id: "ok", details_checked_at: at(60), first_seen_at: at(60), rent_warm: 700, rent_cold: 500, postal_code: "12623" },
    { id: "ohne-miete", details_checked_at: at(60), first_seen_at: at(60), rent_warm: null, rent_cold: null, postal_code: "12623" },
    { id: "ohne-adresse", details_checked_at: at(45), first_seen_at: at(45), rent_warm: 700, rent_cold: null, postal_code: null },
    { id: "gerade-gelesen", details_checked_at: at(10), first_seen_at: at(60), rent_warm: null, rent_cold: null, postal_code: null },
    { id: "alt", details_checked_at: at(60), first_seen_at: at(8 * 24 * 60), rent_warm: null, rent_cold: null, postal_code: null },
    { id: "nie-gelesen", details_checked_at: null, first_seen_at: at(60), rent_warm: null, rent_cold: null, postal_code: null }
  ];
  const known = knownOffers(rows, now);
  assert.equal(known.get("ok"), now - 60 * 60_000);
  assert.equal(known.get("ohne-miete"), null);
  assert.equal(known.get("ohne-adresse"), null);
  assert.equal(known.get("gerade-gelesen"), now - 10 * 60_000);
  assert.equal(known.get("alt"), now - 60 * 60_000);
  assert.equal(known.get("nie-gelesen"), null);
  assert.ok(known.has("nie-gelesen"));
});
