# Paris Food Money Matrix

**Who owns what you eat in Paris?** An interactive map of 5,600+ restaurants, cafés and bars, showing whether each one is backed by **private equity**, owned by a **large group**, or run **independently** — and pointing you to the nearest independent alternative.

**Live site → [paris-food-money-matrix.vercel.app](https://paris-food-money-matrix.vercel.app/)**

[![Paris Food Money Matrix: side panel with ownership counters and filters, and a map of Paris covered with private equity, large group and independent pins around pixel-art landmarks](docs/screenshot.jpg)](https://paris-food-money-matrix.vercel.app/)

---

## Features

- **Ownership map** of Paris with three categories — private equity, large group, independent — each with its own pixel-art pin.
- **Detail card** for every place: owner or backer, since when, a short note on the deal, price level and a link to the source.
- **"Independent nearby"**: the three closest independent places, with walking time.
- **Search and filters** by name, owner, street, arrondissement and type of place; category counters double as toggles.
- **Shareable links** to any place (`/#place-id`).
- **"Suggest a place"** form, delivered by email through a serverless function.
- Retro phone-inspired interface with hand-made pixel art, 3D buildings and Paris landmarks on the map.
- Fast and dependency-free: plain HTML, CSS and JavaScript, no framework and no build step.

## How the data is built

Every place on the map comes from one of three sources, in order of priority:

| Source | What it provides | Count |
| --- | --- | --- |
| **Hand-researched places** | Ownership verified against press articles, company announcements and the business registry; English notes and price levels. | ~110 |
| **Chain brands** | A table of ~40 verified brands (Starbucks, Big Mamma, Le Pain Quotidien…). Every branch inherits the owner of its brand. | ~220 |
| **OpenStreetMap + French business registry** | Venues from OpenStreetMap matched to the company running them (same name, ≤ 50 m). A company with at most three sites and only individuals as directors is classified as independent. | ~5,300 |

Places that cannot be classified with confidence — for instance a venue run by a company whose parent is unknown — are left out rather than guessed. Fast-food outlets are excluded.

The pipeline lives in [`scripts/`](scripts):

```bash
npm run data:fetch-osm        # 1. download venues from OpenStreetMap (Overpass API)
npm run data:match-registry   # 2. match them to the business registry (resumable cache)
npm run data:build            # 3. merge all sources into data/places.json
```

> The hand-research spreadsheet (`data/source/restaurants.csv`) contains working notes and is kept out of this repository, so step 3 only runs on the maintainer's machine. The published dataset, [`data/places.json`](data/places.json), is committed.

### Limitations

- Ownership changes often; each card shows its source so it can be checked.
- Chain branches show the owner of the **brand** — many branches are run by franchisees.
- "Independent" for registry-matched places means *no parent company and no fund found in the registry*, not a full audit.

## Tech stack

- [MapLibre GL JS](https://maplibre.org/) with [OpenFreeMap](https://openfreemap.org/) vector tiles, restyled in code
- Vanilla JavaScript (ES2020), CSS custom properties, inline SVG pixel art
- [Vercel](https://vercel.com/) static hosting + one serverless function (`api/suggest.js`) using [Resend](https://resend.com/) for email
- Node.js scripts (no dependencies) for the data pipeline

## Project structure

```
├── index.html               # single page
├── assets/
│   ├── css/main.css         # styles
│   ├── js/app.js            # map, filters, list and detail card
│   ├── js/sprites.js        # pixel-art sprites and landmarks
│   └── favicon.svg
├── api/suggest.js           # serverless function: "Suggest a place" → email
├── docs/screenshot.jpg      # README screenshot
├── data/
│   ├── places.json          # published dataset (generated)
│   └── source/              # raw inputs: OSM venues, registry matches, chain table
└── scripts/                 # data pipeline (fetch, match, build)
```

## Running locally

Requires [Node.js](https://nodejs.org/) 20 or later.

```bash
git clone https://github.com/Martinggn/paris-food-money-matrix.git
cd paris-food-money-matrix
npm run dev        # serves the site on http://localhost:3000
```

The suggestion form needs the serverless function; use `npx vercel dev` to run it locally.

## Deployment

The site deploys automatically to Vercel on every push to `main`. The suggestion form needs these environment variables:

| Variable | Description |
| --- | --- |
| `RESEND_API_KEY` | API key from Resend |
| `SUGGEST_TO_EMAIL` | Address that receives the suggestions |
| `SUGGEST_FROM_EMAIL` | *(optional)* Sender address on a verified domain |

## Data sources & licences

- Venues: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL](https://opendatacommons.org/licenses/odbl/)
- Company data: [Annuaire des Entreprises / Recherche d'entreprises API](https://recherche-entreprises.api.gouv.fr/) (French government open data, Licence Ouverte 2.0)
- Addresses: [Base Adresse Nationale](https://adresse.data.gouv.fr/) (Licence Ouverte 2.0)
- Map tiles: [OpenFreeMap](https://openfreemap.org/), © OpenMapTiles, © OpenStreetMap contributors
- Ownership notes: press articles and company announcements, linked from each card

No personal data about private individuals is published: small independent places are shown as *owner-operator*, and only public figures (well-known chefs, families behind historic venues) are named.

## License

Code released under the [MIT License](LICENSE). Data remains subject to the licences of its sources listed above.

---

Built by **Martin Gougeon**. Spotted an error? Use **Suggest a place** on the site.
