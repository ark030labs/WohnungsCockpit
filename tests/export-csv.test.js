import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applicationsCsv, csvField, csvNumber } from '../src/export-csv.js';
import { berlinDate, exportFilename } from '../src/applications-table.js';

const lines = (csv) => csv.replace(/^﻿/, '').split('\r\n').filter(Boolean);

test('Tag in Berliner Zeit', () => {
  assert.deepEqual(berlinDate('2026-12-02T10:00:00Z'), { y: 2026, m: 12, d: 2 });
  // 23:30 UTC ist in Berlin schon der nächste Tag
  assert.deepEqual(berlinDate('2026-12-01T23:30:00Z'), { y: 2026, m: 12, d: 2 });
  assert.equal(berlinDate('kaputt'), null);
  assert.equal(berlinDate(undefined), null);
});

test('Zahlen mit Komma, ohne Tausenderpunkt', () => {
  assert.equal(csvNumber(761.97), '761,97');
  assert.equal(csvNumber(1234.5), '1234,5');
  assert.equal(csvNumber(2), '2');
  assert.equal(csvNumber(null), '');
});

test('Felder: Semikolon und Anführungszeichen werden eingeschlossen, Formeln entschärft', () => {
  assert.equal(csvField('Mitte; Berlin'), '"Mitte; Berlin"');
  assert.equal(csvField('Das "Juwel"'), '"Das ""Juwel"""');
  assert.equal(csvField('Zeile\nzwei'), '"Zeile\nzwei"');
  assert.equal(csvField('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvField('-1'), "'-1");
  assert.equal(csvField('-1', { text: false }), '-1');
  assert.equal(csvField(null), '');
});

test('CSV: BOM, Kopfzeile, älteste Bewerbung zuerst, offline markiert', () => {
  const offers = [
    {
      id: 'degewo:2', provider: 'degewo', street: 'Musterstr. 1', postal_code: '10115',
      district: 'Mitte', locality: 'Gesundbrunnen', rooms: 2, area: 51.7, rent_cold: 500, rent_warm: 761.97,
      wbs_required: true, title: 'Schöne 2-Zimmer; mit Balkon', url: 'https://example.org/2',
    },
    { id: 'howoge:1', provider: 'HOWOGE', district: 'Lichtenberg', rent_warm: 900, url: 'https://example.org/1', gone: true },
  ];
  const marks = {
    'degewo:2': { state: 'applied', appliedAt: '2026-12-02T09:00:00Z' },
    'howoge:1': { state: 'applied', appliedAt: '2026-11-20T09:00:00Z' },
  };
  const csv = applicationsCsv(offers, marks);
  assert.ok(csv.startsWith('﻿'));
  const [head, first, second] = lines(csv);
  assert.equal(head, 'Beworben am;Anbieter;Straße;PLZ;Bezirk/Ortsteil;Zimmer;Fläche (m²);Kaltmiete (€);Warmmiete (€);WBS nötig;Angebot;Link;Noch online');
  assert.equal(first, '20.11.2026;HOWOGE;;;Lichtenberg;;;;900;;;https://example.org/1;nein');
  assert.equal(second, '02.12.2026;degewo;Musterstr. 1;10115;Gesundbrunnen, Mitte;2;51,7;500;761,97;ja;"Schöne 2-Zimmer; mit Balkon";https://example.org/2;ja');
});

test('CSV ohne Bewerbungen hat nur die Kopfzeile', () => {
  assert.equal(lines(applicationsCsv([], {})).length, 1);
});

test('Dateiname mit Tagesdatum', () => {
  assert.equal(exportFilename('csv', new Date('2026-12-02T12:00:00Z')), 'bewerbungen-2026-12-02.csv');
  assert.equal(exportFilename('xlsx', new Date('2026-12-01T23:30:00Z')), 'bewerbungen-2026-12-02.xlsx');
});
