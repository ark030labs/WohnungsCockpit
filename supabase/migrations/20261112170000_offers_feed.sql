-- Phase 2: zentraler Angebots-Feed.
--
-- offers         alle Angebote, die je gesehen wurden (verschwundene bleiben, gone_at gesetzt)
-- provider_runs  ein Eintrag pro Abruf und Anbieter (Protokoll + Grundlage der Statusseite)
-- ingest_run()   schreibt das Ergebnis eines Abrufs in einem Schritt (nur der Abruf darf das)
--
-- Lesen darf jeder (Anon-Key), schreiben nur die Edge Function `fetch-offers` mit Service-Key.

create table public.offers (
  id                 text primary key,            -- `${provider}:${externalId}`
  provider           text not null,
  external_id        text not null,
  url                text not null,
  title              text,
  street             text,
  postal_code        text,
  city               text,
  district           text,
  locality           text,
  rent_cold          numeric(10, 2),
  operating_costs    numeric(10, 2),
  heating_costs      numeric(10, 2),
  rent_warm          numeric(10, 2),
  rooms              numeric(4, 1),
  area               numeric(7, 2),
  floor              smallint,
  build_year         smallint,
  wbs_required       boolean,
  available_from     text,                        -- "YYYY-MM-DD", "sofort" oder null
  image_url          text,
  first_seen_at      timestamptz not null default now(),
  last_seen_at       timestamptz not null default now(),
  gone_at            timestamptz,                 -- null = aktuell online
  details_checked_at timestamptz,                 -- wann die Angebotsseite zuletzt gelesen wurde
  price_history      jsonb not null default '[]', -- [{at, rentCold, rentWarm}], nur bei Änderung
  updated_at         timestamptz not null default now()
);

create index offers_provider_idx on public.offers (provider);
create index offers_active_idx on public.offers (gone_at) where gone_at is null;

create table public.provider_runs (
  id           bigint generated always as identity primary key,
  provider     text not null,
  started_at   timestamptz not null,
  finished_at  timestamptz not null default now(),
  status       text not null check (status in ('ok', 'partial', 'blocked', 'error')),
  pages        int,
  listed       int,          -- Angebote laut Trefferliste(n)
  total_count  int,          -- Anzahl laut Anbieter, falls genannt
  new_offers   int,
  refreshed    int,          -- Angebotsseiten erneut gelesen
  gone         int,          -- als „nicht mehr verfügbar“ markiert
  pending      int,          -- neue Angebote, deren Seite erst im nächsten Abruf gelesen wird
  errors       jsonb not null default '[]'
);

create index provider_runs_provider_idx on public.provider_runs (provider, started_at desc);

alter table public.offers enable row level security;
alter table public.provider_runs enable row level security;

create policy "Angebote darf jeder lesen" on public.offers for select using (true);
create policy "Abrufprotokoll darf jeder lesen" on public.provider_runs for select using (true);

-- Statusseite: pro Anbieter letzter Abruf, letzter erfolgreicher Abruf, Anzahl aktueller Angebote.
create view public.provider_status with (security_invoker = true) as
select
  p.provider,
  last_run.started_at  as last_run_at,
  last_run.status      as last_status,
  last_ok.started_at   as last_ok_at,
  (select count(*) from public.offers o where o.provider = p.provider and o.gone_at is null) as active_offers
from (select distinct provider from public.provider_runs) p
cross join lateral (
  select started_at, status from public.provider_runs r
  where r.provider = p.provider order by started_at desc limit 1
) last_run
left join lateral (
  select started_at from public.provider_runs r
  where r.provider = p.provider and r.status = 'ok' order by started_at desc limit 1
) last_ok on true;

grant select on public.offers, public.provider_runs, public.provider_status to anon, authenticated;

-- Schreibt das Ergebnis eines Abrufs.
--   p_run      Protokoll-Eintrag (Felder wie provider_runs, camelCase)
--   p_seen     Kennungen aller Angebote, die in der Trefferliste standen
--   p_offers   vollständige Angebote (neu gelesen oder aus der Liste), Format wie lib/offer.js
--   p_complete true, wenn die Trefferliste sicher vollständig war → erst dann werden fehlende
--              Angebote als verschwunden markiert (ein halber Abruf darf nichts „verschwinden“ lassen)
create or replace function public.ingest_run(
  p_run jsonb,
  p_seen text[],
  p_offers jsonb,
  p_complete boolean
) returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_provider text := p_run ->> 'provider';
  v_now timestamptz := now();
  v_new int;
  v_gone int := 0;
begin
  select count(*) into v_new
  from jsonb_array_elements(p_offers) o
  where not exists (select 1 from public.offers x where x.id = o ->> 'id');

  insert into public.offers as t (
    id, provider, external_id, url, title, street, postal_code, city, district, locality,
    rent_cold, operating_costs, heating_costs, rent_warm, rooms, area, floor, build_year,
    wbs_required, available_from, image_url, details_checked_at, price_history
  )
  select
    o ->> 'id', o ->> 'provider', o ->> 'externalId', o ->> 'url', o ->> 'title',
    o ->> 'street', o ->> 'postalCode', o ->> 'city', o ->> 'district', o ->> 'locality',
    (o ->> 'rentCold')::numeric, (o ->> 'operatingCosts')::numeric,
    (o ->> 'heatingCosts')::numeric, (o ->> 'rentWarm')::numeric,
    (o ->> 'rooms')::numeric, (o ->> 'area')::numeric,
    (o ->> 'floor')::smallint, (o ->> 'buildYear')::smallint,
    (o ->> 'wbsRequired')::boolean, o ->> 'availableFrom', o ->> 'imageUrl',
    case when (o ->> 'detailsChecked')::boolean then v_now end,
    jsonb_build_array(jsonb_build_object('at', v_now, 'rentCold', o -> 'rentCold', 'rentWarm', o -> 'rentWarm'))
  from jsonb_array_elements(p_offers) o
  on conflict (id) do update set
    url = excluded.url,
    title = coalesce(excluded.title, t.title),
    street = coalesce(excluded.street, t.street),
    postal_code = coalesce(excluded.postal_code, t.postal_code),
    city = coalesce(excluded.city, t.city),
    district = coalesce(excluded.district, t.district),
    locality = coalesce(excluded.locality, t.locality),
    rent_cold = coalesce(excluded.rent_cold, t.rent_cold),
    operating_costs = coalesce(excluded.operating_costs, t.operating_costs),
    heating_costs = coalesce(excluded.heating_costs, t.heating_costs),
    rent_warm = coalesce(excluded.rent_warm, t.rent_warm),
    rooms = coalesce(excluded.rooms, t.rooms),
    area = coalesce(excluded.area, t.area),
    floor = coalesce(excluded.floor, t.floor),
    build_year = coalesce(excluded.build_year, t.build_year),
    wbs_required = coalesce(excluded.wbs_required, t.wbs_required),
    available_from = coalesce(excluded.available_from, t.available_from),
    image_url = coalesce(excluded.image_url, t.image_url),
    details_checked_at = coalesce(excluded.details_checked_at, t.details_checked_at),
    -- Mietänderung: neuen Eintrag anhängen, aber nur wenn sich ein bekannter Betrag geändert hat
    price_history = case
      when (excluded.rent_cold is not null and excluded.rent_cold is distinct from t.rent_cold)
        or (excluded.rent_warm is not null and excluded.rent_warm is distinct from t.rent_warm)
      then t.price_history || excluded.price_history
      else t.price_history
    end,
    updated_at = v_now;

  -- Alles in der Trefferliste: zuletzt gesehen jetzt, wieder online falls verschwunden
  update public.offers
  set last_seen_at = v_now, gone_at = null
  where provider = v_provider and id = any (p_seen);

  if p_complete then
    update public.offers
    set gone_at = v_now, updated_at = v_now
    where provider = v_provider and gone_at is null and not (id = any (p_seen));
    get diagnostics v_gone = row_count;
  end if;

  insert into public.provider_runs (
    provider, started_at, status, pages, listed, total_count,
    new_offers, refreshed, gone, pending, errors
  ) values (
    v_provider, (p_run ->> 'startedAt')::timestamptz, p_run ->> 'status',
    (p_run ->> 'pages')::int, (p_run ->> 'listed')::int, (p_run ->> 'totalCount')::int,
    v_new, (p_run ->> 'refreshed')::int, v_gone, (p_run ->> 'pending')::int,
    coalesce(p_run -> 'errors', '[]'::jsonb)
  );

  return jsonb_build_object('new', v_new, 'gone', v_gone);
end;
$$;

revoke execute on function public.ingest_run(jsonb, text[], jsonb, boolean) from public, anon, authenticated;
grant execute on function public.ingest_run(jsonb, text[], jsonb, boolean) to service_role;
