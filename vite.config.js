import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// Die App liegt in index.html + src/. Vite baut sie nach dist/ (für Vercel).
export default defineConfig({
  plugins: [tailwindcss()],
});
