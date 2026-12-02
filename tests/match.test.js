import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, emptyProfile, activeCriteria, compareMatches, countVerdicts, countByDistrict } from '../src/match.js';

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

test('Beispiel: Muss-Grenzen, Wunsch und unbekannter Wert', () => {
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

test('Knapp daneben: anteilige Punkte, je näher desto mehr', () => {
  const p = profile({
    districts: { level: 'mid', list: ['Charlottenburg-Wilmersdorf'] },
    rent: { level: 'mid', max: 700 },
  });
  const close = evaluate({ district: 'Charlottenburg-Wilmersdorf', rent_warm: 735 }, p, NOW); // 5 % drüber
  const far = evaluate({ district: 'Charlottenburg-Wilmersdorf', rent_warm: 1500 }, p, NOW);
  const cheapElsewhere = evaluate({ district: 'Marzahn-Hellersdorf', rent_warm: 650 }, p, NOW);
  assert.equal(close.reasons.find((r) => r.key === 'rent').status, 'near');
  assert.equal(far.reasons.find((r) => r.key === 'rent').status, 'fail');
  assert.ok(close.score > far.score);
  assert.ok(close.score > cheapElsewhere.score);
  assert.equal(far.score, 0.5);
  // 5 % drüber bei 10 % Spielraum → halbe Punkte für die Miete: (2 + 1) / 4
  assert.equal(close.score, 0.75);
  assert.equal(close.verdict, 'good');
});

test('Knapp daneben gilt nie für Muss', () => {
  const p = profile({ rent: { level: 'must', max: 700 } });
  const r = evaluate({ rent_warm: 710 }, p, NOW);
  assert.equal(r.verdict, 'no');
  assert.equal(r.reasons[0].status, 'fail');
});

test('Knapp daneben: Zimmer, Fläche, Baujahr, Etage, Einzug', () => {
  const cases = [
    [{ rooms: { level: 'low', min: 3 } }, { rooms: 2.5 }, { rooms: 2 }],
    [{ area: { level: 'low', min: 60 } }, { area: 57 }, { area: 50 }],
    [{ buildYear: { level: 'low', min: 2010 } }, { build_year: 2007 }, { build_year: 1990 }],
    [{ floor: { level: 'low', max: 3 } }, { floor: 4 }, { floor: 5 }],
    [{ available: { level: 'low', latest: '2026-12-31' } }, { available_from: '2027-01-15' }, { available_from: '2027-03-01' }],
  ];
  for (const [settings, near, far] of cases) {
    const p = profile(settings);
    assert.equal(evaluate(near, p, NOW).reasons[0].status, 'near', JSON.stringify(near));
    assert.equal(evaluate(far, p, NOW).reasons[0].status, 'fail', JSON.stringify(far));
  }
});

test('Angebote pro Bezirk: Bezirk, sonst eindeutige PLZ; Grenz-PLZ zählt nicht', () => {
  const counts = countByDistrict([
    { district: 'Neukölln' },
    { district: 'Neukölln' },
    { district: null, postal_code: '12049' }, // eindeutig Neukölln
    { district: null, postal_code: '12555' }, // Grenz-PLZ → nicht gezählt
    { district: null, postal_code: null },
    { district: 'Pankow' },
  ]);
  assert.deepEqual(counts, { 'Neukölln': 3, Pankow: 1 });
});
