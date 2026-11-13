# Roadmap: WohnungsCockpit

Stand: 2026-11-12 – Phase 0 und Phase 1 abgeschlossen: Parser für alle 7 Anbieter (`providers/`),
einheitliches Angebotsformat mit Bezirk/Ortsteil aus der Postleitzahl, Duplikat-Erkennung, Tests
und ein Testlauf über alle aktuellen Angebote (`node tools/run-all.mjs`).
Phase 2 läuft seit 12.11. abends: Tabellen `offers`/`provider_runs`, Abruf `fetch-offers` pro Anbieter
per Zeitplan (3/5/15 Min.), Statusübersicht als View `provider_status`. Testwoche bis ca. 19.11.
Phase 3 hat parallel begonnen: Vite + Tailwind, mobile Angebotsliste aus dem Feed (sortierbar,
Stand der Anbieter unten auf der Seite), Filterfeld mit den vier Stufen und Live-Trefferzahl,
Bewertung mit Begründung auf jeder Karte (`src/match.js`). Balkon, Aufzug und Vertragsart fehlen
noch, weil die Parser sie (noch) nicht auslesen.

## Ziel

Eine kostenlose, quelloffene Web-App für Wohnungssuchende in Berlin. Sie sammelt automatisch alle
aktuellen Angebote der landeseigenen Wohnungsunternehmen (degewo, WBM, Gewobag, GESOBAU, HOWOGE,
berlinovo, STADT UND LAND) und zeigt jedem Nutzer nach seinem eigenen Suchprofil an, was **passt**,
**teilweise passt** oder **nicht passt** – mit nachvollziehbarer Begründung pro Kriterium.
Kein Konto nötig, keine persönlichen Daten auf dem Server, kein automatischer Bewerbungsversand.

## Grundsatzentscheidungen

| Thema | Entscheidung | Warum |
|---|---|---|
| Name | WohnungsCockpit | Arbeitstitel, später änderbar |
| Lizenz | MIT | Jeder darf den Code nutzen und verbessern; einfachste Open-Source-Lizenz |
| Datenbank + Abruf | Supabase (Postgres, Edge Functions, pg_cron) | Kostenlos für den Anfang, kann minütlich zeitgesteuert laufen |
| App-Hosting | Vercel (statische Seite) | Kostenlos, einfach; der kostenlose Plan kann Zeitpläne aber nur 1x täglich – deshalb läuft der Abruf bei Supabase |
| Frontend | Vanilla JS (ES-Module) + Tailwind CSS, gebaut mit Vite | Siehe unten |
| Nutzerdaten | Nur im Browser (localStorage/IndexedDB) | Kein Login, kein Datenschutzrisiko; Sichern/Wiederherstellen als Datei |
| Ausweichlösung für den Abruf | GitHub Actions (Zeitplan) | Falls Supabase-Funktionen an Grenzen stoßen |

### Warum Vanilla JS + Tailwind (und nicht Preact)

Beides würde funktionieren. Ausschlaggebend:
- Die App ist klein (Filterseite, Kartenliste, vier Bereiche) – ein Framework bringt hier wenig.
- Kein Framework heißt: keine Framework-Updates, die das Projekt in ein paar Jahren brechen.
- Vanilla JS kann praktisch jeder lesen, der Webentwicklung kann – das senkt die Hürde für
  Mithelfer.
- Viele kleine Dateien mit je einer Aufgabe statt einer großen Datei.
- Tailwind ist nur für das Aussehen zuständig und macht ein einheitliches, mobiles Design leichter.
  Vite baut Tailwind und die Dateien für Vercel zusammen.
- Pflicht in Vanilla JS: Text von fremden Webseiten immer sicher einfügen (`textContent` bzw.
  Escaping), nie ungeprüft als HTML.

## Bekannte Risiken (früh prüfen)

1. **Anbieter sperren Cloud-Server**: Vom eigenen PC klappt der Abruf, aus einem Rechenzentrum
   vielleicht nicht bei allen. → Erster Test in Phase 0 (bestanden). Aber: Zu viele Abrufe hintereinander
   bremsen manche Anbieter aus (HOWOGE: „zu viele Anfragen“, berlinovo: Firewall-Sperrseite).
   → Langsam abrufen und Angebotsseiten nur für neue Angebote laden (Phase 2).
2. **Anbieter bauen ihre Seiten um**: Parser brechen. → Ein Parser pro Datei, Tests mit gespeicherten
   Beispielseiten, Statusseite.
3. **Rechtliches** (keine Rechtsberatung): Impressum/Datenschutzerklärung für die öffentliche Seite;
   nur Eckdaten + Link zum Original zeigen; Nutzungsbedingungen der Anbieter beachten.
4. **Lokale Daten können verloren gehen** (Browserdaten gelöscht). → Sichern/Wiederherstellen als Datei.

## Phasen

### Phase 0 – Grundgerüst und Machbarkeit
- Repo mit README, ROADMAP, MIT-Lizenz und `.gitignore`
- Supabase-Projekt anlegen
- **Machbarkeitstest:** Eine Supabase Edge Function ruft die Suchseiten aller 7 Anbieter ab
- **Fertig, wenn:** klar ist, welche Anbieter aus der Cloud erreichbar sind (und für die anderen ein Plan B steht)

### Phase 1 – Ein Anbieter pro Datei
- `providers/degewo.js`, `providers/wbm.js`, … – jede Datei kann genau zwei Dinge:
  Angebotslinks auf der Suchseite finden, und ein einzelnes Angebot auslesen
- Gemeinsame Hilfsfunktionen (Geldbeträge, Zimmer, Fläche, Datum, Adresse) in `lib/parse-helpers.js`
- Einheitliches Angebotsformat: Adresse, PLZ, Bezirk/Ortsteil, Kalt-/Warmmiete, Zimmer, m², Etage,
  Baujahr, WBS, frei ab, Foto, Link
- Parser nur mit `fetch` + Text/Regex, ohne Node-spezifische Pakete (damit sie in Supabase/Deno laufen)
- Tests mit gespeicherten Beispielseiten pro Anbieter (`tests/fixtures/<anbieter>/…`)
- Seitenblättern (degewo/WBM), JSON-Schnittstellen (HOWOGE, STADT UND LAND), Duplikat-Erkennung,
  PLZ→Bezirk/Ortsteil-Tabelle
- **Fertig, wenn:** alle Tests grün sind und ein Testlauf alle aktuellen Angebote ausgibt

### Phase 2 – Zentraler Angebots-Feed
- Supabase-Tabellen: `offers` (Angebote) und `provider_runs` (Protokoll pro Abruf und Anbieter)
- Lesen darf jeder, schreiben nur der Abruf
- Abruf getrennt pro Anbieter (ein kaputter Anbieter bremst die anderen nicht), Takt nach Aufwand:
  alle 3 Min. (STADT UND LAND, HOWOGE, WBM), alle 5 Min. (degewo, Gewobag, GESOBAU), alle 15 Min.
  (berlinovo)
- Bei jedem Abruf nur die Trefferlisten bis zur letzten Seite; die einzelnen Angebotsseiten nur für
  neue Angebote, einzeln und mit Pause – sonst sperren HOWOGE und berlinovo. Höchstens 30 neue
  Angebotsseiten pro Durchgang; dazu täglich ein Auffrischen bekannter Seiten (Mietänderungen)
- Nach einer Sperre pausiert der Anbieter (1 Std., berlinovo 3 Std.) statt weiter anzuklopfen
- Verschwundene Angebote werden als „nicht mehr verfügbar“ markiert, nicht gelöscht – erst wenn sie
  2 Std. lang in keiner vollständigen Trefferliste standen (Trefferlisten wackeln manchmal)
- Pro Angebot „zuerst gesehen“ / „zuletzt gesehen“ und Mietänderungen speichern
  (daraus später „seit 3 Tagen online“ bzw. „Miete gesenkt“)
- Einfache Statusseite: wann welcher Anbieter zuletzt erfolgreich war, wie viele Angebote
- Der Server schickt allen dieselbe Liste; gefiltert wird erst im Browser
  (der Server kennt keine Suchkriterien)
- **Fertig, wenn:** die Tabelle sich eine Woche lang stabil von selbst füllt

### Phase 3 – Neue App, mobil zuerst
- **Filterseite**: pro Kriterium ein Schalter *egal · Wunsch (niedrig) · wichtig (mittel) · Muss*
  - Kriterien: Warm-/Kaltmiete, Zimmer, m², Bezirke, WBS, Baujahr/Neubau, Etage/Aufzug, Balkon,
    frei ab, Vertragsart (z. B. befristet, WG, möbliert)
- **Bewertung**:
  - Muss nicht erfüllt → **passt nicht**
  - Muss-Wert unbekannt → **unklar, prüfen** (nie stillschweigend aussortieren)
  - Wünsche geben gewichtete Punkte → **passt gut** / **passt teilweise**
  - Begründung auf jeder Karte, z. B. „✓ Miete ✓ Bezirk ✗ Etage ? Baujahr unbekannt“
  - Profiländerung bewertet sofort alle Karten neu
- **Vier Bereiche**: Neu · Gemerkt · Aussortiert · Bewerbungen
- **Karten**: Foto, Preis, Zimmer · m² · Bezirk, Passt-Abzeichen, Knöpfe *passt / passt nicht*,
  „Zum Anbieter“
- Filterseite zeigt live mit, wie viele aktuelle Angebote bei diesen Einstellungen passen
- Filter auf dem Handy als Leiste über der Liste bzw. als ausklappbares Feld von unten
- Sichtbare Zustände: „zuletzt aktualisiert vor 3 Min.“, „12 neu seit gestern“, leere Listen mit
  kurzer Erklärung statt leerer Fläche
- Technisches (Quelle, Rohdaten) nur hinter „Details“ auf der Karte
- Einstieg in 3 Schritten (Budget, Zimmer, Bezirke), installierbar aufs Handy (PWA)
- Ruhiges, reizarmes Design; verständliche Sprache, echte Umlaute, keine Technikbegriffe;
  heller und dunkler Modus nach Systemeinstellung
- Vercel-Projekt anlegen und die App dort veröffentlichen (erledigt 13.11.)
- **Fertig, wenn:** man auf dem Handy in unter einer Minute vom ersten Öffnen zur gefilterten Liste kommt

Beispiel:
> Profil: Warmmiete ≤ 900 € **Muss** · 2 Zimmer **Muss** · Neubau **wichtig** · Balkon **Wunsch niedrig**
> - A: 850 €, 2 Zi., Baujahr 2019, kein Balkon → **passt gut**
> - B: 950 €, 2 Zi., Neubau → **passt nicht** (Miete über Muss-Grenze)
> - C: 820 €, 2 Zi., Baujahr unbekannt → **passt teilweise** (Baujahr prüfen)

### Phase 4 – Bewerbungs-Übersicht
- Klick auf „Beworben“ speichert automatisch: Datum, Anbieter, Adresse, Miete, Link
- Bereich *Bewerbungen*: einfache Liste „wann, wo, bei wem“
- CSV-Export als unauffälliger Knopf (kein Hauptfeature)
- Optional ausklappbar: Notiz und Status (Besichtigung, Absage, Zusage)
- Sichern/Wiederherstellen aller lokalen Daten als Datei (auch zum Abgleich Handy ↔ Laptop)

### Phase 5 – Später
- Benachrichtigungen (Browser-Push oder ntfy)
- Kartenansicht
- Weitere Anbieter (Genossenschaften), andere Städte – dafür zusätzlich ein allgemeiner Auslese-Weg
  über standardisierte Seitendaten (schema.org/JSON-LD, OpenGraph), damit nicht jede Seite einen
  eigenen Parser braucht
- Merkliste vergleichen (2–4 Wohnungen nebeneinander)
- Mehrere Suchprofile (z. B. „allein bis 800 €“ und „zu zweit bis 1.200 €“)
- Checkliste Bewerbungsunterlagen (Schufa, Mietschuldenfreiheit, Einkommensnachweis)
- Nicht geplant: ImmoScout24, Immowelt, Kleinanzeigen (verbieten automatisches Auslesen)
- Prüfen, ob inberlinwohnen.de eine maschinenlesbare Liste aller Angebote anbietet
- Optionale Konten (Supabase Auth) für Synchronisierung, falls gewünscht
