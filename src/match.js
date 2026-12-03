// Bewertung eines Angebots nach dem Suchprofil. Ohne DOM, damit testbar.
//
// Jedes Kriterium hat eine Stufe: egal (off) · Wunsch (low) · wichtig (mid) · Muss (must).
// - Muss nicht erfüllt              → passt nicht
// - Muss unbekannt                  → unklar, prüfen (nie stillschweigend aussortieren)
// - sonst gewichtete Wünsche (1/2)  → ab 2/3 der Punkte „passt gut“, darunter „passt teilweise“
// Unbekannte Wünsche zählen als nicht erfüllt, werden aber als „?“ gezeigt.
// Knapp daneben (nur Wunsch/wichtig, nie Muss): Liegt ein Zahlenwert knapp außerhalb, gibt es
// anteilig Punkte – je näher, desto mehr (z. B. Warmmiete bis 10 % über der Grenze).
import { areasForPostalCode } from '../lib/berlin-areas.js';
import { t } from './i18n.js';

export const LEVELS = ['off', 'low', 'mid', 'must'];
/** Name einer Stufe in der gewählten Sprache. */
export const levelLabel = (level) => t(`level.${level}`);
const WEIGHTS = { low: 1, mid: 2 };
const GOOD_RATIO = 2 / 3;

const num = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const hasNum = (v) => num(v) !== null;

/** Liegt x zwischen min und max (jeweils optional)? null, wenn x unbekannt. */
function inRange(x, min, max) {
  const value = num(x);
  if (value === null) return null;
  if (hasNum(min) && value < num(min)) return false;
  if (hasNum(max) && value > num(max)) return false;
  return true;
}

/**
 * Wie knapp daneben? 0 < Anteil < 1, wenn x höchstens `tolerance(grenze)` außerhalb liegt,
 * sonst 0. Je näher an der Grenze, desto näher an 1.
 */
function closeness(x, min, max, tolerance) {
  const value = num(x);
  if (value === null) return 0;
  let bound = null;
  if (hasNum(min) && value < num(min)) bound = num(min);
  else if (hasNum(max) && value > num(max)) bound = num(max);
  if (bound === null) return 0;
  const tol = tolerance(bound);
  const distance = Math.abs(value - bound);
  return tol > 0 && distance <= tol ? Math.max(0, 1 - distance / tol) : 0;
}

const DAY = 24 * 60 * 60 * 1000;

function districtMatch(offer, wanted) {
  if (offer.district) return wanted.includes(offer.district);
  if (!offer.postal_code) return null;
  // Grenz-PLZ: Liegt die PLZ in mehreren Bezirken, entscheidet nur Eindeutiges.
  const { districts } = areasForPostalCode(offer.postal_code);
  if (districts.length === 0) return false; // PLZ außerhalb Berlins
  const hits = districts.filter((d) => wanted.includes(d)).length;
  if (hits === districts.length) return true;
  if (hits === 0) return false;
  return null;
}

function availableBy(offer, latest, now) {
  const value = offer.available_from;
  if (!value) return null;
  if (value === 'sofort') return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const today = now.toISOString().slice(0, 10);
  return (value < today ? today : value) <= latest;
}

/**
 * Die Kriterien in der Reihenfolge der Filterseite.
 * isSet: Ist ein Wert eingetragen? (Ohne Wert zählt das Kriterium nicht, egal welche Stufe.)
 * test:  true = erfüllt, false = nicht erfüllt, null = unbekannt.
 * near:  (optional) bei nicht erfüllt: Anteil 0–1, wie knapp daneben (siehe closeness).
 */
export const CRITERIA = [
  {
    key: 'rent',
    isSet: (v) => hasNum(v.max),
    test: (o, v) => inRange(o.rent_warm, null, v.max),
    near: (o, v) => closeness(o.rent_warm, null, v.max, (b) => b * 0.1), // 10 % mehr
  },
  {
    key: 'rooms',
    isSet: (v) => hasNum(v.min) || hasNum(v.max),
    test: (o, v) => inRange(o.rooms, v.min, v.max),
    near: (o, v) => closeness(o.rooms, v.min, v.max, () => 1), // ½ Zimmer daneben = halbe Punkte
  },
  {
    key: 'area',
    isSet: (v) => hasNum(v.min) || hasNum(v.max),
    test: (o, v) => inRange(o.area, v.min, v.max),
    near: (o, v) => closeness(o.area, v.min, v.max, (b) => b * 0.1), // 10 % Fläche
  },
  {
    key: 'districts',
    isSet: (v) => Array.isArray(v.list) && v.list.length > 0,
    test: (o, v) => districtMatch(o, v.list),
  },
  {
    key: 'wbs',
    // Wer einen WBS hat, für den passt jede Wohnung; wer keinen hat, braucht „ohne WBS“.
    isSet: (v) => typeof v.hasWbs === 'boolean',
    test: (o, v) => (v.hasWbs ? true : o.wbs_required === null || o.wbs_required === undefined ? null : !o.wbs_required),
  },
  {
    key: 'buildYear',
    isSet: (v) => hasNum(v.min),
    test: (o, v) => inRange(o.build_year, v.min, null),
    near: (o, v) => closeness(o.build_year, v.min, null, () => 5), // 5 Jahre
  },
  {
    key: 'floor',
    isSet: (v) => hasNum(v.min) || hasNum(v.max),
    test: (o, v) => inRange(o.floor, v.min, v.max),
    near: (o, v) => closeness(o.floor, v.min, v.max, () => 2), // 1 Etage daneben = halbe Punkte
  },
  {
    key: 'available',
    isSet: (v) => typeof v.latest === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.latest),
    test: (o, v, now) => availableBy(o, v.latest, now),
    // bis 30 Tage später als gewünscht
    near: (o, v) => (/^\d{4}-\d{2}-\d{2}$/.test(o.available_from ?? '')
      ? closeness(Date.parse(o.available_from), null, Date.parse(v.latest), () => 30 * DAY) : 0),
  },
];

/** Name eines Kriteriums in der gewählten Sprache. */
export const criterionLabel = (key) => t(`crit.${key}`);

export function emptyProfile() {
  return { criteria: Object.fromEntries(CRITERIA.map((c) => [c.key, { level: 'off' }])) };
}

/** Kriterien, die gerade zählen: Stufe nicht „egal“ und ein Wert eingetragen. */
export function activeCriteria(profile) {
  return CRITERIA.filter((c) => {
    const setting = profile?.criteria?.[c.key];
    return setting && setting.level !== 'off' && LEVELS.includes(setting.level) && c.isSet(setting);
  });
}

/**
 * Bewertet ein Angebot.
 * → { verdict: 'good'|'partial'|'unclear'|'no'|null, score, reasons: [{ key, label, level, status }] }
 * verdict null heißt: kein Kriterium aktiv.
 */
export function evaluate(offer, profile, now = new Date()) {
  const reasons = activeCriteria(profile).map((c) => {
    const setting = profile.criteria[c.key];
    const result = c.test(offer, setting, now);
    let status = result === true ? 'ok' : result === false ? 'fail' : 'unknown';
    let credit = result === true ? 1 : 0;
    if (status === 'fail' && setting.level !== 'must' && c.near) {
      credit = c.near(offer, setting, now);
      if (credit > 0) status = 'near';
    }
    return { key: c.key, label: criterionLabel(c.key), level: setting.level, status, credit };
  });
  if (reasons.length === 0) return { verdict: null, score: 0, reasons };

  const musts = reasons.filter((r) => r.level === 'must');
  const wishes = reasons.filter((r) => r.level !== 'must');
  const total = wishes.reduce((s, r) => s + WEIGHTS[r.level], 0);
  const reached = wishes.reduce((s, r) => s + WEIGHTS[r.level] * r.credit, 0);
  const score = total ? reached / total : 1;

  let verdict;
  if (musts.some((r) => r.status === 'fail')) verdict = 'no';
  else if (musts.some((r) => r.status === 'unknown')) verdict = 'unclear';
  else verdict = score >= GOOD_RATIO ? 'good' : 'partial';
  return { verdict, score, reasons };
}

const VERDICT_RANK = { good: 0, partial: 1, unclear: 2, no: 3 };

/** Für „passt am besten“: erst nach Urteil, dann nach Punkten. */
export function compareMatches(a, b) {
  const rank = (VERDICT_RANK[a.verdict] ?? 4) - (VERDICT_RANK[b.verdict] ?? 4);
  return rank || b.score - a.score;
}

/** Zählt die Urteile, z. B. für die Live-Trefferzahl. */
export function countVerdicts(matches) {
  const counts = { good: 0, partial: 0, unclear: 0, no: 0 };
  for (const m of matches) if (m.verdict) counts[m.verdict] += 1;
  return counts;
}

/**
 * Anzahl Angebote pro Bezirk (für die Zahlen neben den Bezirken im Filter).
 * Ohne Bezirk zählt die PLZ, aber nur, wenn sie eindeutig in einem Bezirk liegt.
 */
export function countByDistrict(offers) {
  const counts = {};
  for (const offer of offers) {
    let district = offer.district;
    if (!district && offer.postal_code) {
      const { districts } = areasForPostalCode(offer.postal_code);
      if (districts.length === 1) [district] = districts;
    }
    if (district) counts[district] = (counts[district] ?? 0) + 1;
  }
  return counts;
}
