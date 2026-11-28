/* =========================================================
   Links each OpenStreetMap place to the French business registry
   (recherche-entreprises.api.gouv.fr, free public API).

   Run:  node scripts/match-registry.js
   Input:  data/source/osm-places.json
   Output: data/source/registry-cache.json  (one entry per place, resumable)

   1. Places without a postcode get one from their GPS position
      (api-adresse.data.gouv.fr reverse geocoding, cached in osm-addresses.json).
   2. For each place: search the registry by name + postcode, keep an
      active food & drink establishment (NAF 56.xx) within 75 m.
   3. We store whether the company is run only by people or by another
      company (parent / holding). Names of private individuals are NOT stored.
   ========================================================= */

const fs = require("fs");
const path = require("path");
const { parseCsv } = require("./lib/csv");

const DIR = path.join(__dirname, "..", "data", "source");
const PLACES = path.join(DIR, "osm-places.json");
const ADDRESSES = path.join(DIR, "osm-addresses.json");
const CACHE = path.join(DIR, "registry-cache.json");
const MAX_DISTANCE = 75;      // metres between the map point and the registry address
const DELAY_MS = 170;         // stay under the API limit (7 requests / second)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : fallback);

function distance(aLat, aLng, bLat, bLng) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ---------- 1. Missing postcodes, from GPS position (one batch request) ----------
async function fillAddresses(places) {
  const known = readJson(ADDRESSES, {});
  const todo = places.filter((p) => !p.postcode && !known[p.osm_id]);
  if (todo.length) {
    console.log(`Finding addresses for ${todo.length} places from their GPS position…`);
    const csv = "osm_id,lat,lon\n" + todo.map((p) => `${p.osm_id},${p.lat},${p.lng}`).join("\n");
    const form = new FormData();
    form.append("data", new Blob([csv], { type: "text/csv" }), "places.csv");
    const res = await fetch("https://api-adresse.data.gouv.fr/reverse/csv/", { method: "POST", body: form });
    if (!res.ok) throw new Error("Address service error " + res.status);
    const { records } = parseCsv(await res.text());
    for (const r of records) {
      known[r.osm_id] = { street: r.result_name || null, postcode: r.result_postcode || null };
    }
    fs.writeFileSync(ADDRESSES, JSON.stringify(known));
  }
  for (const p of places) {
    if (!p.postcode && known[p.osm_id]) {
      p.postcode = known[p.osm_id].postcode;
      p.street = p.street || known[p.osm_id].street;
    }
  }
}

// ---------- 2. Registry search ----------
async function search(name, postcode) {
  const url = new URL("https://recherche-entreprises.api.gouv.fr/search");
  url.searchParams.set("q", name);
  if (postcode) url.searchParams.set("code_postal", postcode);
  url.searchParams.set("etat_administratif", "A");
  url.searchParams.set("per_page", "10");
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": "paris-food-money-matrix/1.0" } });
    if (res.status === 429) { await sleep(2000 * (attempt + 1)); continue; }
    if (!res.ok) throw new Error("HTTP " + res.status);
    return res.json();
  }
  throw new Error("Too many retries");
}

function bestMatch(place, data) {
  let best = null;
  for (const company of data.results || []) {
    for (const est of company.matching_etablissements || []) {
      if (est.etat_administratif !== "A") continue;
      const naf = est.activite_principale || company.activite_principale || "";
      if (!naf.startsWith("56")) continue;                     // food & drink only
      if (!est.latitude || !est.longitude) continue;
      const d = distance(place.lat, place.lng, Number(est.latitude), Number(est.longitude));
      if (d > MAX_DISTANCE) continue;
      if (!best || d < best.distance) {
        const directors = company.dirigeants || [];
        best = {
          siren: company.siren,
          company: company.nom_raison_sociale || company.nom_complet,
          naf,
          distance: Math.round(d),
          open_sites: company.nombre_etablissements_ouverts ?? null,
          people_directors: directors.filter((x) => x.type_dirigeant === "personne physique").length,
          company_directors: directors
            .filter((x) => x.type_dirigeant === "personne morale")
            .map((x) => ({ name: x.denomination, siren: x.siren || null, role: x.qualite || null })),
        };
      }
    }
  }
  return best;
}

(async () => {
  const places = readJson(PLACES, []);
  await fillAddresses(places);

  const cache = readJson(CACHE, {});
  const todo = places.filter((p) => !(p.osm_id in cache));
  console.log(`Registry: ${Object.keys(cache).length} already done, ${todo.length} to go.`);

  // Several questions at once, but never more than one new question every DELAY_MS
  let done = 0, matched = 0, errors = 0, next = 0, nextSlot = Date.now();
  const WORKERS = 6;
  async function worker() {
    while (next < todo.length) {
      const p = todo[next++];
      const wait = nextSlot - Date.now();
      nextSlot = Math.max(nextSlot, Date.now()) + DELAY_MS;
      if (wait > 0) await sleep(wait);
      try {
        const data = await search(p.name, p.postcode);
        const m = bestMatch(p, data);
        cache[p.osm_id] = m || null;
        if (m) matched++;
      } catch (e) {
        errors++;   // not saved: it will be retried on the next run
      }
      done++;
      if (done % 250 === 0 || done === todo.length) {
        fs.writeFileSync(CACHE, JSON.stringify(cache));
        console.log(`  ${done}/${todo.length} checked, ${matched} matched, ${errors} errors (retried next run)`);
      }
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker));
  fs.writeFileSync(CACHE, JSON.stringify(cache));

  const all = Object.values(cache).filter(Boolean);
  console.log(`Done. ${all.length} places matched to a company.`);
  console.log(`  run only by people: ${all.filter((m) => m.company_directors.length === 0).length}`);
  console.log(`  with a parent company: ${all.filter((m) => m.company_directors.length > 0).length}`);
})().catch((e) => { console.error(e); process.exit(1); });
