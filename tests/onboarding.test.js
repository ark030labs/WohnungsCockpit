import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeCriteria, emptyProfile, evaluate } from '../src/match.js';
import {
  emptyAnswers, markOnboarded, needsOnboarding, pickRooms, profileFromAnswers, roomSelected,
} from '../src/onboarding.js';

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    data,
  };
}

test('Ganz neu: Einstieg kommt', () => {
  assert.equal(needsOnboarding(memoryStorage(), emptyProfile()), true);
});

test('Nach Abschließen oder Überspringen kommt der Einstieg nicht mehr', () => {
  const storage = memoryStorage();
  assert.equal(markOnboarded(storage, new Date('2026-12-02T10:00:00Z')), true);
  assert.equal(storage.data['wohnungscockpit.onboarded.v1'], '2026-12-02T10:00:00.000Z');
  assert.equal(needsOnboarding(storage, emptyProfile()), false);
});

test('Wer schon ein Profil hat, muss nicht durch den Einstieg', () => {
  const profile = emptyProfile();
  profile.criteria.rent = { level: 'mid', max: 900 };
  const storage = memoryStorage({ 'wohnungscockpit.profile.v1': JSON.stringify(profile) });
  assert.equal(needsOnboarding(storage, profile), false);
});

test('Auch ein Wert auf „egal“ zählt als schon eingerichtet', () => {
  const profile = emptyProfile();
  profile.criteria.rooms = { level: 'off', min: 2 };
  const storage = memoryStorage({ 'wohnungscockpit.profile.v1': JSON.stringify(profile) });
  assert.equal(needsOnboarding(storage, emptyProfile()), false);
});

test('Ein gespeichertes, aber leeres Profil zählt nicht', () => {
  const storage = memoryStorage({ 'wohnungscockpit.profile.v1': JSON.stringify(emptyProfile()) });
  assert.equal(needsOnboarding(storage, emptyProfile()), true);
});

test('Wer schon etwas gemerkt oder aussortiert hat, muss nicht durch den Einstieg', () => {
  const marks = { 'degewo:1': { state: 'saved', offer: { id: 'degewo:1' } } };
  const storage = memoryStorage({ 'wohnungscockpit.marks.v1': JSON.stringify(marks) });
  assert.equal(needsOnboarding(storage, emptyProfile()), false);
});

test('Ohne nutzbaren Speicher kein Einstieg (käme sonst bei jedem Laden)', () => {
  const broken = { getItem() { throw new Error('gesperrt'); }, setItem() { throw new Error('gesperrt'); } };
  assert.equal(needsOnboarding(broken, emptyProfile()), false);
  assert.equal(needsOnboarding(undefined, emptyProfile()), false);
  assert.equal(markOnboarded(broken), false);
});

test('Kaputte Einträge stören nicht', () => {
  const storage = memoryStorage({ 'wohnungscockpit.profile.v1': '{kaputt', 'wohnungscockpit.marks.v1': '[[' });
  assert.equal(needsOnboarding(storage, emptyProfile()), true);
});

test('Zimmer: eins antippen, dann ein zweites für den Bereich', () => {
  let rooms = emptyAnswers().rooms;
  rooms = pickRooms(rooms, 2);
  assert.deepEqual([rooms.min, rooms.max], [2, 2]);
  rooms = pickRooms(rooms, 3);
  assert.deepEqual([rooms.min, rooms.max], [2, 3]);
  assert.equal(roomSelected(rooms, 2), true);
  assert.equal(roomSelected(rooms, 3), true);
  assert.equal(roomSelected(rooms, 4), false);
  // Drittes Tippen fängt neu an
  rooms = pickRooms(rooms, 1);
  assert.deepEqual([rooms.min, rooms.max], [1, 1]);
  // Rückwärts geht auch
  rooms = pickRooms(rooms, 4);
  assert.deepEqual([rooms.min, rooms.max], [1, 4]);
  assert.equal(roomSelected(rooms, 2), true);
});

test('Zimmer: nochmal auf die einzige Wahl tippen wählt ab', () => {
  let rooms = pickRooms(emptyAnswers().rooms, 3);
  rooms = pickRooms(rooms, 3);
  assert.deepEqual([rooms.min, rooms.max], [null, null]);
  assert.equal(roomSelected(rooms, 3), false);
});

test('Zimmer: „5+“ lässt den Bereich nach oben offen', () => {
  let rooms = pickRooms(emptyAnswers().rooms, 5);
  assert.deepEqual([rooms.min, rooms.max], [5, null]);
  assert.equal(roomSelected(rooms, 5), true);
  rooms = pickRooms(rooms, 3);
  assert.deepEqual([rooms.min, rooms.max], [3, null]);
  assert.equal(roomSelected(rooms, 4), true);
  rooms = pickRooms(pickRooms(emptyAnswers().rooms, 5), 5);
  assert.deepEqual([rooms.min, rooms.max], [null, null]);
});

test('Nichts beantwortet: Profil bleibt komplett „egal“', () => {
  const profile = profileFromAnswers(emptyAnswers());
  assert.deepEqual(profile, emptyProfile());
  assert.equal(activeCriteria(profile).length, 0);
});

test('Antworten werden „wichtig“, mit Schalter „Muss“', () => {
  const answers = emptyAnswers();
  answers.rent = { max: 900, must: true };
  answers.rooms = pickRooms(pickRooms(answers.rooms, 2), 3);
  answers.districts = { list: ['Neukölln', 'Pankow'], must: false };
  const profile = profileFromAnswers(answers);
  assert.deepEqual(profile.criteria.rent, { level: 'must', max: 900 });
  assert.deepEqual(profile.criteria.rooms, { level: 'mid', min: 2, max: 3 });
  assert.deepEqual(profile.criteria.districts, { level: 'mid', list: ['Neukölln', 'Pankow'] });
  assert.equal(profile.criteria.wbs.level, 'off');
  assert.equal(activeCriteria(profile).length, 3);
  // Antworten danach ändern, ändert das Profil nicht mehr
  answers.districts.list.push('Mitte');
  assert.deepEqual(profile.criteria.districts.list, ['Neukölln', 'Pankow']);
});

test('Profil aus dem Einstieg bewertet wie das Filterfeld', () => {
  const answers = emptyAnswers();
  answers.rent = { max: 900, must: true };
  answers.rooms = pickRooms(answers.rooms, 5); // 5 und mehr
  const profile = profileFromAnswers(answers);
  assert.equal(evaluate({ rent_warm: 950, rooms: 5 }, profile).verdict, 'no');
  assert.equal(evaluate({ rent_warm: 880, rooms: 6 }, profile).verdict, 'good');
  assert.equal(evaluate({ rent_warm: 880, rooms: 4 }, profile).verdict, 'partial');
  assert.equal(evaluate({ rooms: 5 }, profile).verdict, 'unclear');
});
