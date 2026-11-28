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
// Maximum distance (metres) between the map point and the registry address
const MAX_REGISTRY_DISTANCE = 50;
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
const OSM_DEFAULT = { restaurant: "Restaurant", cafe: "Café", bar: "Bar", pub: "Pub" };
const OSM_TYPE = { restaurant: "restaurant", cafe: "cafe", bar: "bar", pub: "bar" };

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

  const [cuisine, type] = TYPES[r.type] || [r.type, "restaurant"];
  published.push(clean({
    id: r.id, name: r.nom, type, cuisine,
    price: [1, 2, 3, 4].includes(Number(r.prix)) ? Number(r.prix) : null,
    address: r.adresse, arr: arrondissement(r), lat, lng,
    owner: r.owner_en || r.proprietaire, category,
    since: firstYear(r.since_year), founded: firstYear(r.depuis),
    note: r.note_en || null, source: r.source_url || null,
    chain: String(r.chaine).toLowerCase() === "true" || null,
    basis: "research",
  }));
}
const researched = published.slice();

// ---------- 2 & 3. OpenStreetMap places ----------

const osm = readJson(path.join(SRC, "osm-places.json"), []);
const addresses = readJson(path.join(SRC, "osm-addresses.json"), {});
const registry = readJson(path.join(SRC, "registry-cache.json"), {});
const chains = readJson(path.join(SRC, "chains.json"), []);

function findChain(place) {
  const n = norm(place.name), b = norm(place.brand);
  for (const c of chains) {
    // (names in Chinese characters become empty once simplified: ignore them)
    for (const m of c.match_names.map(norm).filter((x) => x.length >= 3)) {
      if (n === m || (b && b === m) || (m.length >= 6 && n.startsWith(m + " "))) return c;
    }
  }
  return null;
}

const seen = new Set();
for (const p of osm) {
  // Same place drawn twice in OpenStreetMap (point + building outline)
  const key = norm(p.name) + "|" + p.lat.toFixed(3) + "|" + p.lng.toFixed(3);
  if (seen.has(key)) { skip("osm: duplicate in OpenStreetMap"); continue; }
  seen.add(key);

  // Already in our own research
  if (researched.some((r) => distance(p.lat, p.lng, r.lat, r.lng) < DUPLICATE_DISTANCE && similarNames(p.name, r.name))) {
    skip("osm: already in our research"); continue;
  }

  const postcode = p.postcode || addresses[p.osm_id]?.postcode || null;
  const street = p.street || addresses[p.osm_id]?.street || null;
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
    const ref = chain.research_id && byId[chain.research_id];
    published.push(clean({
      ...base,
      owner: (ref && ref.owner_en) || chain.owner,
      category: chain.category,
      since: ref ? firstYear(ref.since_year) : null,
      note: (ref && ref.note_en) || chain.note,
      source: (ref && ref.source_url) || chain.source_url,
      chain: true,
      brand: chain.brand,
      basis: "chain",
    }));
    continue;
  }

  // 3. French business registry
  const m = registry[p.osm_id];
  if (m === undefined) { skip("osm: not yet checked in the registry"); continue; }
  if (m === null) { skip("osm: no matching company in the registry"); continue; }
  if (m.distance > MAX_REGISTRY_DISTANCE) { skip("osm: registry match too far away (unsure)"); continue; }
  if (m.company_directors.length > 0) { skip("osm: run by another company (owner to research)"); continue; }
  if ((m.open_sites ?? 1) > MAX_INDEPENDENT_SITES) { skip("osm: company with many sites (to research)"); continue; }

  published.push(clean({
    ...base,
    owner: "Owner-operator",
    category: "independent",
    source: `https://annuaire-entreprises.data.gouv.fr/entreprise/${m.siren}`,
    basis: "registry",
  }));
}

published.sort((a, b) => a.name.localeCompare(b.name, "fr"));
fs.writeFileSync(OUTPUT, JSON.stringify(published) + "\n");

// ---------- Summary ----------
const count = (k, v) => published.filter((p) => p[k] === v).length;
console.log(`Published ${published.length} places -> ${path.relative(ROOT, OUTPUT)} (${(fs.statSync(OUTPUT).size / 1e6).toFixed(1)} MB)`);
console.log(`  private equity: ${count("category", "private_equity")}, large group: ${count("category", "group")}, independent: ${count("category", "independent")}`);
console.log(`  from research: ${count("basis", "research")}, chain branches: ${count("basis", "chain")}, registry: ${count("basis", "registry")}`);
for (const [reason, n] of Object.entries(skipped).sort((a, b) => b[1] - a[1])) console.log(`  skipped ${n}: ${reason}`);
