// Bewerbungen als CSV-Datei (Zweitweg; der Hauptweg ist die Excel-Datei).
// Für deutsches Excel: Semikolon als Trenner, Komma bei Zahlen, UTF-8 mit BOM (sonst kaputte Umlaute).
// Ohne DOM, damit testbar.

import { COLUMNS, applicationRows } from './applications-table.js';

const BOM = '﻿';
const SEP = ';';
const EOL = '\r\n';

const pad = (n) => String(n).padStart(2, '0');

/** 761.97 → "761,97", 2 → "2", null → "" (ohne Tausenderpunkt, damit Excel rechnen kann) */
export function csvNumber(value) {
  if (value === null || value === undefined) return '';
  return String(Math.round(value * 100) / 100).replace('.', ',');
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

function cell(value, type) {
  if (type === 'date') return value ? `${pad(value.d)}.${pad(value.m)}.${value.y}` : '';
  if (type === 'number' || type === 'euro') return csvField(csvNumber(value), { text: false });
  return csvField(value);
}

export function applicationsCsv(offers, marks) {
  const lines = [
    COLUMNS.map((c) => csvField(c.type === 'euro' ? `${c.name} (€)` : c.name)).join(SEP),
    ...applicationRows(offers, marks).map((row) => row.map((v, i) => cell(v, COLUMNS[i].type)).join(SEP)),
  ];
  return BOM + lines.join(EOL) + EOL;
}
