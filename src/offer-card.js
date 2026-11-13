// Eine Angebotskarte: Foto, Preis, Eckdaten, „Zum Anbieter“.
import { el } from './dom.js';
import {
  formatEuro, formatRooms, formatArea, formatFloor, formatAvailableFrom, formatLocation,
  formatOnlineSince, rentChange, safeUrl,
} from './format.js';

const CHIP = 'rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600 dark:bg-stone-700 dark:text-stone-300';

function photo(offer) {
  const src = safeUrl(offer.image_url);
  const box = el('div', 'aspect-[2/1] w-full overflow-hidden bg-stone-200 dark:bg-stone-700');
  if (!src) {
    box.append(el('div', 'flex h-full items-center justify-center text-sm text-stone-500 dark:text-stone-400', 'Kein Foto'));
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
    box.append(el('div', 'flex h-full items-center justify-center text-sm text-stone-500 dark:text-stone-400', 'Foto nicht verfügbar'));
  });
  box.append(img);
  return box;
}

function price(offer) {
  const warm = formatEuro(offer.rent_warm);
  const cold = formatEuro(offer.rent_cold);
  const change = rentChange(offer);
  const main = warm
    ? el('p', 'text-xl font-semibold', warm, el('span', 'ml-1 text-sm font-normal text-stone-500 dark:text-stone-400', 'warm'))
    : el('p', 'text-xl font-semibold', cold ?? 'Miete unbekannt',
      cold ? el('span', 'ml-1 text-sm font-normal text-stone-500 dark:text-stone-400', 'kalt, warm unbekannt') : null);
  const extra = warm && cold ? el('p', 'text-sm text-stone-500 dark:text-stone-400', `${cold} kalt`) : null;
  const changed = change
    ? el('p', change.direction === 'down' ? 'text-sm text-emerald-700 dark:text-emerald-400' : 'text-sm text-amber-700 dark:text-amber-400',
      `${change.direction === 'down' ? 'Miete gesenkt' : 'Miete erhöht'}, vorher ${formatEuro(change.before)}`)
    : null;
  return el('div', '', main, extra, changed);
}

const VERDICTS = {
  good: ['passt gut', 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200'],
  partial: ['passt teilweise', 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200'],
  unclear: ['unklar, prüfen', 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'],
  no: ['passt nicht', 'bg-stone-200 text-stone-700 dark:bg-stone-700 dark:text-stone-300'],
};
const REASON_STYLE = {
  ok: ['✓', 'text-emerald-700 dark:text-emerald-400', 'erfüllt'],
  near: ['≈', 'text-sky-700 dark:text-sky-400', 'knapp daneben'],
  fail: ['✗', 'text-rose-700 dark:text-rose-400', 'nicht erfüllt'],
  unknown: ['?', 'text-amber-700 dark:text-amber-400', 'unbekannt'],
};

/** „passt gut“-Abzeichen und Begründung pro Kriterium, z. B. „✓ Warmmiete ✗ Etage ? Baujahr“. */
function verdict(match) {
  if (!match?.verdict) return null;
  const [label, style] = VERDICTS[match.verdict];
  const reasons = match.reasons.map((r) => {
    const [sign, color, meaning] = REASON_STYLE[r.status];
    const item = el('li', 'whitespace-nowrap', el('span', `${color} font-semibold`, sign), ` ${r.label}`);
    item.title = `${r.label}: ${meaning}`;
    return item;
  });
  return el('div', 'flex flex-wrap items-center gap-x-3 gap-y-1',
    el('span', `rounded-full px-2.5 py-0.5 text-sm font-medium ${style}`, label),
    el('ul', 'flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-stone-600 dark:text-stone-300', ...reasons));
}

export function offerCard(offer, match = null, now = new Date()) {
  const facts = [formatRooms(offer.rooms), formatArea(offer.area), formatLocation(offer)].filter(Boolean).join(' · ');
  const chips = [
    formatAvailableFrom(offer.available_from, now),
    formatFloor(offer.floor),
    offer.wbs_required === true ? 'WBS nötig' : offer.wbs_required === false ? 'ohne WBS' : null,
    offer.build_year ? `Baujahr ${offer.build_year}` : null,
  ].filter(Boolean);

  const link = safeUrl(offer.url);
  const action = link
    ? Object.assign(
      el('a', 'inline-flex items-center justify-center rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 dark:bg-teal-600 dark:hover:bg-teal-500',
        'Zum Anbieter'),
      { href: link, target: '_blank', rel: 'noopener noreferrer' },
    )
    : null;

  const address = [offer.street, offer.postal_code].filter(Boolean).join(', ');

  const dimmed = match?.verdict === 'no' ? ' opacity-70' : '';
  return el('li', `overflow-hidden rounded-2xl bg-white shadow-sm dark:bg-stone-800${dimmed}`,
    photo(offer),
    el('div', 'grid gap-2 p-4',
      verdict(match),
      el('div', 'flex items-start justify-between gap-3',
        price(offer),
        el('p', 'shrink-0 text-right text-xs text-stone-500 dark:text-stone-400', offer.provider, el('br'), formatOnlineSince(offer.first_seen_at, now))),
      facts ? el('p', 'font-medium', facts) : null,
      address ? el('p', 'text-sm text-stone-500 dark:text-stone-400', address) : null,
      chips.length ? el('div', 'flex flex-wrap gap-1.5', ...chips.map((c) => el('span', CHIP, c))) : null,
      offer.title ? el('p', 'line-clamp-2 text-sm text-stone-600 dark:text-stone-300', offer.title) : null,
      action ? el('div', 'pt-1', action) : null,
    ),
  );
}
