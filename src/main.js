// Einstieg: Feed laden, nach dem Suchprofil bewerten, in die vier Bereiche
// Neu · Gemerkt · Aussortiert · Bewerbungen aufteilen, Liste und Anbieter-Stand anzeigen.
import './style.css';
import { fetchOffers, fetchProviderStatus } from './api.js';
import { el } from './dom.js';
import { offerCard } from './offer-card.js';
import { formatAgo, sortOffers } from './format.js';
import { applicationsCsv } from './export-csv.js';
import { exportFilename } from './applications-table.js';
import { activeCriteria, compareMatches, countByDistrict, countVerdicts, evaluate } from './match.js';
import { loadProfile, saveProfile } from './profile.js';
import { createFilterSheet } from './filter-sheet.js';
import { createOnboarding } from './onboarding-sheet.js';
import { markOnboarded, needsOnboarding } from './onboarding.js';
import {
  BUCKETS, BUCKET_LABELS, bucketOf, loadMarks, pruneDismissed, restoreMark, saveMarks, setBucket, splitOffers,
} from './marks.js';
import {
  clearAsk, loadViewed, markViewed, pendingAsk, pruneViewed, saveViewed,
} from './viewed.js';

const SORT_KEY = 'wohnungscockpit.sort';
const SORTS = ['best', 'newest', 'cheapest', 'largest'];
// Ein Anbieter gilt als „hängt“, wenn sein letzter erfolgreicher Abruf so lange her ist.
const STALE_AFTER_MS = 60 * 60 * 1000;

const $ = (id) => document.getElementById(id);
const state = {
  offers: [],
  missing: 0, // Angebote, die der Server nennt, die aber nicht angekommen sind
  status: [],
  sort: readSort(),
  profile: loadProfile(),
  matches: new Map(), // offer.id → Bewertung
  marks: loadMarks(),
  viewed: loadViewed(), // wann welcher Anbieter-Link geöffnet wurde, plus offene Nachfrage
  asking: null, // id der Karte, die gerade „Hast du dich beworben?“ fragt
  split: { new: [], saved: [], dismissed: [], applied: [] },
  tab: 'new',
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
  state.split = splitOffers(state.offers, state.marks);
  const everything = [state.split.new, state.split.saved, state.split.dismissed, state.split.applied].flat();
  state.matches = new Map(everything.map((o) => [o.id, evaluate(o, state.profile, now)]));
}

// Neu: nach Auswahl sortiert. Andere Bereiche: bei „passt am besten“ zuletzt Markiertes zuerst.
function sorted(list, tab) {
  if (state.sort === 'best') {
    if (tab !== 'new') return list;
    return sortOffers(list, 'newest').sort((a, b) => compareMatches(state.matches.get(a.id), state.matches.get(b.id)));
  }
  return sortOffers(list, state.sort);
}

/** Wie viele zeigt ein Bereich an? Neu: ohne „passt nicht“ (die sind eingeklappt). */
function tabCount(tab) {
  const list = state.split[tab];
  return tab === 'new' ? list.filter((o) => state.matches.get(o.id)?.verdict !== 'no').length : list.length;
}

function renderTabs() {
  const buttons = BUCKETS.map((tab) => {
    const active = tab === state.tab;
    // Vier gleich breite Felder, Zahl unter dem Namen – passt auch auf schmale Handys.
    const button = el('button',
      'flex min-w-0 flex-1 flex-col items-center rounded-xl px-1 py-1 text-[13px] leading-tight font-medium '
      + (active
        ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
        : 'text-stone-600 hover:bg-stone-200 dark:text-stone-300 dark:hover:bg-stone-800'),
      el('span', 'max-w-full truncate', BUCKET_LABELS[tab]),
      el('span', 'tabular-nums text-xs opacity-70', String(tabCount(tab))));
    Object.assign(button, { type: 'button' });
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(active));
    button.addEventListener('click', () => {
      if (state.tab === tab) return;
      state.tab = tab;
      renderTabs();
      renderOffers(new Date());
      window.scrollTo({ top: 0 });
    });
    return button;
  });
  $('tabs').replaceChildren(...buttons);
}

function renderHeader(now) {
  const active = activeCriteria(state.profile).length;
  // Zahlen beziehen sich auf „Neu“: Gemerktes und Aussortiertes zählt nicht mehr als Treffer.
  const counts = countVerdicts(state.split.new.map((o) => state.matches.get(o.id)));
  const total = state.split.new.length;

  $('summary').textContent = active
    ? `${counts.good + counts.partial} passen · ${total} neu insgesamt`
    : `${total} neue Angebote`;

  const dayAgo = now - 24 * 60 * 60 * 1000;
  const fresh = state.offers.filter((o) => new Date(o.first_seen_at) >= dayAgo).length;
  const lastOk = state.status.map((s) => new Date(s.last_ok_at)).filter((d) => !Number.isNaN(d.getTime()));
  $('freshness').textContent = [
    state.missing ? `${state.missing} Angebote nicht geladen – bitte neu laden` : null,
    `${fresh} neu seit gestern`,
    lastOk.length ? `aktualisiert ${formatAgo(new Date(Math.max(...lastOk)), now)}` : null,
  ].filter(Boolean).join(' · ');
  $('freshness').classList.toggle('text-amber-700', state.missing > 0);

  const badge = $('filter-count');
  badge.textContent = String(active);
  badge.classList.toggle('hidden', active === 0);

  filterSheet.update(counts, active > 0);
}

const EMPTY = {
  saved: 'Noch nichts gemerkt. Tippe bei einer Wohnung unter „Neu“ auf „Merken“, dann landet sie hier – auch wenn der Anbieter sie später offline nimmt.',
  dismissed: 'Nichts aussortiert. Was du unter „Neu“ aussortierst, landet hier und lässt sich zurückholen.',
  applied: 'Noch keine Bewerbung eingetragen. Unter „Gemerkt“ gibt es dafür den Knopf „Beworben“; das Datum wird automatisch gespeichert.',
};

function card(offer, tab, now) {
  return offerCard(offer, state.matches.get(offer.id), now, {
    bucket: tab,
    mark: state.marks[offer.id],
    onMove: move,
    viewedAt: state.viewed.at[offer.id],
    asking: state.asking === offer.id,
    onOpen: opened,
    onAnswer: answered,
  });
}

function renderOffers(now) {
  const tab = state.tab;
  const all = sorted(state.split[tab], tab);
  // Nur unter „Neu“ wird „passt nicht“ eingeklappt; in den anderen Bereichen hat man selbst entschieden.
  const visible = tab === 'new' ? all.filter((o) => state.matches.get(o.id)?.verdict !== 'no') : all;
  const hidden = tab === 'new' ? all.filter((o) => state.matches.get(o.id)?.verdict === 'no') : [];

  $('offers').replaceChildren(...visible.map((o) => card(o, tab, now)));
  $('hidden-offers').replaceChildren(...(state.showHidden ? hidden.map((o) => card(o, tab, now)) : []));

  const exportable = tab === 'applied' && all.length > 0;
  $('export-box').classList.toggle('hidden', !exportable);
  $('export-box').classList.toggle('flex', exportable);
  $('hidden-box').classList.toggle('hidden', hidden.length === 0);
  $('toggle-hidden').textContent = state.showHidden
    ? `${hidden.length} unpassende wieder ausblenden`
    : `${hidden.length} ${hidden.length === 1 ? 'Angebot passt' : 'Angebote passen'} nicht – trotzdem zeigen`;

  if (tab !== 'new') {
    showMessage(all.length ? '' : EMPTY[tab]);
  } else if (!state.offers.length) {
    showMessage('Gerade sind keine Angebote online. Die Liste füllt sich von selbst, sobald die Anbieter neue Wohnungen einstellen.');
  } else if (!all.length) {
    showMessage('Du hast alle aktuellen Angebote schon einsortiert. Neue Wohnungen erscheinen hier, sobald die Anbieter sie einstellen.');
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

// Hinweis unten mit „Rückgängig“ nach jedem Verschieben.
let toastTimer;
let undo = null;
function hideToast() {
  undo = null;
  $('toast').classList.replace('flex', 'hidden');
}
function showToast(text, undoFn) {
  undo = undoFn;
  $('toast-text').textContent = text;
  $('toast').classList.replace('hidden', 'flex');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 5000);
}
$('toast-undo').addEventListener('click', () => {
  const fn = undo;
  hideToast();
  fn?.();
});

// Bewerbungen als Datei speichern (Nachweis für Beratungsstellen). Bleibt im Browser, nichts geht an den Server.
function download(data, type, filename) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = el('a');
  Object.assign(link, { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('export-xlsx').addEventListener('click', async () => {
  const { applicationsXlsx, XLSX_TYPE } = await import('./export-xlsx.js');
  download(applicationsXlsx(state.split.applied, state.marks), XLSX_TYPE, exportFilename('xlsx'));
});
$('export-csv').addEventListener('click', () => {
  download(applicationsCsv(state.split.applied, state.marks), 'text/csv;charset=utf-8', exportFilename('csv'));
});

const MOVE_TEXT = {
  new: 'Zurück unter „Neu“', saved: 'Gemerkt', dismissed: 'Aussortiert', applied: 'Als Bewerbung eingetragen',
};

function storeMarks() {
  if (!saveMarks(state.marks)) {
    showMessage('Achtung: Dein Browser speichert gerade nichts. Merken und Aussortieren gelten nur bis zum Neuladen.');
  }
}

// Nach dem Verschieben alles neu aufteilen; die Scroll-Position bleibt.
function refresh() {
  const now = new Date();
  evaluateAll(now);
  renderHeader(now);
  renderTabs();
  renderOffers(now);
}

function move(offer, target) {
  const previous = setBucket(state.marks, offer, target, new Date());
  storeMarks();
  refresh();
  showToast(MOVE_TEXT[target], () => {
    restoreMark(state.marks, offer.id, previous);
    storeMarks();
    refresh();
  });
}

function storeViewed() {
  saveViewed(state.viewed); // ohne Speicher gilt es nur bis zum Neuladen, nicht schlimm
}

// Link zum Anbieter geöffnet: Zeit merken. Gefragt wird erst beim Zurückkommen.
function opened(offer) {
  markViewed(state.viewed, offer.id, new Date());
  storeViewed();
  state.asking = null;
}

// Antwort auf „Hast du dich beworben?“. „Ja“ trägt die Bewerbung ein (mit Rückgängig).
function answered(offer, applied) {
  const ask = state.viewed.ask;
  clearAsk(state.viewed, offer.id);
  storeViewed();
  state.asking = null;
  if (!applied) {
    refresh();
    return;
  }
  const previous = setBucket(state.marks, offer, 'applied', new Date());
  storeMarks();
  refresh();
  showToast(MOVE_TEXT.applied, () => {
    restoreMark(state.marks, offer.id, previous);
    storeMarks();
    state.viewed.ask = ask;
    storeViewed();
    state.asking = offer.id;
    refresh();
  });
}

// Karte so ins Bild holen, dass die Nachfrage oben direkt unter der festen Kopfzeile steht.
function bringIntoView(node) {
  const headerBottom = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
  const top = node.getBoundingClientRect().top;
  if (top >= headerBottom && top < window.innerHeight * 0.5) return; // steht schon gut
  window.scrollBy({ top: top - headerBottom - 12 });
}

/**
 * Zurück in der App (oder neu geladen, weil das Handy die Seite verworfen hat):
 * Gibt es eine offene Nachfrage, zeigt die Karte sie und kommt ins Bild.
 */
function welcomeBack() {
  if (!state.loaded || document.visibilityState === 'hidden') return;
  const now = new Date();
  let id = pendingAsk(state.viewed, (x) => bucketOf(state.marks, x), now);
  const tab = id ? bucketOf(state.marks, id) : null;
  if (id && !state.split[tab].some((o) => o.id === id)) id = null; // offline und nie markiert
  const recent = Object.values(state.viewed.at).some((at) => now - new Date(at) < 60 * 60 * 1000);
  if (id === state.asking && !recent) return; // nichts Neues, Liste nicht unnötig neu bauen
  const changed = id !== state.asking;
  state.asking = id;
  if (id) {
    state.tab = tab;
    if (tab === 'new' && state.matches.get(id)?.verdict === 'no') state.showHidden = true;
  }
  refresh();
  if (!id || !changed) return;
  const node = document.querySelector(`[data-offer-id="${CSS.escape(id)}"]`);
  if (node) bringIntoView(node);
}

document.addEventListener('visibilitychange', welcomeBack);
window.addEventListener('focus', welcomeBack);
window.addEventListener('pageshow', (event) => { if (event.persisted) welcomeBack(); });

function render() {
  const now = new Date();
  evaluateAll(now);
  renderHeader(now);
  renderTabs();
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
  renderTabs();
  clearTimeout(listTimer);
  listTimer = setTimeout(() => renderOffers(new Date()), 200);
}

let districtCounts = {};
let filterSheet;
// Das Filterfeld baut seine Felder einmal aus dem Profil; wird das Profil ersetzt, neu bauen.
function buildFilterSheet() {
  filterSheet?.remove();
  filterSheet = createFilterSheet({ profile: state.profile, onChange: profileChanged });
  if (Object.keys(districtCounts).length) filterSheet.setDistrictCounts(districtCounts);
}
buildFilterSheet();
$('open-filter').addEventListener('click', () => filterSheet.open());

// Einstieg in 3 Schritten, nur beim allerersten Öffnen (ohne Profil und Markierungen).
// Zählt live mit, wie viele der neuen Angebote zum Entwurf passen.
function countFor(profile) {
  if (!state.loaded) return null;
  const now = new Date();
  const total = state.split.new.length;
  if (!activeCriteria(profile).length) return { fitting: total, good: total, total };
  const counts = countVerdicts(state.split.new.map((o) => evaluate(o, profile, now)));
  return { fitting: counts.good + counts.partial, good: counts.good, total };
}
const onboarding = needsOnboarding(globalThis.localStorage, state.profile)
  ? createOnboarding({
    countFor,
    onDone(profile) {
      markOnboarded();
      state.profile = profile;
      saveProfile(profile);
      buildFilterSheet();
      state.tab = 'new';
      if (state.loaded) render();
      window.scrollTo({ top: 0 });
    },
    onSkip: () => markOnboarded(),
  })
  : null;
onboarding?.open();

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
    const [{ offers, missing }, status] = await Promise.all([fetchOffers(), fetchProviderStatus()]);
    state.offers = offers;
    state.missing = missing;
    state.status = status;
    state.loaded = true;
    // Nur bei vollständigem Feed vergessen – sonst gingen Aussortierte verloren, die bloß fehlen.
    if (offers.length && !missing && pruneDismissed(state.marks, offers)) storeMarks();
    if (offers.length && !missing && pruneViewed(state.viewed, offers, state.marks)) storeViewed();
    districtCounts = countByDistrict(offers);
    filterSheet.setDistrictCounts(districtCounts);
    render();
    onboarding?.refresh(districtCounts);
    welcomeBack();
  } catch (error) {
    console.error(error);
    $('summary').textContent = '';
    showMessage('Die Angebote konnten gerade nicht geladen werden. Bitte später noch einmal versuchen.');
  }
}

load();
