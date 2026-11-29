/* =========================================================
   Downloads venues inside Paris from OpenStreetMap (Overpass API).

   Run:  node scripts/fetch-osm.js
   Output:
     data/source/osm-places.json  restaurants, cafés, bars and pubs
     data/source/osm-extra.json   fast food outlets and bakeries
                                  (used only for branches of known chains)

   OpenStreetMap data is © OpenStreetMap contributors, ODbL licence:
   it can be reused freely as long as we credit it (done in the site footer).
   ========================================================= */

const fs = require("fs");
const path = require("path");
const { parseCsv } = require("./lib/csv");

const SRC = path.join(__dirname, "..", "data", "source");
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

// Paris = the administrative area with INSEE code 75056
const PARIS = `area["boundary"="administrative"]["ref:INSEE"="75056"]->.paris;`;
const DATASETS = [
  {
    file: "osm-places.json",
    query: `nwr["amenity"~"^(restaurant|cafe|bar|pub)$"]["name"](area.paris);`,
  },
  {
    file: "osm-extra.json",
    query: `(nwr["amenity"="fast_food"]["name"](area.paris); nwr["shop"~"^(bakery|pastry)$"]["name"](area.paris););`,
    fillAddresses: true, // (osm-places.json gets its postcodes from match-registry.js)
  },
];

/** Missing postcodes & streets from the GPS position (Base Adresse Nationale). */
async function fillAddresses(places) {
  const todo = places.filter((p) => !p.postcode);
  if (!todo.length) return;
  console.log(`Finding postcodes for ${todo.length} places…`);
  const csv = "osm_id,lat,lon\n" + todo.map((p) => `${p.osm_id},${p.lat},${p.lng}`).join("\n");
  const form = new FormData();
  form.append("data", new Blob([csv], { type: "text/csv" }), "places.csv");
  const res = await fetch("https://api-adresse.data.gouv.fr/reverse/csv/", { method: "POST", body: form });
  if (!res.ok) throw new Error(`Address service error ${res.status}`);
  const found = Object.fromEntries(parseCsv(await res.text()).records.map((r) => [r.osm_id, r]));
  for (const p of todo) {
    const r = found[p.osm_id];
    if (!r) continue;
    p.postcode = r.result_postcode || null;
    p.street = p.street || r.result_name || null;
  }
}

async function download(query) {
  const body = `[out:json][timeout:300];\n${PARIS}\n${query}\nout center tags;`;
  for (const url of ENDPOINTS) {
    try {
      console.log("Asking", url, "…");
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "paris-food-money-matrix/1.0" },
        body: "data=" + encodeURIComponent(body),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (e) {
      console.warn("  failed:", e.message);
    }
  }
  throw new Error("No Overpass server answered. Try again in a few minutes.");
}

function toPlace(e) {
  const t = e.tags || {};
  const lat = e.lat ?? e.center?.lat;
  const lng = e.lon ?? e.center?.lon;
  const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
  return {
    osm_id: e.type + "/" + e.id,
    name: t.name,
    amenity: t.amenity || (t.shop ? "bakery" : null), // bakeries & pastry shops -> "bakery"
    cuisine: t.cuisine || null,
    brand: t.brand || null,
    brand_wikidata: t["brand:wikidata"] || null,
    operator: t.operator || null,
    street: street || null,
    postcode: t["addr:postcode"] || null,
    website: t.website || t["contact:website"] || null,
    lat: lat != null ? Number(lat.toFixed(6)) : null,
    lng: lng != null ? Number(lng.toFixed(6)) : null,
  };
}

(async () => {
  const only = process.argv[2]; // optional: "osm-extra.json" to refresh one file
  for (const { file, query, fillAddresses: fill } of DATASETS) {
    if (only && only !== file) continue;
    const data = await download(query);
    const places = data.elements.map(toPlace).filter((p) => p.name && p.lat && p.lng);
    if (fill) await fillAddresses(places);
    fs.writeFileSync(path.join(SRC, file), JSON.stringify(places, null, 1) + "\n");

    const by = (k) => places.reduce((m, p) => ((m[p[k]] = (m[p[k]] || 0) + 1), m), {});
    console.log(`Saved ${places.length} places -> data/source/${file}`);
    console.log("  by type:", by("amenity"));
    console.log("  with a brand:", places.filter((p) => p.brand).length);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
