// Supabase Edge Function: ruft die Suchseiten aller Anbieter aus der Cloud ab (Machbarkeitstest).
import { probeAll } from "./probe.mjs";

Deno.serve(async () => {
  const results = await probeAll();
  return new Response(
    JSON.stringify({ ranAt: new Date().toISOString(), from: "supabase", results }, null, 2),
    { headers: { "content-type": "application/json; charset=utf-8" } },
  );
});
