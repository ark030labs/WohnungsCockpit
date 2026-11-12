import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, emptyProfile, activeCriteria, compareMatches, countVerdicts } from '../src/match.js';

const NOW = new Date('2026-11-12T12:00:00Z');

function profile(settings) {
  const p = emptyProfile();
  Object.assign(p.criteria, settings);
  return p;
}

test('ohne aktive Kriterien gibt es kein Urteil', () => {
  assert.equal(evaluate({ rent_warm: 800 }, emptyProfile(), NOW).verdict, null);
  // Stufe gesetzt, aber kein Wert → zählt nicht
  assert.equal(activeCriteria(profile({ rent: { level: 'must' } })).length, 0);
  // Wert gesetzt, aber „egal“ → zählt nicht
  assert.equal(activeCriteria(profile({ rent: { level: 'off', max: 900 } })).length, 0);
});

test('Beispiel aus der ROADMAP', () => {
  const p = profile({
    rent: { level: 'must', max: 900 },
    rooms: { level: 'must', min: 2, max: 2 },
    buildYear: { level: 'mid', min: 2015 },
    floor: { level: 'low', min: 1 }, // statt Balkon (steht nicht in den Daten)
  });
  const a = evaluate({ rent_warm: 850, rooms: 2, build_year: 2019, floor: 0 }, p, NOW);
  const b = evaluate({ rent_warm: 950, rooms: 2, build_year: 2024, floor: 2 }, p, NOW);
  const c = evaluate({ rent_warm: 820, rooms: 2, build_year: null, floor: 3 }, p, NOW);
  assert.equal(a.verdict, 'good');
  assert.equal(b.verdict, 'no');
  assert.equal(c.verdict, 'partial');
  assert.deepEqual(c.reasons.map((r) => [r.key, r.status]), [
    ['rent', 'ok'], ['rooms', 'ok'], ['buildYear', 'unknown'], ['floor', 'ok'],
  ]);
});

test('Muss-Wert unbekannt → unklar, nicht aussortiert', () => {
  const p = profile({ rent: { level: 'must', max: 900 } });
  assert.equal(evaluate({ rent_warm: null }, p, NOW).verdict, 'unclear');
});

test('Bezirk: direkt, über eindeutige PLZ, Grenz-PLZ unklar, außerhalb Berlins nein', () => {
  const p = profile({ districts: { level: 'must', list: ['Neukölln'] } });
  assert.equal(evaluate({ district: 'Neukölln' }, p, NOW).verdict, 'good');
  assert.equal(evaluate({ district: 'Pankow' }, p, NOW).verdict, 'no');
  assert.equal(evaluate({ district: null, postal_code: '12049' }, p, NOW).verdict, 'good');
  assert.equal(evaluate({ district: null, postal_code: '15366' }, p, NOW).verdict, 'no');
  assert.equal(evaluate({ district: null, postal_code: null }, p, NOW).verdict, 'unclear');
  // 12555 liegt in Treptow-Köpenick und Marzahn-Hellersdorf
  const border = profile({ districts: { level: 'must', list: ['Treptow-Köpenick'] } });
  assert.equal(evaluate({ district: null, postal_code: '12555' }, border, NOW).verdict, 'unclear');
  const both = profile({ districts: { level: 'must', list: ['Treptow-Köpenick', 'Marzahn-Hellersdorf'] } });
  assert.equal(evaluate({ district: null, postal_code: '12555' }, both, NOW).verdict, 'good');
});

test('WBS: ohne eigenen WBS passt nur „ohne WBS“, mit WBS passt alles', () => {
  const none = profile({ wbs: { level: 'must', hasWbs: false } });
  assert.equal(evaluate({ wbs_required: true }, none, NOW).verdict, 'no');
  assert.equal(evaluate({ wbs_required: false }, none, NOW).verdict, 'good');
  assert.equal(evaluate({ wbs_required: null }, none, NOW).verdict, 'unclear');
  const has = profile({ wbs: { level: 'must', hasWbs: true } });
  assert.equal(evaluate({ wbs_required: true }, has, NOW).verdict, 'good');
});

test('Einzug: sofort und vergangene Daten zählen als heute', () => {
  const p = profile({ available: { level: 'must', latest: '2026-12-31' } });
  assert.equal(evaluate({ available_from: 'sofort' }, p, NOW).verdict, 'good');
  assert.equal(evaluate({ available_from: '2026-08-01' }, p, NOW).verdict, 'good');
  assert.equal(evaluate({ available_from: '2027-02-01' }, p, NOW).verdict, 'no');
  assert.equal(evaluate({ available_from: null }, p, NOW).verdict, 'unclear');
});

test('Wünsche: ab 2/3 der Punkte passt gut', () => {
  const p = profile({
    area: { level: 'mid', min: 50 },
    floor: { level: 'low', min: 1 },
  });
  assert.equal(evaluate({ area: 60, floor: 0 }, p, NOW).verdict, 'good'); // 2 von 3
  assert.equal(evaluate({ area: 40, floor: 2 }, p, NOW).verdict, 'partial'); // 1 von 3
});

test('Sortierung und Zählung', () => {
  const list = [
    { verdict: 'no', score: 1 }, { verdict: 'good', score: 0.7 },
    { verdict: 'unclear', score: 1 }, { verdict: 'good', score: 1 }, { verdict: 'partial', score: 0.5 },
  ];
  assert.deepEqual([...list].sort(compareMatches).map((m) => `${m.verdict}${m.score}`),
    ['good1', 'good0.7', 'partial0.5', 'unclear1', 'no1']);
  assert.deepEqual(countVerdicts(list), { good: 2, partial: 1, unclear: 1, no: 1 });
});
