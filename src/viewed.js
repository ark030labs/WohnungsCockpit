// „Angeschaut“: Wann wurde der Link zum Anbieter zuletzt geöffnet? Bleibt nur im Browser.
//
// Zusätzlich merkt sich die App die zuletzt geöffnete Wohnung als „offene Nachfrage“.
// Kommt man zur App zurück, fragt die Karte: „Hast du dich beworben?“ Die Nachfrage
// liegt im Speicher, weil Handys die Seite im Hintergrund oft verwerfen und neu laden.

import { formatDate } from './format.js';
import { locale, t } from './i18n.js';

const KEY = 'wohnungscockpit.viewed.v1';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
// Nach so langer Zeit wird nicht mehr nachgefragt.
export const ASK_FOR_MS = 24 * HOUR;

export function emptyViewed() {
  return { at: {}, ask: null };
}

/** Liest die Zeitpunkte und die offene Nachfrage; Kaputtes wird übersprungen. */
export function loadViewed(storage = globalThis.localStorage) {
  const viewed = emptyViewed();
  try {
    const saved = JSON.parse(storage.getItem(KEY) || 'null');
    for (const [id, at] of Object.entries(saved?.at ?? {})) {
      if (typeof at === 'string' && !Number.isNaN(Date.parse(at))) viewed.at[id] = at;
    }
    const ask = saved?.ask;
    if (ask && typeof ask.id === 'string' && viewed.at[ask.id] === ask.at) viewed.ask = { id: ask.id, at: ask.at };
  } catch {
    // ohne Speicher oder mit kaputtem Eintrag: leer anfangen
  }
  return viewed;
}

export function saveViewed(viewed, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(viewed));
    return true;
  } catch {
    return false;
  }
}

/** Link wurde geöffnet: Zeitpunkt speichern und Nachfrage für diese Wohnung vormerken. */
export function markViewed(viewed, id, now = new Date()) {
  const at = now.toISOString();
  viewed.at[id] = at;
  viewed.ask = { id, at };
}

/** Nachfrage erledigt („Beworben“ oder „Noch nicht“). Der Zeitpunkt bleibt. */
export function clearAsk(viewed, id) {
  if (viewed.ask?.id === id) viewed.ask = null;
}

/**
 * Für welche Wohnung soll gerade nachgefragt werden? Nur solange sie nicht schon als
 * Bewerbung eingetragen ist und der Klick nicht zu lange her ist. Sonst null.
 */
export function pendingAsk(viewed, bucketOf, now = new Date()) {
  const ask = viewed.ask;
  if (!ask) return null;
  const age = now - new Date(ask.at);
  if (!(age >= 0 && age < ASK_FOR_MS)) return null;
  if (bucketOf(ask.id) === 'applied') return null;
  return ask.id;
}

/** Vergisst Zeitpunkte von Wohnungen, die weder im Feed noch markiert sind. Gibt die Zahl zurück. */
export function pruneViewed(viewed, offers, marks) {
  const keep = new Set(offers.map((o) => o.id));
  let removed = 0;
  for (const id of Object.keys(viewed.at)) {
    if (!keep.has(id) && !marks[id]) {
      delete viewed.at[id];
      removed += 1;
    }
  }
  if (viewed.ask && !viewed.at[viewed.ask.id]) viewed.ask = null;
  return removed;
}

/**
 * „angeschaut gerade eben“, „angeschaut vor 12 Min.“, „angeschaut heute, 14:03“,
 * „angeschaut gestern, 09:15“, „angeschaut am 28.11.“ (anderes Jahr: „am 28.11.2025“)
 */
export function formatViewed(timestamp, now = new Date()) {
  const seen = new Date(timestamp);
  const diff = now - seen;
  if (!Number.isFinite(diff)) return null;
  if (diff < MINUTE) return t('viewed.now');
  if (diff < HOUR) return t('viewed.minutes', { n: Math.floor(diff / MINUTE) });
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(seen)) / (24 * HOUR));
  const time = seen.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  if (days <= 0) return t('viewed.today', { time });
  if (days === 1) return t('viewed.yesterday', { time });
  const sameYear = seen.getFullYear() === now.getFullYear();
  // Deutsch kurz wie gewohnt („am 28.11.“), andere Sprachen im eigenen Datumsformat.
  const date = locale().startsWith('de')
    ? `${seen.getDate()}.${seen.getMonth() + 1}.${sameYear ? '' : seen.getFullYear()}`
    : formatDate(seen, { year: !sameYear });
  return t('viewed.date', { date });
}
