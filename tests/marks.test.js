import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bucketOf, emptyMarks, loadMarks, pruneDismissed, restoreMark, saveMarks, setBucket, splitOffers,
} from '../src/marks.js';

const T1 = new Date('2026-11-13T10:00:00Z');
const T2 = new Date('2026-11-14T10:00:00Z');
const T3 = new Date('2026-11-15T10:00:00Z');

const offer = (id, extra = {}) => ({ id, provider: 'degewo', rent_warm: 700, url: `https://example.org/${id}`, ...extra });

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    data,
  };
}

test('Ohne Markierung liegt alles unter „Neu“', () => {
  const marks = emptyMarks();
  assert.equal(bucketOf(marks, 'degewo:1'), 'new');
  const split = splitOffers([offer('degewo:1'), offer('degewo:2')], marks);
  assert.deepEqual(split.new.map((o) => o.id), ['degewo:1', 'degewo:2']);
  assert.deepEqual([split.saved, split.dismissed, split.applied], [[], [], []]);
});

test('Merken, Aussortieren, Beworben verschieben zwischen den Bereichen', () => {
  const marks = emptyMarks();
  const a = offer('degewo:1');
  const b = offer('degewo:2');
  const c = offer('degewo:3');
  setBucket(marks, a, 'saved', T1);
  setBucket(marks, b, 'dismissed', T1);
  setBucket(marks, c, 'saved', T1);
  setBucket(marks, c, 'applied', T2);
  const split = splitOffers([a, b, c, offer('degewo:4')], marks);
  assert.deepEqual(split.new.map((o) => o.id), ['degewo:4']);
  assert.deepEqual(split.saved.map((o) => o.id), ['degewo:1']);
  assert.deepEqual(split.dismissed.map((o) => o.id), ['degewo:2']);
  assert.deepEqual(split.applied.map((o) => o.id), ['degewo:3']);
  assert.equal(marks['degewo:3'].appliedAt, T2.toISOString());
  // Zurück nach „Neu“ entfernt die Markierung
  setBucket(marks, a, 'new', T2);
  assert.equal(bucketOf(marks, 'degewo:1'), 'new');
  assert.equal(marks['degewo:1'], undefined);
});

test('Bewerbungsdatum bleibt beim Hin- und Herschieben erhalten', () => {
  const marks = emptyMarks();
  const a = offer('degewo:1');
  setBucket(marks, a, 'applied', T1);
  setBucket(marks, a, 'saved', T2);
  assert.equal(marks['degewo:1'].appliedAt, T1.toISOString());
  setBucket(marks, a, 'applied', T3);
  assert.equal(marks['degewo:1'].appliedAt, T1.toISOString());
});

test('Offline genommene Wohnungen bleiben unter Gemerkt/Bewerbungen sichtbar', () => {
  const marks = emptyMarks();
  setBucket(marks, offer('degewo:1', { street: 'Musterweg 1', rent_warm: 650 }), 'saved', T1);
  setBucket(marks, offer('degewo:2'), 'applied', T2);
  const split = splitOffers([], marks);
  assert.equal(split.saved[0].gone, true);
  assert.equal(split.saved[0].street, 'Musterweg 1');
  assert.equal(split.saved[0].rent_warm, 650);
  assert.equal(split.applied[0].gone, true);
});

test('Aktuelle Daten aus dem Feed gehen vor der gespeicherten Kopie', () => {
  const marks = emptyMarks();
  setBucket(marks, offer('degewo:1', { rent_warm: 700 }), 'saved', T1);
  const split = splitOffers([offer('degewo:1', { rent_warm: 680 })], marks);
  assert.equal(split.saved[0].rent_warm, 680);
  assert.equal(split.saved[0].gone, undefined);
});

test('Zuletzt Markiertes steht oben', () => {
  const marks = emptyMarks();
  setBucket(marks, offer('degewo:1'), 'saved', T1);
  setBucket(marks, offer('degewo:2'), 'saved', T3);
  setBucket(marks, offer('degewo:3'), 'saved', T2);
  const split = splitOffers([], marks);
  assert.deepEqual(split.saved.map((o) => o.id), ['degewo:2', 'degewo:3', 'degewo:1']);
});

test('Rückgängig stellt den vorherigen Zustand wieder her', () => {
  const marks = emptyMarks();
  const a = offer('degewo:1');
  const before = setBucket(marks, a, 'dismissed', T1);
  assert.equal(before, null);
  restoreMark(marks, a.id, before);
  assert.equal(bucketOf(marks, a.id), 'new');

  setBucket(marks, a, 'saved', T1);
  const previous = setBucket(marks, a, 'applied', T2);
  restoreMark(marks, a.id, previous);
  assert.equal(bucketOf(marks, a.id), 'saved');
  assert.equal(marks[a.id].appliedAt, undefined);
});

test('Aufräumen vergisst nur Aussortiertes, das nicht mehr online ist', () => {
  const marks = emptyMarks();
  setBucket(marks, offer('degewo:1'), 'dismissed', T1); // noch online
  setBucket(marks, offer('degewo:2'), 'dismissed', T1); // weg
  setBucket(marks, offer('degewo:3'), 'saved', T1); // weg, bleibt
  setBucket(marks, offer('degewo:4'), 'applied', T1); // weg, bleibt
  assert.equal(pruneDismissed(marks, [offer('degewo:1')]), 1);
  assert.deepEqual(Object.keys(marks).sort(), ['degewo:1', 'degewo:3', 'degewo:4']);
});

test('Speichern und Laden; Kaputtes wird übersprungen', () => {
  const storage = memoryStorage();
  const marks = emptyMarks();
  setBucket(marks, offer('degewo:1'), 'saved', T1);
  assert.equal(saveMarks(marks, storage), true);
  assert.deepEqual(loadMarks(storage), marks);

  const broken = memoryStorage({
    'wohnungscockpit.marks.v1': JSON.stringify({
      'a:1': { state: 'saved', at: 'x', offer: { id: 'a:1' } },
      'a:2': { state: 'quatsch', offer: {} },
      'a:3': { state: 'saved' },
      'a:4': null,
    }),
  });
  assert.deepEqual(Object.keys(loadMarks(broken)), ['a:1']);
  assert.deepEqual(loadMarks(memoryStorage({ 'wohnungscockpit.marks.v1': '{kaputt' })), {});
});

test('Ohne Speicher (privater Modus) kein Absturz', () => {
  const failing = { getItem: () => { throw new Error('nope'); }, setItem: () => { throw new Error('nope'); } };
  assert.deepEqual(loadMarks(failing), {});
  assert.equal(saveMarks({}, failing), false);
});
