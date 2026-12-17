/**
 * Builds data/places.json, the dataset loaded by the map.
 *
 * Usage: npm run data:build   (or: node scripts/build-data.js)
 *
 * Sources, in order of priority:
 *   1. data/source/restaurants.csv  Hand-researched places (private, not in the repo).
 *   2. data/source/chains.json      Brand table: every branch of a known chain
 *                                   inherits the owner of the brand.
 *   3. data/source/osm-places.json  OpenStreetMap venues matched to the French
 *      + registry-cache.json        business registry; small companies run only by
 *                                   individuals are classified as independent.
 * Anything that cannot be classified is left out.
 *
 * Set BUILD_OUTPUT=<file> to write somewhere else (dry run).
 */

const fs = require("fs");
const path = require("path");
const { parseCsv } = require("./lib/csv");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "data", "source");
const RESEARCH_CSV = path.join(SRC, "restaurants.csv");
const OUTPUT = process.env.BUILD_OUTPUT || path.join(ROOT, "data", "places.json");

if (!fs.existsSync(RESEARCH_CSV)) {
  console.error(`Missing ${path.relative(ROOT, RESEARCH_CSV)} (private research file, not in the repository).`);
  console.error("data/places.json was left unchanged.");
  process.exit(1);
}
const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : fallback);

// ---------- Settings ----------

// Spreadsheet category -> map category (anything else is not published)
const CATEGORY = {
  "Fonds PE (majoritaire)": "private_equity",
  "Fonds PE (minoritaire)": "private_equity",
  "Fonds souverain / État étranger": "private_equity",
  "Grand groupe / corporate": "group",
  "Groupe familial indépendant": "group",
  "Holding / family office": "group",
  "Indépendant": "independent",
};
const PUBLISHABLE_STATUS = ["Sourcé (presse)", "Vérifié"];

// A registry company counts as "independent" if run only by individuals
// and has at most this many open sites
const MAX_INDEPENDENT_SITES = 3;
// Directing this many venue companies makes someone a multi-venue group
const MIN_GROUP_COMPANIES = 4;
// Maximum distance (metres) between the map point and the registry address:
// name-search matches 50 m; nearby matches (also checked by name) 60 m;
// address matches (one name contained in the other) 25 m
const MAX_REGISTRY_DISTANCE = { name: 50, nearby: 60, address: 25 };
// An OpenStreetMap place this close to one of our researched places, with a
// similar name, is the same place
const DUPLICATE_DISTANCE = 60;

// Spreadsheet type -> [cuisine shown in English, kind of place for the filter]
const TYPES = {
  "Restaurant": ["Restaurant", "restaurant"],
  "Restaurant gastronomique": ["Fine dining", "restaurant"],
  "Restaurant italien": ["Italian", "restaurant"],
  "Restaurant japonais": ["Japanese", "restaurant"],
  "Restaurant thaï": ["Thai", "restaurant"],
  "Restaurant africain": ["African", "restaurant"],
  "Restaurant asiatique": ["Asian", "restaurant"],
  "Restaurant indien": ["Indian", "restaurant"],
  "Brasserie": ["Brasserie", "restaurant"],
  "Bistrot": ["Bistro", "restaurant"],
  "Bistrot grec": ["Greek bistro", "restaurant"],
  "Bouillon": ["Bouillon", "restaurant"],
  "Burgers": ["Burgers", "restaurant"],
  "Sushi": ["Sushi", "restaurant"],
  "Pizzeria": ["Pizza", "restaurant"],
  "Brunch": ["Brunch", "restaurant"],
  "Crêperie": ["Crêpes", "restaurant"],
  "Cantine": ["Canteen", "restaurant"],
  "Mexicain": ["Mexican", "restaurant"],
  "Moules-frites": ["Mussels & fries", "restaurant"],
  "Poké bowls": ["Poké", "restaurant"],
  "Restauration rapide": ["Fast food", "restaurant"],
  "Street food israélienne": ["Israeli street food", "restaurant"],
  "Sandwicherie": ["Sandwiches", "restaurant"],
  "Hôtel / restaurant": ["Hotel restaurant", "restaurant"],
  "Coffee shop": ["Coffee", "cafe"],
  "Café": ["Café", "cafe"],
  "Café-restaurant": ["Café-restaurant", "cafe"],
  "Salon de thé": ["Tea room", "cafe"],
  "Boulangerie": ["Bakery", "cafe"],
  "Chocolaterie": ["Chocolatier", "cafe"],
  "Bar à jus / café": ["Juice bar", "cafe"],
  "Bar": ["Bar", "bar"],
  "Bar / restaurant": ["Bar & restaurant", "bar"],
  "Bar / club": ["Bar & club", "bar"],
  "Hôtel / bar": ["Hotel bar", "bar"],
};

// OpenStreetMap "cuisine" tag -> cuisine shown in English
const OSM_CUISINE = {
  french: "French", regional: "French regional", italian: "Italian", pizza: "Pizza", japanese: "Japanese",
  sushi: "Sushi", ramen: "Ramen", chinese: "Chinese", vietnamese: "Vietnamese", thai: "Thai", korean: "Korean",
  indian: "Indian", lebanese: "Lebanese", greek: "Greek", turkish: "Turkish", moroccan: "Moroccan",
  african: "African", senegalese: "Senegalese", ethiopian: "Ethiopian", mexican: "Mexican", spanish: "Spanish",
  tapas: "Tapas", portuguese: "Portuguese", american: "American", burger: "Burgers", asian: "Asian",
  cambodian: "Cambodian", laotian: "Laotian", peruvian: "Peruvian", brazilian: "Brazilian",
  argentinian: "Argentinian", israeli: "Israeli", middle_eastern: "Middle Eastern", mediterranean: "Mediterranean",
  crepe: "Crêpes", creperie: "Crêpes", breton: "Crêpes", seafood: "Seafood", fish: "Seafood", steak_house: "Steakhouse",
  vegetarian: "Vegetarian", vegan: "Vegan", international: "International", fusion: "Fusion",
  coffee_shop: "Coffee", coffee: "Coffee", tea: "Tea", bubble_tea: "Bubble tea", cake: "Cakes & pastries",
  pastry: "Cakes & pastries", bakery: "Bakery", brunch: "Brunch", breakfast: "Brunch", sandwich: "Sandwiches",
  wine: "Wine bar", wine_bar: "Wine bar", beer: "Beer", cocktail: "Cocktails", juice: "Juice bar",
  georgian: "Georgian", russian: "Russian", polish: "Polish", german: "German", british: "British",
  irish: "Irish", australian: "Australian", sri_lankan: "Sri Lankan", pakistani: "Pakistani",
  nepalese: "Nepalese", tibetan: "Tibetan", taiwanese: "Taiwanese", malaysian: "Malaysian",
  indonesian: "Indonesian", filipino: "Filipino", caribbean: "Caribbean", creole: "Creole",
  syrian: "Syrian", iranian: "Iranian", persian: "Persian", afghan: "Afghan", kurdish: "Kurdish",
  armenian: "Armenian", basque: "Basque", corsican: "Corsican", savoyard: "Savoyard", alsatian: "Alsatian",
};
const OSM_DEFAULT = { restaurant: "Restaurant", cafe: "Café", bar: "Bar", pub: "Pub", fast_food: "Fast food", bakery: "Bakery" };
const OSM_TYPE = { restaurant: "restaurant", cafe: "cafe", bar: "bar", pub: "bar", fast_food: "restaurant", bakery: "cafe" };

// ---------- Helpers ----------

const firstYear = (v) => {
  const m = /\b(1[5-9]\d\d|20\d\d)\b/.exec(v || "");
  return m ? Number(m[1]) : null;
};
const arrFromPostcode = (pc) => {
  const m = /^75(\d{3})$/.exec(pc || "");
  if (!m) return null;
  return Number(m[1]) === 116 ? 16 : Number(m[1]);
};
const arrondissement = (r) => {
  const m = /\b(75\d{3})\b/.exec(r.adresse || "");
  if (m) return arrFromPostcode(m[1]);
  const n = parseInt(r.arrondissement, 10);
  return Number.isFinite(n) ? n : null;
};
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
  .replace(/[’']/g, "'").replace(/[^a-z0-9']+/g, " ").trim();
const slug = (s) => norm(s).replace(/'/g, "").replace(/\s+/g, "-");
function distance(aLat, aLng, bLat, bLng) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const similarNames = (a, b) => {
  const x = norm(a), y = norm(b);
  return x === y || x.includes(y) || y.includes(x);
};
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ""));

// ---------- Registry companies & directors ----------

const companies = readJson(path.join(SRC, "registry-companies.json"), {});

// Holding-company activity codes (a personal holding owning the restaurant company)
const HOLDING_NAF = ["64.20Z", "70.10Z"];

const titleCase = (s) => s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());

/** "Jean Pierre", "DUPONT" → "Jean Dupont"; null when the record is not public. */
function personName(person) {
  const first = String(person.first || "").trim().split(/\s+/)[0];
  const last = String(person.last || "").replace(/\s*\(.*?\)/g, "").trim(); // drop "(birth name)"
  if (!first || !last || /diffusible/i.test(first + last)) return null;
  return `${titleCase(first)} ${titleCase(last)}`;
}

/** Public names of a company's directors, or [] if the company opted out. */
function publicNames(company) {
  if (!company || company.diffusion !== "O" || company.opposition) return [];
  return [...new Set(company.people.map(personName).filter(Boolean))];
}

/** Identity used to count one person's companies: all first names + surname,
 *  so that two people sharing a common first name and surname stay apart. */
function publicKeys(company) {
  if (!company || company.diffusion !== "O" || company.opposition) return [];
  return [...new Set(company.people.filter(personName).map((p) =>
    norm(p.first) + "|" + norm(String(p.last).replace(/\s*\(.*?\)/g, ""))))];
}

/** "A", "A & B", "A, B and others" */
function formatNames(names) {
  if (!names.length) return null;
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]}, ${names[1]} and others`;
}

const ownerRun = (names) => (formatNames(names) ? `${formatNames(names)} (owner-run)` : "Owner-operator");

/**
 * Independent if run only by individuals (directly, or through a personal
 * holding company run only by individuals) and with at most a few sites.
 * Returns null when the place cannot be classified with confidence.
 */
function classifyCompany(siren) {
  const company = companies[siren];
  if (!company || company.people === undefined) return { skip: "osm: company record not fetched yet" };
  if ((company.sites ?? 1) > MAX_INDEPENDENT_SITES) return { skip: "osm: company with many sites (to research)" };

  if (!company.parents.length) {
    return { company: company.name, names: publicNames(company), keys: publicKeys(company) };
  }

  const parents = company.parents.map((p) => companies[p.siren]);
  if (parents.some((p) => !p)) return { skip: "osm: parent company not fetched yet" };
  const personalHoldings = parents.every((p) =>
    !p.parents.length && (HOLDING_NAF.includes(p.naf) || (p.sites ?? 1) <= MAX_INDEPENDENT_SITES));
  if (!personalHoldings) return { skip: "osm: run by another company (owner to research)" };

  const names = [...new Set([...parents.flatMap(publicNames), ...publicNames(company)])];
  const keys = [...new Set([...parents.flatMap(publicKeys), ...publicKeys(company)])];
  return { company: company.name, holding: parents.map((p) => p.name).join(", "), names, keys };
}

// ---------- 1. Our own research ----------

const { records } = parseCsv(fs.readFileSync(RESEARCH_CSV, "utf8"));
const byId = Object.fromEntries(records.map((r) => [r.id, r]));
const published = [];
const skipped = {};
const skip = (reason) => { skipped[reason] = (skipped[reason] || 0) + 1; };

for (const r of records) {
  const category = CATEGORY[r.categorie];
  if (!category) { skip("research: category not shown"); continue; }
  if (!PUBLISHABLE_STATUS.some((s) => (r.statut || "").startsWith(s))) { skip("research: not verified"); continue; }
  const lat = parseFloat(r.lat), lng = parseFloat(r.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) { skip("research: no GPS coordinates"); continue; }

  // Small independents researched by hand: name their directors from the registry
  let owner = r.owner_en || r.proprietaire;
  if (category === "independent" && /^(Founder-owned|Owner-operator)$/.test(owner)) {
    const siren = /entreprise\/(\d{9})/.exec(r.source_url || "")?.[1];
    const names = publicNames(companies[siren]);
    if (names.length) owner = ownerRun(names);
  }

  const [cuisine, type] = TYPES[r.type] || [r.type, "restaurant"];
  published.push(clean({
    id: r.id, name: r.nom, type, cuisine,
    price: [1, 2, 3, 4].includes(Number(r.prix)) ? Number(r.prix) : null,
    address: r.adresse, arr: arrondissement(r), lat, lng,
    owner, category,
    since: firstYear(r.since_year), founded: firstYear(r.depuis),
    note: r.note_en || null, source: r.source_url || null,
    chain: String(r.chaine).toLowerCase() === "true" || null,
    basis: "research",
  }));
}
const researched = published.slice();

// ---------- 2 & 3. OpenStreetMap places ----------

// Fast food outlets and bakeries are only used for branches of known chains
const extra = readJson(path.join(SRC, "osm-extra.json"), []).map((p) => ({ ...p, chainOnly: true }));
const osm = [...readJson(path.join(SRC, "osm-places.json"), []), ...extra];
const addresses = readJson(path.join(SRC, "osm-addresses.json"), {});
const registry = readJson(path.join(SRC, "registry-cache.json"), {});
const chains = readJson(path.join(SRC, "chains.json"), []);

function findChain(place) {
  const n = norm(place.name), b = norm(place.brand);
  for (const c of chains) {
    // Venues pinned one by one (names too common to match safely)
    if ((c.osm_ids || []).includes(place.osm_id)) return c;
    // (names in Chinese characters become empty once simplified: ignore them)
    for (const m of c.match_names.map(norm).filter((x) => x.length >= 3)) {
      if (n === m || (b && b === m) || (m.length >= 6 && n.startsWith(m + " "))) return c;
    }
  }
  return null;
}

// Groups whose venues are run by companies held by a known parent company
// (chains.json "parent_sirens"), found through the business registry
const chainByParent = {};
for (const c of chains) for (const s of c.parent_sirens || []) chainByParent[s] = c;
const groupByParent = (company) =>
  (company?.parents || []).map((p) => chainByParent[p.siren]).find(Boolean) || null;

/** A branch of a chain or group: inherits the brand's owner, note and source. */
function chainPlace(base, chain, siren = null) {
  const ref = chain.research_id && byId[chain.research_id];
  return clean({
    ...base,
    owner: (ref && ref.owner_en) || chain.owner,
    category: chain.category,
    since: ref ? firstYear(ref.since_year) : (chain.since || null),
    note: (ref && ref.note_en) || chain.note,
    source: (ref && ref.source_url) || chain.source_url || (siren && `https://annuaire-entreprises.data.gouv.fr/entreprise/${siren}`),
    chain: true,
    brand: chain.brand,
    basis: "chain",
  });
}

const seen = new Set();
for (const p of osm) {
  // Same place drawn twice in OpenStreetMap (point + building outline)
  const key = norm(p.name) + "|" + p.lat.toFixed(3) + "|" + p.lng.toFixed(3);
  if (seen.has(key)) { skip("osm: duplicate in OpenStreetMap"); continue; }
  seen.add(key);

  // Already in our own research
  const postcode = p.postcode || addresses[p.osm_id]?.postcode || null;
  // A bare house number ("140") is not an address: prefer the looked-up one
  const osmStreet = p.street && !/^\d+\s*\w?$/.test(p.street) ? p.street : null;
  const street = osmStreet || addresses[p.osm_id]?.street || p.street || null;

  // Already in our own research (close by, or same street address on a large site)
  const sameAddress = (r) => street && /^\d/.test(street) && norm(r.address).startsWith(norm(street) + " ");
  if (researched.some((r) => similarNames(p.name, r.name) && (distance(p.lat, p.lng, r.lat, r.lng) < DUPLICATE_DISTANCE
    || (distance(p.lat, p.lng, r.lat, r.lng) < 150 && sameAddress(r))))) {
    skip("osm: already in our research"); continue;
  }
  const arr = arrFromPostcode(postcode);
  if (!arr) { skip("osm: outside Paris postcodes"); continue; }

  const firstCuisine = (p.cuisine || "").split(/[;,]/)[0].trim().toLowerCase();
  const base = {
    id: slug(p.name) + "-" + p.osm_id.split("/")[1],
    name: p.name,
    type: OSM_TYPE[p.amenity] || "restaurant",
    cuisine: OSM_CUISINE[firstCuisine] || OSM_DEFAULT[p.amenity] || "Restaurant",
    address: [street, postcode + " Paris"].filter(Boolean).join(" "),
    arr, lat: p.lat, lng: p.lng,
  };

  // 2. Branch of a known chain
  const chain = findChain(p);
  if (chain) {
    if (chain.fast_food) { skip("osm: fast-food chain"); continue; }
    if (!chain.show) { skip("osm: chain not verified enough"); continue; }
    // Same shop mapped twice (e.g. as a café and as a bakery)
    if (published.some((q) => q.brand === chain.brand && distance(p.lat, p.lng, q.lat, q.lng) < 30)) {
      skip("osm: duplicate in OpenStreetMap"); continue;
    }
    published.push(chainPlace(base, chain));
    continue;
  }

  if (p.chainOnly) { skip("osm: fast food or bakery outside known chains"); continue; }

  // 3. French business registry
  const m = registry[p.osm_id];
  if (m === undefined) { skip("osm: not yet checked in the registry"); continue; }
  if (!m || !m.siren) { skip("osm: no matching company in the registry"); continue; }
  if (m.distance > MAX_REGISTRY_DISTANCE[m.method || "name"]) { skip("osm: registry match too far away (unsure)"); continue; }

  // Venue company held by the parent company of a known group
  const parentGroup = groupByParent(companies[m.siren]);
  if (parentGroup) {
    if (parentGroup.show) published.push(chainPlace(base, parentGroup, m.siren));
    else skip("osm: chain not verified enough");
    continue;
  }

  const result = classifyCompany(m.siren);
  if (result.skip) { skip(result.skip); continue; }

  published.push(clean({
    ...base,
    owner: ownerRun(result.names),
    category: "independent",
    company: result.company,
    holding: result.holding || null,
    source: `https://annuaire-entreprises.data.gouv.fr/entreprise/${m.siren}`,
    basis: "registry",
    _siren: m.siren,
    _names: result.names,
    _keys: result.keys,
  }));
}

// ---------- 4. Multi-venue operators ----------
// Restaurateurs often run each venue through its own small company. Someone who
// directs several of these companies runs a group, not an independent place.

const companiesByPerson = {};
for (const p of published) {
  for (const key of p._keys || []) (companiesByPerson[key] ||= new Set()).add(p._siren);
}
// "jean pierre|dupont" -> "Jean Dupont"
const keyToName = (key) => { const [first, last] = key.split("|"); return titleCase(`${first.split(" ")[0]} ${last}`); };
// Each group is keyed by its best-connected director
const groupKey = (p) => {
  const lead = (p._keys || []).slice().sort((a, b) => companiesByPerson[b].size - companiesByPerson[a].size)[0];
  return lead && companiesByPerson[lead].size >= MIN_GROUP_COMPANIES ? lead : null;
};
const groups = {};
for (const p of published) {
  const key = groupKey(p);
  if (key) (groups[key] ||= []).push(p);
}

/** "OB HOLDING" → "OB Holding", "C&S GROUP" → "C&S Group", "M.A.A.B." kept. */
const companyCase = (s) => s.split(" ").map((w) =>
  /[&.]/.test(w) || (w.length <= 2 && !/^(DE|DU|LA|LE|ET|EN)$/.test(w)) || !/[AEIOUY]/.test(w) ? w : titleCase(w)).join(" ");

/** Company name for a group: a "Groupe …" company, else a holding shared by
 *  several venues, else "<Surname> group". */
function groupName(lead, places) {
  const companyNames = places.map((p) => p.company).filter(Boolean);
  const groupe = companyNames.find((c) => /^groupe\s/i.test(c));
  if (groupe) return companyCase(groupe);
  const holdings = {};
  for (const p of places) for (const h of (p.holding || "").split(", ").filter(Boolean)) holdings[h] = (holdings[h] || 0) + 1;
  const [holding, uses] = Object.entries(holdings).sort((a, b) => b[1] - a[1])[0] || [];
  if (uses >= 2) return companyCase(holding);
  return `${titleCase(lead.split("|")[1])} group`;
}

for (const [lead, places] of Object.entries(groups)) {
  const name = groupName(lead, places);
  const venues = companiesByPerson[lead].size;
  for (const p of places) {
    p.category = "group";
    p.owner = `${name} (${formatNames(p._names)})`;
    p.note = `Part of ${name}: ${keyToName(lead)} directs at least ${venues} restaurant companies in Paris, according to the French business registry — a group run as separate small companies.`;
  }
}
for (const p of published) { delete p._siren; delete p._names; delete p._keys; }

published.sort((a, b) => a.name.localeCompare(b.name, "fr"));
fs.writeFileSync(OUTPUT, JSON.stringify(published) + "\n");

// ---------- Summary ----------
const count = (k, v) => published.filter((p) => p[k] === v).length;
console.log(`Published ${published.length} places -> ${path.relative(ROOT, OUTPUT)} (${(fs.statSync(OUTPUT).size / 1e6).toFixed(1)} MB)`);
console.log(`  private equity: ${count("category", "private_equity")}, large group: ${count("category", "group")}, independent: ${count("category", "independent")}`);
console.log(`  from research: ${count("basis", "research")}, chain branches: ${count("basis", "chain")}, registry: ${count("basis", "registry")}`);
for (const [reason, n] of Object.entries(skipped).sort((a, b) => b[1] - a[1])) console.log(`  skipped ${n}: ${reason}`);
