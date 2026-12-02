// Erreichbarkeitstest: Ist die Suchseite jedes Anbieters erreichbar, und finden wir darauf
// Angebote? Läuft unverändert in Supabase (Deno) und lokal (Node), damit beide Ergebnisse
// vergleichbar sind. Nur `fetch`, keine Pakete.

const USER_AGENT =
  "Mozilla/5.0 (compatible; WohnungsCockpit/0.1; +https://github.com/ark030labs/WohnungsCockpit)";

const TIMEOUT_MS = 15000;

export const PROVIDERS = [
  {
    name: "degewo",
    url: "https://www.degewo.de/immosuche",
    kind: "html",
    detailPath: /^\/immosuche\/details\/[^/]+\/?$/,
  },
  {
    name: "WBM",
    url: "https://www.wbm.de/wohnungen-berlin/angebote/",
    kind: "html",
    detailPath: /^\/wohnungen-berlin\/angebote\/details\/[^/]+\/?$/,
  },
  {
    name: "Gewobag",
    // Ohne die (leeren) Suchparameter zeigt die Seite keine Angebote.
    url:
      "https://www.gewobag.de/fuer-mietinteressentinnen/suche/wohnung/" +
      "?gesamtmiete_von&gesamtmiete_bis=&zimmer_von&zimmer_bis&sort-by",
    kind: "html",
    detailPath: /^\/fuer-mietinteressentinnen\/mietangebote\/\d{4}-\d{5}-\d{4}-\d{4}\/?$/,
  },
  {
    name: "GESOBAU",
    url: "https://www.gesobau.de/mieten/wohnungssuche/",
    kind: "html",
    detailPath: /^\/mieten\/wohnungssuche\/detailseite\/[^/]+\/?$/,
  },
  {
    name: "HOWOGE",
    url:
      "https://www.howoge.de/?type=999&tx_howrealestate_json_list[action]=immoList" +
      "&tx_howrealestate_json_list[page]=1&tx_howrealestate_json_list[limit]=100",
    kind: "json",
    countOffers: (data) => (Array.isArray(data?.immoobjects) ? data.immoobjects.length : 0),
  },
  {
    name: "berlinovo",
    // Seit 30.11.2026 lädt die Suchseite die Wohnungen per Skript aus dieser JSON-Liste.
    url: "https://www.berlinovo.de/de/json/apartments",
    kind: "json",
    countOffers: (data) =>
      Array.isArray(data) ? data.filter((item) => /^\/wohnung-id\//.test(item?.url ?? "")).length : 0,
  },
  {
    name: "STADT UND LAND",
    url: "https://d2396ha8oiavw0.cloudfront.net/sul-main/immoSearch?limit=100",
    kind: "json",
    countOffers: (data) =>
      Array.isArray(data?.data)
        ? data.data.filter((item) => item?.details?.immoType === "wohnung").length
        : 0,
  },
];

// Typische Hinweise darauf, dass statt der Seite eine Sperr- oder Prüfseite kam.
const BLOCK_HINTS = [
  /cf-chl|challenge-platform|just a moment/i,
  /access denied|zugriff verweigert/i,
  /captcha/i,
  /request blocked|you have been blocked/i,
];

function countDetailLinks(html, baseUrl, detailPath) {
  const links = new Set();
  for (const match of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
    try {
      const url = new URL(match[1].replaceAll("&amp;", "&"), baseUrl);
      if (detailPath.test(url.pathname)) links.add(url.origin + url.pathname);
    } catch {
      // ungültiger Link – ignorieren
    }
  }
  return links.size;
}

async function probeOne(provider) {
  const started = Date.now();
  const result = { provider: provider.name, url: provider.url };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(provider.url, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "user-agent": USER_AGENT,
        accept:
          provider.kind === "json"
            ? "application/json,*/*;q=0.8"
            : "text/html,application/xhtml+xml,*/*;q=0.8",
        "accept-language": "de-DE,de;q=0.9",
      },
    });
    const body = await response.text();
    result.status = response.status;
    result.bytes = body.length;
    result.blockHint = BLOCK_HINTS.find((re) => re.test(body.slice(0, 20000)))?.source ?? null;

    if (provider.kind === "json") {
      try {
        result.offers = provider.countOffers(JSON.parse(body));
      } catch {
        result.offers = 0;
        result.note = "Antwort ist kein JSON";
      }
    } else {
      result.offers = countDetailLinks(body, response.url || provider.url, provider.detailPath);
    }
    result.ok = response.ok && result.offers > 0 && !result.blockHint;
  } catch (error) {
    result.ok = false;
    result.error = error?.name === "AbortError" ? `Zeitüberschreitung (${TIMEOUT_MS} ms)` : String(error);
  } finally {
    clearTimeout(timer);
    result.ms = Date.now() - started;
  }
  return result;
}

export async function probeAll() {
  return Promise.all(PROVIDERS.map(probeOne));
}
