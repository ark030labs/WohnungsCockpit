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

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

/** Seite nochmal lesen, wenn sie beim letzten Mal unvollständig war – frühestens nach … */
export const RETRY_INCOMPLETE_AFTER_MS = 30 * MINUTE;
/** … und nur in der ersten Woche (danach fehlt die Angabe wohl wirklich). */
export const RETRY_INCOMPLETE_FOR_MS = 7 * DAY;

/**
 * Bekannte Angebote → Map Kennung → Zeitpunkt der zuletzt gelesenen Angebotsseite (ms) oder null.
 * null heißt für crawlProvider „noch nie gelesen“, die Seite kommt dann im nächsten Durchgang dran.
 *
 * Unvollständig gelesene Angebote (keine Miete oder keine Adresse) gelten nach
 * RETRY_INCOMPLETE_AFTER_MS wieder als ungelesen. Hintergrund: degewo stellt neue Angebote
 * manchmal online, bevor Kosten und Adresse gefüllt sind (2026-12-02: zwei Angebote ohne Miete,
 * die Seite hatte sie einen Tag später). Ohne das würde erst die tägliche Auffrischung sie holen,
 * und die liest pro Durchgang nur 2–3 Seiten.
 *
 * @param {{ id: string, details_checked_at: string|null, first_seen_at?: string|null,
 *   rent_cold?: number|null, rent_warm?: number|null, postal_code?: string|null }[]} rows
 * @param {number} now
 * @returns {Map<string, number|null>}
 */
export function knownOffers(rows, now) {
  const known = new Map();
  for (const row of rows) {
    const checked = row.details_checked_at ? Date.parse(row.details_checked_at) : null;
    const firstSeen = row.first_seen_at ? Date.parse(row.first_seen_at) : checked;
    const incomplete = (row.rent_warm == null && row.rent_cold == null) || row.postal_code == null;
    const retry = incomplete && checked !== null
      && now - checked >= RETRY_INCOMPLETE_AFTER_MS
      && firstSeen !== null && now - firstSeen < RETRY_INCOMPLETE_FOR_MS;
    known.set(row.id, retry ? null : checked);
  }
  return known;
}
