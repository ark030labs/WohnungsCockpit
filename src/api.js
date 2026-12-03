// Liest den Angebots-Feed über die REST-Schnittstelle von Supabase (ohne Zusatzbibliothek).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const OFFER_COLUMNS = [
  'id', 'provider', 'url', 'title', 'street', 'postal_code', 'city', 'district', 'locality',
  'rent_cold', 'rent_warm', 'rooms', 'area', 'floor', 'build_year', 'wbs_required',
  'available_from', 'image_url', 'first_seen_at', 'price_history',
].join(',');

// Supabase liefert pro Anfrage höchstens 1000 Zeilen (max_rows) und schneidet still ab.
// Darum seitenweise laden, und zwar mit Fortsetzungswert statt Versatz: Jede Seite beginnt hinter
// der letzten Zeile der vorigen (first_seen_at, id). Mit Versatz („Zeilen 1000–1999“) würden
// Angebote übersprungen, die zwischen zwei Seiten weiter vorn verschwinden – ohne dass die
// Gesamtzahl eine Lücke zeigt, und die App würde dann deren Markierungen vergessen.
const PAGE_SIZE = 1000;
const MAX_PAGES = 50;

async function get(path, fetchImpl = fetch) {
  const response = await fetchImpl(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPABASE_KEY },
  });
  if (!response.ok) throw new Error(`Feed antwortet mit ${response.status}`);
  return response.json();
}

/** Gesamtzahl aus „0-999/1234“ bzw. „*\/0“; null, wenn der Server sie nicht nennt. */
export function parseTotal(contentRange) {
  const match = /\/(\d+)\s*$/.exec(contentRange ?? '');
  return match ? Number(match[1]) : null;
}

/** Wert für einen PostgREST-Filter in or=(…): in Anführungszeichen, damit , . : ( ) nichts kaputt machen. */
function quoted(value) {
  return `"${String(value).replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

/** Filter „hinter dieser Zeile“ für die Sortierung first_seen_at absteigend, id aufsteigend. */
export function afterRow(row) {
  const at = quoted(row.first_seen_at);
  return `or=${encodeURIComponent(`(first_seen_at.lt.${at},and(first_seen_at.eq.${at},id.gt.${quoted(row.id)}))`)}`;
}

/**
 * Alle aktuell verfügbaren Angebote (gone_at ist leer), Seite für Seite.
 * `total` stammt aus der ersten Anfrage. `missing` > 0 heißt: Der Server nannte mehr Angebote, als
 * angekommen sind (z. B. weil zwischendurch welche verschwunden sind). Die App vergisst dann nichts.
 */
export async function fetchOffers({ fetchImpl = fetch, pageSize = PAGE_SIZE } = {}) {
  // id als zweiter Schlüssel: viele Angebote haben denselben first_seen_at (ein Abruf = ein
  // Zeitstempel). Nur mit eindeutiger Reihenfolge ist „hinter der letzten Zeile“ eindeutig.
  const base = `offers?select=${OFFER_COLUMNS}&gone_at=is.null&order=first_seen_at.desc,id.asc&limit=${pageSize}`;
  const byId = new Map();
  let total = null;
  let last = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const path = last ? `${base}&${afterRow(last)}` : base;
    const response = await fetchImpl(`${SUPABASE_URL}/rest/v1/${path}`, {
      headers: page === 0 ? { apikey: SUPABASE_KEY, Prefer: 'count=exact' } : { apikey: SUPABASE_KEY },
    });
    if (!response.ok) throw new Error(`Feed antwortet mit ${response.status}`);
    const rows = await response.json();
    if (page === 0) total = parseTotal(response.headers.get('content-range'));
    for (const row of rows) byId.set(row.id, row);
    if (rows.length === 0 || (total !== null && byId.size >= total)) break;
    last = rows[rows.length - 1];
  }
  const offers = [...byId.values()];
  const count = total ?? offers.length;
  return { offers, total: count, missing: Math.max(0, count - offers.length) };
}

/** Pro Anbieter: letzter Abruf, letzter erfolgreicher Abruf, Zahl der aktuellen Angebote. */
export function fetchProviderStatus(fetchImpl) {
  return get('provider_status?select=*&order=provider', fetchImpl);
}
