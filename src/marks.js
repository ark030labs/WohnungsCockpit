// Merken, Aussortieren, Bewerbungen – bleibt nur im Browser (localStorage), nie auf dem Server.
//
// Jede markierte Wohnung bekommt eine Kopie ihrer Eckdaten. So bleiben Gemerktes und
// Bewerbungen sichtbar, auch wenn der Anbieter die Wohnung längst offline genommen hat.
// Die Kennung (`anbieter:nummer`) ist dauerhaft gleich.

import { t } from './i18n.js';

const KEY = 'wohnungscockpit.marks.v1';

export const BUCKETS = ['new', 'saved', 'dismissed', 'applied'];
/** Name eines Bereichs in der gewählten Sprache. */
export const bucketLabel = (bucket) => t(`bucket.${bucket}`);
const MARK_STATES = ['saved', 'dismissed', 'applied'];

// Diese Felder reichen, um eine Karte auch ohne Feed zu zeigen.
const SNAPSHOT_FIELDS = [
  'id', 'provider', 'url', 'title', 'street', 'postal_code', 'city', 'district', 'locality',
  'rent_cold', 'rent_warm', 'rooms', 'area', 'floor', 'build_year', 'wbs_required',
  'available_from', 'image_url', 'first_seen_at',
];

function snapshot(offer) {
  return Object.fromEntries(SNAPSHOT_FIELDS.filter((f) => offer[f] !== undefined).map((f) => [f, offer[f]]));
}

export function emptyMarks() {
  return {};
}

/** Liest die Markierungen; Kaputtes wird übersprungen. */
export function loadMarks(storage = globalThis.localStorage) {
  const marks = emptyMarks();
  try {
    const saved = JSON.parse(storage.getItem(KEY) || 'null');
    for (const [id, m] of Object.entries(saved ?? {})) {
      if (m && MARK_STATES.includes(m.state) && m.offer && typeof m.offer === 'object') marks[id] = m;
    }
  } catch {
    // ohne Speicher oder mit kaputtem Eintrag: leer anfangen
  }
  return marks;
}

export function saveMarks(marks, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(marks));
    return true;
  } catch {
    return false; // Ohne Speicher gilt es nur bis zum Neuladen.
  }
}

/** In welchem Bereich liegt die Wohnung? */
export function bucketOf(marks, id) {
  return marks[id]?.state ?? 'new';
}

/**
 * Verschiebt eine Wohnung in einen Bereich. 'new' entfernt die Markierung.
 * Gibt die vorherige Markierung zurück (für „Rückgängig“).
 */
export function setBucket(marks, offer, bucket, now = new Date()) {
  const previous = marks[offer.id] ?? null;
  if (bucket === 'new') {
    delete marks[offer.id];
    return previous;
  }
  if (!MARK_STATES.includes(bucket)) throw new Error(`Unbekannter Bereich: ${bucket}`);
  const at = now.toISOString();
  marks[offer.id] = {
    state: bucket,
    at,
    // Das Bewerbungsdatum bleibt, auch wenn man später hin- und herschiebt.
    appliedAt: bucket === 'applied' ? previous?.appliedAt ?? at : previous?.appliedAt,
    offer: snapshot(offer),
  };
  if (marks[offer.id].appliedAt === undefined) delete marks[offer.id].appliedAt;
  return previous;
}

/** Setzt eine frühere Markierung wieder ein (Rückgängig). */
export function restoreMark(marks, id, previous) {
  if (previous) marks[id] = previous;
  else delete marks[id];
}

/**
 * Teilt die Wohnungen auf die vier Bereiche auf.
 * Aktuelle Angebote kommen aus dem Feed (neueste Daten), offline genommene aus der Kopie
 * und tragen dann `gone: true`. Gemerkt/Aussortiert/Bewerbungen: zuletzt Markiertes zuerst.
 * → { new: [offer], saved: [offer], dismissed: [offer], applied: [offer] }
 */
export function splitOffers(offers, marks) {
  const current = new Map(offers.map((o) => [o.id, o]));
  const result = { new: offers.filter((o) => !marks[o.id]), saved: [], dismissed: [], applied: [] };
  const entries = Object.entries(marks).sort(([, a], [, b]) => (b.at > a.at ? 1 : b.at < a.at ? -1 : 0));
  for (const [id, mark] of entries) {
    const live = current.get(id);
    result[mark.state].push(live ?? { ...mark.offer, id, gone: true });
  }
  return result;
}

/**
 * Räumt auf: Aussortierte Wohnungen, die nicht mehr im Feed sind, kommen nicht wieder
 * und werden vergessen. Gemerktes und Bewerbungen bleiben immer.
 * Nur nach erfolgreichem Laden des Feeds aufrufen. Gibt die Zahl entfernter Einträge zurück.
 */
export function pruneDismissed(marks, offers) {
  const current = new Set(offers.map((o) => o.id));
  let removed = 0;
  for (const [id, mark] of Object.entries(marks)) {
    if (mark.state === 'dismissed' && !current.has(id)) {
      delete marks[id];
      removed += 1;
    }
  }
  return removed;
}
