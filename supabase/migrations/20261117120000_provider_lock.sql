-- Sperre pro Anbieter: nie zwei Abrufe desselben Anbieters gleichzeitig (Zweitmeinung 17.11.).
--
-- pg_cron stößt den Abruf nur an und wartet nicht. Dauert ein Durchgang länger als der Takt,
-- liefe der nächste parallel los → doppelte Last beim Anbieter, genau das, was Sperren auslöst.
--
-- claim_run(provider, sekunden) → Kennung, wenn frei; null, wenn gerade ein Abruf läuft.
-- release_run(provider, kennung) gibt nur die eigene Sperre frei. Stürzt ein Abruf ab, läuft die
-- Sperre nach `sekunden` von selbst aus (Advisory Locks gehen hier nicht: die Edge Function spricht
-- über die REST-Schnittstelle, jede Anfrage kann eine andere Verbindung sein).

create table public.provider_locks (
  provider     text primary key,
  token        uuid not null,
  locked_until timestamptz not null
);

alter table public.provider_locks enable row level security;
-- Keine Richtlinie: anon/authenticated sehen und ändern nichts. Zusätzlich die Rechte entziehen.
revoke all on public.provider_locks from anon, authenticated;

create or replace function public.claim_run(p_provider text, p_seconds int) returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_token uuid;
begin
  insert into public.provider_locks as l (provider, token, locked_until)
  values (p_provider, gen_random_uuid(), now() + make_interval(secs => p_seconds))
  on conflict (provider) do update
    set token = excluded.token, locked_until = excluded.locked_until
    where l.locked_until < now()
  returning token into v_token;
  return v_token; -- null: Sperre gehört gerade einem anderen Abruf
end;
$$;

create or replace function public.release_run(p_provider text, p_token uuid) returns void
language sql
set search_path = ''
as $$
  delete from public.provider_locks where provider = p_provider and token = p_token;
$$;

revoke execute on function public.claim_run(text, int) from public, anon, authenticated;
revoke execute on function public.release_run(text, uuid) from public, anon, authenticated;
grant execute on function public.claim_run(text, int) to service_role;
grant execute on function public.release_run(text, uuid) to service_role;
