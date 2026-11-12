-- Öffentliche Rollen dürfen nur lesen – zweite Schutzschicht neben RLS.
--
-- Supabase gibt anon/authenticated auf neue Tabellen standardmäßig ALLE Rechte. RLS ohne
-- Schreib-Richtlinie blockiert Insert/Update/Delete zwar schon, aber
--   - TRUNCATE prüft RLS nicht (über die REST-API nicht erreichbar, trotzdem nicht offenlassen),
--   - eine versehentlich zu weite Richtlinie später würde sofort Schreiben erlauben.
-- Darum die Rechte selbst entziehen: Schreiben geht nur noch über ingest_run (service_role).

revoke insert, update, delete, truncate, references, trigger
  on public.offers, public.provider_runs, public.provider_status
  from anon, authenticated;

-- Auch für künftige Tabellen/Funktionen in public: standardmäßig nur lesen bzw. nicht ausführen
alter default privileges in schema public
  revoke insert, update, delete, truncate, references, trigger on tables from anon, authenticated;
alter default privileges in schema public
  revoke execute on functions from anon, authenticated, public;
