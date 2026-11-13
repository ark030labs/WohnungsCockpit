// Einstieg: Feed laden, nach dem Suchprofil bewerten, Liste und Anbieter-Stand anzeigen.
import './style.css';
import { fetchOffers, fetchProviderStatus } from './api.js';
import { el } from './dom.js';
import { offerCard } from './offer-card.js';
import { formatAgo, sortOffers } from './format.js';
import { activeCriteria, compareMatches, countByDistrict, countVerdicts, evaluate } from './match.js';
import { loadProfile, saveProfile } from './profile.js';
import { createFilterSheet } from './filter-sheet.js';

const SORT_KEY = 'wohnungscockpit.sort';
const SORTS = ['best', 'newest', 'cheapest', 'largest'];
// Ein Anbieter gilt als „hängt“, wenn sein letzter erfolgreicher Abruf so lange her ist.
const STALE_AFTER_MS = 60 * 60 * 1000;

const $ = (id) => document.getElementById(id);
const state = {
  offers: [],
  status: [],
  sort: readSort(),
  profile: loadProfile(),
  matches: new Map(), // offer.id → Bewertung
  showHidden: false,
  loaded: false,
};

function readSort() {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return SORTS.includes(saved) ? saved : 'best';
  } catch {
    return 'best';
  }
}

function showMessage(text) {
  const box = $('message');
  box.textContent = text;
  box.classList.toggle('hidden', !text);
}

function evaluateAll(now) {
  state.matches = new Map(state.offers.map((o) => [o.id, evaluate(o, state.profile, now)]));
}

function sorted() {
  const list = sortOffers(state.offers, state.sort === 'best' ? 'newest' : state.sort);
  if (state.sort === 'best') list.sort((a, b) => compareMatches(state.matches.get(a.id), state.matches.get(b.id)));
  return list;
}

function renderHeader(now) {
  const active = activeCriteria(state.profile).length;
  const counts = countVerdicts([...state.matches.values()]);
  const total = state.offers.length;

  $('summary').textContent = active
    ? `${counts.good + counts.partial} passen · ${total} insgesamt`
    : `${total} Angebote`;

  const dayAgo = now - 24 * 60 * 60 * 1000;
  const fresh = state.offers.filter((o) => new Date(o.first_seen_at) >= dayAgo).length;
  const lastOk = state.status.map((s) => new Date(s.last_ok_at)).filter((d) => !Number.isNaN(d.getTime()));
  $('freshness').textContent = [
    `${fresh} neu seit gestern`,
    lastOk.length ? `aktualisiert ${formatAgo(new Date(Math.max(...lastOk)), now)}` : null,
  ].filter(Boolean).join(' · ');

  const badge = $('filter-count');
  badge.textContent = String(active);
  badge.classList.toggle('hidden', active === 0);

  filterSheet.update(counts, active > 0);
}

function renderOffers(now) {
  const all = sorted();
  const visible = all.filter((o) => state.matches.get(o.id)?.verdict !== 'no');
  const hidden = all.filter((o) => state.matches.get(o.id)?.verdict === 'no');

  $('offers').replaceChildren(...visible.map((o) => offerCard(o, state.matches.get(o.id), now)));
  $('hidden-offers').replaceChildren(...(state.showHidden ? hidden.map((o) => offerCard(o, state.matches.get(o.id), now)) : []));

  $('hidden-box').classList.toggle('hidden', hidden.length === 0);
  $('toggle-hidden').textContent = state.showHidden
    ? `${hidden.length} unpassende wieder ausblenden`
    : `${hidden.length} ${hidden.length === 1 ? 'Angebot passt' : 'Angebote passen'} nicht – trotzdem zeigen`;

  if (!state.offers.length) {
    showMessage('Gerade sind keine Angebote online. Die Liste füllt sich von selbst, sobald die Anbieter neue Wohnungen einstellen.');
  } else if (!visible.length) {
    showMessage('Zu deinen Einstellungen passt gerade kein Angebot. Lockere einen Muss-Punkt im Filter, oder schau später wieder rein – neue Wohnungen kommen laufend dazu.');
  } else {
    showMessage('');
  }
}

function renderStatus(now) {
  const rows = state.status.map((s) => {
    const stale = !s.last_ok_at || now - new Date(s.last_ok_at) > STALE_AFTER_MS;
    const when = s.last_ok_at ? `erfolgreich ${formatAgo(s.last_ok_at, now)}` : 'noch kein erfolgreicher Abruf';
    return el('li', 'flex items-center justify-between gap-3 px-4 py-2',
      el('span', 'font-medium', s.provider),
      el('span', stale ? 'text-right text-amber-700 dark:text-amber-400' : 'text-right text-stone-500 dark:text-stone-400',
        `${s.active_offers} Angebote · ${when}`));
  });
  $('status-list').replaceChildren(...rows);
  $('status').classList.toggle('hidden', rows.length === 0);
}

function render() {
  const now = new Date();
  evaluateAll(now);
  renderHeader(now);
  renderOffers(now);
  renderStatus(now);
}

// Beim Tippen im Filter: Trefferzahl sofort, die Liste dahinter kurz verzögert (spart Arbeit).
let listTimer;
function profileChanged() {
  saveProfile(state.profile);
  if (!state.loaded) return;
  const now = new Date();
  evaluateAll(now);
  renderHeader(now);
  clearTimeout(listTimer);
  listTimer = setTimeout(() => renderOffers(new Date()), 200);
}

const filterSheet = createFilterSheet({ profile: state.profile, onChange: profileChanged });
$('open-filter').addEventListener('click', () => filterSheet.open());

$('toggle-hidden').addEventListener('click', () => {
  state.showHidden = !state.showHidden;
  renderOffers(new Date());
});

const sortSelect = $('sort');
sortSelect.value = state.sort;
sortSelect.addEventListener('change', () => {
  state.sort = sortSelect.value;
  try {
    localStorage.setItem(SORT_KEY, state.sort);
  } catch {
    // Ohne Speicher gilt die Sortierung nur bis zum Neuladen.
  }
  renderOffers(new Date());
});

async function load() {
  try {
    const [offers, status] = await Promise.all([fetchOffers(), fetchProviderStatus()]);
    state.offers = offers;
    state.status = status;
    state.loaded = true;
    filterSheet.setDistrictCounts(countByDistrict(offers));
    render();
  } catch (error) {
    console.error(error);
    $('summary').textContent = '';
    showMessage('Die Angebote konnten gerade nicht geladen werden. Bitte später noch einmal versuchen.');
  }
}

load();
