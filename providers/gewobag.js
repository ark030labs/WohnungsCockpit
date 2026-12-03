// Gewobag: Trefferliste und Angebote als HTML (WordPress).
//
// Trefferliste: 20 Angebote pro Seite, weiter über den Link „next page-numbers“ (…/page/2/?…).
// Die Suche braucht die (leeren) Suchparameter in der Adresse, sonst zeigt sie nichts.
// Die Reihenfolge ist beim Blättern stabil (Test 2026-11-12: 6 Seiten, 104 verschiedene Angebote).
// Wer nur Seite 1 liest, sieht 20 von 104.
//
// Kennung: meist „0100-01008-0202-0042“. Seit 27.11. gibt es auch welche mit Endung, z. B.
// „6027-32595-0101-0001-vms“ (Studierenden-Apartments) oder „6011-31045-0252-deal“ (nur drei
// Zahlengruppen). Ihre Angebotsseiten sehen genauso aus und werden gleich gelesen.
//
// Angebotsseite: beschriftete Felder (Grundmiete, VZ Betriebskosten kalt/warm, Gesamtmiete,
// Anschrift, Bezirk/Ortsteil, Etage, Anzahl Zimmer, Fläche in m², Frei ab, Baujahr).
// Gewobag nennt Bezirk und Ortsteil selbst („Spandau / Haselhorst“) – die werden übernommen.
//
// WBS: Es gibt kein beschriftetes Feld. Aber WordPress schreibt die Wohnungstypen als CSS-Klassen
// an das <article>-Element, z. B. „wohnungstyp-wbs“. Geprüft an allen 104 Angeboten (2026-11-12):
//   wohnungstyp-wbs          → WBS nötig (44×, deckt sich mit Titel/Beschreibung)
//   nur wohnungstyp-wbs-220  → „Geförderte Wohnung auch für mittlere Einkommen“, nennt
//                              Einkommensgrenzen, aber keinen WBS (5×) → unklar, null
//   keins von beiden         → kein WBS nötig (55×, zwei Titel sagen ausdrücklich „ohne WBS“)

import { createOffer } from "../lib/offer.js";
import {
  findCoordinates,
  findLinks, findNearLabel, getMetaContent, htmlToLines, normalizeWhitespace,
  parseArea, parseAvailableFrom, parseBuildYear, parseFloor, parseMoney, parseRooms, parseWbs
} from "../lib/parse-helpers.js";

export const PROVIDER = "Gewobag";
export const BASE_URL = "https://www.gewobag.de/";
/** Seite 1 der Trefferliste (alle Wohnungen). Ohne die leeren Parameter kommen 0 Treffer. */
export const SEARCH_URL = "https://www.gewobag.de/fuer-mietinteressentinnen/suche/wohnung/"
  + "?gesamtmiete_von&gesamtmiete_bis=&zimmer_von&zimmer_bis&sort-by";

const DETAIL_PATH = /^\/fuer-mietinteressentinnen\/mietangebote\/(\d{4}-\d{5}-\d{4}(?:-\d{4})?(?:-[a-z]+)?)\/?$/;

/** Kennung aus dem Link: ".../mietangebote/0100-01008-0202-0042/" → "0100-01008-0202-0042". */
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
  const links = findLinks(html, pageUrl);
  const detailUrls = new Set();
  for (const { url } of links) {
    if (url && DETAIL_PATH.test(new URL(url).pathname)) detailUrls.add(url);
  }
  const next = links.find(({ className }) => /\bnext\b/.test(className) && /\bpage-numbers\b/.test(className));
  const count = htmlToLines(html).map((line) => line.match(/^(\d+) Suchergebnis(?:se)?$/)).find(Boolean);
  return {
    detailUrls: [...detailUrls],
    nextPageUrl: next?.url ?? null,
    totalCount: count ? Number(count[1]) : null
  };
}

/** "Burscheider Weg 58A, 13599 Berlin" unter „Anschrift“. */
function detailAddress(lines) {
  const text = findNearLabel(lines, ["Anschrift"], (line) => line.match(/^(.+?),\s*(\d{5})\s+(.+)$/));
  return text ? { street: text[1], postalCode: text[2], city: text[3] } : {};
}

/** "Spandau / Haselhorst" unter „Bezirk/Ortsteil“. */
function districtAndLocality(lines) {
  const parts = findNearLabel(lines, ["Bezirk/Ortsteil"], (line) => {
    const match = line.match(/^([^/]+?)\s*\/\s*([^/]+)$/);
    return match ? [match[1], match[2]] : null;
  });
  return parts ? { district: parts[0], locality: parts[1] } : {};
}

/** Wohnungstypen aus den CSS-Klassen des <article>: ["wbs", "wbs-220", "senioren", …]. */
function apartmentTypes(html) {
  const article = String(html ?? "").match(/<article\b[^>]*\bclass="([^"]*\bimmobilien\b[^"]*)"/i);
  if (!article) return null;
  return [...article[1].matchAll(/\bwohnungstyp-([\w-]+)/g)].map((match) => match[1]);
}

function wbsRequired(html, title) {
  const types = apartmentTypes(html);
  if (types?.includes("wbs")) return true;
  if (types?.includes("wbs-220")) return null; // Einkommensgrenzen genannt, WBS-Pflicht unklar
  const fromTitle = parseWbs(title);
  if (fromTitle !== null) return fromTitle;
  return types ? false : null;
}

/** Erstes Foto der Angebotsbilder, ohne Grundriss und Karten (die Seite hat kein og:image). */
function galleryImage(html) {
  for (const [tag] of String(html ?? "").matchAll(/<img\b[^>]*>/gi)) {
    const src = tag.match(/\bsrc="(https:\/\/www\.gewobag\.de\/wp-content\/uploads\/gewo-immo-media\/[^"]+)"/i)?.[1];
    const alt = tag.match(/\balt="([^"]*)"/i)?.[1] ?? "";
    if (src && !/Grundriss|Stadtkarte|Lageplan|Karte/i.test(alt)) return src;
  }
  return null;
}

/**
 * Liest eine Angebotsseite.
 *
 * Betriebskosten: meist „VZ Betriebskosten kalt“ und „VZ Betriebskosten warm“. Steht nur eine
 * Summe „VZ Betriebskosten“ da, bleiben beide null (Aufteilung unbekannt); die Gesamtmiete steht
 * immer direkt da.
 *
 * @param {string} url
 * @param {string} html
 * @returns {import("../lib/offer.js").Offer}
 */
export function parseDetailPage(url, html) {
  const lines = htmlToLines(html);
  const start = lines.indexOf("Mietpreis");
  const end = lines.indexOf("Objektbeschreibung");
  const main = start === -1 ? [] : lines.slice(start, end === -1 ? undefined : end);
  const money = (labels) => findNearLabel(main, labels, (text) => parseMoney(text));
  const title = normalizeWhitespace(getMetaContent(html, "og:title")).replace(/\s+-\s+Gewobag$/i, "") || null;

  return createOffer({
    provider: PROVIDER,
    externalId: externalIdFromUrl(url),
    url,
    title,
    ...detailAddress(main),
    ...districtAndLocality(main),
    rentCold: money(["Grundmiete"]),
    operatingCosts: money(["VZ Betriebskosten kalt"]),
    heatingCosts: money(["VZ Betriebskosten warm"]),
    rentWarm: money(["Gesamtmiete"]),
    rooms: findNearLabel(main, ["Anzahl Zimmer"], parseRooms),
    area: findNearLabel(main, ["Fläche in m²"], parseArea),
    floor: findNearLabel(main, ["Etage"], parseFloor, { maxOffset: 1 }),
    buildYear: findNearLabel(main, ["Baujahr"], (text) => parseBuildYear(text), { maxOffset: 1 }),
    availableFrom: findNearLabel(main, ["Frei ab"], parseAvailableFrom, { maxOffset: 1 }),
    wbsRequired: wbsRequired(html, title),
    imageUrl: galleryImage(html),
    ...findCoordinates(html) // nur für Bezirk/Ortsteil, wenn der Anbieter keinen nennt
  });
}
