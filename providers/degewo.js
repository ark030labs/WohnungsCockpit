// degewo: Trefferliste und Angebote als HTML (TYPO3 mit der Erweiterung „openimmo“).
//
// Trefferliste: 10 Angebote pro Seite, weiter über den „nächste Seite“-Link. Diesen Link nie selbst
// bauen – er enthält eine vom Server berechnete Prüfsumme (cHash); wir folgen nur fertigen Links.
//
// WICHTIG – Sortierung: Die Standard-Sortierung „Anzahl Zimmer“ ist beim Blättern nicht stabil.
// Bei gleicher Zimmerzahl liefert der Server die Reihenfolge jedes Mal anders, dadurch tauchen
// Angebote auf mehreren Seiten auf und andere gar nicht (Test 2026-11-12: nur 71 von 107).
// Sortiert nach Warmmiete kommen alle 107. Darum: erst Seite 1 laden, dort den Sortier-Link
// „Warmmiete“ nehmen (sortByRentUrl) und erst dann blättern. Am Ende mit totalCount vergleichen.
//
// Angebotsseite: alles Wichtige steht in beschrifteten Feldern (Kosten, Objektdetails, Adresse).

import { createOffer } from "../lib/offer.js";
import {
  findCoordinates,
  absoluteUrl, decodeHtmlEntities, findLinks, findNearLabel, findNextPageUrl, getMetaContent,
  htmlToLines, normalizeWhitespace,
  parseArea, parseAvailableFrom, parseBuildYear, parseFloor, parseMoney, parseRooms, parseWbs
} from "../lib/parse-helpers.js";

export const PROVIDER = "degewo";
export const BASE_URL = "https://www.degewo.de/";
/** Seite 1 der Trefferliste (alle Wohnungen, ohne Filter). */
export const SEARCH_URL = "https://www.degewo.de/immosuche";

const DETAIL_PATH = /^\/immosuche\/details\/([^/?#]+)\/?$/;

/** Kennung aus dem Link: ".../immosuche/details/familienwohnung-mit-wbs-1" → "familienwohnung-mit-wbs-1". */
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
 * @returns {{
 *   detailUrls: string[],        Links zu den Angeboten dieser Seite, ohne Doppelte
 *   nextPageUrl: string|null,    „nächste Seite“, null auf der letzten Seite
 *   sortByRentUrl: string|null,  dieselbe Suche nach Warmmiete sortiert (siehe oben)
 *   totalCount: number|null      „107 Ergebnisse“ → 107
 * }}
 */
export function parseSearchPage(html, pageUrl = SEARCH_URL) {
  const detailUrls = new Set();
  for (const { url } of findLinks(html, pageUrl)) {
    if (url && DETAIL_PATH.test(new URL(url).pathname)) detailUrls.add(url);
  }

  const sortOption = String(html ?? "").match(/<option[^>]*\bvalue="([^"]*sortBy[^"]*immobilie_preise_warmmiete[^"]*)"/i);
  const sortByRentUrl = sortOption ? absoluteUrl(decodeHtmlEntities(sortOption[1]), pageUrl) : null;

  const count = htmlToLines(html).map((line) => line.match(/^(\d+) Ergebnis(?:se)?$/)).find(Boolean);

  return {
    detailUrls: [...detailUrls],
    nextPageUrl: findNextPageUrl(html, pageUrl),
    sortByRentUrl,
    totalCount: count ? Number(count[1]) : null
  };
}

/** "Adresse: Zur Nachtheide 4, 12557 Berlin" → { street, postalCode, city } */
function detailAddress(lines) {
  for (const line of lines) {
    const match = line.match(/^Adresse:\s*(.+?),\s*(\d{5})\s+(.+)$/);
    if (match) return { street: match[1], postalCode: match[2], city: match[3] };
  }
  return {};
}

/**
 * Liest eine Angebotsseite.
 *
 * WBS: degewo zeigt bei den Objektdetails ein Feld „WBS-Pflicht“, und zwar nur bei Wohnungen,
 * für die ein WBS nötig ist (geprüft an allen 71 Angeboten am 2026-11-12: wo das Feld fehlt,
 * steht nie etwas von WBS-Pflicht, zwei Titel sagen sogar ausdrücklich „ohne WBS“).
 * Deshalb: Feld da → true, Feld fehlt bei vollständigen Objektdetails → false.
 * Fehlen die Objektdetails ganz (kaputte oder verschwundene Seite) → null.
 *
 * @param {string} url
 * @param {string} html
 * @returns {import("../lib/offer.js").Offer}
 */
export function parseDetailPage(url, html) {
  const lines = htmlToLines(html);
  const end = lines.indexOf("Das finden Sie in der Nähe");
  const start = lines.indexOf("Zurück zur Übersicht");
  const main = lines.slice(Math.max(start, 0), end === -1 ? undefined : end);
  const detailsIndex = main.indexOf("Objektdetails");
  const details = detailsIndex === -1 ? [] : main.slice(detailsIndex + 1);

  const money = (labels) => findNearLabel(main, labels, (text) => parseMoney(text));
  const title = getMetaContent(html, "og:title")
    ?? normalizeWhitespace(lines[0]).replace(/:\s*degewo$/i, "");

  let wbsRequired = null;
  if (details.length) wbsRequired = details.includes("WBS-Pflicht") ? true : false;
  if (wbsRequired === null) wbsRequired = parseWbs(title);

  return createOffer({
    provider: PROVIDER,
    externalId: externalIdFromUrl(url),
    url,
    title,
    ...detailAddress(main),
    rentCold: money(["Nettokaltmiete"]),
    operatingCosts: money(["Betriebskosten (kalt)"]),
    heatingCosts: money(["Betriebskosten (warm)"]),
    // Oben auf der Seite: "970,02" und darunter "Euro Warmmiete" (Betrag ohne €-Zeichen).
    rentWarm: findNearLabel(main, ["Euro Warmmiete"], (text) => parseMoney(text, { requireCurrency: false }), { before: true }),
    area: findNearLabel(details, ["Wohnfläche"], parseArea),
    rooms: findNearLabel(details, ["Zimmer"], parseRooms),
    floor: findNearLabel(details, ["Etage"], parseFloor),
    buildYear: findNearLabel(details, ["Baujahr"], (text) => parseBuildYear(text)),
    availableFrom: findNearLabel(details, ["frei ab"], parseAvailableFrom),
    wbsRequired,
    imageUrl: getMetaContent(html, "og:image"),
    ...findCoordinates(html) // nur für Bezirk/Ortsteil, wenn der Anbieter keinen nennt
  });
}
