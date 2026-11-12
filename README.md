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

## Tests

Voraussetzung: [Node.js](https://nodejs.org) ab Version 20. Es muss nichts installiert werden.

```
npm test
```

Testlauf gegen die echten Seiten (ruft alle aktuellen Angebote ab, dauert einige Minuten):

```
node tools/run-all.mjs
```

## Lizenz

[MIT](LICENSE)
