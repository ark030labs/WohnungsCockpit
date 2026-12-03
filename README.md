# WohnungsCockpit

> **In English:** WohnungsCockpit is a free, open-source web app for people looking for a flat in Berlin.
> It automatically collects the current listings of Berlin's seven state-owned housing companies
> (degewo, WBM, Gewobag, GESOBAU, HOWOGE, berlinovo, STADT UND LAND) and ranks them against your own
> search profile (rent, rooms, districts, WBS housing permit and more), explaining for every criterion
> why a flat fits or not. No account, no tracking: your profile and notes stay in your browser, and you
> always apply directly with the landlord. Built with vanilla JavaScript, Vite and Tailwind; the feed
> runs on Supabase Edge Functions with one parser per provider.
>
> Try it: https://wohnungs-cockpit.vercel.app/

Eine kostenlose, quelloffene Web-App für Wohnungssuchende in Berlin.

WohnungsCockpit sammelt automatisch die aktuellen Angebote der landeseigenen Wohnungsunternehmen
(degewo, WBM, Gewobag, GESOBAU, HOWOGE, berlinovo, STADT UND LAND). Nach deinem eigenen Suchprofil
zeigt es dir, welche Wohnungen **passen**, **teilweise passen** oder **nicht passen**, und erklärt
das für jedes Kriterium.

- Kein Konto nötig
- Deine Suchkriterien und Notizen bleiben in deinem Browser, nicht auf einem Server
- Kein automatischer Bewerbungsversand: Du bewirbst dich immer selbst beim Anbieter

## So funktioniert's

Online: https://wohnungs-cockpit.vercel.app/

Eine Supabase Edge Function (`supabase/functions/fetch-offers`) ruft die Anbieter regelmäßig ab und
schreibt in die Tabelle `offers`. Tabellen, Abruf-Regeln und Zeitplan stehen in `supabase/migrations/`,
die Abruf-Logik in `lib/crawl.js`, ein Parser pro Anbieter in `providers/`.

Die App (`index.html` und `src/`, gebaut mit Vite und Tailwind) liest die Angebote direkt aus dem Feed,
nur lesend, und zeigt sie als mobile Liste. Gefiltert und bewertet wird erst im Browser.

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

Die Ortsteil-Grenzen in `lib/berlin-ortsteile-geo.js` stammen aus dem Geoportal Berlin (ALKIS
Ortsteile, aufbereitet von der Technologiestiftung Berlin), Datenlizenz Deutschland – Zero –
Version 2.0. Neu erzeugen mit `node tools/build-ortsteile.mjs`.
