// Sprachumschalter (Kopfzeile und Einstieg). Wahl wird im Browser gemerkt, dann lädt die Seite
// neu: So steht alles sofort in der neuen Sprache, Profil und Markierungen liegen ja im Speicher.
import { el } from './dom.js';
import { LANGUAGES, getLang, language, saveLang, t } from './i18n.js';

const SVG = 'http://www.w3.org/2000/svg';

function globe() {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'pointer-events-none h-4 w-4 shrink-0 text-stone-500 dark:text-stone-400');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  for (const d of ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18', 'M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9s1.3-6.4 3.8-9']) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

// Sichtbar ist nur Weltkugel + Kürzel (DE, EN, …), damit die Kopfzeile aufs Handy passt. Darüber
// liegt das echte Auswahlfeld unsichtbar; beim Antippen zeigt es die Sprachen mit vollem Namen.
export function languageSelect() {
  const select = el('select', 'absolute inset-0 h-full w-full cursor-pointer opacity-0');
  for (const { code, name } of LANGUAGES) {
    const option = el('option', '', name);
    option.value = code;
    option.lang = code;
    select.append(option);
  }
  select.value = getLang();
  // Immer auch auf Englisch, falls man die aktuelle Sprache gar nicht lesen kann.
  const label = t('lang.label');
  select.setAttribute('aria-label', label === 'Language' ? label : `${label} / Language`);
  select.addEventListener('change', () => {
    const url = new URL(window.location.href);
    if (saveLang(select.value)) url.searchParams.delete('lang');
    else url.searchParams.set('lang', select.value); // Browser speichert nichts: Wahl in der Adresse
    window.location.assign(url);
  });
  return el('label',
    'relative inline-flex shrink-0 items-center gap-1 rounded-full border border-stone-300 bg-white px-2.5 py-1.5 text-sm font-medium '
    + 'focus-within:outline-2 focus-within:outline-teal-700 hover:bg-stone-50 dark:border-stone-700 dark:bg-stone-800 dark:hover:bg-stone-700',
    globe(), el('span', '', language().short), select);
}
