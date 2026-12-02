import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('fetch-offers läuft ohne JWT-Prüfung am Gateway (Schutz über x-cron-secret)', () => {
  const config = read('supabase/config.toml');
  assert.match(config, /\[functions\.fetch-offers\][^[]*verify_jwt\s*=\s*false/);
});

test('Index für die Listenabfrage passt zur Sortierung der App', () => {
  const api = read('src/api.js');
  const migration = read('supabase/migrations/20261202150000_offers_active_recent_idx.sql');
  assert.match(api, /gone_at=is\.null&order=first_seen_at\.desc,id\.asc/);
  assert.match(migration, /\(first_seen_at desc, id asc\)\s*where gone_at is null/);
});
