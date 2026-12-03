import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BlockedError, chooseDetails, crawlProvider, isListComplete } from "../lib/crawl.js";

// Statt echter Abrufe: gespeicherte Seiten. Unbekannte Adresse → Fehler wie bei HTTP 404.
const fixture = (path) => readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8");
function fakeGet(pages) {
  const calls = [];
  const get = async (url) => {
    calls.push(url);
    const page = pages[url];
    if (page instanceof Error) throw page;
    if (page === undefined) throw new Error(`HTTP 404 bei ${url}`);
    return page;
  };
  return { get, calls };
}

const WBM = "https://www.wbm.de/wohnungen-berlin/angebote/";
const WBM_A = `${WBM}details/1-zimmer-wohnung-in-neukoelln-wbs-160-180-220-erforderlich/`;
const WBM_B = `${WBM}details/exklusive-4-zimmer-wohnung-mit-dachterrasse-in-mitte/`;
const WBM_C = `${WBM}details/wbs-160-180-220-perfekt-fuer-kleine-familien-3-zimmer-wohnung-mit-balkon/`;
const wbmPages = () => ({
  [WBM]: fixture("wbm/search.html"),
  [WBM_A]: fixture("wbm/detail-mit-wbs.html"),
  [WBM_B]: fixture("wbm/detail-ohne-wbs.html")
});
const id = (url) => `WBM:${url.match(/details\/([^/]+)/)[1]}`;
const NOW = Date.parse("2026-11-12T12:00:00Z");
const HOUR = 3600_000;

test("chooseDetails: neue zuerst (mit Obergrenze), dann die ältesten bekannten", () => {
  const items = ["a", "b", "c", "d", "e"].map((x) => ({ id: x }));
  const known = new Map([["c", NOW - 30 * HOUR], ["d", NOW - 50 * HOUR], ["e", NOW - HOUR], ["b", null]]);
  const result = chooseDetails(items, known, { now: NOW, maxDetails: 1, maxRefresh: 1, refreshAfterMs: 24 * HOUR });
  assert.deepEqual(result.fresh.map((i) => i.id), ["a"]); // b (nie gelesen) kommt im nächsten Durchgang
  assert.equal(result.freshTotal, 2);
  assert.deepEqual(result.stale.map((i) => i.id), ["d"]); // älteste zuerst, e ist frisch genug
});

test("isListComplete: nur sichere Listen lassen Angebote verschwinden", () => {
  assert.equal(isListComplete({ reachedEnd: true, totalCount: 3, seenCount: 3, activeCount: 3 }).complete, true);
  assert.equal(isListComplete({ reachedEnd: false, totalCount: null, seenCount: 3, activeCount: 3 }).complete, false);
  assert.equal(isListComplete({ reachedEnd: true, totalCount: 108, seenCount: 71, activeCount: 0 }).complete, false);
  // degewo-Gleichstand: 1–2 fehlende → trotzdem vollständig, aber mit Hinweis
  assert.deepEqual(isListComplete({ reachedEnd: true, totalCount: 106, seenCount: 105, activeCount: 100 }),
    { complete: true, reason: null, note: "Anbieter nennt 106, gefunden 105" });
  assert.equal(isListComplete({ reachedEnd: true, totalCount: 106, seenCount: 103, activeCount: 100 }).complete, false);
  assert.equal(isListComplete({ reachedEnd: true, totalCount: null, seenCount: 2, activeCount: 100 }).complete, false);
  assert.equal(isListComplete({ reachedEnd: true, totalCount: null, seenCount: 0, activeCount: 2 }).complete, true);
});

test("Erster Durchgang WBM: Liste + alle neuen Angebotsseiten, Fehler einer Seite stoppt nicht", async () => {
  const { get, calls } = fakeGet(wbmPages()); // Seite C fehlt → 404
  const result = await crawlProvider("wbm", { known: new Map(), activeCount: 0, get, now: NOW });
  assert.deepEqual(result.seen, [id(WBM_A), id(WBM_B), id(WBM_C)]);
  assert.deepEqual(result.offers.map((o) => o.id), [id(WBM_A), id(WBM_B)]);
  assert.ok(result.offers.every((o) => o.detailsChecked));
  assert.equal(result.complete, true);
  assert.equal(result.run.status, "partial");
  assert.equal(result.run.pending, 1); // C wird im nächsten Durchgang erneut versucht
  assert.equal(result.run.listed, 3);
  assert.equal(result.run.totalCount, 3);
  assert.equal(calls.length, 4);
  // Gebietsname aus der Liste („Mitte“) klärt die Grenz-PLZ 10179 der Angebotsseite B
  assert.equal(result.offers.find((o) => o.id === id(WBM_B)).district, "Mitte");
});

test("Folgedurchgang WBM: bekannte Angebote werden nicht erneut gelesen", async () => {
  const { get, calls } = fakeGet(wbmPages());
  const known = new Map([[id(WBM_A), NOW - HOUR], [id(WBM_B), NOW - HOUR], [id(WBM_C), NOW - HOUR]]);
  const result = await crawlProvider("wbm", { known, activeCount: 3, get, now: NOW });
  assert.deepEqual(calls, [WBM]); // nur die Trefferliste
  assert.deepEqual(result.offers, []);
  assert.equal(result.run.status, "ok");
  assert.equal(result.complete, true);
});

test("Auffrischen: Seite älter als 24 h wird erneut gelesen", async () => {
  const { get, calls } = fakeGet(wbmPages());
  const known = new Map([[id(WBM_A), NOW - 30 * HOUR], [id(WBM_B), NOW - HOUR], [id(WBM_C), NOW - HOUR]]);
  const result = await crawlProvider("wbm", { known, activeCount: 3, get, now: NOW });
  assert.deepEqual(calls, [WBM, WBM_A]);
  assert.equal(result.run.refreshed, 1);
  assert.deepEqual(result.offers.map((o) => o.id), [id(WBM_A)]);
});

test("Sperrseite bei der Trefferliste: blocked, nichts verschwindet", async () => {
  const { get } = fakeGet({ [WBM]: new BlockedError("Sperrseite (Sucuri)") });
  const result = await crawlProvider("wbm", { known: new Map(), activeCount: 3, get, now: NOW });
  assert.equal(result.run.status, "blocked");
  assert.equal(result.complete, false);
  assert.deepEqual(result.seen, []);
});

test("Sperrseite bei einer Angebotsseite: sofort aufhören, Liste trotzdem gültig", async () => {
  const { get, calls } = fakeGet({ ...wbmPages(), [WBM_A]: new BlockedError("Sperrseite (Sucuri)") });
  const result = await crawlProvider("wbm", { known: new Map(), activeCount: 0, get, now: NOW });
  assert.equal(result.run.status, "blocked");
  assert.equal(result.complete, false);
  assert.ok(calls.length < 4, "nach der Sperre keine weiteren Abrufe (2 parallel: höchstens einer läuft schon)");
});

test("HOWOGE: Listeneinträge werden immer geschrieben, Seiten nur für neue", async () => {
  const list = fixture("howoge/list.json");
  const DETAIL = "https://www.howoge.de/immobiliensuche/wohnungssuche/detail/";
  const { get, calls } = fakeGet({
    [(await import("../providers/howoge.js")).searchUrl({ page: 1 })]: list,
    [`${DETAIL}1770-24035-55.html`]: fixture("howoge/detail-ohne-wbs.html")
  });
  const known = new Map(JSON.parse(list).immoobjects
    .map((item) => `HOWOGE:${item.link.match(/detail\/([\w-]+)\.html/)[1]}`)
    .filter((x) => x !== "HOWOGE:1770-24035-55")
    .map((x) => [x, NOW - HOUR]));
  const result = await crawlProvider("howoge", { known, activeCount: known.size, get, now: NOW });
  assert.equal(calls.length, 2);
  assert.equal(result.offers.length, result.seen.length);
  const read = result.offers.filter((o) => o.detailsChecked);
  assert.deepEqual(read.map((o) => o.id), ["HOWOGE:1770-24035-55"]);
  assert.notEqual(read[0].rentCold, null); // Kaltmiete steht nur auf der Angebotsseite
  assert.equal(result.run.status, "ok");
});
