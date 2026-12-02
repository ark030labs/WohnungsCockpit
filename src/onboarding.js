// Einstieg in 3 Schritten (Budget, Zimmer, Bezirke) für neue Nutzer. Ohne DOM, damit testbar.
//
// Wer schon ein Profil oder Markierungen hat, kommt nie in den Einstieg. Wer ihn abschließt
// oder überspringt, auch nicht mehr (Merker in localStorage).
import { activeCriteria, emptyProfile } from './match.js';

const DONE_KEY = 'wohnungscockpit.onboarded.v1';
const PROFILE_KEY = 'wohnungscockpit.profile.v1';
const MARKS_KEY = 'wohnungscockpit.marks.v1';

/** Zimmer-Auswahl im Einstieg; die letzte steht für „und mehr“. */
export const ROOM_CHOICES = [1, 2, 3, 4, 5];
/** Schnellwahl für die Warmmiete. */
export const RENT_CHOICES = [600, 800, 1000, 1200, 1500];

function read(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Soll der Einstieg kommen? Nur, wenn nichts darauf hindeutet, dass hier schon jemand
 * eingerichtet hat: kein Merker, kein Kriterium gesetzt, nichts gemerkt oder aussortiert.
 * Ohne Speicher (privater Modus mit Sperre) nie, sonst käme er bei jedem Laden.
 */
export function needsOnboarding(storage = globalThis.localStorage, profile = null) {
  if (!storage) return false;
  try {
    storage.getItem(DONE_KEY);
  } catch {
    return false;
  }
  if (read(storage, DONE_KEY)) return false;
  if (profile && activeCriteria(profile).length > 0) return false;
  try {
    const marks = JSON.parse(read(storage, MARKS_KEY) || 'null');
    if (marks && Object.keys(marks).length > 0) return false;
  } catch {
    // kaputte Markierungen zählen nicht
  }
  // Gespeichertes Profil mit gesetztem Wert (auch auf „egal“) = hat schon herumprobiert.
  try {
    const saved = JSON.parse(read(storage, PROFILE_KEY) || 'null');
    const criteria = saved?.criteria ?? {};
    const touched = Object.values(criteria).some((s) => s && typeof s === 'object'
      && Object.keys(s).some((k) => k !== 'level'));
    if (touched) return false;
  } catch {
    // kaputtes Profil: wie neu
  }
  return true;
}

/** Einstieg erledigt (abgeschlossen oder übersprungen). */
export function markOnboarded(storage = globalThis.localStorage, now = new Date()) {
  try {
    storage.setItem(DONE_KEY, now.toISOString());
    return true;
  } catch {
    return false;
  }
}

/** Leere Antworten: alles „egal“. */
export function emptyAnswers() {
  return {
    rent: { max: null, must: false },
    rooms: { min: null, max: null, must: false },
    districts: { list: [], must: false },
  };
}

/**
 * Zimmer antippen: Erst ein Wert, beim zweiten Tippen auf einen anderen der Bereich dazwischen,
 * beim dritten wieder neu. Nochmal auf den einzigen gewählten Wert = abwählen.
 * Die größte Wahl (5) heißt „5 und mehr“ und lässt den Bereich nach oben offen (max null).
 */
export function pickRooms(rooms, value) {
  const top = ROOM_CHOICES[ROOM_CHOICES.length - 1];
  const asMax = (v) => (v === top ? null : v);
  const { min, max } = rooms;
  const upper = max ?? (min === null ? null : top);
  if (min === null) return { ...rooms, min: value, max: asMax(value) };
  const single = min === upper;
  if (single && value === min) return { ...rooms, min: null, max: null };
  if (single) {
    const lo = Math.min(min, value);
    const hi = Math.max(min, value);
    return { ...rooms, min: lo, max: asMax(hi) };
  }
  return { ...rooms, min: value, max: asMax(value) };
}

/** Ist diese Zimmerzahl gerade gewählt (auch innerhalb eines Bereichs)? */
export function roomSelected(rooms, value) {
  if (rooms.min === null) return false;
  const top = ROOM_CHOICES[ROOM_CHOICES.length - 1];
  return value >= rooms.min && value <= (rooms.max ?? top);
}

/**
 * Macht aus den Antworten ein Profil. Gesetzte Punkte werden „wichtig“ oder, wenn so gewählt,
 * „Muss“. Alles andere bleibt „egal“ und lässt sich später im Filter einstellen.
 */
export function profileFromAnswers(answers, base = emptyProfile()) {
  const profile = structuredClone(base);
  const level = (must) => (must ? 'must' : 'mid');
  const { rent, rooms, districts } = answers;
  if (Number(rent.max) > 0) profile.criteria.rent = { level: level(rent.must), max: Number(rent.max) };
  if (rooms.min !== null) {
    const setting = { level: level(rooms.must), min: rooms.min };
    if (rooms.max !== null) setting.max = rooms.max;
    profile.criteria.rooms = setting;
  }
  if (districts.list.length) profile.criteria.districts = { level: level(districts.must), list: [...districts.list] };
  return profile;
}
