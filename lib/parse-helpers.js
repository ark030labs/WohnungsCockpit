// Gemeinsame Hilfsfunktionen für alle Anbieter-Parser.
//
// Grundregel: Jede parse…-Funktion gibt entweder einen sauberen Wert zurück oder null.
// null heißt „nicht sicher erkannt“ – lieber eine Lücke als ein falscher Wert.
//
// Nur Text/Regex, keine Node-spezifischen Pakete: läuft in Node, im Browser und in Supabase (Deno).

// ---------------------------------------------------------------------------
// HTML → Text
// ---------------------------------------------------------------------------

const NAMED_ENTITIES = {
  nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">",
  euro: "€", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß",
  ndash: "–", mdash: "—", hellip: "…", sup2: "²", frac12: "½", shy: ""
};

/** Wandelt HTML-Entities wie `&auml;`, `&#8364;` oder `&#xE4;` in echte Zeichen um. */
export function decodeHtmlEntities(text) {
  return String(text ?? "")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&([a-z0-9]+);/gi, (match, name) => NAMED_ENTITIES[name] ?? match);
}

/** Fasst Leerraum (auch geschützte Leerzeichen) zu einem Leerzeichen zusammen. */
export function normalizeWhitespace(text) {
  return String(text ?? "").replace(/[\s ]+/g, " ").trim();
}

/** Für Vergleiche von Beschriftungen: klein, ohne Umlaute/Akzente, ß → ss. */
export function normalizeLabel(text) {
  return normalizeWhitespace(text)
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/:$/, "")
    .trim();
}

function stripInvisibleHtml(html) {
  return String(html ?? "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ");
}

const BLOCK_TAGS = "br|p|div|li|tr|td|th|dt|dd|h[1-6]|section|article|header|footer|ul|ol|dl|table";

/**
 * Zerlegt HTML in sichtbare Textzeilen (eine pro Block-Element), ohne leere Zeilen.
 * Das ist die Grundlage für die Suche „Wert nach Beschriftung“.
 */
export function htmlToLines(html) {
  return stripInvisibleHtml(html)
    .replace(new RegExp(`<\\/?(?:${BLOCK_TAGS})\\b[^>]*>`, "gi"), "\n")
    .replace(/<[^>]+>/g, " ")
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(decodeHtmlEntities(line)))
    .filter(Boolean);
}

/** Der ganze sichtbare Text in einer Zeile. */
export function htmlToText(html) {
  return htmlToLines(html).join(" ");
}

/** Liest `<meta property="og:title" content="…">` (Reihenfolge der Attribute egal). */
export function getMetaContent(html, propertyOrName) {
  const key = escapeRegExp(propertyOrName);
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, "i"),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, "i")
  ];
  for (const pattern of patterns) {
    const match = String(html ?? "").match(pattern);
    if (match) return normalizeWhitespace(decodeHtmlEntities(match[1])) || null;
  }
  return null;
}

/**
 * Alle Links `<a href="…">` als absolute Adressen (ohne #-Anker), mit ihren CSS-Klassen.
 * Links ohne href (z. B. deaktivierte „weiter“-Knöpfe) kommen mit url = null.
 * @returns {{url: string|null, className: string}[]}
 */
export function findLinks(html, baseUrl) {
  return [...String(html ?? "").matchAll(/<a\b[^>]*>/gi)].map(([tag]) => {
    const href = tag.match(/\bhref\s*=\s*["']([^"']*)["']/i)?.[1];
    return {
      url: href === undefined ? null : absoluteUrl(decodeHtmlEntities(href), baseUrl),
      className: normalizeWhitespace(tag.match(/\bclass\s*=\s*["']([^"']*)["']/i)?.[1])
    };
  });
}

/** Relativen Link auflösen, #-Anker entfernen. Ungültig → null. */
export function absoluteUrl(href, baseUrl) {
  try {
    const url = new URL(href, baseUrl);
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * „Nächste Seite“ im Blätter-Widget von TYPO3/openimmo (degewo, WBM): Link mit der Klasse
 * `c-pagination__link--next`. Auf der letzten Seite hat er `is-disabled` und kein href → null.
 * Den Link nie selbst bauen: er enthält eine vom Server berechnete Prüfsumme (cHash).
 */
export function findNextPageUrl(html, baseUrl) {
  const next = findLinks(html, baseUrl).find(({ className }) => /\bc-pagination__link--next\b/.test(className));
  return next && !/\bis-disabled\b/.test(next.className) ? next.url : null;
}

// ---------------------------------------------------------------------------
// Zahlen
// ---------------------------------------------------------------------------

/**
 * Liest eine Zahl in deutscher oder englischer Schreibweise:
 * "1.234,56" → 1234.56 · "1234.56" → 1234.56 · "72,5" → 72.5 · "1.234" → 1234
 */
export function parseGermanNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  let text = String(value ?? "").replace(/[^\d,.-]/g, "");
  if (!/\d/.test(text)) return null;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma > lastDot) {
    text = text.replace(/\./g, "").replace(",", ".");
  } else if (lastComma === -1 && /^-?\d{1,3}(?:\.\d{3})+$/.test(text)) {
    text = text.replace(/\./g, ""); // "1.234" ist im Deutschen eintausendzweihundertvierunddreißig
  } else {
    text = text.replace(/,/g, "");
  }
  const number = Number.parseFloat(text);
  return Number.isFinite(number) ? number : null;
}

const MONEY_NUMBER = String.raw`\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?`;
const CURRENCY = String.raw`(?:€|EUR|Euro)`;

/**
 * Findet den ersten Geldbetrag im Text: "Nettokaltmiete: 612,40 €" → 612.4
 * Standardmäßig nur mit Währungszeichen. Mit `{ requireCurrency: false }` reicht eine Zahl mit
 * Nachkommastellen ("612,40"), damit nicht versehentlich „2 Zimmer“ als Betrag gilt.
 */
export function parseMoney(text, { requireCurrency = true } = {}) {
  const source = String(text ?? "");
  const withCurrency = source.match(new RegExp(`(${MONEY_NUMBER})\\s*${CURRENCY}`, "i"))
    || source.match(new RegExp(`${CURRENCY}\\s*(${MONEY_NUMBER})`, "i"));
  let raw = withCurrency?.[1];
  if (!raw && !requireCurrency) {
    raw = source.match(/(\d{1,3}(?:\.\d{3})+,\d{2}|\d+[.,]\d{2})(?!\d)/)?.[1];
  }
  const number = raw ? parseGermanNumber(raw) : null;
  return number !== null && number >= 0 && number <= 100000 ? number : null;
}

function isDateLike(text) {
  return /\b\d{1,2}\.\d{1,2}\.(?:\d{2,4})?(?!\d)/.test(text);
}

/**
 * Zimmerzahl: "2 Zimmer" → 2 · "2,5" → 2.5 · "3-Zimmer-Wohnung" → 3 · "2½ Zi." → 2.5
 * Eine nackte Zahl wird nur akzeptiert, wenn die Zeile sonst nichts enthält.
 * Zeilen mit Geld, Fläche oder Datum werden ignoriert.
 */
export function parseRooms(text) {
  const source = normalizeWhitespace(text);
  if (!source || /€|EUR|Euro|m²|m2|qm/i.test(source) || isDateLike(source)) return null;
  const match = source.match(/^(\d{1,2}(?:[.,]\d)?)\s*(½)?\s*(?:Zimmer|Zi\.?|Räume)?$/i)
    || source.match(/(\d{1,2}(?:[.,]\d)?)\s*(½)?\s*-?\s*(?:Zimmer|Zi\.|Räume|Raum)/i);
  if (!match) return null;
  const rooms = parseGermanNumber(match[1]) + (match[2] ? 0.5 : 0);
  return rooms > 0 && rooms <= 15 ? rooms : null;
}

/** Wohnfläche: "Wohnfläche ca. 61,42 m²" → 61.42 (nur mit Einheit). */
export function parseArea(text) {
  const match = String(text ?? "").match(/(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:m²|m2|qm|m\^2|Quadratmeter)/i);
  const area = match ? parseGermanNumber(match[1]) : null;
  return area !== null && area >= 5 && area <= 500 ? area : null;
}

/**
 * Etage als Zahl: "EG" / "Erdgeschoss" / "Hochparterre" → 0 · "UG" / "Souterrain" → -1 ·
 * "3. OG" / "3 von 5" / "3. Etage" / "3" → 3. Dachgeschoss ohne Zahl → null (Stockwerk unbekannt).
 */
export function parseFloor(text) {
  const source = normalizeWhitespace(text);
  if (!source) return null;
  if (/\b(?:EG|Erdgeschoss|Hochparterre|Parterre)\b/i.test(source)) return 0;
  if (/\b(?:UG|KG|Souterrain|Untergeschoss|Kellergeschoss|Tiefparterre)\b/i.test(source)) return -1;
  const match = source.match(/(\d{1,2})\s*\.?\s*(?:OG\b|Obergeschoss|Etage|Stock|Geschoss|von\b|\/)/i)
    || source.match(/^(\d{1,2})\.?$/);
  return match ? Number.parseInt(match[1], 10) : null;
}

/** Baujahr: erste vierstellige Jahreszahl zwischen 1700 und heute + 10. */
export function parseBuildYear(text, today = new Date()) {
  const maxYear = today.getFullYear() + 10;
  for (const match of String(text ?? "").matchAll(/\b(1[7-9]\d{2}|2\d{3})\b/g)) {
    const year = Number.parseInt(match[1], 10);
    if (year >= 1700 && year <= maxYear) return year;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Datum „frei ab“
// ---------------------------------------------------------------------------

const MONTHS = {
  januar: 1, jan: 1, februar: 2, feb: 2, maerz: 3, märz: 3, mrz: 3, april: 4, apr: 4, mai: 5,
  juni: 6, jun: 6, juli: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9,
  oktober: 10, okt: 10, november: 11, nov: 11, dezember: 12, dez: 12
};
const MONTH_NAMES = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

function isoDate(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/**
 * „Frei ab“ als "YYYY-MM-DD", "sofort" oder null.
 * "ab sofort" → "sofort" · "01.12.2026" → "2026-12-01" · "1.12.26" → "2026-12-01" ·
 * "Dezember 2026" → "2026-12-01" (Monatsanfang) · "nach Vereinbarung" / "1.12." → null
 */
export function parseAvailableFrom(text) {
  const source = normalizeWhitespace(text);
  if (!source) return null;
  if (/\bsofort\b/i.test(source)) return "sofort";

  const iso = source.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return isoDate(+iso[1], +iso[2], +iso[3]);

  const numeric = source.match(/\b(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})(?!\d)/);
  if (numeric) {
    const year = numeric[3].length === 2 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
    return isoDate(year, +numeric[2], +numeric[1]);
  }

  const dayMonthYear = source.match(new RegExp(`\\b(\\d{1,2})\\.?\\s*(${MONTH_NAMES})\\.?\\s+(\\d{4})\\b`, "i"));
  if (dayMonthYear) {
    return isoDate(+dayMonthYear[3], MONTHS[dayMonthYear[2].toLowerCase()], +dayMonthYear[1]);
  }

  const monthYear = source.match(new RegExp(`\\b(${MONTH_NAMES})\\.?\\s+(\\d{4})\\b`, "i"));
  if (monthYear) return isoDate(+monthYear[2], MONTHS[monthYear[1].toLowerCase()], 1);

  return null;
}

// ---------------------------------------------------------------------------
// WBS und Adresse
// ---------------------------------------------------------------------------

/**
 * WBS-Pflicht aus einem Text: true (nötig), false (ausdrücklich ohne) oder null (keine Aussage).
 * Allgemeine Infotexte wie „Mehr zum WBS“ zählen nicht.
 */
export function parseWbs(text) {
  const source = normalizeWhitespace(text);
  if (!source) return null;
  const WBS = String.raw`(?:WBS|Wohnberechtigungsschein)`;
  const NEEDED = String.raw`(?:erforderlich|notwendig|nötig|benötigt|vorausgesetzt|Pflicht|Voraussetzung)`;
  const no = new RegExp(
    `\\b(?:ohne|kein(?:en)?)\\s+${WBS}|${WBS}\\s*(?:ist\\s*|wird\\s*)?nicht\\s*${NEEDED}|${WBS}\\s*:?\\s*nein\\b`
    // Feld mit Ja/Nein-Wert: „WBS erforderlich: Nein“, „WBS-Pflicht: nein“, „Erforderlich: WBS – nein“
    + `|${WBS}[- ]?${NEEDED}\\s*[:\\-–]?\\s*nein\\b|${NEEDED}\\s*:?\\s*${WBS}\\s*[:\\-–]?\\s*nein\\b`, "i");
  if (no.test(source)) return false;
  const yes = new RegExp(
    `${WBS}\\s*(?:ist\\s*|wird\\s*)?${NEEDED}|${NEEDED}\\s*:?\\s*${WBS}|\\bmit\\s+${WBS}|${WBS}[- ]?pflichtig`
    + `|\\bWBS\\s*(?:\\d{2,3}|mit\\s+besonderem)|\\b${WBS}\\s*:?\\s*ja\\b`, "i");
  return yes.test(source) ? true : null;
}

const ADDRESS_PATTERN = new RegExp(
  String.raw`([A-ZÄÖÜ][A-Za-zÄÖÜäöüß.\- ]*?\s?\d{1,4}\s?[a-zA-Z]?(?:\s?[-–/]\s?\d{1,4}\s?[a-zA-Z]?)?)`
  + String.raw`\s*,\s*(\d{5})\s+([A-ZÄÖÜ][A-Za-zÄÖÜäöüß\-]*)`);

/**
 * Findet eine Adresse der Form „Musterstraße 12a, 10115 Berlin“.
 * @returns {{street: string, postalCode: string, city: string} | null}
 */
export function parseAddress(text) {
  const match = normalizeWhitespace(text).match(ADDRESS_PATTERN);
  if (!match) return null;
  return { street: normalizeWhitespace(match[1]), postalCode: match[2], city: match[3] };
}

// ---------------------------------------------------------------------------
// Wert neben einer Beschriftung finden
// ---------------------------------------------------------------------------

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Beschriftung als Regex, die Umlaute und ihre Ersatzschreibweise gleichermaßen trifft. */
function labelPattern(label) {
  return escapeRegExp(normalizeWhitespace(label))
    .replace(/ä|ae/gi, "(?:ä|ae)").replace(/ö|oe/gi, "(?:ö|oe)").replace(/ü|ue/gi, "(?:ü|ue)")
    .replace(/ß|ss/gi, "(?:ß|ss)")
    .replace(/ /g, "\\s*");
}

/**
 * Sucht in Textzeilen nach einer Beschriftung und liest den Wert dazu mit `parse` aus.
 * Die erste erfolgreiche Fundstelle gewinnt. Geprüft wird pro Zeile:
 *   1. Beschriftung am Zeilenanfang, Wert dahinter:     "Nettokaltmiete: 612,40 €"
 *   2. Zeile ist nur die Beschriftung, Wert in den nächsten `maxOffset` Zeilen.
 * Mit `{ before: true }` stattdessen umgekehrt (Wert vor der Beschriftung):
 *   "1.024,10 € Warmmiete" bzw. Wert in den Zeilen davor.
 *
 * @param {string[]} lines     Ergebnis von htmlToLines()
 * @param {string[]} labels    Beschriftungen, z. B. ["Wohnfläche", "Fläche"]
 * @param {(text: string) => any} parse  z. B. parseMoney; gibt null zurück, wenn nichts passt
 * @returns {any|null}
 */
export function findNearLabel(lines, labels, parse, { maxOffset = 2, before = false } = {}) {
  const wanted = labels.map(normalizeLabel);
  const sameLine = labels.map((label) => before
    ? new RegExp(`^(.*?)\\s*${labelPattern(label)}\\s*:?$`, "i")
    : new RegExp(`^${labelPattern(label)}\\s*:?\\s*(.+)$`, "i"));

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const pattern of sameLine) {
      const rest = line.match(pattern)?.[1];
      if (rest) {
        const value = parse(rest);
        if (value !== null && value !== undefined) return value;
      }
    }
    if (!wanted.includes(normalizeLabel(line))) continue;
    for (let offset = 1; offset <= maxOffset; offset += 1) {
      const neighbour = lines[before ? i - offset : i + offset];
      if (neighbour === undefined) break;
      const value = parse(neighbour);
      if (value !== null && value !== undefined) return value;
    }
  }
  return null;
}

/**
 * Koordinate der Wohnung aus der Kartenansicht einer Angebotsseite.
 * Erkennt `data-lat`/`data-long`/`data-lng` (degewo, Gewobag), `data-location-lat`/`-lng`
 * (GESOBAU) und das Geofield-JSON von Drupal `"lat":…,"lon":…` (berlinovo). 0/0 = leere Karte.
 *
 * @returns {{ latitude: number|null, longitude: number|null }}
 */
export function findCoordinates(html) {
  const text = String(html ?? "");
  const patterns = [
    /data-(?:location-)?lat="(-?\d+(?:\.\d+)?)"[^>]*?data-(?:location-)?(?:lng|long|lon)="(-?\d+(?:\.\d+)?)"/,
    /"lat"\s*:\s*"?(-?\d+(?:\.\d+)?)"?\s*,\s*"(?:lon|lng)"\s*:\s*"?(-?\d+(?:\.\d+)?)"?/g
  ];
  for (const pattern of patterns) {
    const matches = pattern.global ? [...text.matchAll(pattern)] : [text.match(pattern)].filter(Boolean);
    for (const match of matches) {
      const latitude = Number(match[1]);
      const longitude = Number(match[2]);
      if (latitude !== 0 && longitude !== 0) return { latitude, longitude };
    }
  }
  return { latitude: null, longitude: null };
}
