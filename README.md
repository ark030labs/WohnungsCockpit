# WohnungsCockpit

Eine kostenlose, quelloffene Web-App für Wohnungssuchende in Berlin.

WohnungsCockpit sammelt automatisch die aktuellen Angebote der landeseigenen Wohnungsunternehmen
(degewo, WBM, Gewobag, GESOBAU, HOWOGE, berlinovo, STADT UND LAND). Nach deinem eigenen Suchprofil
zeigt es dir, welche Wohnungen **passen**, **teilweise passen** oder **nicht passen**, und erklärt
das für jedes Kriterium.

- Kein Konto nötig
- Deine Suchkriterien und Notizen bleiben in deinem Browser, nicht auf einem Server
- Kein automatischer Bewerbungsversand: Du bewirbst dich immer selbst beim Anbieter

## Stand

Das Projekt ist ganz am Anfang. Was geplant ist und in welcher Reihenfolge, steht in der
[ROADMAP](ROADMAP.md).

Der zentrale Angebots-Feed läuft bereits: Eine Supabase Edge Function (`supabase/functions/fetch-offers`)
ruft die Anbieter regelmäßig ab und schreibt in die Tabelle `offers`. Tabellen, Abruf-Regeln und
Zeitplan stehen in `supabase/migrations/`, die Abruf-Logik in `lib/crawl.js`.

Die App selbst (Phase 3) entsteht gerade: `index.html` und `src/`, gebaut mit Vite und Tailwind.
Sie liest die Angebote direkt aus dem Feed (nur lesend) und zeigt sie als mobile Liste.

## App lokal starten

Voraussetzung: [Node.js](https://nodejs.org) ab Version 20.

```
npm install
npm run dev
```

Dann im Browser http://localhost:5173 öffnen. `npm run build` erzeugt die fertige Seite in `dist/`.

## Tests

Für die Tests muss nichts installiert werden.

```
npm test
```

Testlauf gegen die echten Seiten (ruft alle aktuellen Angebote ab, dauert einige Minuten):

```
node tools/run-all.mjs
```

## Lizenz

[MIT](LICENSE)
