# CLAUDE.md

Landkarte der Codebase: was wo liegt, wie man es startet, welche Regeln gelten. Kein Projekttagebuch:
Status, Phasen und Pläne stehen nicht in diesem Repo (lokal in `.intern/`, eigenes privates Repo).

## Überblick

Zwei Hälften, die nur über die Tabelle `offers` in Supabase verbunden sind:

1. **Feed (Server):** pg_cron ruft pro Anbieter die Edge Function `fetch-offers` auf. Sie liest
   Trefferliste + neue Angebotsseiten (`lib/crawl.js` + `providers/*`) und schreibt per `ingest_run()`.
2. **App (Browser):** `index.html` + `src/`, Vanilla JS (ES-Module), Vite 8, Tailwind 4. Liest den Feed
   nur lesend per REST, bewertet im Browser. Nutzerdaten (Profil, Markierungen) nur in localStorage.

Hosting: Vercel, Auto-Deploy von `main`, Build = `npm test && npm run build` (rote Tests = kein Deploy).

## Was liegt wo

| Pfad | Inhalt |
|---|---|
| `providers/<anbieter>.js` | Ein Parser pro Anbieter (degewo, wbm, gewobag, gesobau, howoge, stadtundland, berlinovo). Exportiert `PROVIDER`, `parseSearchPage`/`parseSearchList`, `parseDetailPage`, `externalIdFromUrl` |
| `lib/crawl.js` | Ablauf eines Abrufs; `PROVIDERS` = Registrierung + Takt/Pausen pro Anbieter, `isListComplete`, `chooseDetails` |
| `lib/offer.js` | Einheitliches Angebotsformat `createOffer`/`OFFER_FIELDS`, `mergeOffers` |
| `lib/parse-helpers.js` | Gemeinsame Parse-Funktionen (Geld, Zimmer, Etage, Adresse, HTML→Text, Links) |
| `lib/berlin-areas*.js` | PLZ → Ortsteil → Bezirk (`resolveArea`) |
| `lib/dedupe.js` | Doppelte Angebote erkennen |
| `lib/edge-guards.js` | Secret-Prüfung + seitenweises Lesen für die Edge Function (hier, damit testbar) |
| `supabase/functions/fetch-offers/index.ts` | Edge Function (Deno), bündelt `lib/` + `providers/` |
| `supabase/migrations/` | Tabellen, RLS/Rechte, Zeitplan (`*_schedule.sql`), Sperre pro Anbieter |
| `supabase/config.toml` | Nur `verify_jwt = false` für `fetch-offers` (Schutz über Header `x-cron-secret`) |
| `src/main.js` | Einstieg der App: laden, bewerten, auf Bereiche verteilen, rendern |
| `src/api.js` / `src/config.js` | Feed per REST (seitenweise mit Fortsetzungswert, max. 1000 Zeilen pro Anfrage) / URL + publishable Key (darf nur lesen) |
| `src/match.js` | Bewertung nach Suchprofil: Stufen egal/Wunsch/wichtig/Muss, „knapp daneben“ |
| `src/profile.js` | Suchprofil in localStorage |
| `src/marks.js` | Bereiche Neu/Gemerkt/Aussortiert/Beworben in localStorage |
| `src/viewed.js` | „angeschaut …“ + Nachfrage „Hast du dich beworben?“ |
| `src/onboarding.js` / `onboarding-sheet.js` | Einstieg in 3 Schritten: Logik / Oberfläche |
| `src/filter-sheet.js` | Filterfeld (`<dialog>`, von unten) |
| `src/offer-card.js`, `src/format.js`, `src/dom.js` | Karte, Anzeige-Formatierung, `el()`-Helfer |
| `src/i18n.js` + `src/i18n/<sprache>.js` | Sprachen der Oberfläche: `t(key, vars)`, Mehrzahl per `Intl.PluralRules`, Wahl in localStorage, sonst Browsersprache. `de.js` = Standard und Rückfall, andere Sprachen lazy geladen. Arabisch = `dir="rtl"` |
| `src/language-select.js` | Sprachumschalter (Kopfzeile + Einstieg), lädt nach der Wahl die Seite neu |
| `src/applications-table.js`, `src/xlsx.js`, `src/export-xlsx.js` | Excel-Export der Bewerbungen (eigener .xlsx-Schreiber, lazy geladen) |
| `src/style.css` | Tailwind-Einstieg |
| `datenschutz.html` | Datenschutzseite (bei neuen externen Diensten mitziehen) |
| `vercel.json` | Build, Sicherheits-Header, CSP |
| `tests/*.test.js` | `node:test`, ein File pro Modul; Parser-Tests gegen `tests/fixtures/<anbieter>/` (echte gespeicherte Seiten) |
| `tools/run-all.mjs` | Alle Parser gegen die echten Seiten (`node tools/run-all.mjs [anbieter…] [--out=x.json]`) |
| `tools/probe*.mjs` | Erreichbarkeitstest der Anbieter |

## Befehle

```
npm test                 # alle Tests, ohne Netz
node --test tests/match.test.js   # einzelne Datei
npm run dev              # http://localhost:5173 (launch.json: „app“, „app-handy“ mit --host)
npm run build            # → dist/
npm run preview          # dist/ mit denselben Headern/CSP wie Vercel, Port 4173
```

Supabase-CLI: `db push` und `db query` **immer mit `--remote`** (sonst zielt die CLI auf einen lokalen
Stack und scheitert). `npx supabase db push --remote --yes`,
`npx supabase db query --remote --read-only "select * from public.provider_status"`.
Function-Deploy: `npx supabase functions deploy fetch-offers --no-verify-jwt --use-api --yes`.

## Konventionen

- **Unbekannt ist `null`**, nie 0, nie leerer Text, nie geraten. Bewertung zeigt dann „unklar, prüfen“.
- `lib/` und `providers/` laufen in Node, Browser und Deno: keine Node-Importe, keine Pakete, nur `fetch`/Regex.
- Logik ohne DOM in eigene Module (testbar); DOM-Teile heißen `*-sheet.js`/`offer-card.js`.
- Fremder Text nur per `textContent` (`el()` in `src/dom.js`), nie als HTML. Links über `safeUrl`.
- Filter nur auf Felder, die die Parser zuverlässig liefern, keine Stichwortsuche im Freitext.
- Neue externe Quelle (Schrift, Skript, API) → CSP in `vercel.json` freigeben + `datenschutz.html`.
- Schreiben in die DB nur Service-Rolle; anon/authenticated haben nur SELECT. Neue Tabellen in einer Migration absichern.
- Neue Funktion in `public`: in derselben Migration `revoke execute … from public, anon, authenticated`
  (+ `grant … to service_role`, falls die Edge Function sie braucht). `tests/migrations.test.js` prüft das.
- Neuer Anbieter: Parser in `providers/`, in `PROVIDERS` (`lib/crawl.js`) eintragen, Fixtures + Test, Zeitplan-Migration.
- Aufruf-Key ist klein (`?provider=gewobag`, Keys von `PROVIDERS`), in `provider_runs` steht aber `PROVIDER` aus dem
  Parser, case-sensitive (`Gewobag`, `HOWOGE`, `STADT UND LAND`, `berlinovo`).
- `parseAddress` ist in Fließtext unzuverlässig: Adressen möglichst aus Feldern/JSON des Anbieters.
- Code, Kommentare und Commits auf Deutsch. Oberflächentexte nie direkt in den Code: Schlüssel in
  `src/i18n/de.js` anlegen und in allen Sprachdateien ergänzen (`tests/i18n.test.js` prüft gleiche Schlüssel
  und Platzhalter). Anbieterdaten (Titel, Adressen, Bezirke), Datenschutzseite und Excel-Export bleiben deutsch.
- Für Arabisch (rechts nach links) logische Tailwind-Klassen nehmen: `ms-`/`me-`/`text-end` statt `ml-`/`mr-`/`text-right`.
- Dieses Repo ist öffentlich: keine Pläne, Session-Notizen, Zweitmeinungen oder Secrets hier.
