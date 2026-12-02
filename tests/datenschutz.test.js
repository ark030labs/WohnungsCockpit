import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('Footer der App verlinkt die Datenschutzerklärung', () => {
  assert.match(read('index.html'), /<footer[\s\S]*href="\/datenschutz\.html"/);
});

test('Datenschutzseite wird mitgebaut', () => {
  assert.match(read('vite.config.js'), /datenschutz\.html/);
});

test('Datenschutzseite lädt nichts von fremden Servern', () => {
  const html = read('datenschutz.html');
  assert.doesNotMatch(html, /<(script|link|img)[^>]+(src|href)="https?:/i);
});

test('Die Seite nennt alle Dienste, die die App von außen anspricht', () => {
  const html = read('datenschutz.html');
  for (const name of ['Vercel', 'Supabase', 'localStorage', 'Cookies', 'Datenschutz und Informationsfreiheit']) {
    assert.ok(html.includes(name), `${name} fehlt`);
  }
  // Die CSP erlaubt außer der eigenen Seite nur Supabase (Daten) und https-Bilder (Anbieterfotos).
  const csp = JSON.parse(read('vercel.json')).headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value;
  const hosts = csp.match(/https:\/\/[^\s;]+/g) ?? [];
  assert.deepEqual(hosts.filter((h) => !h.endsWith('.supabase.co')), []);
});

test('Footer verlinkt den Quellcode auf GitHub, in neuem Tab ohne opener', () => {
  const footer = read('index.html').match(/<footer[\s\S]*?<\/footer>/)[0];
  assert.match(footer, /<a href="https:\/\/github\.com\/ark030labs\/WohnungsCockpit" target="_blank" rel="noopener noreferrer"/);
});
