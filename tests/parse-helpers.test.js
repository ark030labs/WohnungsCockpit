import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeHtmlEntities, normalizeLabel, htmlToLines, htmlToText, getMetaContent,
  parseGermanNumber, parseMoney, parseRooms, parseArea, parseFloor, parseBuildYear,
  parseAvailableFrom, parseWbs, parseAddress, findNearLabel
} from "../lib/parse-helpers.js";

test("decodeHtmlEntities", () => {
  assert.equal(decodeHtmlEntities("Wohnfl&auml;che &amp; Balkon"), "Wohnfläche & Balkon");
  assert.equal(decodeHtmlEntities("612,40&nbsp;&euro;"), "612,40 €");
  assert.equal(decodeHtmlEntities("&#8364; &#xE4; &unbekannt;"), "€ ä &unbekannt;");
});

test("normalizeLabel macht Schreibweisen vergleichbar", () => {
  assert.equal(normalizeLabel(" Wohnfläche: "), normalizeLabel("Wohnflaeche"));
  assert.equal(normalizeLabel("Größe"), "groesse");
});

test("htmlToLines: eine Zeile pro Block, Skripte und Kommentare weg", () => {
  const html = `<html><head><style>.x{}</style><script>var a = "Miete";</script></head>
    <body><!-- Kommentar --><h1>Schöne <b>2-Zimmer</b>-Wohnung</h1>
    <dl><dt>Nettokaltmiete</dt><dd>612,40&nbsp;&euro;</dd></dl><p></p></body></html>`;
  assert.deepEqual(htmlToLines(html), ["Schöne 2-Zimmer -Wohnung", "Nettokaltmiete", "612,40 €"]);
  assert.equal(htmlToText(html), "Schöne 2-Zimmer -Wohnung Nettokaltmiete 612,40 €");
});

test("getMetaContent in beiden Attribut-Reihenfolgen", () => {
  assert.equal(getMetaContent('<meta property="og:title" content="Wohnung &amp; mehr">', "og:title"), "Wohnung & mehr");
  assert.equal(getMetaContent('<meta content="https://x/y.jpg" property="og:image" />', "og:image"), "https://x/y.jpg");
  assert.equal(getMetaContent("<meta name='x' content='y'>", "og:title"), null);
});

test("parseGermanNumber", () => {
  assert.equal(parseGermanNumber("1.234,56"), 1234.56);
  assert.equal(parseGermanNumber("1234.56"), 1234.56);
  assert.equal(parseGermanNumber("1,234.56"), 1234.56);
  assert.equal(parseGermanNumber("72,5"), 72.5);
  assert.equal(parseGermanNumber("1.234"), 1234);
  assert.equal(parseGermanNumber("72.5"), 72.5);
  assert.equal(parseGermanNumber(42), 42);
  assert.equal(parseGermanNumber(""), null);
  assert.equal(parseGermanNumber("keine Angabe"), null);
});

test("parseMoney", () => {
  assert.equal(parseMoney("Nettokaltmiete: 612,40 €"), 612.4);
  assert.equal(parseMoney("1.024,10 EUR"), 1024.1);
  assert.equal(parseMoney("850 Euro"), 850);
  assert.equal(parseMoney("€ 499,00"), 499);
  assert.equal(parseMoney("1.500 €"), 1500);
  assert.equal(parseMoney("2 Zimmer, 61 m²"), null);
  assert.equal(parseMoney("612,40"), null, "ohne Währung standardmäßig nicht");
  assert.equal(parseMoney("612,40", { requireCurrency: false }), 612.4);
  assert.equal(parseMoney("2 Zimmer", { requireCurrency: false }), null);
});

test("parseRooms", () => {
  assert.equal(parseRooms("2"), 2);
  assert.equal(parseRooms("2,5"), 2.5);
  assert.equal(parseRooms("2 Zimmer"), 2);
  assert.equal(parseRooms("Schöne 3-Zimmer-Wohnung mit Balkon"), 3);
  assert.equal(parseRooms("2½ Zi."), 2.5);
  assert.equal(parseRooms("61,42 m²"), null);
  assert.equal(parseRooms("612,40 €"), null);
  assert.equal(parseRooms("01.12.2026"), null);
  assert.equal(parseRooms("Haus 2 mit Garten"), null, "nackte Zahl im Satz zählt nicht");
});

test("parseArea", () => {
  assert.equal(parseArea("ca. 61,42 m²"), 61.42);
  assert.equal(parseArea("75 qm"), 75);
  assert.equal(parseArea("Wohnfläche 58.3 m2"), 58.3);
  assert.equal(parseArea("61,42"), null, "nur mit Einheit");
  assert.equal(parseArea("2 m²"), null, "zu klein");
});

test("parseFloor", () => {
  assert.equal(parseFloor("EG"), 0);
  assert.equal(parseFloor("Erdgeschoss"), 0);
  assert.equal(parseFloor("Hochparterre"), 0);
  assert.equal(parseFloor("Souterrain"), -1);
  assert.equal(parseFloor("3. OG"), 3);
  assert.equal(parseFloor("3 von 5"), 3);
  assert.equal(parseFloor("2/6"), 2);
  assert.equal(parseFloor("4. Etage"), 4);
  assert.equal(parseFloor("1"), 1);
  assert.equal(parseFloor("Dachgeschoss"), null);
  assert.equal(parseFloor("Wegbeschreibung"), null);
});

test("parseBuildYear", () => {
  const today = new Date("2026-11-12");
  assert.equal(parseBuildYear("Baujahr 1972", today), 1972);
  assert.equal(parseBuildYear("Neubau, fertig 2027", today), 2027);
  assert.equal(parseBuildYear("Telefon 3050 1234", today), null);
  assert.equal(parseBuildYear("unbekannt", today), null);
});

test("parseAvailableFrom", () => {
  assert.equal(parseAvailableFrom("ab sofort"), "sofort");
  assert.equal(parseAvailableFrom("Sofort verfügbar"), "sofort");
  assert.equal(parseAvailableFrom("01.12.2026"), "2026-12-01");
  assert.equal(parseAvailableFrom("frei ab 1.2.27"), "2027-02-01");
  assert.equal(parseAvailableFrom("2026-12-15"), "2026-12-15");
  assert.equal(parseAvailableFrom("1. Dezember 2026"), "2026-12-01");
  assert.equal(parseAvailableFrom("Januar 2027"), "2027-01-01");
  assert.equal(parseAvailableFrom("März 2027"), "2027-03-01");
  assert.equal(parseAvailableFrom("31.02.2027"), null, "kein echtes Datum");
  assert.equal(parseAvailableFrom("1.12."), null, "Jahr fehlt");
  assert.equal(parseAvailableFrom("nach Vereinbarung"), null);
});

test("parseWbs", () => {
  assert.equal(parseWbs("WBS erforderlich"), true);
  assert.equal(parseWbs("Wohnberechtigungsschein ist erforderlich"), true);
  assert.equal(parseWbs("Nur mit WBS"), true);
  assert.equal(parseWbs("WBS 140 notwendig"), true);
  assert.equal(parseWbs("WBS 180"), true);
  assert.equal(parseWbs("Erforderlich: WBS"), true);
  assert.equal(parseWbs("WBS: ja"), true);
  assert.equal(parseWbs("ohne WBS"), false);
  assert.equal(parseWbs("Kein WBS erforderlich"), false);
  assert.equal(parseWbs("WBS nicht erforderlich"), false);
  assert.equal(parseWbs("WBS: nein"), false);
  assert.equal(parseWbs("WBS erforderlich: Nein"), false);
  assert.equal(parseWbs("WBS-Pflicht: nein"), false);
  assert.equal(parseWbs("Erforderlich: WBS – nein"), false);
  assert.equal(parseWbs("WBS erforderlich: Ja"), true);
  assert.equal(parseWbs("Alles zum Wohnberechtigungsschein (WBS)"), null);
  assert.equal(parseWbs("Mehr zum WBS"), null);
  assert.equal(parseWbs(""), null);
});

test("parseAddress", () => {
  assert.deepEqual(parseAddress("Musterstraße 12a, 10115 Berlin"),
    { street: "Musterstraße 12a", postalCode: "10115", city: "Berlin" });
  assert.deepEqual(parseAddress("Karl-Marx-Allee 100-102, 10243 Berlin-Friedrichshain"),
    { street: "Karl-Marx-Allee 100-102", postalCode: "10243", city: "Berlin-Friedrichshain" });
  assert.deepEqual(parseAddress("Straße der Pariser Kommune 5 , 10243 Berlin"),
    { street: "Straße der Pariser Kommune 5", postalCode: "10243", city: "Berlin" });
  assert.equal(parseAddress("Berlin-Mitte, nahe Alexanderplatz"), null);
});

test("findNearLabel: Wert in der nächsten Zeile", () => {
  const lines = ["Nettokaltmiete", "612,40 €", "Wohnfläche", "ca.", "61,42 m²", "Zimmer", "2"];
  assert.equal(findNearLabel(lines, ["Nettokaltmiete"], parseMoney), 612.4);
  assert.equal(findNearLabel(lines, ["Wohnflaeche"], parseArea), 61.42, "Umlaut-Schreibweise egal");
  assert.equal(findNearLabel(lines, ["Zimmer"], parseRooms), 2);
});

test("findNearLabel: Wert in derselben Zeile", () => {
  const lines = ["Nettokaltmiete: 612,40 €", "Betriebskosten (kalt) 120,00 €", "Frei ab 01.12.2026"];
  assert.equal(findNearLabel(lines, ["Nettokaltmiete"], parseMoney), 612.4);
  assert.equal(findNearLabel(lines, ["Betriebskosten (kalt)"], parseMoney), 120);
  assert.equal(findNearLabel(lines, ["frei ab"], parseAvailableFrom), "2026-12-01");
});

test("findNearLabel: Wert vor der Beschriftung", () => {
  assert.equal(findNearLabel(["1.024,10 € Warmmiete"], ["Warmmiete"], parseMoney, { before: true }), 1024.1);
  assert.equal(findNearLabel(["1.024,10 €", "Warmmiete"], ["Warmmiete"], parseMoney, { before: true }), 1024.1);
});

test("findNearLabel: Beschriftung mitten im Satz zählt nicht", () => {
  const lines = ["Badezimmer 1 mit Fenster", "Zimmer", "3"];
  assert.equal(findNearLabel(lines, ["Zimmer"], parseRooms), 3);
});

test("findNearLabel: nichts gefunden → null", () => {
  assert.equal(findNearLabel(["Nettokaltmiete", "auf Anfrage", "Kontakt", "030 123"], ["Nettokaltmiete"], parseMoney), null);
  assert.equal(findNearLabel([], ["Zimmer"], parseRooms), null);
});
