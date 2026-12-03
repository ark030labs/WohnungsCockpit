// Filterfeld, das auf dem Handy von unten ausklappt (auf großen Bildschirmen mittig).
// Jede Änderung wird sofort gespeichert und bewertet alle Karten neu (onChange).
import { el } from './dom.js';
import { CRITERIA, LEVELS, criterionLabel, levelLabel } from './match.js';
import { t } from './i18n.js';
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

// Hilfetexte (Schlüssel für t) und Eingabefelder pro Kriterium.
const FIELDS = {
  rent: { before: 'filter.atMost', inputs: [['max', { suffix: '€', step: 10 }]] },
  rooms: { before: 'filter.from', inputs: [['min', { step: 0.5 }], ['max', { step: 0.5 }]] },
  area: { before: 'filter.from', inputs: [['min', {}], ['max', { suffix: 'm²' }]] },
  buildYear: { before: 'filter.builtFrom', inputs: [['min', { placeholder: 'filter.yearExample' }]] },
  floor: { before: 'filter.from', note: 'filter.floorNote', inputs: [['min', {}], ['max', {}]] },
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
      group.append(el('label', CHOICE, input, levelLabel(level)));
    }
    return group;
  }

  function numberInput(key, field, { suffix = '', step = 1, placeholder = '' }) {
    const input = el('input', INPUT);
    Object.assign(input, {
      type: 'number', inputMode: 'decimal', step: String(step), min: field === 'min' && key === 'floor' ? '-1' : '0',
      placeholder: placeholder ? t(placeholder) : '',
    });
    input.setAttribute('aria-label', `${criterionLabel(key)} ${t(field === 'min' ? 'filter.atLeast' : 'filter.atMost')}`);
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
      districtCounts[district] = el('span', 'text-xs opacity-60 tabular-nums');
      // Flex statt Abstand per Rand: bleibt auch bei Arabisch (rechts nach links) richtig getrennt.
      box.append(el('label', `${CHOICE} inline-flex items-center gap-1`, input, el('span', '', district), districtCounts[district]));
    }
    return box;
  }

  // „nein“ heißt: WBS-Wohnungen kann ich gar nicht mieten → gleich „Muss“, sonst würden sie nur
  // nach unten sortiert und es sähe aus, als passiere nichts. „ja“ heißt: alles kommt in Frage,
  // der Punkt filtert dann nichts – das steht als Hinweis da statt still nichts zu tun.
  function wbsControl() {
    const explain = t('filter.wbsExplain');
    const box = el('div', 'flex flex-wrap items-center gap-1.5',
      explain ? el('p', `${MUTED} basis-full`, explain) : null,
      el('span', `${MUTED} me-1`, t('filter.hasWbs')));
    const hint = el('p', `${MUTED} basis-full`, t('filter.wbsHint'));
    hint.hidden = setting('wbs').hasWbs !== true;
    for (const [value, label] of [[true, t('filter.yes')], [false, t('filter.no')]]) {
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
    input.setAttribute('aria-label', t('filter.latestLabel'));
    if (setting('available').latest) input.value = setting('available').latest;
    input.addEventListener('change', () => {
      if (input.value) setting('available').latest = input.value;
      else delete setting('available').latest;
      changed('available');
    });
    return el('div', 'flex items-center gap-2', el('span', MUTED, t('filter.latest')), input);
  }

  function valueControl(key) {
    if (key === 'districts') return districtControl();
    if (key === 'wbs') return wbsControl();
    if (key === 'available') return dateControl();
    const { before, note, inputs } = FIELDS[key];
    const [first, second] = inputs.map(([field, options]) => numberInput(key, field, options));
    return el('div', 'flex flex-wrap items-center gap-2',
      el('span', MUTED, t(before)),
      first,
      second ? el('span', MUTED, t('filter.to')) : null,
      second ?? null,
      note ? el('span', `${MUTED} basis-full`, t(note)) : null);
  }

  const sections = CRITERIA.map((c) => el('fieldset', 'grid gap-2 border-b border-stone-200 py-4 last:border-0 dark:border-stone-700',
    el('legend', 'sr-only', criterionLabel(c.key)),
    el('div', 'flex flex-wrap items-center justify-between gap-2',
      el('span', 'font-medium', criterionLabel(c.key)),
      levelControl(c.key)),
    valueControl(c.key)));

  const countLine = el('p', `${MUTED} text-center`);
  const showButton = el('button', 'w-full rounded-xl bg-teal-700 px-4 py-3 font-medium text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500');
  showButton.type = 'button';

  const closeButton = el('button', 'rounded-lg px-2 py-1 text-sm text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-700', t('filter.close'));
  closeButton.type = 'button';

  const dialog = el('dialog',
    // Feste Höhe statt max-h: Öffnet sich die Handy-Tastatur, schrumpft die Seite (siehe
    // interactive-widget in index.html) und das Feld mit; Kopf und Knopf bleiben sichtbar,
    // nur der Mittelteil scrollt. overflow-clip statt -hidden: Das Feld selbst darf sich
    // auch beim Antippen eines Eingabefelds nicht verschieben lassen.
    'fixed inset-x-0 bottom-0 top-auto m-0 h-[88dvh] max-h-none w-full max-w-none flex-col overflow-clip rounded-t-2xl bg-white p-0 text-stone-900 open:flex '
    + 'backdrop:bg-black/40 sm:inset-0 sm:m-auto sm:h-fit sm:max-h-[88dvh] sm:max-w-lg sm:rounded-2xl dark:bg-stone-800 dark:text-stone-100',
    el('div', 'flex items-center justify-between border-b border-stone-200 px-4 py-3 dark:border-stone-700',
      el('h2', 'text-base font-semibold', t('filter.title')),
      closeButton),
    el('div', 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-4',
      el('p', `${MUTED} pt-3`, t('filter.intro')),
      ...sections),
    el('div', 'grid gap-2 border-t border-stone-200 px-4 py-3 dark:border-stone-700', showButton, countLine));
  dialog.setAttribute('aria-label', t('filter.label'));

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
        showButton.textContent = t('filter.showAll');
        countLine.textContent = t('filter.noneSet');
        return;
      }
      const fitting = counts.good + counts.partial;
      showButton.textContent = t('filter.showFitting', { n: fitting });
      countLine.textContent = t('filter.counts', counts);
    },
  };
}
