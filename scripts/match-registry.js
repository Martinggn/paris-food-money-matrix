/**
 * Links OpenStreetMap venues to the companies that run them, using the
 * French business registry (recherche-entreprises.api.gouv.fr, free public API).
 *
 * Usage: npm run data:match-registry   (resumable: re-run to continue)
 *
 * Inputs:  data/source/osm-places.json, data/source/restaurants.csv (optional)
 * Outputs: data/source/osm-addresses.json   postcodes for venues missing one
 *          data/source/registry-cache.json   venue (osm_id) → { siren, distance, method } | null
 *          data/source/registry-companies.json  siren → company summary (directors, sites…)
 *
 * Passes:
 *   1. name search   — same name, same postcode, food & drink company within 75 m
 *   2. nearby search — food & drink companies within 60 m whose name or trading
 *                      name resembles the venue's (for venues pass 1 missed)
 *   2b. same address — still unmatched venues: one name contained in the other
 *                      ("Bouillon Julien" / "JULIEN"), establishment within 25 m
 *   3. companies     — directors of every matched company, of their parent
 *                      companies, and of companies cited in the research sheet
 *
 * Privacy: only first and last names of directors are kept (no birth dates), and
 * the company's diffusion status is stored so non-public records are never shown.
 */

const fs = require("fs");
const path = require("path");
const { parseCsv } = require("./lib/csv");

const DIR = path.join(__dirname, "..", "data", "source");
const FILES = {
  places: path.join(DIR, "osm-places.json"),
  addresses: path.join(DIR, "osm-addresses.json"),
  matches: path.join(DIR, "registry-cache.json"),
  companies: path.join(DIR, "registry-companies.json"),
  research: path.join(DIR, "restaurants.csv"),
};

const API = "https://recherche-entreprises.api.gouv.fr";
const NAME_SEARCH_DISTANCE = 75;   // metres
const NEARBY_RADIUS_KM = 0.06;
const NEARBY_MAX_DISTANCE = 60;    // metres
const NEARBY_MAX_PAGES = 8;        // 25 companies per page
const ADDRESS_RADIUS_KM = 0.03;
const ADDRESS_MAX_DISTANCE = 25;   // metres: same building
const WORKERS = 6;
const REQUEST_SPACING_MS = 170;    // API limit: 7 requests / second

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const readJson = (file, fallback) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : fallback);
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data));

function distance(aLat, aLng, bLat, bLng) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ---------- Name similarity ---------- */

const STOP_WORDS = new Set(("le la les l de du des d au aux a et en chez the of and restaurant resto cafe bar " +
  "brasserie bistrot bistro pizzeria paris sas sarl eurl sasu snc sa").split(" "));

const tokens = (text) => String(text || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, " ").split(" ").filter((t) => t.length > 1 && !STOP_WORDS.has(t));

/**
 * True when two names clearly designate the same business.
 * Strict on purpose: "Le Café Noir" must not match "Noir Coffee Shop".
 */
function sameName(a, b) {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return false;
  const ca = ta.join(""), cb = tb.join("");
  if (ca === cb) return true;

  // All words of the shorter name found as whole words in the longer one,
  // only if both are of similar length ("Perle d'Or" ≠ "Perle d'Orient")
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const smallLength = small.join("").length, bigLength = big.join("").length;
  if (smallLength >= 6 && smallLength / bigLength >= 0.6 && small.every((t) => big.includes(t))) return true;

  // Shared significant words, only for multi-word names
  if (ta.length < 2 || tb.length < 2) return false;
  const shared = ta.filter((t) => t.length >= 3 && tb.includes(t)).length;
  return shared >= 2 && shared / Math.min(ta.length, tb.length) >= 0.6;
}

// Legal-form and filler words that say nothing about which venue it is
const COMPANY_WORDS = new Set("societe commerciale exploitation ste sci holding groupe france".split(" "));
// Words too common to identify a venue on their own (manual review, Dec 2026)
const GENERIC_WORDS = new Set(("terrasse comptoir sushi pizza coffee petit petite moulin station troquet libanais " +
  "primeur reserve victoria croissant madeleine olivier butte henri marie barista indochine story atelier " +
  "jardin rouge europe marcel germain lamarck marceau pages coin place royal grill").split(" "));

/**
 * Looser test, used only at the same address: every word of one name appears
 * as a whole word in the other ("Bouillon Julien" / "JULIEN",
 * "Chez Gladines" / "GLADINES BUTTE AUX CAILLES").
 */
function nameWithin(a, b) {
  const clean = (t) => tokens(t).filter((w) => !COMPANY_WORDS.has(w));
  const ta = clean(a), tb = clean(b);
  if (!ta.length || !tb.length) return false;
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (small.every((t) => GENERIC_WORDS.has(t))) return false;
  return small.join("").length >= 5 && small.every((t) => big.includes(t));
}

/* ---------- API access (shared rate limit across workers) ---------- */

let nextSlot = Date.now();
async function api(endpoint, params) {
  const wait = nextSlot - Date.now();
  nextSlot = Math.max(nextSlot, Date.now()) + REQUEST_SPACING_MS;
  if (wait > 0) await sleep(wait);

  const url = new URL(endpoint, API);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": "paris-food-money-matrix/1.0" } });
    if (res.status === 429 || res.status >= 500) { await sleep(2000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }
  throw new Error("Too many retries");
}

async function runPool(items, task, label) {
  let next = 0, done = 0, errors = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      try { await task(item); } catch { errors++; }
      done++;
      if (done % 250 === 0 || done === items.length) {
        flush();
        console.log(`  ${label}: ${done}/${items.length}${errors ? `, ${errors} errors (retried next run)` : ""}`);
      }
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));
  flush();
}

/* ---------- State ---------- */

const places = readJson(FILES.places, []);
const addresses = readJson(FILES.addresses, {});
const matches = readJson(FILES.matches, {});
const companies = readJson(FILES.companies, {});
const flush = () => { writeJson(FILES.matches, matches); writeJson(FILES.companies, companies); };

/** Keeps the parts of a registry company record the build needs. */
// Statutory auditors are listed among "dirigeants" but own nothing: ignore them
const AUDITOR = /commissaire|auditeur|aux comptes/i;

const COMPANY_RECORD_VERSION = 2;

function summarizeCompany(c) {
  const directors = (c.dirigeants || []).filter((d) => !AUDITOR.test(d.qualite || ""));
  const diffusion = c.statut_diffusion || null;
  const opposition = Boolean(c.opposition_diffusion_commerciale);
  const namesAllowed = diffusion === "O" && !opposition;
  return {
    v: COMPANY_RECORD_VERSION,
    name: c.nom_raison_sociale || c.nom_complet,
    naf: c.activite_principale || null,
    sites: c.nombre_etablissements_ouverts ?? null,
    diffusion,
    opposition,
    // Names are kept only for companies whose data may be shown publicly
    people: directors.filter((d) => d.type_dirigeant === "personne physique")
      .map((d) => (namesAllowed ? { first: d.prenoms || "", last: d.nom || "" } : {})),
    parents: directors.filter((d) => d.type_dirigeant === "personne morale")
      .map((d) => ({ siren: d.siren || null, name: d.denomination || "" })),
  };
}

/** Best food & drink establishment in a result list for this venue. */
function bestEstablishment(place, results, { maxDistance, checkName }) {
  let best = null;
  for (const company of results || []) {
    for (const est of company.matching_etablissements || []) {
      if (est.etat_administratif !== "A") continue;
      const naf = est.activite_principale || company.activite_principale || "";
      if (!naf.startsWith("56") || !est.latitude || !est.longitude) continue;
      const d = distance(place.lat, place.lng, Number(est.latitude), Number(est.longitude));
      if (d > maxDistance) continue;
      if (checkName) {
        const names = [company.nom_complet, company.nom_raison_sociale, est.nom_commercial, ...(est.liste_enseignes || [])];
        const test = checkName === "within" ? nameWithin : sameName;
        if (!names.some((n) => test(place.name, n))) continue;
      }
      if (!best || d < best.distance) best = { company, siren: company.siren, distance: Math.round(d) };
    }
  }
  return best;
}

/* ---------- Pass 0: missing postcodes from GPS position ---------- */

async function fillAddresses() {
  const todo = places.filter((p) => !p.postcode && !addresses[p.osm_id]);
  if (!todo.length) return;
  console.log(`Finding postcodes for ${todo.length} places…`);
  const csv = "osm_id,lat,lon\n" + todo.map((p) => `${p.osm_id},${p.lat},${p.lng}`).join("\n");
  const form = new FormData();
  form.append("data", new Blob([csv], { type: "text/csv" }), "places.csv");
  const res = await fetch("https://api-adresse.data.gouv.fr/reverse/csv/", { method: "POST", body: form });
  if (!res.ok) throw new Error(`Address service error ${res.status}`);
  for (const r of parseCsv(await res.text()).records) {
    addresses[r.osm_id] = { street: r.result_name || null, postcode: r.result_postcode || null };
  }
  writeJson(FILES.addresses, addresses);
}

/* ---------- Main ---------- */

(async () => {
  await fillAddresses();
  for (const p of places) if (!p.postcode) p.postcode = addresses[p.osm_id]?.postcode || null;

  // Pass 1 — name search
  const pass1 = places.filter((p) => !(p.osm_id in matches));
  console.log(`Pass 1 (name search): ${pass1.length} to check`);
  await runPool(pass1, async (p) => {
    const data = await api("/search", { q: p.name, ...(p.postcode && { code_postal: p.postcode }), etat_administratif: "A", per_page: 10 });
    const m = bestEstablishment(p, data.results, { maxDistance: NAME_SEARCH_DISTANCE, checkName: false });
    matches[p.osm_id] = m ? { siren: m.siren, distance: m.distance, method: "name" } : null;
    if (m) companies[m.siren] = summarizeCompany(m.company);
  }, "name search");

  // Pass 2 — nearby search for venues still unmatched (or matched too far away)
  // (nearby_v 2 = all result pages read; version 1 only read the first page)
  const pass2 = places.filter((p) => {
    const m = matches[p.osm_id];
    if (m === null) return true;
    if (!m || m.nearby_v === 2) return false;
    return !m.siren || m.distance > 50;
  });
  console.log(`Pass 2 (nearby search): ${pass2.length} to check`);
  await runPool(pass2, async (p) => {
    let m = null;
    for (let page = 1; page <= NEARBY_MAX_PAGES && !m; page++) {
      const data = await api("/near_point", {
        lat: p.lat, long: p.lng, radius: NEARBY_RADIUS_KM,
        section_activite_principale: "I", per_page: 25, page,
      });
      m = bestEstablishment(p, data.results, { maxDistance: NEARBY_MAX_DISTANCE, checkName: true });
      if (page * 25 >= (data.total_results || 0)) break;
    }
    if (m) {
      matches[p.osm_id] = { siren: m.siren, distance: m.distance, method: "nearby", nearby_v: 2 };
      companies[m.siren] = summarizeCompany(m.company);
    } else {
      const previous = matches[p.osm_id];
      matches[p.osm_id] = previous && previous.siren ? { ...previous, nearby_v: 2 } : { siren: null, nearby_v: 2 };
    }
  }, "nearby search");

  // Pass 2b — same address: venues still unmatched, looser name test but
  // only for an establishment within ADDRESS_MAX_DISTANCE (same building)
  const pass2b = places.filter((p) => { const m = matches[p.osm_id]; return m && !m.siren && !m.address_v; });
  console.log(`Pass 2b (same address): ${pass2b.length} to check`);
  await runPool(pass2b, async (p) => {
    let m = null;
    for (let page = 1; page <= NEARBY_MAX_PAGES && !m; page++) {
      const data = await api("/near_point", {
        lat: p.lat, long: p.lng, radius: ADDRESS_RADIUS_KM,
        section_activite_principale: "I", per_page: 25, page,
      });
      m = bestEstablishment(p, data.results, { maxDistance: ADDRESS_MAX_DISTANCE, checkName: "within" });
      if (page * 25 >= (data.total_results || 0)) break;
    }
    if (m) {
      matches[p.osm_id] = { siren: m.siren, distance: m.distance, method: "address", nearby_v: 2, address_v: 1 };
      companies[m.siren] = summarizeCompany(m.company);
    } else {
      matches[p.osm_id] = { ...matches[p.osm_id], address_v: 1 };
    }
  }, "same-address search");

  // Pass 3 — company records: matched companies, their parents, research-sheet companies
  const wanted = new Set(Object.values(matches).filter((m) => m && m.siren).map((m) => m.siren));
  if (fs.existsSync(FILES.research)) {
    for (const r of parseCsv(fs.readFileSync(FILES.research, "utf8")).records) {
      const siren = /entreprise\/(\d{9})/.exec(r.source_url || "")?.[1];
      if (siren) wanted.add(siren);
    }
  }
  const fetchCompanies = async (sirens, label) => {
    const todo = [...sirens].filter((s) => s && companies[s]?.v !== COMPANY_RECORD_VERSION);
    console.log(`Pass 3 (${label}): ${todo.length} companies to fetch`);
    await runPool(todo, async (siren) => {
      const data = await api("/search", { q: siren, per_page: 1 });
      const company = (data.results || []).find((c) => c.siren === siren);
      if (company) companies[siren] = summarizeCompany(company);
    }, label);
  };
  await fetchCompanies(wanted, "companies");
  const parents = new Set(Object.values(companies).flatMap((c) => c.parents.map((p) => p.siren)));
  await fetchCompanies(parents, "parent companies");

  const matched = Object.values(matches).filter((m) => m && m.siren);
  console.log(`Done. ${matched.length} venues matched (${matched.filter((m) => m.method === "nearby").length} by nearby search), ` +
    `${Object.keys(companies).length} company records.`);
})().catch((err) => { console.error(err); process.exit(1); });
