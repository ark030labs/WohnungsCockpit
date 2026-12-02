// Die Bewerbungen als Tabelle: eine Quelle für den Excel- und den CSV-Export.
// Jede Zelle hat einen Typ, damit Excel echte Zahlen und Daten bekommt. Ohne DOM, damit testbar.

import { formatLocation, safeUrl } from './format.js';

const toNumber = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const yesNo = (value) => (value === true ? 'ja' : value === false ? 'nein' : null);

const berlinDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** ISO-Zeitpunkt → Kalendertag in Berlin als { y, m, d }, Kaputtes → null */
export function berlinDate(timestamp) {
  const date = new Date(timestamp ?? NaN);
  if (Number.isNaN(date.getTime())) return null;
  const [y, m, d] = berlinDay.format(date).split('-').map(Number);
  return { y, m, d };
}

// type: text | number | euro | date | link · width: Spaltenbreite in Zeichen (für Excel)
export const COLUMNS = [
  { name: 'Beworben am', type: 'date', width: 13, get: (o, m) => berlinDate(m.appliedAt) },
  { name: 'Anbieter', type: 'text', width: 14, get: (o) => o.provider },
  { name: 'Straße', type: 'text', width: 28, get: (o) => o.street },
  { name: 'PLZ', type: 'text', width: 7, get: (o) => o.postal_code },
  { name: 'Bezirk/Ortsteil', type: 'text', width: 26, get: (o) => formatLocation({ ...o, postal_code: null, city: null }) },
  { name: 'Zimmer', type: 'number', width: 8, get: (o) => toNumber(o.rooms) },
  { name: 'Fläche (m²)', type: 'number', width: 11, get: (o) => toNumber(o.area) },
  { name: 'Kaltmiete', type: 'euro', width: 12, get: (o) => toNumber(o.rent_cold) },
  { name: 'Warmmiete', type: 'euro', width: 12, get: (o) => toNumber(o.rent_warm) },
  { name: 'WBS nötig', type: 'text', width: 10, get: (o) => yesNo(o.wbs_required) },
  { name: 'Angebot', type: 'text', width: 40, get: (o) => o.title },
  { name: 'Link', type: 'link', width: 45, get: (o) => safeUrl(o.url) },
  { name: 'Noch online', type: 'text', width: 11, get: (o) => (o.gone ? 'nein' : 'ja') },
];

/**
 * Liste „Beworben“ (Feed-Daten oder gespeicherte Kopie) + Markierungen → Zeilen mit Rohwerten.
 * Älteste Bewerbung zuerst, wie in einer Nachweis-Liste. Leere Werte sind null.
 */
export function applicationRows(offers, marks) {
  return offers
    .map((offer) => ({ offer, mark: marks[offer.id] ?? {} }))
    .sort((a, b) => String(a.mark.appliedAt ?? '').localeCompare(String(b.mark.appliedAt ?? '')))
    .map(({ offer, mark }) => COLUMNS.map((c) => c.get(offer, mark) ?? null));
}

/** Dateiname mit Tagesdatum (Berlin): "bewerbungen-2026-12-02.xlsx" */
export function exportFilename(extension, now = new Date()) {
  const { y, m, d } = berlinDate(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `bewerbungen-${y}-${pad(m)}-${pad(d)}.${extension}`;
}
