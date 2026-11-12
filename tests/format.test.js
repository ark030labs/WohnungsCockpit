import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatEuro, formatRooms, formatArea, formatFloor, formatAvailableFrom, formatLocation,
  formatAgo, formatOnlineSince, rentChange, safeUrl, sortOffers,
} from '../src/format.js';

test('formatEuro: Cent nur wenn nötig, unbekannt bleibt null', () => {
  assert.equal(formatEuro(761.97), '761,97 €');
  assert.equal(formatEuro(850), '850 €');
  assert.equal(formatEuro('1234.5'), '1.234,50 €');
  assert.equal(formatEuro(null), null);
});

test('Zimmer, Fläche, Etage', () => {
  assert.equal(formatRooms(2), '2 Zimmer');
  assert.equal(formatRooms(2.5), '2,5 Zimmer');
  assert.equal(formatArea(51.7), '51,7 m²');
  assert.equal(formatArea(null), null);
  assert.equal(formatFloor(0), 'Erdgeschoss');
  assert.equal(formatFloor(-1), 'Untergeschoss');
  assert.equal(formatFloor(3), '3. Etage');
  assert.equal(formatFloor(null), null);
});

test('formatAvailableFrom: Vergangenheit und "sofort" heißen sofort frei', () => {
  const now = new Date(2026, 10, 12);
  assert.equal(formatAvailableFrom('sofort', now), 'sofort frei');
  assert.equal(formatAvailableFrom('2026-11-01', now), 'sofort frei');
  assert.equal(formatAvailableFrom('2027-02-01', now), 'frei ab 01.02.2027');
  assert.equal(formatAvailableFrom(null, now), null);
  assert.equal(formatAvailableFrom('irgendwann', now), null);
});

test('formatLocation: Ortsteil + Bezirk ohne Doppelung, sonst PLZ', () => {
  assert.equal(formatLocation({ locality: 'Britz', district: 'Neukölln' }), 'Britz, Neukölln');
  assert.equal(formatLocation({ locality: 'Neukölln', district: 'Neukölln' }), 'Neukölln');
  assert.equal(formatLocation({ district: 'Pankow' }), 'Pankow');
  assert.equal(formatLocation({ postal_code: '15366', city: 'Hoppegarten' }), '15366 Hoppegarten');
  assert.equal(formatLocation({}), null);
});

test('formatAgo und formatOnlineSince', () => {
  const now = new Date('2026-11-12T18:00:00');
  assert.equal(formatAgo(new Date('2026-11-12T17:59:30'), now), 'gerade eben');
  assert.equal(formatAgo(new Date('2026-11-12T17:57:00'), now), 'vor 3 Min.');
  assert.equal(formatAgo(new Date('2026-11-12T15:00:00'), now), 'vor 3 Std.');
  assert.equal(formatAgo(new Date('2026-11-09T18:00:00'), now), 'vor 3 Tagen');
  assert.equal(formatOnlineSince(new Date('2026-11-12T08:00:00'), now), 'seit heute online');
  assert.equal(formatOnlineSince(new Date('2026-11-11T23:30:00'), now), 'seit gestern online');
  assert.equal(formatOnlineSince(new Date('2026-11-08T12:00:00'), now), 'seit 4 Tagen online');
});

test('rentChange erkennt Senkung und Erhöhung der Warmmiete', () => {
  const history = [{ at: 'x', rentCold: 500, rentWarm: 800 }];
  assert.deepEqual(rentChange({ rent_warm: 750, price_history: history }), { before: 800, now: 750, direction: 'down' });
  assert.equal(rentChange({ rent_warm: 820, price_history: history }).direction, 'up');
  assert.equal(rentChange({ rent_warm: 800, price_history: history }), null);
  assert.equal(rentChange({ rent_warm: 800, price_history: [] }), null);
});

test('safeUrl lässt nur http(s) durch', () => {
  assert.equal(safeUrl('https://www.degewo.de/a'), 'https://www.degewo.de/a');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html,x'), null);
  assert.equal(safeUrl(null), null);
});

test('sortOffers: unbekannte Werte ans Ende, Original bleibt unverändert', () => {
  const offers = [
    { id: 'a', rent_warm: 900, area: 50, first_seen_at: '2026-11-10' },
    { id: 'b', rent_warm: null, area: 70, first_seen_at: '2026-11-12' },
    { id: 'c', rent_warm: 700, area: null, first_seen_at: '2026-11-11' },
  ];
  assert.deepEqual(sortOffers(offers, 'cheapest').map((o) => o.id), ['c', 'a', 'b']);
  assert.deepEqual(sortOffers(offers, 'largest').map((o) => o.id), ['b', 'a', 'c']);
  assert.deepEqual(sortOffers(offers, 'newest').map((o) => o.id), ['b', 'c', 'a']);
  assert.equal(offers[0].id, 'a');
});
