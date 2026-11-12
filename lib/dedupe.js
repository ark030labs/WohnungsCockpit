// Doppelte Angebote erkennen.
//
// 1. Gleiche Kennung (`id` = Anbieter + Kennung beim Anbieter): sicher dasselbe Angebot, z. B. wenn
//    sich die Trefferliste beim Blättern verschiebt und eine Wohnung auf zwei Seiten auftaucht.
//    → zu einem Angebot zusammengeführt.
// 2. Verschiedene Kennung, aber gleiche Adresse, Fläche, Zimmer, Etage und Warmmiete: vermutlich
//    dieselbe Wohnung doppelt eingestellt – kann aber auch eine baugleiche Nachbarwohnung sein.
//    → nur gemeldet, nichts gelöscht (lieber ein Angebot zu viel als eines verschluckt).
//
// Die alte App verglich nur Links; die Kennung ist strenger, weil sie Such-Parameter im Link
// ignoriert.

import { mergeOffers } from "./offer.js";

function streetKey(street) {
  return String(street ?? "")
    .toLowerCase()
    .replace(/str(?:a(?:ss|ß)e|\.)/g, "str")
    .replace(/[^a-z0-9äöüß]/g, "");
}

/** Merkmale, die eine Wohnung praktisch eindeutig beschreiben – oder null, wenn welche fehlen. */
function fingerprint(offer) {
  const parts = [streetKey(offer.street), offer.postalCode, offer.area, offer.rooms, offer.rentWarm];
  if (parts.some((part) => part === null || part === "")) return null;
  return [...parts, offer.floor ?? "?"].join("|");
}

/**
 * @param {import("./offer.js").Offer[]} offers
 * @returns {{ offers: import("./offer.js").Offer[], merged: number, possibleDuplicates: string[][] }}
 *   `merged`: wie viele Einträge mit gleicher Kennung zusammengeführt wurden;
 *   `possibleDuplicates`: Gruppen von Kennungen, die vermutlich dieselbe Wohnung sind.
 */
export function dedupeOffers(offers) {
  const byId = new Map();
  let merged = 0;
  for (const offer of offers) {
    const existing = byId.get(offer.id);
    if (existing) {
      byId.set(offer.id, mergeOffers(existing, offer));
      merged += 1;
    } else {
      byId.set(offer.id, offer);
    }
  }

  const byFingerprint = new Map();
  for (const offer of byId.values()) {
    const key = fingerprint(offer);
    if (!key) continue;
    if (!byFingerprint.has(key)) byFingerprint.set(key, []);
    byFingerprint.get(key).push(offer.id);
  }
  const possibleDuplicates = [...byFingerprint.values()].filter((ids) => ids.length > 1);

  return { offers: [...byId.values()], merged, possibleDuplicates };
}
