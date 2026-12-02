// Bewerbungen als CSV-Datei, z. B. als Nachweis für Jobcenter oder Beratungsstellen.
// Für deutsches Excel: Semikolon als Trenner, Komma bei Zahlen, UTF-8 mit BOM (sonst kaputte Umlaute).
// Ohne DOM, damit testbar.

import { formatLocation } from './format.js';

const BOM = '﻿';
const SEP = ';';
const EOL = '\r\n';

const day = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric',
});

/** ISO-Zeitpunkt → "02.12.2026" (Berliner Zeit), Kaputtes → "" */
export function csvDate(timestamp) {
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? '' : day.format(date);
}

/** 761.97 → "761,97", 2 → "2", leer → "" (ohne Tausenderpunkt, damit Excel rechnen kann) */
export function csvNumber(value) {
  if (value === null || value === undefined || value === '') return '';
  const n = Number(value);
  if (Number.isNaN(n)) return '';
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

/**
 * Ein Feld für die CSV. Text aus fremden Webseiten, der mit = + - @ beginnt, bekommt ein ' davor,
 * damit Excel ihn nicht als Formel ausführt. Anführungszeichen, Trenner und Umbrüche → in "…".
 */
export function csvField(value, { text = true } = {}) {
  let s = value === null || value === undefined ? '' : String(value);
  if (text && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

const yesNo = (value) => (value === true ? 'ja' : value === false ? 'nein' : '');

const COLUMNS = [
  ['Beworben am', (o, m) => csvDate(m.appliedAt)],
  ['Anbieter', (o) => o.provider],
  ['Straße', (o) => o.street],
  ['PLZ', (o) => o.postal_code],
  ['Bezirk/Ortsteil', (o) => formatLocation({ ...o, postal_code: null, city: null })],
  ['Zimmer', (o) => csvNumber(o.rooms), false],
  ['Fläche (m²)', (o) => csvNumber(o.area), false],
  ['Kaltmiete (€)', (o) => csvNumber(o.rent_cold), false],
  ['Warmmiete (€)', (o) => csvNumber(o.rent_warm), false],
  ['WBS nötig', (o) => yesNo(o.wbs_required)],
  ['Angebot', (o) => o.title],
  ['Link', (o) => o.url],
  ['Noch online', (o) => (o.gone ? 'nein' : 'ja')],
];

/**
 * Baut die CSV aus der Liste „Beworben“ (Feed-Daten oder gespeicherte Kopie) und den Markierungen.
 * Älteste Bewerbung zuerst, wie in einer Nachweis-Liste.
 */
export function applicationsCsv(offers, marks) {
  const rows = offers
    .map((offer) => ({ offer, mark: marks[offer.id] ?? {} }))
    .sort((a, b) => String(a.mark.appliedAt ?? '').localeCompare(String(b.mark.appliedAt ?? '')));
  const lines = [
    COLUMNS.map(([name]) => csvField(name)).join(SEP),
    ...rows.map(({ offer, mark }) => COLUMNS
      .map(([, get, text = true]) => csvField(get(offer, mark), { text }))
      .join(SEP)),
  ];
  return BOM + lines.join(EOL) + EOL;
}

/** Dateiname mit Tagesdatum: "bewerbungen-2026-12-02.csv" */
export function csvFilename(now = new Date()) {
  const [d, m, y] = csvDate(now).split('.');
  return `bewerbungen-${y}-${m}-${d}.csv`;
}
