// berlinovo: Trefferliste als JSON, Angebote als HTML (Drupal).
//
// Trefferliste: Seit 30.11.2026 zeigt die Suchseite (/de/wohnen/mieter/wohnungssuche) die
// Wohnungen nicht mehr als HTML, sondern lädt sie per Skript aus einer JSON-Liste mit allen
// Wohnungen auf einmal (kein Blättern). Die alte Adresse /de/wohnungen/suche leitet nur noch auf
// eine Übersicht mit einer einzigen Vorschau-Wohnung weiter. Die Seite nennt die Liste unter
// backend.berlinovo.de, ruft sie aber über die eigene Domain ab (backend.… leitet kaputt weiter).
// Je Eintrag u. a. "url": "/wohnung-id/3038-2011-488" – dieselben Kennungen wie vorher
// (Test 2026-12-02: 142 Einträge, alle schon bekannt).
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
  findCoordinates,
  absoluteUrl, decodeHtmlEntities, findNearLabel, htmlToLines, normalizeWhitespace,
  parseArea, parseAvailableFrom, parseBuildYear, parseFloor, parseMoney, parseRooms, parseWbs
} from "../lib/parse-helpers.js";

export const PROVIDER = "berlinovo";
export const BASE_URL = "https://www.berlinovo.de/";
/** Trefferliste: alle Wohnungen als JSON (dieselbe Liste, die die Suchseite per Skript lädt). */
export const SEARCH_URL = "https://www.berlinovo.de/de/json/apartments";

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
 * Liest die Trefferliste (JSON-Text). Gleiche Rückgabe wie bei den HTML-Anbietern, damit der
 * Abruf sie gleich behandeln kann: eine einzige „Seite“, kein Weiterblättern, keine Gesamtzahl
 * (die Liste ist die Gesamtzahl).
 * Kein JSON oder keine Liste → Fehler, damit der Durchgang als Fehler zählt statt als leere Liste.
 *
 * @param {string} text
 * @returns {{ detailUrls: string[], nextPageUrl: null, totalCount: null }}
 */
export function parseSearchPage(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Trefferliste ist kein JSON (Seite umgebaut?)");
  }
  const items = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : null;
  if (!items) throw new Error("Trefferliste: JSON ohne Liste (Seite umgebaut?)");
  const detailUrls = new Set();
  for (const item of items) {
    const url = typeof item?.url === "string" ? absoluteUrl(item.url, BASE_URL) : null;
    if (url && DETAIL_PATH.test(new URL(url).pathname)) detailUrls.add(url);
  }
  return { detailUrls: [...detailUrls], nextPageUrl: null, totalCount: null };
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
    imageUrl: galleryImage(html),
    ...findCoordinates(html) // nur für Bezirk/Ortsteil, wenn der Anbieter keinen nennt
  });
}
