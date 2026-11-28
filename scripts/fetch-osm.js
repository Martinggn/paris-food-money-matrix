/* =========================================================
   Downloads every restaurant, café, bar and pub inside Paris
   from OpenStreetMap (Overpass API) — fast food is excluded.

   Run:  node scripts/fetch-osm.js
   Output: data/source/osm-places.json

   OpenStreetMap data is © OpenStreetMap contributors, ODbL licence:
   it can be reused freely as long as we credit it (done in the site footer).
   ========================================================= */

const fs = require("fs");
const path = require("path");

const OUTPUT = path.join(__dirname, "..", "data", "source", "osm-places.json");
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

// Paris = the administrative area with INSEE code 75056
const QUERY = `
[out:json][timeout:300];
area["boundary"="administrative"]["ref:INSEE"="75056"]->.paris;
nwr["amenity"~"^(restaurant|cafe|bar|pub)$"]["name"](area.paris);
out center tags;
`;

async function download() {
  for (const url of ENDPOINTS) {
    try {
      console.log("Asking", url, "…");
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "paris-food-money-matrix/1.0" },
        body: "data=" + encodeURIComponent(QUERY),
      });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (e) {
      console.warn("  failed:", e.message);
    }
  }
  throw new Error("No Overpass server answered. Try again in a few minutes.");
}

(async () => {
  const data = await download();
  const places = data.elements.map((e) => {
    const t = e.tags || {};
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    const street = [t["addr:housenumber"], t["addr:street"]].filter(Boolean).join(" ");
    return {
      osm_id: e.type + "/" + e.id,
      name: t.name,
      amenity: t.amenity,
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
  }).filter((p) => p.name && p.lat && p.lng);

  fs.writeFileSync(OUTPUT, JSON.stringify(places, null, 1) + "\n");

  const by = (k) => places.reduce((m, p) => ((m[p[k]] = (m[p[k]] || 0) + 1), m), {});
  console.log(`Saved ${places.length} places -> data/source/osm-places.json`);
  console.log("  by type:", by("amenity"));
  console.log("  with a brand:", places.filter((p) => p.brand).length,
              "| with a street address:", places.filter((p) => p.street).length);
})().catch((e) => { console.error(e.message); process.exit(1); });
