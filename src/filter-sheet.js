// Filterfeld, das auf dem Handy von unten ausklappt (auf großen Bildschirmen mittig).
// Jede Änderung wird sofort gespeichert und bewertet alle Karten neu (onChange).
import { el } from './dom.js';
import { CRITERIA, LEVELS, LEVEL_LABELS } from './match.js';
import { DISTRICT_LOCALITIES } from '../lib/berlin-areas.js';

const DISTRICTS = Object.keys(DISTRICT_LOCALITIES).sort((a, b) => a.localeCompare(b, 'de'));

const INPUT = 'w-24 rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-base dark:border-stone-600 dark:bg-stone-900';
const MUTED = 'text-sm text-stone-500 dark:text-stone-400';
// „relative“ ist wichtig: Das unsichtbare Auswahlfeld (sr-only, absolut positioniert) hängt
// sonst am ganzen Filterfeld statt am Knopf, und beim Antippen scrollt der Browser das
// Filterfeld selbst weg (Überschrift verschwindet, unten bleibt eine Lücke).
const CHOICE = 'relative cursor-pointer select-none rounded-full border border-stone-300 px-3 py-1 text-sm dark:border-stone-600 '
  + 'has-checked:border-teal-700 has-checked:bg-teal-700 has-checked:text-white '
  + 'dark:has-checked:border-teal-600 dark:has-checked:bg-teal-600 has-focus-visible:outline-2 has-focus-visible:outline-teal-700';

// Hilfetexte und Eingabefelder pro Kriterium.
const FIELDS = {
  rent: { before: 'höchstens', inputs: [['max', { suffix: '€', step: 10 }]] },
  rooms: { before: 'von', inputs: [['min', { step: 0.5 }], ['max', { step: 0.5 }]] },
  area: { before: 'von', inputs: [['min', {}], ['max', { suffix: 'm²' }]] },
  buildYear: { before: 'gebaut ab', inputs: [['min', { placeholder: 'z. B. 2010' }]] },
  floor: { before: 'von', note: '0 = Erdgeschoss, -1 = Untergeschoss', inputs: [['min', {}], ['max', {}]] },
};

export function createFilterSheet({ profile, onChange }) {
  const levelInputs = {};
  const districtCounts = {}; // Bezirk → <span> mit der Anzahl Angebote

  function setting(key) {
    return profile.criteria[key];
  }

  // Wer einen Wert einträgt, meint ihn auch: aus „egal“ wird dann „wichtig“.
  function changed(key) {
    const s = setting(key);
    const criterion = CRITERIA.find((c) => c.key === key);
    if (s.level === 'off' && criterion.isSet(s)) {
      s.level = 'mid';
      levelInputs[key].mid.checked = true;
    }
    onChange(profile);
  }

  function levelControl(key) {
    levelInputs[key] = {};
    const group = el('div', 'flex flex-wrap gap-1.5');
    group.setAttribute('role', 'radiogroup');
    for (const level of LEVELS) {
      const input = el('input', 'sr-only');
      Object.assign(input, { type: 'radio', name: `level-${key}`, value: level, checked: setting(key).level === level });
      input.addEventListener('change', () => {
        setting(key).level = level;
        onChange(profile);
      });
      levelInputs[key][level] = input;
      group.append(el('label', CHOICE, input, LEVEL_LABELS[level]));
    }
    return group;
  }

  function numberInput(key, field, { suffix = '', step = 1, placeholder = '' }) {
    const input = el('input', INPUT);
    Object.assign(input, { type: 'number', inputMode: 'decimal', step: String(step), min: field === 'min' && key === 'floor' ? '-1' : '0', placeholder });
    input.setAttribute('aria-label', `${CRITERIA.find((c) => c.key === key).label} ${field === 'min' ? 'mindestens' : 'höchstens'}`);
    const value = setting(key)[field];
    if (value !== undefined && value !== null) input.value = String(value);
    input.addEventListener('input', () => {
      const s = setting(key);
      if (input.value === '') delete s[field];
      else s[field] = Number(input.value);
      changed(key);
    });
    return el('span', 'inline-flex items-center gap-1', input, suffix ? el('span', MUTED, suffix) : null);
  }

  function districtControl() {
    const s = setting('districts');
    const box = el('div', 'flex flex-wrap gap-1.5');
    for (const district of DISTRICTS) {
      const input = el('input', 'sr-only');
      Object.assign(input, { type: 'checkbox', value: district, checked: (s.list ?? []).includes(district) });
      input.addEventListener('change', () => {
        const list = new Set(setting('districts').list ?? []);
        if (input.checked) list.add(district);
        else list.delete(district);
        setting('districts').list = [...list];
        changed('districts');
      });
      districtCounts[district] = el('span', 'ml-1 text-xs opacity-60 tabular-nums');
      box.append(el('label', CHOICE, input, district, districtCounts[district]));
    }
    return box;
  }

  // „nein“ heißt: WBS-Wohnungen kann ich gar nicht mieten → gleich „Muss“, sonst würden sie nur
  // nach unten sortiert und es sähe aus, als passiere nichts. „ja“ heißt: alles kommt in Frage,
  // der Punkt filtert dann nichts – das steht als Hinweis da statt still nichts zu tun.
  function wbsControl() {
    const box = el('div', 'flex flex-wrap items-center gap-1.5', el('span', `${MUTED} mr-1`, 'Ich habe einen WBS:'));
    const hint = el('p', `${MUTED} basis-full`, 'Mit WBS kommen alle Wohnungen in Frage, hier wird nichts aussortiert.');
    hint.hidden = setting('wbs').hasWbs !== true;
    for (const [value, label] of [[true, 'ja'], [false, 'nein']]) {
      const input = el('input', 'sr-only');
      Object.assign(input, { type: 'radio', name: 'has-wbs', checked: setting('wbs').hasWbs === value });
      input.addEventListener('change', () => {
        const s = setting('wbs');
        s.hasWbs = value;
        s.level = value ? 'off' : 'must';
        levelInputs.wbs[s.level].checked = true;
        hint.hidden = !value;
        onChange(profile);
      });
      box.append(el('label', CHOICE, input, label));
    }
    box.append(hint);
    return box;
  }

  function dateControl() {
    const input = el('input', `${INPUT} w-auto`);
    input.type = 'date';
    input.setAttribute('aria-label', 'Einzug spätestens am');
    if (setting('available').latest) input.value = setting('available').latest;
    input.addEventListener('change', () => {
      if (input.value) setting('available').latest = input.value;
      else delete setting('available').latest;
      changed('available');
    });
    return el('div', 'flex items-center gap-2', el('span', MUTED, 'spätestens am'), input);
  }

  function valueControl(key) {
    if (key === 'districts') return districtControl();
    if (key === 'wbs') return wbsControl();
    if (key === 'available') return dateControl();
    const { before, note, inputs } = FIELDS[key];
    const [first, second] = inputs.map(([field, options]) => numberInput(key, field, options));
    return el('div', 'flex flex-wrap items-center gap-2',
      el('span', MUTED, before),
      first,
      second ? el('span', MUTED, 'bis') : null,
      second ?? null,
      note ? el('span', `${MUTED} basis-full`, note) : null);
  }

  const sections = CRITERIA.map((c) => el('fieldset', 'grid gap-2 border-b border-stone-200 py-4 last:border-0 dark:border-stone-700',
    el('legend', 'sr-only', c.label),
    el('div', 'flex flex-wrap items-center justify-between gap-2',
      el('span', 'font-medium', c.label),
      levelControl(c.key)),
    valueControl(c.key)));

  const countLine = el('p', `${MUTED} text-center`);
  const showButton = el('button', 'w-full rounded-xl bg-teal-700 px-4 py-3 font-medium text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500', 'Anzeigen');
  showButton.type = 'button';

  const closeButton = el('button', 'rounded-lg px-2 py-1 text-sm text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-700', 'Schließen');
  closeButton.type = 'button';

  const dialog = el('dialog',
    // Feste Höhe statt max-h: Öffnet sich die Handy-Tastatur, schrumpft die Seite (siehe
    // interactive-widget in index.html) und das Feld mit; Kopf und Knopf bleiben sichtbar,
    // nur der Mittelteil scrollt. overflow-clip statt -hidden: Das Feld selbst darf sich
    // auch beim Antippen eines Eingabefelds nicht verschieben lassen.
    'fixed inset-x-0 bottom-0 top-auto m-0 h-[88dvh] max-h-none w-full max-w-none flex-col overflow-clip rounded-t-2xl bg-white p-0 text-stone-900 open:flex '
    + 'backdrop:bg-black/40 sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[88dvh] sm:max-w-lg sm:rounded-2xl dark:bg-stone-800 dark:text-stone-100',
    el('div', 'flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-stone-700',
      el('h2', 'text-base font-semibold', 'Was ist dir wichtig?'),
      closeButton),
    el('div', 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4',
      el('p', `${MUTED} pt-3`, 'Pro Punkt: egal, Wunsch, wichtig oder Muss. Wohnungen, die ein Muss nicht erfüllen, passen nicht. Ist ein Muss-Wert unbekannt, steht „unklar, prüfen“ auf der Karte. Bei Wunsch und wichtig zählt „knapp daneben“ (≈) zum Teil, z. B. Miete bis 10 % drüber.'),
      ...sections),
    el('div', 'grid gap-2 border-t border-stone-200 px-4 py-3 dark:border-stone-700', showButton, countLine));
  dialog.setAttribute('aria-label', 'Filter');

  showButton.addEventListener('click', () => dialog.close());
  closeButton.addEventListener('click', () => dialog.close());
  // Tippen auf den abgedunkelten Hintergrund schließt.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  // Nach dem Auf- oder Zuklappen der Tastatur das gerade bearbeitete Feld sichtbar halten.
  window.visualViewport?.addEventListener('resize', () => {
    const active = document.activeElement;
    if (dialog.open && active instanceof HTMLInputElement && dialog.contains(active)) {
      active.scrollIntoView({ block: 'nearest' });
    }
  });
  document.body.append(dialog);

  return {
    open: () => dialog.showModal(),
    /** Feld entfernen, z. B. wenn das Profil komplett ersetzt wurde und es neu gebaut wird. */
    remove: () => dialog.remove(),
    /** Zahl der aktuellen Angebote neben jedem Bezirk, z. B. „Neukölln 61“. */
    setDistrictCounts(counts) {
      for (const [district, span] of Object.entries(districtCounts)) {
        span.textContent = String(counts[district] ?? 0);
      }
    },
    /** Live-Trefferzahl im Knopf unten. */
    update(counts, active) {
      if (!active) {
        showButton.textContent = 'Alle Angebote anzeigen';
        countLine.textContent = 'Noch kein Kriterium gesetzt.';
        return;
      }
      const fitting = counts.good + counts.partial;
      showButton.textContent = `${fitting} passende anzeigen`;
      countLine.textContent = `${counts.good} passen gut · ${counts.partial} teilweise · ${counts.unclear} unklar · ${counts.no} passen nicht`;
    },
  };
}
