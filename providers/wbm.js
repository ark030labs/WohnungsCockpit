// WBM: Trefferliste und Angebote als HTML (TYPO3 mit der Erweiterung „openimmo“, wie degewo).
//
// Trefferliste: Bei wenigen Angeboten nur eine Seite (2026-11-12: 3 Wohnungen). Bei mehr
// Angeboten gibt es dasselbe Blätter-Widget wie bei degewo → findNextPageUrl(). Am Ende mit
// totalCount („3 Mietwohnungen in Berlin“) vergleichen, um fehlende Angebote zu bemerken.
//
// Angebotsseite: Kosten als „Nettokaltmiete / Nebenkosten / Warmmiete“, Details als
// „Beschriftung: Wert“ in einer Zeile („Größe: ca. 99.13 m²“, „WBS erforderlich: Nein“).
//
// Besonderheit: „Nebenkosten“ ist eine Summe (kalt + warm) → Betriebs- und Heizkosten bleiben
// null, die Warmmiete steht direkt da (wie bei HOWOGE).

import { createOffer } from "../lib/offer.js";
import {
  absoluteUrl, decodeHtmlEntities, findLinks, findNearLabel, findNextPageUrl, getMetaContent, htmlToLines, normalizeWhitespace,
  parseArea, parseAvailableFrom, parseBuildYear, parseFloor, parseMoney, parseRooms
} from "../lib/parse-helpers.js";

export const PROVIDER = "WBM";
export const BASE_URL = "https://www.wbm.de/";
/** Seite 1 der Trefferliste (alle Wohnungen, ohne Filter). */
export const SEARCH_URL = "https://www.wbm.de/wohnungen-berlin/angebote/";

const DETAIL_PATH = /^\/wohnungen-berlin\/angebote\/details\/([^/?#]+)\/?$/;

/** Kennung aus dem Link: ".../angebote/details/exklusive-4-zimmer-wohnung/" → "exklusive-4-zimmer-wohnung". */
export function externalIdFromUrl(url) {
  try {
    return new URL(url, BASE_URL).pathname.match(DETAIL_PATH)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * Liest eine Seite der Trefferliste.
 *
 * @param {string} html
 * @param {string} [pageUrl]  Adresse dieser Seite (für relative Links)
 * Jeder Eintrag hat über dem Foto einen Gebietsnamen (`<div class="area">`), meist Ortsteil oder
 * Bezirk („Friedrichshain“, „Spandau“). Die Angebotsseite selbst nennt ihn nicht. Er kommt als
 * Hinweis in `areaByUrl` mit; createOffer nimmt ihn nur, wenn er amtlich ist und zur PLZ passt.
 *
 * @returns {{ detailUrls: string[], nextPageUrl: string|null, totalCount: number|null, areaByUrl: Record<string, string> }}
 */
export function parseSearchPage(html, pageUrl = SEARCH_URL) {
  const detailUrls = new Set();
  for (const { url } of findLinks(html, pageUrl)) {
    if (url && DETAIL_PATH.test(new URL(url).pathname)) detailUrls.add(url);
  }
  const areaByUrl = {};
  for (const item of String(html ?? "").split("openimmo-search-list-item").slice(1)) {
    const area = item.match(/class="area">([^<]+)</)?.[1];
    const href = item.match(/href="([^"]*\/angebote\/details\/[^"]*)"/)?.[1];
    if (area && href) areaByUrl[absoluteUrl(decodeHtmlEntities(href), pageUrl)] = normalizeWhitespace(decodeHtmlEntities(area));
  }
  const count = htmlToLines(html)
    .map((line) => line.match(/^(\d+) Mietwohnung(?:en)? in Berlin$/i))
    .find(Boolean);
  return {
    detailUrls: [...detailUrls],
    nextPageUrl: findNextPageUrl(html, pageUrl),
    totalCount: count ? Number(count[1]) : null,
    areaByUrl
  };
}

/** Erste Zeile nach „Wohnungsdetails“: "Köpenicker Strasse 107, 10179 Berlin". */
function detailAddress(lines) {
  const index = lines.indexOf("Wohnungsdetails");
  const match = index === -1 ? null : normalizeWhitespace(lines[index + 1]).match(/^(.+?),\s*(\d{5})\s+(.+)$/);
  return match ? { street: match[1], postalCode: match[2], city: match[3] } : {};
}

/** "Ja" → true, "Nein" → false, sonst null. */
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
 * @param {{ areaHints?: string[] }} [fromList]  Gebietsname aus der Trefferliste (siehe oben)
 * @returns {import("../lib/offer.js").Offer}
 */
export function parseDetailPage(url, html, { areaHints = [] } = {}) {
  const lines = htmlToLines(html);
  // Alles ab „Besichtigungstermin anfragen“ ist das Anfrageformular (u. a. „WBS vorhanden: ja/nein“).
  const formIndex = lines.indexOf("Besichtigungstermin anfragen");
  const main = formIndex === -1 ? lines : lines.slice(0, formIndex);
  const money = (labels) => findNearLabel(main, labels, (text) => parseMoney(text));

  return createOffer({
    provider: PROVIDER,
    externalId: externalIdFromUrl(url),
    url,
    title: getMetaContent(html, "og:title"),
    ...detailAddress(main),
    rentCold: money(["Nettokaltmiete"]),
    rentWarm: money(["Warmmiete"]),
    rooms: findNearLabel(main, ["Anzahl der Zimmer"], parseRooms),
    area: findNearLabel(main, ["Größe"], parseArea),
    floor: findNearLabel(main, ["Etage"], parseFloor),
    buildYear: findNearLabel(main, ["Baujahr"], (text) => parseBuildYear(text)),
    availableFrom: findNearLabel(main, ["Bezugsfertig ab"], parseAvailableFrom),
    wbsRequired: findNearLabel(main, ["WBS erforderlich"], yesNo),
    imageUrl: getMetaContent(html, "og:image"),
    areaHints
  });
}
