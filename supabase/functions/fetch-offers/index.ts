// Supabase Edge Function: ein Abruf-Durchgang für einen Anbieter, Ergebnis in die Datenbank.
//
// Aufruf (durch den Zeitplan, siehe supabase/migrations/*_schedule.sql):
//   POST /functions/v1/fetch-offers?provider=degewo   Header  x-cron-secret: <CRON_SECRET>
//
// Ohne das Geheimnis passiert nichts – sonst könnte jeder mit dem öffentlichen Anon-Key die
// Anbieter über uns mit Abrufen fluten.

import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import { crawlProvider, PROVIDERS } from "../../../lib/crawl.js";

// Sperre pro Anbieter: länger als ein Durchgang (Zeitbudget 100 s, bisher längster Lauf 106 s),
// aber kürzer als der kürzeste Takt (3 Min.) – eine liegengebliebene Sperre kostet so
// höchstens den Lauf, der ohnehin parallel gestartet wäre.
const LOCK_SECONDS = 170;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

Deno.serve(async (request) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || request.headers.get("x-cron-secret") !== secret) {
    return json({ error: "nicht erlaubt" }, 401);
  }

  const key = new URL(request.url).searchParams.get("provider") ?? "";
  const provider = (PROVIDERS as Record<string, { name: string; pauseAfterBlock: number }>)[key];
  if (!provider) return json({ error: `unbekannter Anbieter: ${key}`, possible: Object.keys(PROVIDERS) }, 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  // Nach einer Sperre eine Weile in Ruhe lassen statt weiter anzuklopfen
  const { data: lastRun, error: lastRunError } = await db
    .from("provider_runs")
    .select("status, started_at")
    .eq("provider", provider.name)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lastRunError) return json({ error: lastRunError.message }, 500);
  if (lastRun?.status === "blocked" && Date.now() - Date.parse(lastRun.started_at) < provider.pauseAfterBlock) {
    return json({ provider: provider.name, skipped: "Pause nach Sperre", since: lastRun.started_at });
  }

  // Nie zwei Abrufe desselben Anbieters gleichzeitig (Migration *_provider_lock.sql).
  const { data: token, error: claimError } = await db.rpc("claim_run", {
    p_provider: provider.name,
    p_seconds: LOCK_SECONDS,
  });
  if (claimError) return json({ error: claimError.message }, 500);
  if (!token) return json({ provider: provider.name, skipped: "läuft bereits" });

  try {
    return await runCrawl(db, key, provider.name);
  } finally {
    // Schlägt das fehl, läuft die Sperre nach LOCK_SECONDS von selbst aus.
    await db.rpc("release_run", { p_provider: provider.name, p_token: token });
  }
});

async function runCrawl(db: SupabaseClient, key: string, providerName: string) {
  const { data: rows, error: knownError } = await db
    .from("offers")
    .select("id, details_checked_at, gone_at")
    .eq("provider", providerName)
    .range(0, 4999);
  if (knownError) return json({ error: knownError.message }, 500);
  const known = new Map(rows.map((row) => [row.id, row.details_checked_at ? Date.parse(row.details_checked_at) : null]));
  const activeCount = rows.filter((row) => row.gone_at === null).length;

  const result = await crawlProvider(key, { known, activeCount });

  const { data: ingest, error: ingestError } = await db.rpc("ingest_run", {
    p_run: result.run,
    p_seen: result.seen,
    p_offers: result.offers,
    p_complete: result.complete,
  });
  if (ingestError) return json({ error: ingestError.message, run: result.run }, 500);

  return json({ ...result.run, ...ingest, offersWritten: result.offers.length, complete: result.complete });
}
