// GESOBAU: Trefferliste und Angebote als HTML (TYPO3 mit Solr-Suche, Angebote kommen von Immomio).
//
// Trefferliste: 6 Angebote pro Seite, Seiten über „?tx_solr[page]=N“. Die Reihenfolge ist beim
// Blättern stabil (Test 2026-11-12: 4 Seiten, 22 Angebote, zweimal gleich). Eine Gesamtzahl nennt
// die Seite nicht. Wer nur Seite 1 liest, sieht 6 von 22.
//
// Angebotsseite: oben Schlagworte („barrierefrei“, „Für Studenten“, „WBS erforderlich“), dann
// Titel, Ortsteil und Adresse. Danach Felder wie „WBS: nein“, „Etage: EG“, „Frei ab sofort“ und
// die Kosten, bei denen der Betrag in einer eigenen Zeile ohne €-Zeichen steht („891,52“, „€“).
// Bilder: Die Seite zeigt nur den Grundriss – der wird als Bild genommen.

import { createOffer } from "../lib/offer.js";
import {
  findCoordinates,
  absoluteUrl, findLinks, findNearLabel, htmlToLines, normalizeWhitespace, parseAvailableFrom,
  parseArea, parseBuildYear, parseFloor, parseGermanNumber, parseMoney
} from "../lib/parse-helpers.js";

export const PROVIDER = "GESOBAU";
export const BASE_URL = "https://www.gesobau.de/";
/** Seite 1 der Trefferliste (alle Wohnungen, ohne Filter). */
export const SEARCH_URL = "https://www.gesobau.de/mieten/wohnungssuche/";

const DETAIL_PATH = /^\/mieten\/wohnungssuche\/detailseite\/([^/?#]+)\/?$/;
const ADDRESS = /^(.+?),\s*(\d{5})\s+(.+)$/;

/** Kennung aus dem Link: Straße + Objektnummer + Immomio-Kennung, z. B. "dietzgenstrasse-10-01598-…". */
export function externalIdFromUrl(url) {
  try {
    return new URL(url, BASE_URL).pathname.match(DETAIL_PATH)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Nummer der Seite aus „?tx_solr[page]=N“ (Seite 1 hat den Parameter nicht). */
function pageNumber(url) {
  return Number(new URL(url).searchParams.get("tx_solr[page]") ?? 1);
}

/**
 * Liest eine Seite der Trefferliste.
 *
 * @param {string} html
 * @param {string} [pageUrl]  Adresse dieser Seite (für relative Links und die Seitennummer)
 * @returns {{ detailUrls: string[], nextPageUrl: string|null, totalCount: null }}
 */
export function parseSearchPage(html, pageUrl = SEARCH_URL) {
  const detailUrls = new Set();
  let nextPageUrl = null;
  const next = pageNumber(pageUrl) + 1;
  for (const { url } of findLinks(html, pageUrl)) {
    if (!url) continue;
    const { pathname } = new URL(url);
    if (DETAIL_PATH.test(pathname)) detailUrls.add(url);
    else if (pathname === new URL(SEARCH_URL).pathname && pageNumber(url) === next) nextPageUrl = url;
  }
  return { detailUrls: [...detailUrls], nextPageUrl, totalCount: null };
}

/** "2,00" → 2 · "2,5" → 2.5 (GESOBAU schreibt Zimmer mit zwei Nachkommastellen). */
function parseRoomCount(text) {
  const match = normalizeWhitespace(text).match(/^(\d{1,2}(?:[.,]\d{1,2})?)$/);
  const rooms = match ? parseGermanNumber(match[1]) : null;
  return rooms !== null && rooms > 0 && rooms <= 15 ? rooms : null;
}

function yesNo(text) {
  if (/^ja\b/i.test(normalizeWhitespace(text))) return true;
  if (/^nein\b/i.test(normalizeWhitespace(text))) return false;
  return null;
}

/**
 * Liest eine Angebotsseite.
 *
 * @param {string} url
 * @param {string} html
 * @returns {import("../lib/offer.js").Offer}
 */
export function parseDetailPage(url, html) {
  const lines = htmlToLines(html);
  const start = lines.indexOf("zurück zur Suche");
  const end = lines.indexOf("Jetzt bewerben");
  const main = start === -1 ? [] : lines.slice(start + 1, end === -1 ? undefined : end);

  // Kopf: [Schlagworte…, Titel, Ortsteil, Adresse]
  const addressIndex = main.findIndex((line) => ADDRESS.test(line));
  const address = addressIndex === -1 ? null : main[addressIndex].match(ADDRESS);
  const money = (labels) => findNearLabel(main, labels, (text) => parseMoney(text, { requireCurrency: false }));
  const district = lines.map((line) => line.match(/^Mehr Informationen zum Bezirk (.+)$/)?.[1]).find(Boolean);
  const floorPlan = String(html ?? "").match(/<img[^>]+src="([^"]*\/fileadmin\/Immomio\/[^"]+)"/i)?.[1];

  return createOffer({
    provider: PROVIDER,
    externalId: externalIdFromUrl(url),
    url,
    title: addressIndex >= 2 ? main[addressIndex - 2] : null,
    street: address?.[1],
    postalCode: address?.[2],
    city: address?.[3],
    district,
    locality: addressIndex >= 1 ? main[addressIndex - 1] : null,
    rentCold: money(["Kaltmiete"]),
    operatingCosts: money(["Betriebskosten"]),
    heatingCosts: money(["Heizkosten"]),
    rentWarm: money(["Miete inkl. NK"]),
    rooms: findNearLabel(main, ["Zimmer"], parseRoomCount),
    area: findNearLabel(main, ["Wohnfläche"], parseArea),
    floor: findNearLabel(main, ["Etage"], parseFloor, { maxOffset: 1 }),
    buildYear: findNearLabel(main, ["Baujahr"], (text) => parseBuildYear(text), { maxOffset: 1 }),
    availableFrom: findNearLabel(main, ["Frei ab"], parseAvailableFrom, { maxOffset: 1 }),
    wbsRequired: findNearLabel(main, ["WBS"], yesNo, { maxOffset: 1 }),
    imageUrl: floorPlan ? absoluteUrl(floorPlan, BASE_URL) : null,
    ...findCoordinates(html) // nur für Bezirk/Ortsteil, wenn der Anbieter keinen nennt
  });
}
