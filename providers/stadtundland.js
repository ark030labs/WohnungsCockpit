// STADT UND LAND: Trefferliste per JSON-Schnittstelle, Details als JSON in der Angebotsseite.
//
// Liste und Angebotsseite enthalten denselben Datensatz („immoItem“), die Seite nur vollständiger
// (zusätzlich Etage, Baujahr, „frei ab“, WBS). Darum liest offerFromItem() beide.
// Die Angebotsseite ist eine Next.js-Seite: Die Daten stehen in `self.__next_f.push([1,"…"])`.
//
// Die Liste enthält auch Stellplätze/Garagen (immoType "parken") – die werden übersprungen.
// "precinct" ist ein Quartiersname („Niederschöneweide 2“), kein Ortsteil → nicht übernommen.

import { createOffer } from "../lib/offer.js";
import { normalizeWhitespace, parseAvailableFrom, parseGermanNumber } from "../lib/parse-helpers.js";

export const PROVIDER = "STADT UND LAND";
export const BASE_URL = "https://stadtundland.de/";
const API_URL = "https://d2396ha8oiavw0.cloudfront.net/sul-main/immoSearch";
const IMAGE_BASE_URL = "https://d2396ha8oiavw0.cloudfront.net/";

/**
 * Adresse der JSON-Trefferliste. Ohne Filter kommen alle aktuellen Objekte (Wohnungen + Stellplätze).
 * `count` in der Antwort ist die Gesamtzahl; ist sie größer als `limit`, weiter mit `offset`.
 */
export function searchUrl({ limit = 500, offset = 0 } = {}) {
  return `${API_URL}?limit=${limit}${offset ? `&offset=${offset}` : ""}`;
}

/** Link zur Angebotsseite: "1001/5156/00090" → ".../wohnungssuche/1001%2F5156%2F00090". */
export function detailUrl(immoNumber) {
  return new URL(`/wohnungssuche/${encodeURIComponent(immoNumber)}`, BASE_URL).toString();
}

/** Zahlen kommen als Text in gemischter Schreibweise: "1.216,66", "171", "72.68". */
function number(value) {
  return value === null || value === undefined || value === "" ? null : parseGermanNumber(value);
}

function integer(value) {
  return /^-?\d{1,2}$/.test(String(value ?? "").trim()) ? Number.parseInt(value, 10) : null;
}

/**
 * Macht aus einem Datensatz (Liste oder Angebotsseite) ein Angebot. Keine Wohnung → null.
 * @param {object} item
 * @returns {import("../lib/offer.js").Offer | null}
 */
export function offerFromItem(item) {
  const details = item?.details ?? {};
  if (details.immoType !== "wohnung" || !details.immoNumber) return null;
  const address = item.address ?? {};
  const costs = item.costs ?? {};
  const image = item.image ?? item.images?.coverImage;

  return createOffer({
    provider: PROVIDER,
    externalId: details.immoNumber,
    url: detailUrl(details.immoNumber),
    title: item.headline,
    street: normalizeWhitespace([address.street, address.house_number].filter(Boolean).join(" ")),
    postalCode: address.postal_code,
    city: address.city,
    rentCold: number(costs.coldRent),
    operatingCosts: number(costs.additionalCosts),
    heatingCosts: number(costs.heatingCosts),
    rentWarm: number(costs.warmRent),
    rooms: number(details.rooms),
    area: number(details.livingSpace),
    floor: integer(details.floor),
    buildYear: /^\d{4}$/.test(String(details.yearBuild ?? "")) ? Number(details.yearBuild) : null,
    wbsRequired: typeof details.wbs === "boolean" ? details.wbs : null,
    availableFrom: parseAvailableFrom(details.availableFrom), // "00.00.0000" = keine Angabe → null
    imageUrl: image?.filename ? new URL(image.filename, IMAGE_BASE_URL).toString() : null
  });
}

/**
 * Liest die JSON-Trefferliste (nur Wohnungen).
 * @param {string|object} json  Antwort von searchUrl() (Text oder schon geparst)
 * @returns {import("../lib/offer.js").Offer[]}
 */
export function parseSearchList(json) {
  const data = typeof json === "string" ? JSON.parse(json) : json;
  const items = Array.isArray(data?.data) ? data.data : [];
  return items.map(offerFromItem).filter(Boolean);
}

/** Setzt die Next.js-Datenstücke der Seite wieder zu einem Text zusammen. */
function nextFlightText(html) {
  const parts = [];
  for (const match of String(html ?? "").matchAll(/self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g)) {
    try {
      parts.push(JSON.parse(`"${match[1]}"`));
    } catch {
      // Ein unlesbares Stück überspringen; fehlt dadurch der Datensatz, liefert die Seite null.
    }
  }
  return parts.join("");
}

/** Schneidet das JSON-Objekt hinter `"key":` heraus (Klammern zählen, Texte beachten). */
function jsonObjectAfterKey(text, key) {
  const keyIndex = text.indexOf(`"${key}":`);
  const start = keyIndex === -1 ? -1 : text.indexOf("{", keyIndex);
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === "{") {
      depth += 1;
    } else if (char === "}" && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Liest eine Angebotsseite. Ohne erkennbaren Datensatz (Seite umgebaut, Angebot weg) → null.
 * `url` wird nicht gebraucht (steckt im Datensatz), steht aber da wie bei den anderen Anbietern.
 * @param {string} url
 * @param {string} html
 * @returns {import("../lib/offer.js").Offer | null}
 */
export function parseDetailPage(url, html) {
  const item = jsonObjectAfterKey(nextFlightText(html), "immoItem");
  return item ? offerFromItem(item) : null;
}
