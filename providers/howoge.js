// HOWOGE: Trefferliste per JSON-Schnittstelle, Details von der Angebotsseite (HTML).
//
// Die Liste liefert schon Adresse, Warmmiete, Fläche, Zimmer, WBS ja/nein und ein Bild.
// Die Detailseite ergänzt Kaltmiete, Etage, Baujahr und „bezugsfrei ab“.
// Beides zusammen: mergeOffers(detailOffer, listOffer) aus lib/offer.js – die Liste gewinnt,
// weil sie genauer ist (Fläche 81,34 m² statt gerundet 81,3 m² auf der Detailseite).
//
// Besonderheit: HOWOGE nennt nur „Nebenkosten“ als eine Summe (kalt + warm). Wie sich das auf
// Betriebs- und Heizkosten aufteilt, ist unbekannt → beide bleiben null, Warmmiete steht direkt da.

import { createOffer } from "../lib/offer.js";
import {
  findNearLabel, htmlToLines, normalizeWhitespace,
  parseArea, parseAvailableFrom, parseBuildYear, parseFloor, parseMoney, parseRooms
} from "../lib/parse-helpers.js";

export const PROVIDER = "HOWOGE";
export const BASE_URL = "https://www.howoge.de/";

/** Adresse der JSON-Trefferliste. Ohne Filter kommen alle aktuellen Wohnungen. */
export function searchUrl({ page = 1, limit = 100 } = {}) {
  return `${BASE_URL}?type=999&tx_howrealestate_json_list[action]=immoList`
    + `&tx_howrealestate_json_list[page]=${page}&tx_howrealestate_json_list[limit]=${limit}`;
}

/** Kennung aus dem Link: ".../detail/1770-24035-55.html" → "1770-24035-55". */
export function externalIdFromUrl(url) {
  return String(url ?? "").match(/\/detail\/([\w-]+)\.html/)?.[1] ?? null;
}

/** "Musterstraße 12, 10115 Berlin" → { street, postalCode, city } (Format der JSON-Liste). */
function splitListAddress(text) {
  const match = normalizeWhitespace(text).match(/^(.+?),\s*(\d{5})\s+(.+)$/);
  return match ? { street: match[1], postalCode: match[2], city: match[3] } : {};
}

/** Ortsteil nur übernehmen, wenn er wirklich einer ist (bei Brandenburg steht dort das Land). */
function berlinLocality(city, locality) {
  return city === "Berlin" ? normalizeWhitespace(locality) || null : null;
}

function wbsFromList(value) {
  if (value === "ja") return true;
  if (value === "nein") return false;
  return null;
}

/**
 * Liest die JSON-Trefferliste.
 * @param {string|object} json  Antwort von searchUrl() (Text oder schon geparst)
 * @returns {import("../lib/offer.js").Offer[]}
 */
export function parseSearchList(json) {
  const data = typeof json === "string" ? JSON.parse(json) : json;
  const items = Array.isArray(data?.immoobjects) ? data.immoobjects : [];
  const offers = [];
  for (const item of items) {
    if (!item?.link) continue;
    const url = new URL(item.link, BASE_URL).toString();
    const address = splitListAddress(item.title);
    offers.push(createOffer({
      provider: PROVIDER,
      externalId: externalIdFromUrl(url),
      url,
      title: item.notice,
      ...address,
      locality: berlinLocality(address.city, item.district),
      rentWarm: item.rent,
      rooms: item.rooms,
      area: item.area,
      wbsRequired: wbsFromList(item.wbs),
      imageUrl: item.image ? new URL(item.image, BASE_URL).toString() : null,
      latitude: item.lat,
      longitude: item.lng
    }));
  }
  return offers;
}

/** Adresse unter „Adresse:“ – zwei Zeilen: "Musterstraße 12," und "10115 Berlin, Ortsteil". */
function detailAddress(lines) {
  const index = lines.findIndex((line) => line === "Adresse:");
  if (index === -1) return {};
  const street = normalizeWhitespace(lines[index + 1]).replace(/,$/, "");
  const place = normalizeWhitespace(lines[index + 2]).match(/^(\d{5})\s+([^,]+?)(?:,\s*(.+))?$/);
  if (!street || !place) return {};
  return { street, postalCode: place[1], city: place[2], locality: berlinLocality(place[2], place[3]) };
}

/**
 * Liest eine Angebotsseite.
 * WBS: Steht „WBS erforderlich“ bei den Merkmalen → true. Sonst null (die Seite sagt nicht
 * ausdrücklich „ohne WBS“; das liefert die Trefferliste).
 *
 * @param {string} url
 * @param {string} html
 * @returns {import("../lib/offer.js").Offer}
 */
export function parseDetailPage(url, html) {
  const lines = htmlToLines(html);
  const addressIndex = lines.indexOf("Adresse:");
  const money = (labels) => findNearLabel(lines, labels, (text) => parseMoney(text));

  return createOffer({
    provider: PROVIDER,
    externalId: externalIdFromUrl(url),
    url,
    title: addressIndex > 0 ? lines[addressIndex - 1] : null,
    ...detailAddress(lines),
    rentCold: money(["Kaltmiete"]),
    rentWarm: money(["Warmmiete"]),
    area: findNearLabel(lines, ["Fläche"], parseArea),
    rooms: findNearLabel(lines, ["Zimmer"], parseRooms),
    floor: findNearLabel(lines, ["Etage"], parseFloor),
    buildYear: findNearLabel(lines, ["Baujahr"], (text) => parseBuildYear(text)),
    availableFrom: findNearLabel(lines, ["Bezugsfrei ab"], parseAvailableFrom),
    wbsRequired: lines.includes("WBS erforderlich") ? true : null
  });
}
