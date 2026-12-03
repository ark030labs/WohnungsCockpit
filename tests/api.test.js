import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTotal, fetchOffers, afterRow } from '../src/api.js';

const unquote = (s) => s.slice(1, -1).replaceAll('\\"', '"').replaceAll('\\\\', '\\');

// Nachgebaute REST-Schnittstelle: versteht limit und den Fortsetzungsfilter aus afterRow(),
// liefert höchstens `cap` Zeilen pro Anfrage (wie max_rows). `between(n)` läuft vor Anfrage n.
function fakeServer(initial, { cap = 1000, withCount = true, between = () => {} } = {}) {
  let rows = [...initial];
  const requests = [];
  const fetchImpl = async (url, { headers }) => {
    const n = requests.length;
    const next = between(n, rows);
    if (next) rows = next;
    requests.push({ url, headers });
    const params = new URL(url).searchParams;
    const limit = Number(params.get('limit'));
    let list = [...rows].sort((a, b) =>
      a.first_seen_at === b.first_seen_at ? (a.id < b.id ? -1 : 1) : (a.first_seen_at < b.first_seen_at ? 1 : -1));
    const total = list.length;
    const or = params.get('or');
    if (or) {
      const m = /^\(first_seen_at\.lt\.("(?:[^"\\]|\\.)*"),and\(first_seen_at\.eq\.\1,id\.gt\.("(?:[^"\\]|\\.)*")\)\)$/.exec(or);
      assert.ok(m, `Filter nicht verstanden: ${or}`);
      const at = unquote(m[1]);
      const id = unquote(m[2]);
      list = list.filter((r) => r.first_seen_at < at || (r.first_seen_at === at && r.id > id));
    }
    const page = list.slice(0, Math.min(limit, cap));
    const count = headers.Prefer === 'count=exact' && withCount ? total : '*';
    return {
      ok: true,
      status: 200,
      headers: new Map([['content-range', `${page.length ? `0-${page.length - 1}` : '*'}/${count}`]]),
      json: async () => page,
    };
  };
  return { fetchImpl, requests };
}

// Schon in der Reihenfolge der App (neueste zuerst). Ein Abruf = ein Zeitstempel: je 7 Angebote
// teilen sich first_seen_at, dort entscheidet die id.
const offers = (n) => Array.from({ length: n }, (_, i) => ({
  id: `x:${String(i).padStart(5, '0')}`,
  first_seen_at: `2026-12-01T10:00:00.${String(999999 - Math.floor(i / 7)).padStart(6, '0')}+00:00`,
}));

test('parseTotal liest die Gesamtzahl aus Content-Range', () => {
  assert.equal(parseTotal('0-999/1234'), 1234);
  assert.equal(parseTotal('*/0'), 0);
  assert.equal(parseTotal('0-9/*'), null);
  assert.equal(parseTotal(null), null);
});

test('afterRow: Werte stehen in Anführungszeichen und sind kodiert', () => {
  const filter = afterRow({ first_seen_at: '2026-12-01T10:00:00.5+00:00', id: 'gewobag:a,b("x")' });
  assert.ok(filter.startsWith('or='));
  assert.ok(!filter.includes('+'), 'Plus im Zeitstempel muss kodiert sein');
  assert.equal(
    decodeURIComponent(filter.slice(3)),
    '(first_seen_at.lt."2026-12-01T10:00:00.5+00:00",and(first_seen_at.eq."2026-12-01T10:00:00.5+00:00",id.gt."gewobag:a,b(\\"x\\")"))',
  );
});

test('fetchOffers: unter 1000 genügt eine Anfrage', async () => {
  const server = fakeServer(offers(454));
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 454);
  assert.equal(result.missing, 0);
  assert.equal(server.requests.length, 1);
  assert.match(server.requests[0].url, /order=first_seen_at\.desc,id\.asc&limit=1000/);
});

test('fetchOffers: über 1000 wird nachgeladen statt still abgeschnitten', async () => {
  const server = fakeServer(offers(2345));
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 2345);
  assert.equal(result.total, 2345);
  assert.equal(result.missing, 0);
  assert.equal(server.requests.length, 3);
  assert.ok(!server.requests[0].url.includes('or='));
  assert.ok(server.requests[1].url.includes('or='));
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
  assert.equal(result.missing, 0);
});

test('fetchOffers: verschwinden zwischen zwei Seiten vorn Angebote, fehlt hinten keins', async () => {
  const all = offers(1500);
  const server = fakeServer(all, { between: (n, rows) => (n === 1 ? rows.slice(10) : null) });
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  const ids = new Set(result.offers.map((o) => o.id));
  for (const row of all.slice(10)) assert.ok(ids.has(row.id), `${row.id} fehlt`);
  // Die 10 verschwundenen kamen noch mit Seite 1; die Liste ist also vollständig.
  assert.equal(result.offers.length, 1500);
  assert.equal(result.missing, 0);
});

test('fetchOffers: verschwinden zwischen zwei Seiten hinten Angebote, wird das als fehlend gemeldet', async () => {
  const all = offers(1500);
  const server = fakeServer(all, { between: (n, rows) => (n === 1 ? rows.slice(0, 1490) : null) });
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 1490);
  assert.equal(result.missing, 10); // App vergisst dann keine Markierungen
});

test('fetchOffers: neue Angebote zwischen zwei Seiten führen nicht zu Doppelten', async () => {
  const all = offers(1500);
  const fresh = { id: 'neu:1', first_seen_at: '2026-12-31T00:00:00.000000+00:00' };
  const server = fakeServer(all, { between: (n, rows) => (n === 1 ? [fresh, ...rows] : null) });
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.equal(result.offers.length, 1500);
  assert.equal(new Set(result.offers.map((o) => o.id)).size, 1500);
  assert.equal(result.missing, 0);
});

test('fetchOffers: leerer Feed', async () => {
  const server = fakeServer([]);
  const result = await fetchOffers({ fetchImpl: server.fetchImpl });
  assert.deepEqual(result, { offers: [], total: 0, missing: 0 });
});

test('fetchOffers: Fehler des Servers wird gemeldet', async () => {
  const fetchImpl = async () => ({ ok: false, status: 503, headers: new Map(), json: async () => ({}) });
  await assert.rejects(fetchOffers({ fetchImpl }), /503/);
});
