-- Karenzzeit fürs Verschwinden + Hinweise im Abrufprotokoll.
--
-- Ein Angebot gilt erst als „nicht mehr verfügbar“, wenn es seit 2 Stunden in keiner vollständigen
-- Trefferliste mehr stand. Grund: Manche Trefferlisten wackeln (degewo: baugleiche Wohnungen an
-- einer Seitengrenze, eine erscheint doppelt, die andere fehlt). Ohne Karenz würden solche
-- Angebote ständig verschwinden und wieder auftauchen.

alter table public.provider_runs add column notes jsonb not null default '[]';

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
  v_grace interval := interval '2 hours';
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

  -- Verschwunden: nur nach vollständiger Liste und erst nach der Karenzzeit ohne Sichtung
  if p_complete then
    update public.offers
    set gone_at = v_now, updated_at = v_now
    where provider = v_provider and gone_at is null
      and not (id = any (p_seen)) and last_seen_at < v_now - v_grace;
    get diagnostics v_gone = row_count;
  end if;

  insert into public.provider_runs (
    provider, started_at, status, pages, listed, total_count,
    new_offers, refreshed, gone, pending, errors, notes
  ) values (
    v_provider, (p_run ->> 'startedAt')::timestamptz, p_run ->> 'status',
    (p_run ->> 'pages')::int, (p_run ->> 'listed')::int, (p_run ->> 'totalCount')::int,
    v_new, (p_run ->> 'refreshed')::int, v_gone, (p_run ->> 'pending')::int,
    coalesce(p_run -> 'errors', '[]'::jsonb), coalesce(p_run -> 'notes', '[]'::jsonb)
  );

  return jsonb_build_object('new', v_new, 'gone', v_gone);
end;
$$;

revoke execute on function public.ingest_run(jsonb, text[], jsonb, boolean) from public, anon, authenticated;
grant execute on function public.ingest_run(jsonb, text[], jsonb, boolean) to service_role;
