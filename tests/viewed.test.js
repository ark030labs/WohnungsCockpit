import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ASK_FOR_MS, clearAsk, emptyViewed, formatViewed, loadViewed, markViewed, pendingAsk, pruneViewed, saveViewed,
} from '../src/viewed.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    data,
  };
}

const T = new Date('2026-12-02T13:00:00Z');
const later = (ms) => new Date(T.getTime() + ms);
const neu = () => 'new';

test('Link öffnen speichert den Zeitpunkt und merkt die Nachfrage vor', () => {
  const viewed = emptyViewed();
  markViewed(viewed, 'degewo:1', T);
  assert.equal(viewed.at['degewo:1'], T.toISOString());
  assert.equal(pendingAsk(viewed, neu, later(5 * 60_000)), 'degewo:1');
});

test('Nur die zuletzt geöffnete Wohnung fragt nach', () => {
  const viewed = emptyViewed();
  markViewed(viewed, 'degewo:1', T);
  markViewed(viewed, 'wbm:2', later(60_000));
  assert.equal(pendingAsk(viewed, neu, later(120_000)), 'wbm:2');
  assert.ok(viewed.at['degewo:1'], 'der frühere Zeitpunkt bleibt');
});

test('Keine Nachfrage mehr nach Antwort, bei schon Beworbenem oder nach einem Tag', () => {
  const viewed = emptyViewed();
  markViewed(viewed, 'degewo:1', T);
  assert.equal(pendingAsk(viewed, () => 'applied', later(1000)), null);
  assert.equal(pendingAsk(viewed, neu, later(ASK_FOR_MS)), null);
  clearAsk(viewed, 'anderes:9');
  assert.equal(pendingAsk(viewed, neu, later(1000)), 'degewo:1', 'fremde Antwort ändert nichts');
  clearAsk(viewed, 'degewo:1');
  assert.equal(pendingAsk(viewed, neu, later(1000)), null);
  assert.equal(viewed.at['degewo:1'], T.toISOString(), '„angeschaut“ bleibt nach der Antwort');
});

test('Speichern und Laden, Kaputtes wird übersprungen', () => {
  const storage = memoryStorage();
  const viewed = emptyViewed();
  markViewed(viewed, 'degewo:1', T);
  assert.equal(saveViewed(viewed, storage), true);
  assert.deepEqual(loadViewed(storage), viewed);

  const broken = memoryStorage({
    'wohnungscockpit.viewed.v1': JSON.stringify({ at: { a: 'quatsch', b: 5, c: T.toISOString() }, ask: { id: 'a', at: 'quatsch' } }),
  });
  assert.deepEqual(loadViewed(broken), { at: { c: T.toISOString() }, ask: null });
  assert.deepEqual(loadViewed(memoryStorage({ 'wohnungscockpit.viewed.v1': '{kaputt' })), emptyViewed());
  assert.deepEqual(loadViewed({ getItem() { throw new Error('gesperrt'); } }), emptyViewed());
  assert.equal(saveViewed(viewed, { setItem() { throw new Error('voll'); } }), false);
});

test('Aufräumen vergisst nur, was weder im Feed noch markiert ist', () => {
  const viewed = emptyViewed();
  markViewed(viewed, 'weg:1', T);
  markViewed(viewed, 'gemerkt:2', T);
  markViewed(viewed, 'online:3', T);
  markViewed(viewed, 'weg:4', T); // offene Nachfrage für eine verschwundene Wohnung
  const removed = pruneViewed(viewed, [{ id: 'online:3' }], { 'gemerkt:2': { state: 'saved' } });
  assert.equal(removed, 2);
  assert.deepEqual(Object.keys(viewed.at).sort(), ['gemerkt:2', 'online:3']);
  assert.equal(viewed.ask, null);
});

test('„angeschaut …“ je nach Abstand', () => {
  const now = new Date(2026, 11, 2, 15, 30);
  const at = (...args) => new Date(...args).toISOString();
  assert.equal(formatViewed(at(2026, 11, 2, 15, 29, 40), now), 'angeschaut gerade eben');
  assert.equal(formatViewed(at(2026, 11, 2, 15, 18), now), 'angeschaut vor 12 Min.');
  assert.equal(formatViewed(at(2026, 11, 2, 9, 5), now), 'angeschaut heute, 09:05');
  assert.equal(formatViewed(at(2026, 11, 1, 20, 15), now), 'angeschaut gestern, 20:15');
  assert.equal(formatViewed(at(2026, 10, 28, 12, 0), now), 'angeschaut am 28.11.');
  assert.equal(formatViewed(at(2025, 11, 30, 12, 0), now), 'angeschaut am 30.12.2025');
  assert.equal(formatViewed('quatsch', now), null);
});
