// Einheitliches Angebotsformat für alle Anbieter.
//
// Jeder Parser liefert seine Rohwerte an createOffer(). Heraus kommt immer ein Objekt mit genau
// denselben Feldern. Regel: Unbekannt ist null – nie 0, nie leerer Text, nie geraten.
// So kann die Bewertung später „unklar, prüfen“ anzeigen statt still falsch zu filtern.
//
// Läuft in Node, im Browser und in Supabase (Deno): keine Node-spezifischen Importe.

import { resolveArea } from "./berlin-areas.js";
import { localityAt } from "./berlin-geo.js";

/**
 * @typedef {Object} Offer
 * @property {string}  id               `${provider}:${externalId}`, eindeutig über alle Anbieter
 * @property {string}  provider         z. B. "degewo"
 * @property {string}  externalId       Kennung beim Anbieter (sonst die URL)
 * @property {string}  url              Link zum Angebot beim Anbieter
 * @property {string|null} title
 * @property {string|null} street       Straße mit Hausnummer, z. B. "Musterstraße 12a"
 * @property {string|null} postalCode   fünfstellig, z. B. "10115"
 * @property {string|null} city         meist "Berlin"
 * @property {string|null} district     Bezirk, z. B. "Mitte" (vom Anbieter, sonst aus Ortsteil, Lage bzw. PLZ)
 * @property {string|null} locality     Ortsteil, z. B. "Wedding" (vom Anbieter, sonst aus Lage bzw. eindeutiger PLZ)
 * @property {number|null} rentCold     Nettokaltmiete in Euro
 * @property {number|null} operatingCosts  kalte Betriebskosten in Euro
 * @property {number|null} heatingCosts    Heizkosten / warme Betriebskosten in Euro
 * @property {number|null} rentWarm     Gesamt-/Warmmiete in Euro
 * @property {number|null} rooms        z. B. 2 oder 2.5
 * @property {number|null} area         Wohnfläche in m²
 * @property {number|null} floor        Etage: 0 = Erdgeschoss, -1 = Keller/Souterrain
 * @property {number|null} buildYear
 * @property {boolean|null} wbsRequired true = WBS nötig, false = ausdrücklich ohne WBS
 * @property {string|null} availableFrom "YYYY-MM-DD", "sofort" oder null
 * @property {string|null} imageUrl
 */

export const OFFER_FIELDS = Object.freeze([
  "id", "provider", "externalId", "url", "title",
  "street", "postalCode", "city", "district", "locality",
  "rentCold", "operatingCosts", "heatingCosts", "rentWarm",
  "rooms", "area", "floor", "buildYear", "wbsRequired", "availableFrom", "imageUrl"
]);

const NUMBER_RANGES = {
  rentCold: [1, 10000],
  operatingCosts: [0, 2000],
  heatingCosts: [0, 2000],
  rentWarm: [1, 10000],
  rooms: [0.5, 15],
  area: [5, 500],
  floor: [-2, 60],
  buildYear: [1700, 2100]
};

function cleanText(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).replace(/\s+/g, " ").trim();
  return text || null;
}

function cleanNumber(value, [min, max]) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value >= min && value <= max ? value : null;
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Baut aus den Rohwerten eines Parsers ein vollständiges Angebot.
 * Unplausible Zahlen (z. B. 0 Zimmer, 50.000 € Miete) werden zu null.
 * Fehlt die Warmmiete, wird sie aus Kaltmiete + Betriebskosten + Heizkosten berechnet,
 * aber nur wenn alle drei bekannt sind.
 *
 * @param {Partial<Offer>} raw
 * @returns {Offer}
 */
export function createOffer(raw) {
  const provider = cleanText(raw.provider);
  const url = cleanText(raw.url);
  if (!provider) throw new Error("createOffer: provider fehlt");
  if (!url) throw new Error("createOffer: url fehlt");
  const externalId = cleanText(raw.externalId) || url;

  const offer = {
    id: `${provider}:${externalId}`,
    provider,
    externalId,
    url,
    title: cleanText(raw.title),
    street: cleanText(raw.street),
    postalCode: /^\d{5}$/.test(String(raw.postalCode ?? "").trim()) ? String(raw.postalCode).trim() : null,
    city: cleanText(raw.city),
    district: cleanText(raw.district),
    locality: cleanText(raw.locality),
    rentCold: null,
    operatingCosts: null,
    heatingCosts: null,
    rentWarm: null,
    rooms: null,
    area: null,
    floor: null,
    buildYear: null,
    wbsRequired: typeof raw.wbsRequired === "boolean" ? raw.wbsRequired : null,
    availableFrom: cleanAvailableFrom(raw.availableFrom),
    imageUrl: cleanText(raw.imageUrl)
  };

  // latitude/longitude und areaHints sind nur Hilfswerte für Bezirk/Ortsteil, sie werden nicht gespeichert.
  Object.assign(offer, resolveArea({
    ...offer,
    pointLocality: localityAt(raw.latitude, raw.longitude),
    hints: Array.isArray(raw.areaHints) ? raw.areaHints : []
  }));

  for (const [field, range] of Object.entries(NUMBER_RANGES)) {
    offer[field] = cleanNumber(raw[field], range);
  }
  for (const field of ["rentCold", "operatingCosts", "heatingCosts", "rentWarm"]) {
    if (offer[field] !== null) offer[field] = roundMoney(offer[field]);
  }
  if (offer.floor !== null && !Number.isInteger(offer.floor)) offer.floor = null;
  if (offer.buildYear !== null && !Number.isInteger(offer.buildYear)) offer.buildYear = null;

  if (offer.rentWarm === null
    && offer.rentCold !== null && offer.operatingCosts !== null && offer.heatingCosts !== null) {
    offer.rentWarm = roundMoney(offer.rentCold + offer.operatingCosts + offer.heatingCosts);
  }

  return offer;
}

/**
 * Führt zwei Stände desselben Angebots zusammen, z. B. Eintrag aus der Trefferliste + Detailseite.
 * Werte aus `extra` gewinnen, aber nur wenn sie bekannt sind (nicht null) – eine Lücke auf der
 * Detailseite löscht also keinen Wert aus der Liste.
 *
 * @param {Offer} base
 * @param {Offer} extra
 * @returns {Offer}
 */
export function mergeOffers(base, extra) {
  if (base.id !== extra.id) throw new Error(`mergeOffers: verschiedene Angebote (${base.id} / ${extra.id})`);
  const merged = { ...base };
  for (const [field, value] of Object.entries(extra)) {
    if (value !== null) merged[field] = value;
  }
  return createOffer(merged);
}

function cleanAvailableFrom(value) {
  if (value === "sofort") return "sofort";
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}
