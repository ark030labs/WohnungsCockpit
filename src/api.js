// Liest den Angebots-Feed über die REST-Schnittstelle von Supabase (ohne Zusatzbibliothek).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const OFFER_COLUMNS = [
  'id', 'provider', 'url', 'title', 'street', 'postal_code', 'city', 'district', 'locality',
  'rent_cold', 'rent_warm', 'rooms', 'area', 'floor', 'build_year', 'wbs_required',
  'available_from', 'image_url', 'first_seen_at', 'price_history',
].join(',');

// Supabase liefert pro Anfrage höchstens 1000 Zeilen (max_rows) und schneidet still ab.
// Darum seitenweise laden, bis die Gesamtzahl aus Content-Range erreicht ist.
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

/**
 * Alle Zeilen einer Abfrage, Seite für Seite. Doppelte (Liste hat sich zwischen zwei Seiten
 * verschoben) werden über `id` zusammengeführt.
 * @returns {Promise<{ rows: object[], total: number }>}
 */
export async function getAll(path, { fetchImpl = fetch, pageSize = PAGE_SIZE } = {}) {
  const byId = new Map();
  let received = 0;
  let total = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await fetchImpl(`${SUPABASE_URL}/rest/v1/${path}`, {
      headers: {
        apikey: SUPABASE_KEY,
        Prefer: 'count=exact',
        'Range-Unit': 'items',
        Range: `${received}-${received + pageSize - 1}`,
      },
    });
    if (response.status === 416) break; // Bereich hinter dem Ende: fertig
    if (!response.ok) throw new Error(`Feed antwortet mit ${response.status}`);
    const rows = await response.json();
    total = parseTotal(response.headers.get('content-range')) ?? total;
    for (const row of rows) byId.set(row.id, row);
    received += rows.length;
    if (rows.length === 0 || (total !== null && received >= total)) break;
  }
  return { rows: [...byId.values()], total: total ?? byId.size };
}

/**
 * Alle aktuell verfügbaren Angebote (gone_at ist leer).
 * `missing` > 0 heißt: Der Server nennt mehr Angebote, als angekommen sind.
 */
export async function fetchOffers(options) {
  // id als zweiter Schlüssel: viele Angebote haben denselben first_seen_at (ein Abruf = ein
  // Zeitstempel). Ohne eindeutige Reihenfolge könnten Seitengrenzen Zeilen doppeln oder verschlucken.
  const { rows, total } = await getAll(
    `offers?select=${OFFER_COLUMNS}&gone_at=is.null&order=first_seen_at.desc,id.asc`, options,
  );
  return { offers: rows, total, missing: Math.max(0, total - rows.length) };
}

/** Pro Anbieter: letzter Abruf, letzter erfolgreicher Abruf, Zahl der aktuellen Angebote. */
export function fetchProviderStatus(fetchImpl) {
  return get('provider_status?select=*&order=provider', fetchImpl);
}
