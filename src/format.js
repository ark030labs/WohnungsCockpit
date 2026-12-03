// Reine Anzeige-Hilfen: Zahlen, Daten und Texte für die Karten. Ohne DOM, damit testbar.
// Texte und Zahlenformat kommen aus der gewählten Sprache (i18n.js), Standard Deutsch.
import { formatNumber, locale, t } from './i18n.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const toNumber = (value) => (value === null || value === undefined || value === '' ? null : Number(value));

/** 761.97 → "761,97 €", 850 → "850 €", null → null */
export function formatEuro(value) {
  const n = toNumber(value);
  if (n === null || Number.isNaN(n)) return null;
  const digits = Number.isInteger(n) ? 0 : 2;
  return `${n.toLocaleString(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits })} €`;
}

/** 2 → "2 Zimmer", 1 → "1 Zimmer", 2.5 → "2,5 Zimmer" */
export function formatRooms(value) {
  const n = toNumber(value);
  if (n === null) return null;
  return t('fmt.rooms', { n });
}

/** 51.7 → "51,7 m²" */
export function formatArea(value) {
  const n = toNumber(value);
  if (n === null) return null;
  return `${formatNumber(n, 1)} m²`;
}

/** 0 → "Erdgeschoss", -1 → "Untergeschoss", 3 → "3. Etage" */
export function formatFloor(value) {
  const n = toNumber(value);
  if (n === null) return null;
  if (n === 0) return t('fmt.groundFloor');
  if (n < 0) return t('fmt.basement');
  return t('fmt.floor', { n });
}

/** "sofort" oder Datum in der Vergangenheit → "sofort frei"; "2027-02-01" → "frei ab 01.02.2027" */
export function formatAvailableFrom(value, now = new Date()) {
  if (!value) return null;
  if (value === 'sofort') return t('fmt.availableNow');
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  if (date <= now) return t('fmt.availableNow');
  return t('fmt.availableFrom', { date: formatDate(date) });
}

/** Kalendertag in der Sprache: 01.02.2027 (de), 01/02/2027 (en, fr) … */
export function formatDate(date, { year = true } = {}) {
  const options = { day: '2-digit', month: '2-digit' };
  if (year) options.year = 'numeric';
  return date.toLocaleDateString(locale(), options);
}

/** Ortsteil und Bezirk, ohne Doppelung; sonst PLZ + Ort. */
export function formatLocation(offer) {
  const { locality, district, postal_code: postalCode, city } = offer;
  if (locality && district && locality !== district) return `${locality}, ${district}`;
  if (district || locality) return district || locality;
  return [postalCode, city].filter(Boolean).join(' ') || null;
}

/** Wie lange ist etwas her? → "gerade eben", "vor 3 Min.", "vor 2 Std.", "vor 3 Tagen" */
export function formatAgo(timestamp, now = new Date()) {
  const diff = now - new Date(timestamp);
  if (!Number.isFinite(diff)) return null;
  if (diff < MINUTE) return t('ago.now');
  if (diff < HOUR) return t('ago.minutes', { n: Math.floor(diff / MINUTE) });
  if (diff < DAY) return t('ago.hours', { n: Math.floor(diff / HOUR) });
  return t('ago.days', { n: Math.floor(diff / DAY) });
}

/** Seit wann online? Nach Kalendertagen: "seit heute online", "seit gestern online", "seit 4 Tagen online" */
export function formatOnlineSince(timestamp, now = new Date()) {
  const seen = new Date(timestamp);
  if (Number.isNaN(seen.getTime())) return null;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(seen)) / DAY);
  if (days <= 0) return t('online.today');
  if (days === 1) return t('online.yesterday');
  return t('online.days', { n: days });
}

/** Wurde die Warmmiete gesenkt oder erhöht? Vergleicht ersten und letzten Eintrag der Historie. */
export function rentChange(offer) {
  const history = Array.isArray(offer.price_history) ? offer.price_history : [];
  const first = history.find((h) => h.rentWarm != null);
  const current = toNumber(offer.rent_warm);
  if (!first || current === null) return null;
  const before = Number(first.rentWarm);
  if (before === current) return null;
  return { before, now: current, direction: current < before ? 'down' : 'up' };
}

/** Nur echte Web-Adressen durchlassen (keine javascript:- oder data:-Links aus fremden Daten). */
export function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Sortierungen für die Liste. Unbekannte Werte immer ans Ende. */
export function sortOffers(offers, mode) {
  const byNumber = (key, dir) => (a, b) => {
    const x = toNumber(a[key]);
    const y = toNumber(b[key]);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return dir * (x - y);
  };
  const list = [...offers];
  if (mode === 'cheapest') return list.sort(byNumber('rent_warm', 1));
  if (mode === 'largest') return list.sort(byNumber('area', -1));
  return list.sort((a, b) => new Date(b.first_seen_at) - new Date(a.first_seen_at));
}
