// Sprachen der Oberfläche. Ohne DOM, damit testbar.
//
// Deutsch ist Standard und Rückfall: Fehlt ein Text in einer Sprache, steht er auf Deutsch da.
// Die anderen Sprachen werden erst geladen, wenn jemand sie wählt (eigene kleine Dateien).
// Übersetzt wird nur die Oberfläche; was von den Anbietern kommt (Titel, Adressen, Bezirke),
// bleibt im Original. Die Wahl bleibt nur im Browser (localStorage).
//
// Texte mit {name} bekommen Werte eingesetzt. Hängt ein Text an einer Zahl, ist er ein Objekt
// nach Intl.PluralRules ({ one, few, many, other, … }); die Zahl kommt als {n}.
import de from './i18n/de.js';

const KEY = 'wohnungscockpit.lang.v1';

/**
 * Reihenfolge im Umschalter. name = so, wie Sprechende die Sprache selbst nennen.
 * short = Kürzel auf dem Knopf (Ukrainisch „UA“ statt „UK“, das läse man als Großbritannien).
 */
export const LANGUAGES = [
  { code: 'de', short: 'DE', name: 'Deutsch', locale: 'de-DE' },
  { code: 'en', short: 'EN', name: 'English', locale: 'en-GB' },
  { code: 'fr', short: 'FR', name: 'Français', locale: 'fr-FR' },
  { code: 'es', short: 'ES', name: 'Español', locale: 'es-ES' },
  { code: 'ru', short: 'RU', name: 'Русский', locale: 'ru-RU' },
  { code: 'uk', short: 'UA', name: 'Українська', locale: 'uk-UA' },
  { code: 'tr', short: 'TR', name: 'Türkçe', locale: 'tr-TR' },
  // Lateinische Ziffern: Preise, Adressen und PLZ der Anbieter stehen auch so da.
  { code: 'ar', short: 'AR', name: 'العربية', locale: 'ar-u-nu-latn', rtl: true },
];

const CODES = LANGUAGES.map((l) => l.code);

// Alle Sprachdateien außer Deutsch, nur bei Bedarf geladen.
const LOADERS = {
  en: () => import('./i18n/en.js'),
  fr: () => import('./i18n/fr.js'),
  es: () => import('./i18n/es.js'),
  ru: () => import('./i18n/ru.js'),
  uk: () => import('./i18n/uk.js'),
  tr: () => import('./i18n/tr.js'),
  ar: () => import('./i18n/ar.js'),
};

let current = 'de';
let messages = de;

export function getLang() {
  return current;
}

export function language(code = current) {
  return LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];
}

/** Gebietsschema für Zahlen und Daten, z. B. "de-DE". */
export function locale() {
  return language().locale;
}

export function isRtl(code = current) {
  return Boolean(language(code).rtl);
}

/** Erste unterstützte Sprache aus der Browser-Liste (z. B. ["tr-TR", "de"]), sonst Deutsch. */
export function detectLang(preferred = []) {
  for (const tag of preferred ?? []) {
    const code = String(tag).toLowerCase().split(/[-_]/)[0];
    if (CODES.includes(code)) return code;
  }
  return 'de';
}

/**
 * Gewählte Sprache: ?lang=… in der Adresse (Notlösung, wenn der Browser nichts speichert),
 * sonst aus dem Speicher, sonst Vorschlag aus der Browsersprache.
 */
export function chooseLang(storage = globalThis.localStorage, preferred = globalThis.navigator?.languages,
  search = globalThis.location?.search) {
  const fromUrl = new URLSearchParams(search ?? '').get('lang');
  if (CODES.includes(fromUrl)) return fromUrl;
  try {
    const saved = storage?.getItem(KEY);
    if (CODES.includes(saved)) return saved;
  } catch {
    // ohne Speicher: Browsersprache
  }
  return detectLang(preferred);
}

export function saveLang(code, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, code);
    return true;
  } catch {
    return false;
  }
}

/** Sprache aktiv setzen; lädt die Texte nach. Unbekanntes → Deutsch. */
export async function setLang(code) {
  if (!CODES.includes(code) || code === 'de') {
    current = 'de';
    messages = de;
    return current;
  }
  const module = await LOADERS[code]();
  current = code;
  messages = module.default;
  return current;
}

/** Nur für Tests: Texte direkt setzen, ohne nachzuladen. */
export function useMessages(code, dictionary) {
  current = code;
  messages = dictionary;
}

function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined ? match : String(vars[name])));
}

/** Text zum Schlüssel, mit eingesetzten Werten. Fehlt er, Deutsch; fehlt er auch da, der Schlüssel. */
export function t(key, vars = {}) {
  let entry = messages[key] ?? de[key];
  if (entry === undefined) return key;
  if (typeof entry === 'object') {
    const n = Number(vars.n);
    const category = Number.isFinite(n) ? new Intl.PluralRules(locale()).select(n) : 'other';
    entry = entry[category] ?? entry.other;
  }
  const n = vars.n;
  return fill(entry, typeof n === 'number' ? { ...vars, n: formatNumber(n) } : vars);
}

/** Zahl im Format der Sprache, z. B. 1.234,5 (de) oder 1,234.5 (en). */
export function formatNumber(value, maxDigits = 1) {
  return Number(value).toLocaleString(locale(), { maximumFractionDigits: maxDigits });
}
