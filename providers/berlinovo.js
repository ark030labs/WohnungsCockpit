// berlinovo: Trefferliste und Angebote als HTML (Drupal).
//
// Trefferliste: 10 Angebote pro Seite, weiter über den Link mit rel="next" (…/suche?page=1, ab 0
// gezählt). Die Reihenfolge ist beim Blättern stabil (Test 2026-11-12: 14 Seiten, 136 verschiedene
// Angebote, zweimal gleich). Die alte App hat nur Seite 1 gelesen, also 10 von 136.
//
// Angebotsseite: beschriftete Felder (Adresse, Bruttogesamtmiete, Warmmiete, Heizkosten, Kaltmiete,
// Nebenkosten, Servicepauschale, Wohnfläche, Zimmer, Etage, Bezug/Verfügbar ab, Baujahr).
// Manche Beträge mit Punkt („111.00 €“), andere mit Komma („491,95 €“) – beides wird gelesen.
//
// Miete: Bei vielen Wohnanlagen kommt eine Servicepauschale (meist 20 €) zur Warmmiete dazu.
// Was man wirklich jeden Monat zahlt, ist die „Bruttogesamtmiete“ = Warmmiete + Servicepauschale.
// Die nehmen wir als rentWarm, damit der Vergleich mit anderen Anbietern fair ist. Kaltmiete +
// Nebenkosten + Heizkosten ergeben dann nur ohne Servicepauschale genau rentWarm.
//
// WBS: Es gibt kein Feld dafür. Nur wenn Titel oder „Zusätzliche Information“ einen WBS verlangen,
// wird true gesetzt; sonst bleibt es null (die Seite sagt nichts dazu).

import { createOffer } from "../lib/offer.js";
import {
  absoluteUrl, decodeHtmlEntities, findLinks, findNearLabel, htmlToLines, normalizeWhitespace,
  parseArea, parseAvailableFrom, parseBuildYear, parseFloor, parseMoney, parseRooms, parseWbs
} from "../lib/parse-helpers.js";

export const PROVIDER = "berlinovo";
export const BASE_URL = "https://www.berlinovo.de/";
/** Seite 1 der Trefferliste (alle Wohnungen, ohne Filter). */
export const SEARCH_URL = "https://www.berlinovo.de/de/wohnungen/suche";

const DETAIL_PATH = /^\/wohnung-id\/([\w-]+)\/?$/;

/** Kennung aus dem Link: "/wohnung-id/3012-2151-53" → "3012-2151-53". */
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
 * @returns {{ detailUrls: string[], nextPageUrl: string|null, totalCount: number|null }}
 */
export function parseSearchPage(html, pageUrl = SEARCH_URL) {
  const detailUrls = new Set();
  for (const { url } of findLinks(html, pageUrl)) {
    if (url && DETAIL_PATH.test(new URL(url).pathname)) detailUrls.add(url);
  }
  const next = [...String(html ?? "").matchAll(/<a\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .find((tag) => /\brel\s*=\s*["']next["']/i.test(tag));
  const nextHref = next?.match(/\bhref\s*=\s*["']([^"']*)["']/i)?.[1];
  const count = htmlToLines(html).map((line) => line.match(/^(\d+) Ergebnisse? gefunden$/)).find(Boolean);
  return {
    detailUrls: [...detailUrls],
    nextPageUrl: nextHref ? absoluteUrl(decodeHtmlEntities(nextHref), pageUrl) : null,
    totalCount: count ? Number(count[1]) : null
  };
}

/** Unter „Adresse“: "Tollensestraße 22", "12619 Berlin", "Deutschland". */
function detailAddress(lines) {
  const index = lines.indexOf("Adresse");
  if (index === -1) return {};
  const street = normalizeWhitespace(lines[index + 1]);
  const place = normalizeWhitespace(lines[index + 2]).match(/^(\d{5})\s+(.+)$/);
  return street && place ? { street, postalCode: place[1], city: place[2] } : {};
}

/** Erstes Foto der Galerie (Bilder werden per data-lazy nachgeladen), ohne Grundriss. */
function galleryImage(html) {
  for (const [tag] of String(html ?? "").matchAll(/<img\b[^>]*>/gi)) {
    const src = tag.match(/\bdata-lazy="([^"]*\/images\/wohnungen\/[^"]+)"/i)?.[1];
    const alt = tag.match(/\balt="([^"]*)"/i)?.[1] ?? "";
    if (src && !/Grundriss/i.test(alt)) return absoluteUrl(decodeHtmlEntities(src), BASE_URL);
  }
  return null;
}

function wbsRequired(title, lines) {
  const index = lines.indexOf("Zusätzliche Information");
  const extra = index === -1 ? "" : lines[index + 1] ?? "";
  if (/\bmit\s+(?:passendem|gültigem)\s+(?:WBS|Wohnberechtigungsschein)\b/i.test(extra)) return true;
  return parseWbs(title) ?? (parseWbs(extra) === true ? true : null);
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
  const start = lines.indexOf("Objektinformationen");
  const end = lines.indexOf("Direktkontakt");
  const main = start === -1 ? [] : lines.slice(start, end === -1 ? undefined : end);
  const money = (labels) => findNearLabel(main, labels, (text) => parseMoney(text), { maxOffset: 1 });
  const value = (labels, parse) => findNearLabel(main, labels, parse, { maxOffset: 1 });
  const title = normalizeWhitespace(decodeHtmlEntities(String(html ?? "").match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
    .replace(/<[^>]+>/g, " "))) || null;

  return createOffer({
    provider: PROVIDER,
    externalId: externalIdFromUrl(url),
    url,
    title,
    ...detailAddress(main),
    rentCold: money(["Kaltmiete"]),
    operatingCosts: money(["Nebenkosten"]),
    heatingCosts: money(["Heizkosten"]),
    rentWarm: money(["Bruttogesamtmiete"]) ?? money(["Warmmiete"]),
    rooms: value(["Zimmer"], parseRooms),
    area: value(["Wohnfläche"], parseArea),
    floor: value(["Etage"], parseFloor),
    buildYear: value(["Baujahr"], (text) => parseBuildYear(text)),
    availableFrom: value(["Bezug", "Verfügbar ab"], parseAvailableFrom),
    wbsRequired: wbsRequired(title, lines),
    imageUrl: galleryImage(html)
  });
}
