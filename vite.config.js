import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// Die App liegt in index.html + src/. Vite baut sie nach dist/ (für Vercel).
// `npm run preview` zeigt dist/ mit denselben Sicherheits-Headern wie Vercel (aus vercel.json),
// damit sich z. B. die Content-Security-Policy vor dem Hochladen prüfen lässt.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'));
const headers = Object.fromEntries(vercel.headers.flatMap((rule) => rule.headers).map((h) => [h.key, h.value]));

export default defineConfig({
  plugins: [tailwindcss()],
  preview: { headers },
});
