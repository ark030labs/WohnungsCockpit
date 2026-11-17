import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTotal, fetchOffers } from '../src/api.js';

// Nachgebaute REST-Schnittstelle: liefert höchstens `cap` Zeilen pro Anfrage (wie max_rows).
function fakeServer(rows, { cap = 1000, withCount = true } = {}) {
  const requests = [];
  const fetchImpl = async (url, { headers }) => {
    requests.push({ url, range: headers.Range });
    const [from, to] = headers.Range.split('-').map(Number);
    if (from >= rows.length && rows.length > 0) {
      return { ok: false, status: 416, headers: new Map(), json: async () => ({}) };
    }
    const page = rows.slice(from, Math.min(to + 1, from + cap));
    const range = page.length ? `${from}-${from + page.length - 1}` : '*';
    return {
      ok: true,
      status: 206,
      headers: new Map([['content-range', `${range}/${withCount ? rows.length : '*'}`]]),
      json: async () => page,
    };
  };
  return { fetchImpl, requests };
}

const offers = (n) => Array.from({ length: n }, (_, i) => ({ id: `x:${i}` }));

test('parseTotal liest die Gesamtzahl aus Content-Range', () => {
  assert.equal(parseTotal('0-999/1234'), 1234);
  assert.equal(parseTotal('*/0'), 0);
  assert.equal(parseTotal('0-9/*'), null);
  assert.equal(parseTotal(null), null);
});

test('fetchOffers: unter 1000 genügt eine Anfrage', async () => {
  const server = fakeServer(offers(454));
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 454);
  assert.equal(result.missing, 0);
  assert.equal(server.requests.length, 1);
  assert.match(server.requests[0].url, /order=first_seen_at\.desc,id\.asc/);
});

test('fetchOffers: über 1000 wird nachgeladen statt still abgeschnitten', async () => {
  const server = fakeServer(offers(2345));
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 2345);
  assert.equal(result.total, 2345);
  assert.equal(result.missing, 0);
  assert.deepEqual(server.requests.map((r) => r.range), ['0-999', '1000-1999', '2000-2999']);
});

test('fetchOffers: kleinerer Server-Deckel als die Seitengröße schadet nicht', async () => {
  const server = fakeServer(offers(250), { cap: 100 });
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 250);
  assert.equal(result.missing, 0);
  assert.equal(server.requests.length, 3);
});

test('fetchOffers: ohne Gesamtzahl wird bis zur leeren Seite geladen', async () => {
  const server = fakeServer(offers(1500), { withCount: false });
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 1500);
});

test('fetchOffers: Doppelte an einer Seitengrenze werden zusammengeführt und als fehlend gemeldet', async () => {
  const rows = offers(1001);
  rows[1000] = { id: 'x:999' }; // Liste hat sich zwischen den Seiten verschoben
  const server = fakeServer(rows);
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 1000);
  assert.equal(result.missing, 1);
});

test('fetchOffers: leerer Feed', async () => {
  const server = fakeServer([]);
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.deepEqual(result, { offers: [], total: 0, missing: 0 });
});

test('fetchOffers: Fehler des Servers wird weitergereicht', async () => {
  const fetchImpl = async () => ({ ok: false, status: 503, headers: new Map(), json: async () => ({}) });
  await assert.rejects(fetchOffers({ fetchImpl }), /503/);
});
