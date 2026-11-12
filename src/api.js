// Liest den Angebots-Feed über die REST-Schnittstelle von Supabase (ohne Zusatzbibliothek).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const OFFER_COLUMNS = [
  'id', 'provider', 'url', 'title', 'street', 'postal_code', 'city', 'district', 'locality',
  'rent_cold', 'rent_warm', 'rooms', 'area', 'floor', 'build_year', 'wbs_required',
  'available_from', 'image_url', 'first_seen_at', 'price_history',
].join(',');

async function get(path) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPABASE_KEY },
  });
  if (!response.ok) throw new Error(`Feed antwortet mit ${response.status}`);
  return response.json();
}

/** Alle aktuell verfügbaren Angebote (gone_at ist leer). */
export function fetchOffers() {
  return get(`offers?select=${OFFER_COLUMNS}&gone_at=is.null&order=first_seen_at.desc`);
}

/** Pro Anbieter: letzter Abruf, letzter erfolgreicher Abruf, Zahl der aktuellen Angebote. */
export function fetchProviderStatus() {
  return get('provider_status?select=*&order=provider');
}
