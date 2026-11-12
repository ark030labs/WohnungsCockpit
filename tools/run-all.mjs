// Testlauf: ruft alle aktuellen Angebote aller 7 Anbieter ab – alle Trefferseiten und jede
// Angebotsseite – und gibt eine Übersicht aus. Das ist der „Fertig, wenn …“-Test von Phase 1.
//
// Aufruf:  node tools/run-all.mjs                 alle Anbieter
//          node tools/run-all.mjs degewo wbm      nur diese
//          node tools/run-all.mjs --out=out.json  zusätzlich alle Angebote als JSON speichern
//
// Höflich: ehrlicher User-Agent, pro Anbieter begrenzte Abrufe gleichzeitig mit Pause dazwischen.
// HOWOGE antwortet bei 3 gleichzeitigen Abrufen mit 429 („zu viele Anfragen“), berlinovo sperrt
// nach ~90 schnellen Abrufen per Firewall (Sucuri, JavaScript-Prüfseite) – beide deshalb einzeln
// und langsam. Bei 429 wird gewartet und wiederholt; bei einer Sperrseite bricht der Anbieter ab
// (nie umgehen, sondern langsamer werden). In Phase 2 übernimmt das der Abruf in Supabase.

import { writeFile } from "node:fs/promises";
import { mergeOffers, OFFER_FIELDS } from "../lib/offer.js";
import { dedupeOffers } from "../lib/dedupe.js";
import * as degewo from "../providers/degewo.js";
import * as wbm from "../providers/wbm.js";
import * as gewobag from "../providers/gewobag.js";
import * as gesobau from "../providers/gesobau.js";
import * as berlinovo from "../providers/berlinovo.js";
import * as howoge from "../providers/howoge.js";
import * as stadtundland from "../providers/stadtundland.js";

const USER_AGENT = "Mozilla/5.0 (compatible; WohnungsCockpit/0.1; +https://github.com/ark030labs/WohnungsCockpit)";
const MAX_PAGES = 60;
/** Abrufe gleichzeitig und Pause danach (ms), je Anbieter. */
const PACE = {
  default: { parallel: 3, pauseMs: 150 },
  howoge: { parallel: 1, pauseMs: 1000 },
  berlinovo: { parallel: 1, pauseMs: 1500 }
};

class BlockedError extends Error {}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(url) {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": USER_AGENT, "accept-language": "de-DE,de;q=0.9" },
      signal: AbortSignal.timeout(30000)
    });
    if (response.status === 429 && attempt < 4) {
      const waitSeconds = Number(response.headers.get("retry-after")) || 10 * attempt;
      await sleep(waitSeconds * 1000);
      continue;
    }
    const body = await response.text();
    if (/sucuri_cloudproxy|Access Denied - Sucuri/i.test(body.slice(0, 3000))) {
      throw new BlockedError(`Sperrseite (Sucuri) bei ${url} – Anbieter abgebrochen`);
    }
    if (!response.ok) throw new Error(`HTTP ${response.status} bei ${url}`);
    return body;
  }
}

/**
 * Führt `fn` für alle Einträge aus, mit dem Tempo des Anbieters. Fehler werden gesammelt;
 * bei einer Sperrseite wird sofort aufgehört.
 */
async function mapPolitely(items, fn, { parallel, pauseMs }) {
  const results = new Array(items.length);
  const errors = [];
  let next = 0;
  let blocked = false;
  async function worker() {
    while (next < items.length && !blocked) {
      const index = next++;
      try {
        results[index] = await fn(items[index]);
      } catch (error) {
        if (error instanceof BlockedError) blocked = true;
        errors.push(error.message);
      }
      await sleep(pauseMs);
    }
  }
  await Promise.all(Array.from({ length: parallel }, worker));
  return { results: results.filter(Boolean), errors };
}

/** HTML-Anbieter: Trefferseiten bis zum Ende blättern, dann jede Angebotsseite lesen. */
async function runHtmlProvider(provider, pace, { sortFirst = false } = {}) {
  let pageUrl = provider.SEARCH_URL;
  let page = provider.parseSearchPage(await get(pageUrl), pageUrl);
  if (sortFirst && page.sortByRentUrl) {
    pageUrl = page.sortByRentUrl;
    page = provider.parseSearchPage(await get(pageUrl), pageUrl);
  }
  const totalCount = page.totalCount;
  const detailUrls = new Set(page.detailUrls);
  let pages = 1;
  while (page.nextPageUrl && pages < MAX_PAGES) {
    await sleep(pace.pauseMs);
    pageUrl = page.nextPageUrl;
    page = provider.parseSearchPage(await get(pageUrl), pageUrl);
    page.detailUrls.forEach((url) => detailUrls.add(url));
    pages += 1;
  }
  const { results, errors } = await mapPolitely([...detailUrls], async (url) => provider.parseDetailPage(url, await get(url)), pace);
  return { offers: results, pages, totalCount, listed: detailUrls.size, errors };
}

async function runHowoge(pace) {
  const lists = [];
  let pages = 0;
  for (let n = 1; n <= MAX_PAGES; n += 1) {
    const list = howoge.parseSearchList(await get(howoge.searchUrl({ page: n })));
    pages += 1;
    lists.push(...list);
    if (list.length < 100) break;
    await sleep(pace.pauseMs);
  }
  const { results, errors } = await mapPolitely(lists, async (listOffer) =>
    mergeOffers(howoge.parseDetailPage(listOffer.url, await get(listOffer.url)), listOffer), pace);
  return { offers: results, pages, totalCount: null, listed: lists.length, errors };
}

async function runStadtUndLand(pace) {
  const raw = JSON.parse(await get(stadtundland.searchUrl()));
  const lists = stadtundland.parseSearchList(raw);
  const { results, errors } = await mapPolitely(lists, async (listOffer) => {
    const detail = stadtundland.parseDetailPage(listOffer.url, await get(listOffer.url));
    return detail ? mergeOffers(listOffer, detail) : listOffer;
  }, pace);
  const note = raw.count > (raw.data?.length ?? 0) ? `count ${raw.count} > geliefert – offset nötig!` : null;
  return { offers: results, pages: 1, totalCount: null, listed: lists.length, errors: note ? [note, ...errors] : errors };
}

const RUNNERS = {
  degewo: (pace) => runHtmlProvider(degewo, pace, { sortFirst: true }),
  wbm: (pace) => runHtmlProvider(wbm, pace),
  gewobag: (pace) => runHtmlProvider(gewobag, pace),
  gesobau: (pace) => runHtmlProvider(gesobau, pace),
  berlinovo: (pace) => runHtmlProvider(berlinovo, pace),
  howoge: runHowoge,
  stadtundland: runStadtUndLand
};

const args = process.argv.slice(2);
const outFile = args.find((arg) => arg.startsWith("--out="))?.slice(6);
const chosen = args.filter((arg) => !arg.startsWith("--"));
const names = chosen.length ? chosen : Object.keys(RUNNERS);
const unknown = names.filter((name) => !RUNNERS[name]);
if (unknown.length) {
  console.error(`Unbekannt: ${unknown.join(", ")}. Möglich: ${Object.keys(RUNNERS).join(", ")}`);
  process.exit(1);
}

const started = Date.now();
const runs = await Promise.all(names.map(async (name) => {
  try {
    return { name, ...(await RUNNERS[name](PACE[name] ?? PACE.default)) };
  } catch (error) {
    return { name, offers: [], pages: 0, totalCount: null, listed: 0, errors: [error.message] };
  }
}));

const { offers, merged, possibleDuplicates } = dedupeOffers(runs.flatMap((run) => run.offers));

const CHECKED = ["street", "postalCode", "district", "locality", "rentCold", "rentWarm", "rooms", "area", "floor", "wbsRequired", "availableFrom"];
const rows = runs.map((run) => {
  const row = {
    Anbieter: run.name,
    Seiten: run.pages,
    Links: run.listed,
    Angebote: run.offers.length,
    "laut Anbieter": run.totalCount ?? "–",
    Fehler: run.errors.length
  };
  for (const field of CHECKED) {
    row[field] = run.offers.filter((offer) => offer[field] === null).length || "";
  }
  return row;
});
console.log(`\nTestlauf ${new Date().toISOString()} – ${((Date.now() - started) / 1000).toFixed(0)} s`);
console.log("Spalten ab „street“: Anzahl Angebote, bei denen dieses Feld leer (null) ist.\n");
console.table(rows);
console.log(`Gesamt: ${offers.length} Angebote, ${merged} doppelte Kennungen zusammengeführt, `
  + `${possibleDuplicates.length} mögliche Doppel (gleiche Merkmale, andere Kennung).`);
for (const group of possibleDuplicates) console.log(`  vielleicht doppelt: ${group.join("  =  ")}`);
for (const run of runs) for (const error of run.errors) console.log(`  FEHLER ${run.name}: ${error}`);

const mismatches = runs.filter((run) => typeof run.totalCount === "number" && run.totalCount !== run.offers.length);
for (const run of mismatches) console.log(`  ACHTUNG ${run.name}: Anbieter nennt ${run.totalCount}, gelesen ${run.offers.length}`);

if (outFile) {
  await writeFile(outFile, JSON.stringify(offers.map((offer) => Object.fromEntries(OFFER_FIELDS.map((f) => [f, offer[f]]))), null, 2));
  console.log(`\nAlle Angebote gespeichert in ${outFile}`);
}

process.exitCode = runs.some((run) => run.errors.length || run.offers.length === 0) || mismatches.length ? 1 : 0;
