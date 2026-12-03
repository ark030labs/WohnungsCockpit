// Ein Abruf eines Anbieters für den zentralen Feed.
//
// Ablauf pro Durchgang:
//   1. Trefferliste(n) bis zur letzten Seite lesen → welche Angebote gibt es gerade?
//   2. Angebotsseiten nur für neue Angebote lesen (höchstens `maxDetails` pro Durchgang, der Rest
//      kommt im nächsten Durchgang) und ein paar bekannte Angebote auffrischen, deren Seite länger
//      nicht gelesen wurde (so fallen Mietänderungen auf, ohne den Anbieter zu belasten).
//   3. Ergebnis zurückgeben; das Schreiben in die Datenbank macht der Aufrufer (ingest_run).
//
// Höflich: ehrlicher User-Agent, Tempo pro Anbieter, bei 429 kurz warten, bei einer Sperrseite
// sofort aufhören (nie umgehen). Läuft in Node und in Supabase (Deno): keine Node-Importe.

import { mergeOffers } from "./offer.js";
import * as degewo from "../providers/degewo.js";
import * as wbm from "../providers/wbm.js";
import * as gewobag from "../providers/gewobag.js";
import * as gesobau from "../providers/gesobau.js";
import * as berlinovo from "../providers/berlinovo.js";
import * as howoge from "../providers/howoge.js";
import * as stadtundland from "../providers/stadtundland.js";

export const USER_AGENT = "Mozilla/5.0 (compatible; WohnungsCockpit/0.1; +https://github.com/ark030labs/WohnungsCockpit)";
const MAX_PAGES = 60;
const HOUR = 60 * 60 * 1000;

export class BlockedError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Holt eine Seite als Text. 429 → kurz warten und wiederholen; Sperrseite → BlockedError. */
export async function fetchText(url) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": USER_AGENT, "accept-language": "de-DE,de;q=0.9" },
      signal: AbortSignal.timeout(20000)
    });
    if (response.status === 429 && attempt < 3) {
      await response.body?.cancel();
      const waitSeconds = Math.min(Number(response.headers.get("retry-after")) || 5 * attempt, 15);
      await sleep(waitSeconds * 1000);
      continue;
    }
    const body = await response.text();
    if (/sucuri_cloudproxy|Access Denied - Sucuri/i.test(body.slice(0, 3000))) {
      throw new BlockedError(`Sperrseite (Sucuri) bei ${url}`);
    }
    if (response.status === 429) throw new BlockedError(`429 „zu viele Anfragen“ bei ${url}`);
    if (!response.ok) throw new Error(`HTTP ${response.status} bei ${url}`);
    return body;
  }
}

// --- Trefferlisten ------------------------------------------------------------------------------

/**
 * HTML-Anbieter: Kennung so bilden wie createOffer(), damit Liste und Datenbank zusammenpassen.
 * `areaHint`: Gebietsname aus der Trefferliste (WBM), geht an die Angebotsseite weiter.
 */
function htmlItem(provider, url, areaHint = null) {
  return { id: `${provider.PROVIDER}:${provider.externalIdFromUrl(url) ?? url}`, url, listOffer: null, areaHint };
}

/** Blättert ab `startUrl` bis zur letzten Seite und sammelt die Angebotslinks in `urls`. */
async function collectPages(provider, get, pace, startUrl, urls, firstPage = null, areas = new Map()) {
  const collect = (page) => {
    page.detailUrls.forEach((url) => urls.add(url));
    for (const [url, area] of Object.entries(page.areaByUrl ?? {})) areas.set(url, area);
  };
  let pageUrl = startUrl;
  let page = firstPage ?? provider.parseSearchPage(await get(pageUrl), pageUrl);
  collect(page);
  let pages = firstPage ? 0 : 1;
  while (page.nextPageUrl && pages < MAX_PAGES) {
    await sleep(pace.pauseMs);
    pageUrl = page.nextPageUrl;
    page = provider.parseSearchPage(await get(pageUrl), pageUrl);
    collect(page);
    pages += 1;
  }
  return { pages, reachedEnd: !page.nextPageUrl };
}

function htmlLister(provider, { sortFirst = false } = {}) {
  return async (get, pace) => {
    const first = provider.parseSearchPage(await get(provider.SEARCH_URL), provider.SEARCH_URL);
    const totalCount = first.totalCount ?? null;
    const urls = new Set();
    const areas = new Map();
    let pages = 1;
    let reachedEnd;
    if (sortFirst && first.sortByRentUrl) {
      // degewo: Standard-Sortierung ist beim Blättern instabil, nach Warmmiete fast immer stabil.
      // Rest-Problem: baugleiche Wohnungen (gleiche Miete und Fläche) an einer Seitengrenze –
      // dann erscheint eine doppelt und die andere gar nicht (12.11.: 105 von 106, in jeder
      // Sortierung). Siehe TOLERANCE in isListComplete.
      await sleep(pace.pauseMs);
      const pass = await collectPages(provider, get, pace, first.sortByRentUrl, urls, null, areas);
      pages += pass.pages;
      reachedEnd = pass.reachedEnd;
    } else {
      const pass = await collectPages(provider, get, pace, provider.SEARCH_URL, urls, first, areas);
      pages += pass.pages;
      reachedEnd = pass.reachedEnd;
    }
    return { items: [...urls].map((url) => htmlItem(provider, url, areas.get(url) ?? null)), pages, totalCount, reachedEnd };
  };
}

async function listHowoge(get, pace) {
  const offers = [];
  let pages = 0;
  let reachedEnd = false;
  for (let n = 1; n <= MAX_PAGES; n += 1) {
    if (n > 1) await sleep(pace.pauseMs);
    const list = howoge.parseSearchList(await get(howoge.searchUrl({ page: n })));
    pages += 1;
    offers.push(...list);
    if (list.length < 100) {
      reachedEnd = true;
      break;
    }
  }
  return { items: offers.map((offer) => ({ id: offer.id, url: offer.url, listOffer: offer })), pages, totalCount: null, reachedEnd };
}

async function listStadtUndLand(get, pace) {
  const limit = 500;
  const offers = [];
  let pages = 0;
  let received = 0;
  let count = null;
  do {
    if (pages > 0) await sleep(pace.pauseMs);
    const raw = JSON.parse(await get(stadtundland.searchUrl({ limit, offset: received })));
    const data = Array.isArray(raw?.data) ? raw.data : [];
    pages += 1;
    received += data.length;
    count = typeof raw?.count === "number" ? raw.count : received;
    offers.push(...stadtundland.parseSearchList(raw));
    if (data.length === 0) break;
  } while (received < count && pages < MAX_PAGES);
  // `count` zählt alle Objekte (auch Gewerbe, Stellplätze), deshalb kein Vergleich mit den Wohnungen
  return {
    items: offers.map((offer) => ({ id: offer.id, url: offer.url, listOffer: offer })),
    pages,
    totalCount: null,
    reachedEnd: received >= count
  };
}

// --- Angebotsseiten -----------------------------------------------------------------------------

const htmlDetail = (provider) => async (get, item) =>
  provider.parseDetailPage(item.url, await get(item.url), { areaHints: item.areaHint ? [item.areaHint] : [] });

async function howogeDetail(get, item) {
  // Liste hat die genauere Fläche → Liste gewinnt
  return mergeOffers(howoge.parseDetailPage(item.url, await get(item.url)), item.listOffer);
}

async function stadtUndLandDetail(get, item) {
  const detail = stadtundland.parseDetailPage(item.url, await get(item.url));
  return detail ? mergeOffers(item.listOffer, detail) : item.listOffer;
}

// --- Anbieter -----------------------------------------------------------------------------------

/**
 * pace:          Abrufe gleichzeitig und Pause danach (ms)
 * maxRefresh:    bekannte Angebotsseiten, die pro Durchgang aufgefrischt werden
 *                (JSON-Anbieter: 0 – die Liste enthält die Miete schon bei jedem Durchgang)
 * pauseAfterBlock: so lange nach einer Sperre nicht mehr anklopfen
 */
export const PROVIDERS = Object.freeze({
  degewo: { name: degewo.PROVIDER, list: htmlLister(degewo, { sortFirst: true }), detail: htmlDetail(degewo), pace: { parallel: 2, pauseMs: 300 }, maxRefresh: 3, pauseAfterBlock: HOUR },
  wbm: { name: wbm.PROVIDER, list: htmlLister(wbm), detail: htmlDetail(wbm), pace: { parallel: 2, pauseMs: 300 }, maxRefresh: 3, pauseAfterBlock: HOUR },
  gewobag: { name: gewobag.PROVIDER, list: htmlLister(gewobag), detail: htmlDetail(gewobag), pace: { parallel: 2, pauseMs: 300 }, maxRefresh: 3, pauseAfterBlock: HOUR },
  gesobau: { name: gesobau.PROVIDER, list: htmlLister(gesobau), detail: htmlDetail(gesobau), pace: { parallel: 2, pauseMs: 300 }, maxRefresh: 3, pauseAfterBlock: HOUR },
  berlinovo: { name: berlinovo.PROVIDER, list: htmlLister(berlinovo), detail: htmlDetail(berlinovo), pace: { parallel: 1, pauseMs: 2000 }, maxRefresh: 2, pauseAfterBlock: 3 * HOUR },
  howoge: { name: howoge.PROVIDER, list: listHowoge, detail: howogeDetail, pace: { parallel: 1, pauseMs: 1000 }, maxRefresh: 0, pauseAfterBlock: HOUR },
  stadtundland: { name: stadtundland.PROVIDER, list: listStadtUndLand, detail: stadtUndLandDetail, pace: { parallel: 2, pauseMs: 300 }, maxRefresh: 0, pauseAfterBlock: HOUR }
});

/**
 * Welche Angebotsseiten sollen in diesem Durchgang gelesen werden?
 * Zuerst neue bzw. noch nie gelesene (bis `maxDetails`), dann die am längsten nicht gelesenen
 * bekannten (bis `maxRefresh`, nur wenn älter als `refreshAfterMs`).
 *
 * @param {{id: string}[]} items  aktuelle Trefferliste
 * @param {Map<string, number|null>} known  Kennung → Zeitpunkt der letzten gelesenen Seite (ms) oder null
 */
export function chooseDetails(items, known, { now, maxDetails, maxRefresh, refreshAfterMs }) {
  const fresh = items.filter((item) => !known.has(item.id) || known.get(item.id) === null);
  const stale = items
    .filter((item) => known.get(item.id) && now - known.get(item.id) > refreshAfterMs)
    .sort((a, b) => known.get(a.id) - known.get(b.id));
  return { fresh: fresh.slice(0, maxDetails), freshTotal: fresh.length, stale: stale.slice(0, maxRefresh) };
}

/**
 * Darf die Trefferliste als vollständig gelten? Nur dann werden fehlende Angebote als
 * verschwunden markiert. Vorsicht bei verdächtig kurzen Listen (Seite umgebaut, Fehlerseite).
 */
export function isListComplete({ reachedEnd, totalCount, seenCount, activeCount }) {
  if (!reachedEnd) return { complete: false, reason: "Trefferliste nicht bis zum Ende gelesen" };
  if (activeCount >= 6 && seenCount < activeCount / 2) {
    return { complete: false, reason: `verdächtig wenige Angebote (${seenCount} statt bisher ${activeCount})` };
  }
  if (typeof totalCount === "number" && seenCount < totalCount) {
    // Bis zu TOLERANCE fehlende sind das bekannte Gleichstand-Problem (degewo) – kein Grund, das
    // Verschwinden anderer Angebote aufzuhalten. Verschwunden heißt ohnehin erst nach einer
    // Karenzzeit ohne Sichtung (ingest_run), ein wackliger Durchgang richtet also nichts an.
    const note = `Anbieter nennt ${totalCount}, gefunden ${seenCount}`;
    return totalCount - seenCount <= TOLERANCE
      ? { complete: true, reason: null, note }
      : { complete: false, reason: note };
  }
  return { complete: true, reason: null };
}

const TOLERANCE = 2;

/**
 * Ein Durchgang für einen Anbieter.
 *
 * @param {keyof typeof PROVIDERS} key
 * @param {{
 *   known: Map<string, number|null>,  bekannte Angebote dieses Anbieters → letzte gelesene Seite (ms)
 *   activeCount: number,              davon aktuell online
 *   get?: (url: string) => Promise<string>,
 *   now?: number, budgetMs?: number, maxDetails?: number, refreshAfterMs?: number
 * }} options
 * @returns {Promise<{ run: object, seen: string[], offers: object[], complete: boolean }>}
 */
export async function crawlProvider(key, {
  known,
  activeCount,
  get = fetchText,
  now = Date.now(),
  budgetMs = 100_000,
  maxDetails = 30,
  refreshAfterMs = 24 * HOUR
}) {
  const provider = PROVIDERS[key];
  if (!provider) throw new Error(`Unbekannter Anbieter: ${key}`);
  const deadline = Date.now() + budgetMs; // echte Uhr; `now` ist nur der Zeitstempel des Durchgangs
  const run = {
    provider: provider.name,
    startedAt: new Date(now).toISOString(),
    status: "ok",
    pages: 0,
    listed: 0,
    totalCount: null,
    refreshed: 0,
    pending: 0,
    errors: [],
    notes: [] // Auffälligkeiten ohne Fehler (Status bleibt „ok“)
  };

  let listing;
  try {
    listing = await provider.list(get, provider.pace);
  } catch (error) {
    run.status = error instanceof BlockedError ? "blocked" : "error";
    run.errors.push(`Trefferliste: ${error.message}`);
    return { run, seen: [], offers: [], complete: false };
  }

  const items = [...new Map(listing.items.map((item) => [item.id, item])).values()];
  Object.assign(run, { pages: listing.pages, listed: items.length, totalCount: listing.totalCount });
  const { complete, reason, note } = isListComplete({ ...listing, seenCount: items.length, activeCount });
  if (!complete) run.errors.push(reason);
  if (note) run.notes.push(note);

  const { fresh, freshTotal, stale } = chooseDetails(items, known, {
    now, maxDetails, maxRefresh: provider.maxRefresh, refreshAfterMs
  });
  const toRead = [...fresh, ...stale];

  const read = new Map();
  let next = 0;
  let blocked = false;
  async function worker() {
    while (next < toRead.length && !blocked && Date.now() < deadline) {
      const item = toRead[next++];
      try {
        const offer = await provider.detail(get, item);
        if (!offer) run.errors.push(`Angebotsseite ohne Daten: ${item.url}`);
        else if (offer.id !== item.id) run.errors.push(`Kennung passt nicht: ${item.id} / ${offer.id}`);
        else read.set(item.id, offer);
      } catch (error) {
        if (error instanceof BlockedError) blocked = true;
        run.errors.push(`Angebotsseite: ${error.message}`);
      }
      await sleep(provider.pace.pauseMs);
    }
  }
  await Promise.all(Array.from({ length: provider.pace.parallel }, worker));

  const notRead = toRead.length - read.size;
  if (notRead > 0 && Date.now() >= deadline) run.errors.push(`Zeit abgelaufen, ${notRead} Seiten auf den nächsten Durchgang verschoben`);
  run.pending = freshTotal - fresh.filter((item) => read.has(item.id)).length;
  run.refreshed = stale.filter((item) => read.has(item.id)).length;
  if (blocked) run.status = "blocked";
  else if (run.errors.length) run.status = "partial";

  // JSON-Anbieter: Listeneintrag ist schon ein Angebot → alle schreiben, gelesene Seiten haben Vorrang
  const offers = [];
  for (const item of items) {
    const offer = read.get(item.id);
    if (offer) offers.push({ ...offer, detailsChecked: true });
    else if (item.listOffer) offers.push({ ...item.listOffer, detailsChecked: false });
  }

  return { run, seen: items.map((item) => item.id), offers, complete: complete && !blocked };
}
