import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LANGUAGES, chooseLang, detectLang, getLang, isRtl, saveLang, setLang, t,
} from '../src/i18n.js';
import { formatAgo, formatAvailableFrom, formatEuro, formatFloor, formatRooms } from '../src/format.js';
import { formatViewed } from '../src/viewed.js';
import { emptyProfile, evaluate } from '../src/match.js';
import de from '../src/i18n/de.js';

const placeholders = (entry) => {
  const texts = typeof entry === 'object' ? Object.values(entry) : [entry];
  return [...new Set(texts.flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort();
};

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => { data[k] = String(v); }, data };
}

for (const { code } of LANGUAGES.filter((l) => l.code !== 'de')) {
  test(`${code}: gleiche Schlüssel und Platzhalter wie Deutsch`, async () => {
    const { default: messages } = await import(`../src/i18n/${code}.js`);
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(de).sort());
    for (const [key, entry] of Object.entries(messages)) {
      if (typeof entry === 'object') assert.ok('other' in entry, `${code} ${key}: Mehrzahl ohne „other“`);
      // Mehrzahl darf {n} weglassen (z. B. „vor einem Tag“), sonst muss alles drin sein, was Deutsch hat.
      const expected = placeholders(de[key]);
      const actual = placeholders(entry);
      for (const name of expected) {
        if (name === 'n' && typeof entry === 'object') continue;
        assert.ok(actual.includes(name), `${code} ${key}: {${name}} fehlt`);
      }
      for (const name of actual) assert.ok(expected.includes(name), `${code} ${key}: {${name}} unbekannt`);
    }
  });
}

test('Browsersprache als Vorschlag, sonst Deutsch', () => {
  assert.equal(detectLang(['tr-TR', 'de-DE']), 'tr');
  assert.equal(detectLang(['pl-PL', 'uk']), 'uk');
  assert.equal(detectLang(['pl-PL']), 'de');
  assert.equal(detectLang(undefined), 'de');
});

test('Gespeicherte Wahl geht vor Browsersprache', () => {
  const storage = memoryStorage();
  assert.equal(chooseLang(storage, ['fr-FR']), 'fr');
  assert.equal(saveLang('ar', storage), true);
  assert.equal(chooseLang(storage, ['fr-FR']), 'ar');
  assert.equal(chooseLang(memoryStorage({ 'wohnungscockpit.lang.v1': 'xx' }), ['en']), 'en');
  const broken = { getItem() { throw new Error('gesperrt'); } };
  assert.equal(chooseLang(broken, ['es']), 'es');
  assert.equal(chooseLang(broken, ['es'], '?lang=uk'), 'uk');
  assert.equal(chooseLang(storage, ['fr-FR'], '?lang=quatsch'), 'ar');
});

test('Texte, Mehrzahl und Zahlen in anderer Sprache; danach zurück auf Deutsch', async () => {
  try {
    await setLang('en');
    assert.equal(getLang(), 'en');
    assert.equal(formatRooms(1), '1 room');
    assert.equal(formatRooms(2.5), '2.5 rooms');
    assert.equal(formatEuro(1234.5), '1,234.50 €');
    assert.equal(formatFloor(3), 'Floor 3');
    assert.equal(formatAvailableFrom('2027-02-01', new Date(2026, 10, 1)), 'available from 01/02/2027');
    assert.equal(formatAgo(new Date('2026-11-11T18:00:00'), new Date('2026-11-12T18:00:00')), '1 day ago');
    assert.equal(formatViewed(new Date(2026, 10, 28, 12), new Date(2026, 11, 2, 15)), 'viewed on 28/11');
    const profile = emptyProfile();
    profile.criteria.rent = { level: 'must', max: 900 };
    assert.equal(evaluate({ rent_warm: 1000 }, profile).reasons[0].label, 'Warm rent');

    await setLang('ru');
    assert.equal(formatRooms(1), '1 комната');
    assert.equal(formatRooms(3), '3 комнаты');
    assert.equal(formatRooms(5), '5 комнат');
    assert.equal(formatRooms(21), '21 комната');

    await setLang('ar');
    assert.equal(isRtl(), true);
    assert.equal(t('fresh.new', { n: 12 }), 'جديدة منذ الأمس: 12'); // lateinische Ziffern
    assert.equal(t('ago.days', { n: 2 }), 'قبل يومين');
  } finally {
    await setLang('de');
  }
  assert.equal(formatRooms(2), '2 Zimmer');
  assert.equal(isRtl(), false);
  assert.equal(t('gibt.es.nicht'), 'gibt.es.nicht');
});
