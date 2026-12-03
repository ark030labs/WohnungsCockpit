// Eine Angebotskarte: Foto, Preis, Eckdaten, „Zum Anbieter“ und je nach Bereich
// Knöpfe zum Merken, Aussortieren, „Beworben“ oder Zurückholen.
import { el } from './dom.js';
import {
  formatEuro, formatRooms, formatArea, formatFloor, formatAvailableFrom, formatLocation,
  formatOnlineSince, rentChange, safeUrl,
} from './format.js';
import { formatViewed } from './viewed.js';
import { criterionLabel } from './match.js';
import { locale, t } from './i18n.js';

const CHIP = 'rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600 dark:bg-stone-700 dark:text-stone-300';

function photo(offer) {
  const src = safeUrl(offer.image_url);
  const box = el('div', 'aspect-[2/1] w-full overflow-hidden bg-stone-200 dark:bg-stone-700');
  if (!src) {
    box.append(el('div', 'flex h-full items-center justify-center text-sm text-stone-500 dark:text-stone-400', t('card.noPhoto')));
    return box;
  }
  const img = el('img', 'h-full w-full object-cover');
  img.src = src;
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => {
    img.remove();
    box.append(el('div', 'flex h-full items-center justify-center text-sm text-stone-500 dark:text-stone-400', t('card.photoFailed')));
  });
  box.append(img);
  return box;
}

function price(offer) {
  const warm = formatEuro(offer.rent_warm);
  const cold = formatEuro(offer.rent_cold);
  const change = rentChange(offer);
  const main = warm
    ? el('p', 'text-xl font-semibold', warm, el('span', 'ms-1 text-sm font-normal text-stone-500 dark:text-stone-400', t('card.warm')))
    : el('p', 'text-xl font-semibold', cold ?? t('card.rentUnknown'),
      cold ? el('span', 'ms-1 text-sm font-normal text-stone-500 dark:text-stone-400', t('card.coldWarmUnknown')) : null);
  const extra = warm && cold ? el('p', 'text-sm text-stone-500 dark:text-stone-400', t('card.cold', { amount: cold })) : null;
  const changed = change
    ? el('p', change.direction === 'down' ? 'text-sm text-emerald-700 dark:text-emerald-400' : 'text-sm text-amber-700 dark:text-amber-400',
      t(change.direction === 'down' ? 'card.rentDown' : 'card.rentUp', { amount: formatEuro(change.before) }))
    : null;
  return el('div', '', main, extra, changed);
}

// Texte über t(`verdict.${…}`) bzw. t(`reason.${…}`), hier nur die Farben.
const VERDICTS = {
  good: ['bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'],
  partial: ['bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200'],
  unclear: ['bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'],
  no: ['bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-300'],
};
const REASON_STYLE = {
  ok: ['✓', 'text-emerald-700 dark:text-emerald-400'],
  near: ['≈', 'text-sky-700 dark:text-sky-400'],
  fail: ['✗', 'text-rose-700 dark:text-rose-400'],
  unknown: ['?', 'text-amber-700 dark:text-amber-400'],
};

/** „passt gut“-Abzeichen und Begründung pro Kriterium, z. B. „✓ Warmmiete ✗ Etage ? Baujahr“. */
function verdict(match) {
  if (!match?.verdict) return null;
  const [style] = VERDICTS[match.verdict];
  const label = t(`verdict.${match.verdict}`);
  const reasons = match.reasons.map((r) => {
    const [sign, color] = REASON_STYLE[r.status];
    const name = criterionLabel(r.key);
    const item = el('li', 'whitespace-nowrap', el('span', `${color} font-semibold`, sign), ` ${name}`);
    item.title = `${name}: ${t(`reason.${r.status}`)}`;
    return item;
  });
  return el('div', 'flex flex-wrap items-center gap-x-3 gap-y-1',
    el('span', `rounded-full px-2.5 py-0.5 text-sm font-medium ${style}`, label),
    el('ul', 'flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-stone-600 dark:text-stone-300', ...reasons));
}

const BUTTON = 'inline-flex items-center justify-center rounded-lg border border-stone-300 px-2.5 py-2 text-sm font-medium '
  + 'hover:bg-stone-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 '
  + 'dark:border-stone-600 dark:hover:bg-stone-700';

// Knöpfe pro Bereich: [Text-Schlüssel, Ziel-Bereich]
const MOVES = {
  new: [['btn.save', 'saved'], ['btn.dismiss', 'dismissed']],
  saved: [['btn.applied', 'applied'], ['btn.unsave', 'new']],
  dismissed: [['btn.restore', 'new']],
  applied: [['btn.backToSaved', 'saved']],
};

function formatDay(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString(locale(), { day: 'numeric', month: 'numeric', year: 'numeric' });
}

// Nachfrage nach dem Besuch beim Anbieter: groß und oben in der Karte, damit man sie am Handy sofort sieht.
function askApplied(offer, onAnswer) {
  const yes = el('button',
    'flex-1 rounded-lg bg-teal-700 px-3 py-3 text-base font-semibold text-white hover:bg-teal-800 '
    + 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500',
    t('card.askYes'));
  const no = el('button',
    'rounded-lg px-3 py-3 text-sm font-medium text-teal-900 hover:bg-teal-100 '
    + 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:text-teal-100 dark:hover:bg-teal-900',
    t('card.askNo'));
  for (const [button, applied] of [[yes, true], [no, false]]) {
    button.type = 'button';
    button.addEventListener('click', () => onAnswer(offer, applied));
  }
  return el('div', 'grid gap-2 rounded-xl bg-teal-50 p-3 dark:bg-teal-950',
    el('p', 'font-medium text-teal-900 dark:text-teal-100', t('card.askQuestion')),
    el('div', 'flex gap-2', yes, no));
}

/**
 * options.bucket:   Bereich der Karte ('new' | 'saved' | 'dismissed' | 'applied'), ohne → keine Knöpfe
 * options.mark:     gespeicherte Markierung (für „Beworben am …“)
 * options.onMove:   (offer, zielBereich) => void
 * options.viewedAt: wann der Link zum Anbieter zuletzt geöffnet wurde (ISO), für „angeschaut …“
 * options.asking:   true → Nachfrage „Hast du dich beworben?“ zeigen
 * options.onOpen:   (offer) => void, beim Öffnen des Links
 * options.onAnswer: (offer, beworben) => void, Antwort auf die Nachfrage
 */
export function offerCard(offer, match = null, now = new Date(), {
  bucket = null, mark = null, onMove = null, viewedAt = null, asking = false, onOpen = null, onAnswer = null,
} = {}) {
  // Jeder Wert für sich (bdi): Bei Arabisch würfelt die Schreibrichtung sonst Zahlen und Namen durcheinander.
  const facts = [formatRooms(offer.rooms), formatArea(offer.area), formatLocation(offer)].filter(Boolean)
    .flatMap((fact, i) => (i ? [' · ', el('bdi', '', fact)] : [el('bdi', '', fact)]));
  const chips = [
    formatAvailableFrom(offer.available_from, now),
    formatFloor(offer.floor),
    offer.wbs_required === true ? t('card.wbsNeeded') : offer.wbs_required === false ? t('card.noWbs') : null,
    offer.build_year ? t('card.buildYear', { year: offer.build_year }) : null,
  ].filter(Boolean);

  const link = safeUrl(offer.url);
  const action = link
    ? Object.assign(
      el('a', 'inline-flex items-center justify-center rounded-lg bg-teal-700 px-3 py-2 text-sm font-medium text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500',
        t('card.toProvider')),
      { href: link, target: '_blank', rel: 'noopener noreferrer' },
    )
    : null;
  if (action && onOpen) {
    action.addEventListener('click', () => onOpen(offer));
    // Mittlere Maustaste öffnet auch einen neuen Tab.
    action.addEventListener('auxclick', (event) => { if (event.button === 1) onOpen(offer); });
  }

  const address = [offer.street, offer.postal_code].filter(Boolean).join(', ');

  const moves = bucket && onMove ? MOVES[bucket].map(([label, target]) => {
    const button = el('button', BUTTON, t(label));
    button.type = 'button';
    button.addEventListener('click', () => onMove(offer, target));
    return button;
  }) : [];

  const applied = mark?.appliedAt && bucket === 'applied' ? formatDay(mark.appliedAt) : null;
  const notes = [
    applied ? el('span', 'font-medium text-teal-800 dark:text-teal-300', t('card.appliedOn', { date: applied })) : null,
    offer.gone ? el('span', 'font-medium text-amber-700 dark:text-amber-400', t('card.gone')) : null,
    viewedAt ? el('span', 'text-stone-500 dark:text-stone-400', formatViewed(viewedAt, now)) : null,
  ].filter(Boolean);

  const dimmed = match?.verdict === 'no' ? ' opacity-70' : '';
  const ring = asking ? ' ring-2 ring-teal-600 dark:ring-teal-400' : '';
  const card = el('li', `overflow-hidden rounded-2xl bg-white shadow-sm dark:bg-stone-800${asking ? '' : dimmed}${ring}`,
    photo(offer),
    el('div', 'grid gap-2 p-4',
      asking && onAnswer ? askApplied(offer, onAnswer) : null,
      notes.length ? el('p', 'flex flex-wrap gap-x-3 text-sm', ...notes) : null,
      verdict(match),
      el('div', 'flex items-start justify-between gap-3',
        price(offer),
        el('p', 'shrink-0 text-end text-xs text-stone-500 dark:text-stone-400', offer.provider, el('br'), offer.gone ? null : formatOnlineSince(offer.first_seen_at, now))),
      facts.length ? el('p', 'font-medium', ...facts) : null,
      address ? el('p', 'text-sm text-stone-500 dark:text-stone-400', address) : null,
      chips.length ? el('div', 'flex flex-wrap gap-1.5', ...chips.map((c) => el('span', CHIP, c))) : null,
      offer.title ? el('p', 'line-clamp-2 text-sm text-stone-600 dark:text-stone-300', offer.title) : null,
      action || moves.length ? el('div', 'flex flex-wrap gap-2 pt-1', action, ...moves) : null,
    ),
  );
  card.dataset.offerId = offer.id;
  return card;
}
