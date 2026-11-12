// Das Suchprofil bleibt im Browser (localStorage), nie auf dem Server.
import { CRITERIA, LEVELS, emptyProfile } from './match.js';

const KEY = 'wohnungscockpit.profile.v1';

/** Liest das Profil; Unbekanntes oder Kaputtes wird durch „egal“ ersetzt. */
export function loadProfile() {
  const profile = emptyProfile();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    for (const c of CRITERIA) {
      const s = saved?.criteria?.[c.key];
      if (s && typeof s === 'object') {
        profile.criteria[c.key] = { ...s, level: LEVELS.includes(s.level) ? s.level : 'off' };
      }
    }
  } catch {
    // ohne Speicher oder mit kaputtem Eintrag: leeres Profil
  }
  return profile;
}

export function saveProfile(profile) {
  try {
    localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    // Ohne Speicher gilt das Profil nur bis zum Neuladen.
  }
}
