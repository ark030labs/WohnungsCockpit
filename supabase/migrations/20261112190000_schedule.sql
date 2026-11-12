-- Zeitplan: pg_cron ruft für jeden Anbieter die Edge Function `fetch-offers` auf (über pg_net).
--
-- Vorher einmalig (nicht im Repo, weil geheim) zwei Einträge im Vault anlegen:
--   select vault.create_secret('https://<ref>.supabase.co', 'project_url');
--   select vault.create_secret('<derselbe Wert wie CRON_SECRET der Funktion>', 'cron_secret');
--
-- Takt pro Anbieter, Minuten versetzt, damit nicht alles gleichzeitig läuft. Richtschnur: wie
-- viele Abrufe kostet ein Durchgang ohne neue Angebote?
--   alle 3 Min.:  STADT UND LAND, HOWOGE (je 1 JSON-Abruf), WBM (1 Trefferseite)
--   alle 5 Min.:  Gewobag (6 Seiten), GESOBAU (4 Seiten), degewo (12 Seiten)
--   alle 15 Min.: berlinovo (14 Seiten, Firewall sperrt bei vielen Abrufen)
-- Nach ein paar Tagen ohne 429/Sperre in provider_runs kann man vorsichtig verkürzen.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.trigger_fetch(p_provider text) returns bigint
language sql
security definer
set search_path = ''
as $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/fetch-offers?provider=' || p_provider,
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    timeout_milliseconds := 150000
  );
$$;

revoke execute on function public.trigger_fetch(text) from public, anon, authenticated;

select cron.schedule('fetch-stadtundland', '0-59/3 * * * *',  $$select public.trigger_fetch('stadtundland')$$);
select cron.schedule('fetch-howoge',       '1-59/3 * * * *',  $$select public.trigger_fetch('howoge')$$);
select cron.schedule('fetch-wbm',          '2-59/3 * * * *',  $$select public.trigger_fetch('wbm')$$);
select cron.schedule('fetch-degewo',       '0-59/5 * * * *',  $$select public.trigger_fetch('degewo')$$);
select cron.schedule('fetch-gewobag',      '1-59/5 * * * *',  $$select public.trigger_fetch('gewobag')$$);
select cron.schedule('fetch-gesobau',      '3-59/5 * * * *',  $$select public.trigger_fetch('gesobau')$$);
select cron.schedule('fetch-berlinovo',    '7-59/15 * * * *', $$select public.trigger_fetch('berlinovo')$$);

-- Aufräumen: Abrufprotokoll 30 Tage, Protokolle von pg_cron/pg_net 7 Tage
select cron.schedule('cleanup-logs', '17 3 * * *', $$
  delete from public.provider_runs where started_at < now() - interval '30 days';
  delete from cron.job_run_details where end_time < now() - interval '7 days';
$$);
