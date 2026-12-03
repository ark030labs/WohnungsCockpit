import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../supabase/migrations/', import.meta.url);
const migrations = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()
  .map((name) => ({ name, sql: readFileSync(new URL(name, dir), 'utf8').replace(/--.*$/gm, '') }));

test('jede Funktion in public sperrt sich in ihrer Migration selbst für public, anon und authenticated', () => {
  let count = 0;
  for (const { name, sql } of migrations) {
    for (const [, fn] of sql.matchAll(/create\s+(?:or\s+replace\s+)?function\s+public\.(\w+)\s*\(/gi)) {
      count += 1;
      const revoke = new RegExp(`revoke\\s+execute\\s+on\\s+function\\s+public\\.${fn}\\s*\\([^)]*\\)\\s+from\\s+([^;]+);`, 'i')
        .exec(sql);
      assert.ok(revoke, `${name}: ${fn} ohne „revoke execute … from public, anon, authenticated“`);
      const roles = revoke[1].split(',').map((r) => r.trim().toLowerCase());
      for (const role of ['public', 'anon', 'authenticated']) {
        assert.ok(roles.includes(role), `${name}: ${fn} bleibt für ${role} ausführbar`);
      }
    }
  }
  assert.ok(count >= 4, 'keine Funktionen gefunden – Muster kaputt?');
});

test('neue Funktionen sind global nicht für PUBLIC ausführbar (nicht nur „in schema public“)', () => {
  const global = migrations.some(({ sql }) =>
    /alter\s+default\s+privileges\s+revoke\s+execute\s+on\s+functions\s+from\s+public\s*;/i.test(sql));
  assert.ok(global);
});
