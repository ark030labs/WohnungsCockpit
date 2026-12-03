// Einstieg in 3 Schritten als Vollbild auf dem Handy (auf großen Bildschirmen mittig).
// Arbeitet auf einem Entwurf; erst „Fertig“ übernimmt ihn ins Profil (onDone), „Überspringen“
// lässt das Profil, wie es ist (onSkip).
import { el } from './dom.js';
import { DISTRICT_LOCALITIES } from '../lib/berlin-areas.js';
import { locale, t } from './i18n.js';
import { languageSelect } from './language-select.js';
import {
  RENT_CHOICES, ROOM_CHOICES, emptyAnswers, pickRooms, profileFromAnswers, roomSelected,
} from './onboarding.js';

const DISTRICTS = Object.keys(DISTRICT_LOCALITIES).sort((a, b) => a.localeCompare(b, 'de'));
const STEPS = 3;

const MUTED = 'text-sm text-stone-500 dark:text-stone-400';
const CHIP = 'relative cursor-pointer select-none rounded-full border border-stone-300 px-4 py-2 text-base dark:border-stone-600 '
  + 'has-checked:border-teal-700 has-checked:bg-teal-700 has-checked:text-white '
  + 'dark:has-checked:border-teal-600 dark:has-checked:bg-teal-600 has-focus-visible:outline-2 has-focus-visible:outline-teal-700';
const BUTTON = 'rounded-xl px-4 py-3 font-medium';
const PRIMARY = `${BUTTON} flex-1 bg-teal-700 text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500`;
const SECONDARY = `${BUTTON} text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-700`;

const euro = (n) => `${n.toLocaleString(locale())} €`;

/**
 * @param {object} options
 * @param {(profile) => ({ fitting: number, good: number, total: number } | null)} options.countFor
 *        Wie viele aktuelle Angebote passen zu diesem Profil? null, solange nichts geladen ist.
 * @param {(profile) => void} options.onDone
 * @param {() => void} options.onSkip
 */
export function createOnboarding({ countFor, onDone, onSkip }) {
  const answers = emptyAnswers();
  let step = 0;
  let districtCounts = {};

  // Schalter „Muss“, einer pro Schritt.
  function mustToggle(part, text) {
    const input = el('input', 'peer sr-only');
    input.type = 'checkbox';
    input.checked = answers[part].must;
    input.addEventListener('change', () => {
      answers[part].must = input.checked;
      updateFooter();
    });
    return el('label', 'relative mt-2 flex cursor-pointer items-start gap-3 rounded-xl bg-stone-100 p-3 text-sm dark:bg-stone-900',
      input,
      el('span', 'mt-0.5 h-5 w-9 shrink-0 rounded-full bg-stone-300 p-0.5 transition-colors peer-checked:bg-teal-700 peer-focus-visible:outline-2 peer-focus-visible:outline-teal-700 dark:bg-stone-600 dark:peer-checked:bg-teal-600 '
        + '[&>span]:block [&>span]:h-4 [&>span]:w-4 [&>span]:rounded-full [&>span]:bg-white [&>span]:transition-transform peer-checked:[&>span]:translate-x-4 rtl:peer-checked:[&>span]:-translate-x-4',
      el('span', '')),
      el('span', '', el('span', 'font-medium', t('ob.must')), ' ', text));
  }

  function rentStep() {
    const input = el('input', 'w-32 rounded-lg border border-stone-300 bg-white px-3 py-2 text-lg dark:border-stone-600 dark:bg-stone-900');
    Object.assign(input, { type: 'number', inputMode: 'numeric', min: '0', step: '10', placeholder: t('ob.rentExample') });
    input.setAttribute('aria-label', t('ob.rentLabel'));
    if (answers.rent.max) input.value = String(answers.rent.max);

    const chips = RENT_CHOICES.map((value) => {
      const radio = el('input', 'sr-only');
      Object.assign(radio, { type: 'radio', name: 'onboarding-rent', checked: answers.rent.max === value });
      radio.addEventListener('change', () => {
        answers.rent.max = value;
        input.value = String(value);
        updateFooter();
      });
      return { value, radio, label: el('label', CHIP, radio, euro(value)) };
    });
    input.addEventListener('input', () => {
      answers.rent.max = input.value === '' ? null : Number(input.value);
      for (const c of chips) c.radio.checked = c.value === answers.rent.max;
      updateFooter();
    });

    return [
      el('h2', 'text-2xl font-semibold tracking-tight', t('ob.rentTitle')),
      el('p', MUTED, t('ob.rentHint')),
      el('div', 'flex items-center gap-2 pt-2', el('span', MUTED, t('ob.atMost')), input, el('span', MUTED, t('ob.perMonth'))),
      el('div', 'flex flex-wrap gap-2', ...chips.map((c) => c.label)),
      mustToggle('rent', t('ob.rentMust')),
    ];
  }

  function roomsStep() {
    const box = el('div', 'flex flex-wrap gap-2 pt-2');
    const top = ROOM_CHOICES[ROOM_CHOICES.length - 1];
    const inputs = ROOM_CHOICES.map((value) => {
      const input = el('input', 'sr-only');
      input.type = 'checkbox';
      input.addEventListener('change', () => {
        answers.rooms = pickRooms(answers.rooms, value);
        sync();
        updateFooter();
      });
      box.append(el('label', `${CHIP} min-w-14 text-center`, input, value === top ? `${value}+` : String(value)));
      return [value, input];
    });
    function sync() {
      for (const [value, input] of inputs) input.checked = roomSelected(answers.rooms, value);
    }
    sync();
    return [
      el('h2', 'text-2xl font-semibold tracking-tight', t('ob.roomsTitle')),
      el('p', MUTED, t('ob.roomsHint')),
      box,
      mustToggle('rooms', t('ob.roomsMust')),
    ];
  }

  function districtsStep() {
    const box = el('div', 'flex flex-wrap gap-2 pt-2');
    for (const district of DISTRICTS) {
      const input = el('input', 'sr-only');
      Object.assign(input, { type: 'checkbox', checked: answers.districts.list.includes(district) });
      input.addEventListener('change', () => {
        const list = new Set(answers.districts.list);
        if (input.checked) list.add(district);
        else list.delete(district);
        answers.districts.list = DISTRICTS.filter((d) => list.has(d));
        updateFooter();
      });
      const count = districtCounts[district];
      box.append(el('label', `${CHIP} inline-flex items-center gap-1.5`, input, el('span', '', district),
        count === undefined ? null : el('span', 'text-sm opacity-60 tabular-nums', String(count))));
    }
    return [
      el('h2', 'text-2xl font-semibold tracking-tight', t('ob.districtsTitle')),
      el('p', MUTED, t('ob.districtsHint')),
      box,
      mustToggle('districts', t('ob.districtsMust')),
    ];
  }

  const STEP_BUILDERS = [rentStep, roomsStep, districtsStep];
  const isAnswered = [
    () => Number(answers.rent.max) > 0,
    () => answers.rooms.min !== null,
    () => answers.districts.list.length > 0,
  ];

  const progress = el('div', 'flex flex-1 gap-1.5');
  const stepLabel = el('p', `${MUTED} mt-4`);
  const skipButton = el('button', 'rounded-lg px-2 py-1 text-sm text-stone-500 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-700', t('ob.skip'));
  skipButton.type = 'button';
  const intro = el('p', 'mb-6 rounded-xl bg-teal-50 p-3 text-sm text-teal-900 dark:bg-teal-950 dark:text-teal-100',
    t('ob.intro'));
  const body = el('div', 'grid gap-3');
  const content = el('div', 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4', stepLabel, intro, body);
  const countLine = el('p', `${MUTED} text-center`);
  countLine.setAttribute('aria-live', 'polite');
  const backButton = el('button', SECONDARY, t('ob.back'));
  backButton.type = 'button';
  const nextButton = el('button', PRIMARY);
  nextButton.type = 'button';

  const dialog = el('dialog',
    'fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none flex-col overflow-clip bg-white p-0 text-stone-900 open:flex '
    + 'backdrop:bg-black/40 sm:m-auto sm:h-[min(44rem,92dvh)] sm:max-w-lg sm:rounded-2xl dark:bg-stone-800 dark:text-stone-100',
    // Sprache gleich hier wählbar: Der Einstieg ist das Erste, was man sieht.
    el('div', 'flex items-center gap-3 px-5 pb-1 pt-[max(1rem,env(safe-area-inset-top))]', progress, languageSelect(), skipButton),
    content,
    el('div', 'grid gap-2 border-t border-stone-200 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-stone-700',
      countLine,
      el('div', 'flex gap-2', backButton, nextButton)));
  dialog.setAttribute('aria-label', t('ob.label'));

  function updateFooter() {
    const answered = isAnswered[step]();
    const last = step === STEPS - 1;
    const counts = countFor(profileFromAnswers(answers));
    if (!counts) countLine.textContent = t('ob.loading');
    else if (counts.good === counts.total) countLine.textContent = t('ob.online', { n: counts.total });
    else countLine.textContent = t('ob.fitting', counts);
    if (last) nextButton.textContent = counts ? t('ob.showN', { n: counts.fitting }) : t('ob.done');
    else nextButton.textContent = t(answered ? 'ob.next' : 'ob.skipStep');
  }

  function render() {
    progress.replaceChildren(...Array.from({ length: STEPS }, (_, i) => el('span',
      `h-1.5 flex-1 rounded-full ${i <= step ? 'bg-teal-700 dark:bg-teal-500' : 'bg-stone-200 dark:bg-stone-700'}`)));
    stepLabel.textContent = t('ob.step', { step: step + 1, total: STEPS });
    intro.classList.toggle('hidden', step !== 0);
    body.replaceChildren(...STEP_BUILDERS[step]());
    backButton.classList.toggle('hidden', step === 0);
    content.scrollTop = 0;
    updateFooter();
  }

  function finish() {
    dialog.close();
    onDone(profileFromAnswers(answers));
  }

  nextButton.addEventListener('click', () => {
    if (step === STEPS - 1) finish();
    else {
      step += 1;
      render();
    }
  });
  backButton.addEventListener('click', () => {
    step = Math.max(0, step - 1);
    render();
  });
  skipButton.addEventListener('click', () => {
    dialog.close();
    onSkip();
  });
  // Escape bzw. Zurück-Taste auf Android: wie Überspringen.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dialog.close();
    onSkip();
  });
  document.body.append(dialog);

  return {
    open() {
      render();
      dialog.showModal();
      // Kein Autofokus aufs Eingabefeld: Die Tastatur soll nicht gleich die Hälfte verdecken.
      nextButton.focus();
    },
    /** Neue Daten da: Zahlen neben den Bezirken und Trefferzahl auffrischen. */
    refresh(counts) {
      districtCounts = counts;
      if (!dialog.open) return;
      if (step === 2) body.replaceChildren(...districtsStep());
      updateFooter();
    },
  };
}
