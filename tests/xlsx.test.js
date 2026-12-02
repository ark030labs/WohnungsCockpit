import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildXlsx, columnLetter, crc32, excelSerial, xmlText, zip } from '../src/xlsx.js';
import { applicationsXlsx } from '../src/export-xlsx.js';
import { berlinDate, exportFilename } from '../src/applications-table.js';

// Liest ein ungepacktes ZIP (wie es zip() schreibt) zurück: { name: text }
function unzip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = {};
  let p = 0;
  while (view.getUint32(p, true) === 0x04034b50) {
    const crc = view.getUint32(p + 14, true);
    const size = view.getUint32(p + 18, true);
    const nameLength = view.getUint16(p + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 30, p + 30 + nameLength));
    const data = bytes.subarray(p + 30 + nameLength, p + 30 + nameLength + size);
    assert.equal(crc32(data), crc, `CRC von ${name}`);
    files[name] = new TextDecoder().decode(data);
    p += 30 + nameLength + size;
  }
  return files;
}

test('CRC32 wie üblich', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('ZIP: Einträge lesbar, Endsatz zeigt auf Verzeichnis', () => {
  const bytes = zip([['a.txt', 'Hallo'], ['ü/b.xml', '<x/>']]);
  assert.deepEqual(unzip(bytes), { 'a.txt': 'Hallo', 'ü/b.xml': '<x/>' });
  const view = new DataView(bytes.buffer);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), 2);
  assert.equal(view.getUint32(view.getUint32(end + 16, true), true), 0x02014b50);
});

test('Hilfen: Spaltenbuchstaben, Excel-Tageszahl, XML-Maskierung', () => {
  assert.deepEqual([0, 12, 25, 26, 27].map(columnLetter), ['A', 'M', 'Z', 'AA', 'AB']);
  assert.equal(excelSerial({ y: 2026, m: 12, d: 2 }), 46358);
  assert.equal(excelSerial({ y: 1900, m: 3, d: 1 }), 61);
  assert.equal(xmlText('a<b>&"c"\u0001'), 'a&lt;b&gt;&amp;&quot;c&quot;');
});

test('Blatt: fette Kopfzeile, Zahlen und Daten als Werte, Links klickbar, leere Zellen fehlen', () => {
  const files = unzip(buildXlsx({
    sheetName: 'Test',
    columns: [
      { name: 'Datum', type: 'date' }, { name: 'Miete', type: 'euro' }, { name: 'Ort', type: 'text' },
      { name: 'Link', type: 'link' },
    ],
    rows: [[{ y: 2026, m: 12, d: 2 }, 761.97, 'Mitte & <Wedding>', 'https://example.org/?a=1&b=2'], [null, null, '=1+1', null]],
  }));
  const sheet = files['xl/worksheets/sheet1.xml'];
  const strings = [...files['xl/sharedStrings.xml'].matchAll(/<t xml:space="preserve">(.*?)<\/t>/g)].map((m) => m[1]);
  assert.deepEqual(strings, ['Datum', 'Miete', 'Ort', 'Link', 'Mitte &amp; &lt;Wedding&gt;', 'https://example.org/?a=1&amp;b=2', '=1+1']);
  assert.match(sheet, /<c r="A1" s="1" t="s"><v>0<\/v><\/c>/);
  assert.match(sheet, /<c r="A2" s="2"><v>46358<\/v><\/c>/);
  assert.match(sheet, /<c r="B2" s="3"><v>761.97<\/v><\/c>/);
  assert.match(sheet, /<c r="D2" s="4" t="s">/);
  // Formel-Text bleibt Text (t="s"), wird nie als <f> geschrieben
  assert.match(sheet, /<c r="C3" s="0" t="s"><v>6<\/v><\/c>/);
  assert.doesNotMatch(sheet, /<f>/);
  assert.doesNotMatch(sheet, /r="A3"|r="B3"|r="D3"/);
  assert.match(sheet, /<autoFilter ref="A1:D3"\/>/);
  assert.match(sheet, /state="frozen"/);
  assert.match(sheet, /<hyperlink ref="D2" r:id="rId1"\/>/);
  assert.match(files['xl/worksheets/_rels/sheet1.xml.rels'], /Target="https:\/\/example.org\/\?a=1&amp;b=2" TargetMode="External"/);
  assert.match(files['xl/workbook.xml'], /<sheet name="Test"/);
  for (const name of ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml']) assert.ok(files[name], name);
});

test('Bewerbungen als Excel: Kopf, älteste zuerst, unsichere Links fallen weg', () => {
  const offers = [
    { id: 'a', provider: 'degewo', rent_warm: 761.97, rooms: 2, url: 'https://example.org/a' },
    { id: 'b', provider: 'HOWOGE', rent_warm: '900', url: 'javascript:alert(1)', gone: true },
  ];
  const marks = { a: { appliedAt: '2026-12-02T09:00:00Z' }, b: { appliedAt: '2026-11-20T09:00:00Z' } };
  const files = unzip(applicationsXlsx(offers, marks));
  const sheet = files['xl/worksheets/sheet1.xml'];
  const strings = files['xl/sharedStrings.xml'];
  assert.match(strings, /Beworben am.*Warmmiete.*Noch online/);
  assert.doesNotMatch(strings, /javascript/);
  assert.match(sheet, /<c r="A2" s="2"><v>46346<\/v><\/c>/); // 20.11.2026
  assert.match(sheet, /<c r="I2" s="3"><v>900<\/v><\/c>/);
  assert.match(sheet, /<c r="A3" s="2"><v>46358<\/v><\/c>/); // 02.12.2026
  assert.match(sheet, /<c r="F3" s="0"><v>2<\/v><\/c>/);
  assert.equal((sheet.match(/<hyperlink /g) ?? []).length, 1);
});

test('Tag in Berliner Zeit', () => {
  assert.deepEqual(berlinDate('2026-12-02T10:00:00Z'), { y: 2026, m: 12, d: 2 });
  // 23:30 UTC ist in Berlin schon der nächste Tag
  assert.deepEqual(berlinDate('2026-12-01T23:30:00Z'), { y: 2026, m: 12, d: 2 });
  assert.equal(berlinDate('kaputt'), null);
  assert.equal(berlinDate(undefined), null);
});

test('Dateiname mit Tagesdatum', () => {
  assert.equal(exportFilename('xlsx', new Date('2026-12-01T23:30:00Z')), 'bewerbungen-2026-12-02.xlsx');
});
