// Kleine Bausteine für die Edge Function `fetch-offers`, hier statt in index.ts, damit sie mit
// `node --test` prüfbar sind. Läuft in Node und in Supabase (Deno): keine Node-Importe.

/** Kürzer ist zu leicht zu erraten; die Funktion verweigert dann jeden Abruf. */
export const MIN_SECRET_LENGTH = 32;

/** Supabase liefert pro Anfrage höchstens 1000 Zeilen (Standard „Max rows“ der API). */
export const PAGE_SIZE = 1000;

/** Notbremse: so viele Angebote hat kein Anbieter; mehr heißt, die Schleife hängt. */
export const MAX_ROWS = 50_000;

/** Vergleich ohne früh abzubrechen, damit die Antwortzeit nichts über das Geheimnis verrät. */
function sameText(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ (y[i] ?? 0);
  return diff === 0;
}

/**
 * Prüft das Geheimnis aus dem Header gegen `CRON_SECRET`.
 * → `{ ok: true }` oder `{ ok: false, status, error }`.
 * Fehlt `CRON_SECRET` oder ist es zu kurz, ist das ein Einrichtungsfehler (500, laut im Log),
 * kein „nicht erlaubt“ – sonst sieht es aus wie ein falscher Aufruf und fällt keinem auf.
 */
export function checkCronSecret(configured, sent) {
  if (!configured) {
    return { ok: false, status: 500, error: "CRON_SECRET ist nicht gesetzt" };
  }
  if (configured.length < MIN_SECRET_LENGTH) {
    return {
      ok: false,
      status: 500,
      error: `CRON_SECRET ist zu kurz (${configured.length} Zeichen, mindestens ${MIN_SECRET_LENGTH})`,
    };
  }
  if (typeof sent !== "string" || !sameText(configured, sent)) {
    return { ok: false, status: 401, error: "nicht erlaubt" };
  }
  return { ok: true };
}

/**
 * Liest alle Zeilen seitenweise. `fetchPage(from, to)` liefert `{ data, error }` wie supabase-js
 * mit `.range(from, to)`; die Abfrage muss eindeutig sortiert sein (z. B. nach `id`).
 * Hört erst bei einer leeren Seite auf: kappt der Server kleiner als `pageSize`, fehlt so nichts.
 * Wirft bei einem Fehler oder wenn mehr als `maxRows` Zeilen kommen.
 */
export async function fetchAllPages(fetchPage, { pageSize = PAGE_SIZE, maxRows = MAX_ROWS } = {}) {
  const rows = [];
  for (;;) {
    const from = rows.length;
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throw new Error(error.message ?? String(error));
    if (!data || data.length === 0) return rows;
    rows.push(...data);
    if (rows.length > maxRows) throw new Error(`mehr als ${maxRows} Zeilen – Abbruch`);
  }
}
