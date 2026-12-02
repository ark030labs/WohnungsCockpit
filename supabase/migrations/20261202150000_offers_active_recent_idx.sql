-- Index für die Listenabfrage der App: nur aktuelle Angebote, neueste zuerst.
--
-- Die App fragt `gone_at is null order by first_seen_at desc, id asc` ab (src/api.js). Der alte
-- Teilindex auf `gone_at` fand zwar die Zeilen, sortiert wurde danach aber jedes Mal im Speicher.
-- Dieser Index liefert die Zeilen schon in der richtigen Reihenfolge und ersetzt den alten.

create index if not exists offers_active_recent_idx
  on public.offers (first_seen_at desc, id asc)
  where gone_at is null;

drop index if exists public.offers_active_idx;
