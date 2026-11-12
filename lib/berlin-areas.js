// Bezirk und Ortsteil eines Berliner Angebots bestimmen.
//
// Regeln (wie beim Angebotsformat: lieber null als geraten):
// - Was der Anbieter selbst nennt, gilt. Bekannte Namen werden nur auf die amtliche Schreibweise
//   gebracht („Prenzlauer berg“ → „Prenzlauer Berg“).
// - Fehlt der Bezirk, kommt er aus dem Ortsteil (jeder Ortsteil gehört zu genau einem Bezirk).
// - Sonst aus der Postleitzahl, aber nur, wenn sie eindeutig ist: Ortsteil nur bei PLZ mit genau
//   einem Ortsteil, Bezirk nur, wenn alle Ortsteile der PLZ im selben Bezirk liegen.
// - Außerhalb Berlins wird nichts nachgeschlagen.
//
// Für Grenz-PLZ liefert `areasForPostalCode` alle möglichen Ortsteile/Bezirke – damit kann der
// Filter später „liegt vielleicht in deinem Wunsch-Ortsteil“ anzeigen.

import { DISTRICT_LOCALITIES, POSTAL_CODE_LOCALITIES } from "./berlin-areas-data.js";

export { DISTRICT_LOCALITIES, POSTAL_CODE_LOCALITIES };

/** Vergleichsschlüssel: Groß-/Kleinschreibung, Umlaut-Umschreibung und Bindestriche egal. */
function nameKey(name) {
  return String(name ?? "")
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z]/g, "");
}

const LOCALITY_DISTRICT = new Map();
const LOCALITY_BY_KEY = new Map();
const DISTRICT_BY_KEY = new Map();
for (const [district, localities] of Object.entries(DISTRICT_LOCALITIES)) {
  DISTRICT_BY_KEY.set(nameKey(district), district);
  for (const locality of localities) {
    LOCALITY_DISTRICT.set(locality, district);
    LOCALITY_BY_KEY.set(nameKey(locality), locality);
  }
}

/** Amtlicher Ortsteilname oder null, wenn unbekannt. */
export function officialLocality(name) {
  return LOCALITY_BY_KEY.get(nameKey(name)) ?? null;
}

/** Amtlicher Bezirksname oder null, wenn unbekannt. */
export function officialDistrict(name) {
  return DISTRICT_BY_KEY.get(nameKey(name)) ?? null;
}

/** Bezirk eines Ortsteils oder null. */
export function districtOfLocality(name) {
  const locality = officialLocality(name);
  return locality ? LOCALITY_DISTRICT.get(locality) : null;
}

/**
 * Alle Ortsteile und Bezirke, die zu einer Berliner PLZ gehören können.
 * Unbekannte PLZ → beide Listen leer.
 *
 * @param {string|null} postalCode
 * @returns {{ districts: string[], localities: string[] }}
 */
export function areasForPostalCode(postalCode) {
  const localities = [...(POSTAL_CODE_LOCALITIES[String(postalCode ?? "").trim()] ?? [])];
  const districts = [...new Set(localities.map((locality) => LOCALITY_DISTRICT.get(locality)))];
  return { districts, localities };
}

function isBerlin(city) {
  return city === null || city === undefined || city === "" || nameKey(city) === "berlin";
}

/**
 * Ergänzt Bezirk und Ortsteil nach den Regeln oben.
 *
 * @param {{ postalCode?: string|null, city?: string|null, district?: string|null, locality?: string|null }} place
 * @returns {{ district: string|null, locality: string|null }}
 */
export function resolveArea({ postalCode = null, city = null, district = null, locality = null }) {
  if (!isBerlin(city)) return { district: district || null, locality: locality || null };

  let resolvedLocality = locality ? officialLocality(locality) ?? locality : null;
  let resolvedDistrict = district ? officialDistrict(district) ?? district : null;

  const fromPostalCode = areasForPostalCode(postalCode);
  if (!resolvedLocality && fromPostalCode.localities.length === 1) {
    resolvedLocality = fromPostalCode.localities[0];
  }
  if (!resolvedDistrict && resolvedLocality) {
    resolvedDistrict = districtOfLocality(resolvedLocality);
  }
  if (!resolvedDistrict && fromPostalCode.districts.length === 1) {
    resolvedDistrict = fromPostalCode.districts[0];
  }
  return { district: resolvedDistrict, locality: resolvedLocality };
}
