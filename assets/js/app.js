/**
 * Paris Food Money Matrix — front-end
 *
 * Loads data/places.json, draws every place on a MapLibre map and keeps the
 * side panel (counters, filters, list) and the detail card in sync.
 * No framework, no build step. Depends on maplibre-gl (global) and sprites.js.
 */
(() => {
  "use strict";

  /* ------------------------------------------------------------------ *
   * Configuration
   * ------------------------------------------------------------------ */

  /** Ownership categories, in display order. `shape` drives the map pin. */
  const CATEGORIES = {
    private_equity: { label: "Private equity", color: "#D7322B", soft: "#FBDCD8", shape: "square" },
    group:          { label: "Large group",    color: "#2448B8", soft: "#D9E2F8", shape: "ring" },
    independent:    { label: "Independent",    color: "#1F8A4A", soft: "#D3F0DD", shape: "dot" },
  };

  const PLACE_TYPES = { restaurant: "Restaurant", cafe: "Café", bar: "Bar" };

  /** Base-map palette (screen tones). */
  const MAP_COLORS = {
    land: "#D4F1F2",
    building: "#BEE4E7",
    building3d: "#C3E8EA",
    park: "#B2E2C5",
    water: "#8CC4EA",
    road: "#F1FCFC",
    casing: "#A6CDD2",
    rail: "#93B1BF",
    label: "#1B2B5C",
  };

  const MAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";
  const INITIAL_VIEW = { center: [2.333, 48.86], zoom: 13, pitch: 45, bearing: 0 };
  const DATA_URL = "data/places.json";
  const SUGGEST_URL = "/api/suggest";

  /** Max rows rendered per category; search and filters narrow the rest. */
  const LIST_LIMIT = 300;

  /** Explanation shown on places classified from the French business registry. */
  function registryNote(p) {
    const company = p.company ? `its own small company, ${titleCase(p.company)}` : "its own small company";
    if (p.holding) {
      return `Run by ${company}, held through ${titleCase(p.holding)}. The French business registry ` +
        "lists only individuals behind both, with no restaurant group or fund.";
    }
    return `Run by ${company}. The French business registry lists only individuals as its directors, ` +
      "with no parent company.";
  }

  const titleCase = (s) => String(s).toLowerCase().replace(/(^|[\s'’(-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase());

  /* ------------------------------------------------------------------ *
   * State
   * ------------------------------------------------------------------ */

  let places = [];
  const shownCategories = new Set(Object.keys(CATEGORIES));
  let selectedId = null;

  /* ------------------------------------------------------------------ *
   * Helpers
   * ------------------------------------------------------------------ */

  const $ = (id) => document.getElementById(id);

  const escapeHtml = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  /** "75011" → 11 (75116 belongs to the 16th). */
  function arrondissementFromAddress(address) {
    const match = /\b75(\d{3})\b/.exec(address || "");
    if (!match) return null;
    const n = Number(match[1]);
    return n === 116 ? 16 : n;
  }

  const arrondissementLabel = (n) => (n ? (n === 1 ? "1er" : `${n}e`) : "");

  const slugify = (text) =>
    String(text).normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  /** Great-circle distance in metres. */
  function distance(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  /** Walking time under 1 km (≈ 80 m/min), kilometres beyond. */
  const formatDistance = (m) =>
    m < 1000 ? `${Math.max(1, Math.round(m / 80))} min walk` : `${(m / 1000).toFixed(1)} km`;

  const cuisineOf = (p) => p.cuisine || PLACE_TYPES[p.type] || p.type;

  /* ------------------------------------------------------------------ *
   * Map
   * ------------------------------------------------------------------ */

  const map = new maplibregl.Map({
    container: "map",
    style: MAP_STYLE,
    ...INITIAL_VIEW,
    maxPitch: 60,
    attributionControl: { compact: true },
  });

  /** Recolours the OpenFreeMap style and hides POI clutter. */
  function styleBaseMap() {
    for (const layer of map.getStyle().layers) {
      const { id, type } = layer;
      const src = layer["source-layer"] || "";
      const paint = (prop, value) => map.setPaintProperty(id, prop, value);
      const hide = () => map.setLayoutProperty(id, "visibility", "none");
      try {
        if (type === "background") paint("background-color", MAP_COLORS.land);
        else if (type === "fill-extrusion") hide(); // replaced by our own 3D layer
        else if (type === "fill" && src === "water") paint("fill-color", MAP_COLORS.water);
        else if (type === "fill" && src === "building") {
          paint("fill-color", MAP_COLORS.building);
          paint("fill-outline-color", MAP_COLORS.casing);
        } else if (type === "fill" && (src === "park" || /park|wood|grass|forest|cemetery|pitch|garden/.test(id))) {
          paint("fill-color", MAP_COLORS.park);
        } else if (type === "fill" && (src === "landuse" || src === "landcover")) {
          paint("fill-color", MAP_COLORS.land);
        } else if (type === "line" && src === "waterway") {
          paint("line-color", MAP_COLORS.water);
        } else if (type === "line" && src === "transportation") {
          if (/rail|transit|subway|tram/.test(id)) paint("line-color", MAP_COLORS.rail);
          else paint("line-color", /casing/.test(id) ? MAP_COLORS.casing : MAP_COLORS.road);
        } else if (type === "symbol") {
          if (src === "poi" || /poi|shield|aerodrome/.test(id)) hide();
          else {
            paint("text-color", MAP_COLORS.label);
            paint("text-halo-color", MAP_COLORS.land);
          }
        }
      } catch {
        /* layer does not support this property — ignore */
      }
    }
  }

  /** Extruded buildings, rising between zoom 12.5 and 14. */
  function addBuildings3d() {
    const layers = map.getStyle().layers;
    const buildingLayer = layers.find((l) => l["source-layer"] === "building");
    if (!buildingLayer) return;
    const firstLabel = layers.find((l) => l.type === "symbol" && map.getLayoutProperty(l.id, "visibility") !== "none");

    map.addLayer({
      id: "buildings-3d",
      type: "fill-extrusion",
      source: buildingLayer.source,
      "source-layer": "building",
      minzoom: 12.5,
      paint: {
        "fill-extrusion-color": MAP_COLORS.building3d,
        "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"],
          12.5, 0, 14, ["coalesce", ["get", "render_height"], 12]],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.9,
        "fill-extrusion-vertical-gradient": true,
      },
    }, firstLabel?.id);

    map.setLight({ anchor: "viewport", color: "#FFFFFF", intensity: 0.35, position: [1.2, 210, 35] });
  }

  /** Pixel-art monuments, scaled with the zoom level. */
  function addLandmarks() {
    for (const lm of LANDMARKS) {
      const el = document.createElement("div");
      el.className = "landmark";
      el.innerHTML = `<div class="lm">${spriteSvg(lm.sprite, 3)}<span>${escapeHtml(lm.name)}</span></div>`;
      new maplibregl.Marker({ element: el, anchor: "bottom", pitchAlignment: "viewport", rotationAlignment: "viewport" })
        .setLngLat([lm.lng, lm.lat])
        .addTo(map);
    }
    const rescale = () => {
      const scale = Math.min(1.3, Math.max(0.55, 0.6 + (map.getZoom() - 12) * 0.25));
      map.getContainer().style.setProperty("--lm-scale", scale.toFixed(2));
    };
    map.on("zoom", rescale);
    rescale();
  }

  /** Pixel pins — k: outline, C: category colour, w: white. */
  const PIN_PIXELS = {
    square: ["kkkkkkkkk", "kCCCCCCCk", "kCCCCCCCk", "kCCCCCCCk", "kCCCCCCCk",
             "kCCCCCCCk", "kCCCCCCCk", "kCCCCCCCk", "kkkkkkkkk"],
    ring:   ["..kkkkk..", ".kCCCCCk.", "kCCwwwCCk", "kCwwwwwCk", "kCwwwwwCk",
             "kCwwwwwCk", "kCCwwwCCk", ".kCCCCCk.", "..kkkkk.."],
    dot:    ["..kkkkk..", ".kCCCCCk.", "kCCCCCCCk", "kCCCCCCCk", "kCCCCCCCk",
             "kCCCCCCCk", "kCCCCCCCk", ".kCCCCCk.", "..kkkkk.."],
  };

  function addPinImages() {
    const px = 4; // drawn at 2× for sharp screens
    for (const [key, cat] of Object.entries(CATEGORIES)) {
      const rows = PIN_PIXELS[cat.shape];
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = rows.length * px;
      const ctx = canvas.getContext("2d");
      const colors = { k: "#0F1B3D", C: cat.color, w: "#FFFFFF" };
      rows.forEach((row, y) => [...row].forEach((ch, x) => {
        if (!colors[ch]) return;
        ctx.fillStyle = colors[ch];
        ctx.fillRect(x * px, y * px, px, px);
      }));
      map.addImage(`pin-${key}`, ctx.getImageData(0, 0, canvas.width, canvas.height), { pixelRatio: 2 });
    }
  }

  /** Pin layers, bottom to top. `sizes` = zoom/scale stops (1 = 18 px pin). */
  const PIN_LAYERS = [
    {
      id: "places-independent",
      filter: ["==", ["get", "category"], "independent"],
      sizes: [11, 0.28, 13, 0.4, 15, 0.6, 17, 0.85],
    },
    {
      id: "places-owned",
      filter: ["!=", ["get", "category"], "independent"],
      sizes: [11, 0.4, 13, 0.55, 15, 0.8, 17, 1],
    },
  ];

  const categoryColorExpression = ["match", ["get", "category"],
    ...Object.entries(CATEGORIES).flatMap(([key, cat]) => [key, cat.color]),
    "#999999"];

  function addPlacesLayers() {
    map.addSource("places", {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: places.map((p) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: [p.lng, p.lat] },
          properties: { id: p.id, category: p.category },
        })),
      },
    });

    map.addLayer({
      id: "places-halo",
      type: "circle",
      source: "places",
      filter: ["==", ["get", "id"], -1],
      paint: {
        "circle-radius": 13,
        "circle-color": categoryColorExpression,
        "circle-opacity": 0.22,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": categoryColorExpression,
        "circle-stroke-opacity": 0.5,
      },
    });

    // Independents (thousands) sit in a lower layer with smaller pins, so the
    // private-equity and group pins — the point of the map — stay on top.
    addPinImages();
    for (const layer of PIN_LAYERS) {
      map.addLayer({
        id: layer.id,
        type: "symbol",
        source: "places",
        filter: layer.filter,
        layout: {
          "icon-image": ["concat", "pin-", ["get", "category"]],
          "icon-size": ["interpolate", ["linear"], ["zoom"], ...layer.sizes],
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
      });
      map.on("click", layer.id, (e) => select(e.features[0].properties.id, { fly: false }));
      map.on("mouseenter", layer.id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", layer.id, () => { map.getCanvas().style.cursor = ""; });
    }

    map.on("click", (e) => {
      const hit = map.queryRenderedFeatures(e.point, { layers: PIN_LAYERS.map((l) => l.id) });
      if (!hit.length) select(null);
    });
  }

  /** Applies the current filters to both pin layers. */
  function filterPins(visibleIds) {
    const visible = ["in", ["get", "id"], ["literal", visibleIds]];
    for (const layer of PIN_LAYERS) {
      if (map.getLayer(layer.id)) map.setFilter(layer.id, ["all", layer.filter, visible]);
    }
  }

  /* ------------------------------------------------------------------ *
   * Filtering
   * ------------------------------------------------------------------ */

  /** Places matching search, area and type (category toggles excluded). */
  function matchingPlaces() {
    const query = $("search").value.trim().toLowerCase();
    const area = $("area").value;
    const type = $("type").value;
    return places.filter((p) =>
      (!query || p.searchText.includes(query)) &&
      (!area || String(p.arr) === area) &&
      (!type || p.type === type));
  }

  function refresh() {
    const matching = matchingPlaces();
    const visible = matching.filter((p) => shownCategories.has(p.category));

    renderStats(matching);
    renderList(visible);

    filterPins(visible.map((p) => p.id));
    if (selectedId !== null && !visible.some((p) => p.id === selectedId)) select(null);
  }

  function resetFilters() {
    $("search").value = "";
    $("area").value = "";
    $("type").value = "";
    Object.keys(CATEGORIES).forEach((key) => shownCategories.add(key));
    select(null);
    refresh();
    $("scroll").scrollTo({ top: 0, behavior: "smooth" });
    map.flyTo({ ...INITIAL_VIEW, speed: 1.4 });
  }

  /* ------------------------------------------------------------------ *
   * Side panel
   * ------------------------------------------------------------------ */

  function renderStats(matching) {
    const counts = Object.fromEntries(Object.keys(CATEGORIES).map((key) =>
      [key, matching.filter((p) => p.category === key).length]));

    $("stats").innerHTML = Object.entries(CATEGORIES).map(([key, cat]) => `
      <button class="stat" type="button" data-cat="${key}" aria-pressed="${shownCategories.has(key)}"
              style="--c:${cat.color};--cs:${cat.soft}">
        <b>${counts[key]}</b>
        <span><i class="dot ${cat.shape}"></i>${cat.label}</span>
      </button>`).join("");

    $("bar").innerHTML = Object.entries(CATEGORIES)
      .map(([key, cat]) => `<i style="flex-grow:${counts[key]};background:${cat.color}"></i>`).join("");
  }

  function renderList(visible) {
    $("count").textContent = visible.length === 1 ? "1 place" : `${visible.length} places`;

    if (!visible.length) {
      $("list").innerHTML = `<p class="empty">No place matches these filters.</p>`;
      return;
    }

    let html = "";
    for (const [key, cat] of Object.entries(CATEGORIES)) {
      const group = visible.filter((p) => p.category === key);
      if (!group.length) continue;

      html += `<div class="grp" style="--c:${cat.color}">${cat.label}<span>${group.length}</span></div>`;
      html += group.slice(0, LIST_LIMIT).map((p) => `
        <button class="row${p.id === selectedId ? " on" : ""}" type="button" data-id="${p.id}" style="--c:${cat.color}">
          <i class="dot ${cat.shape}"></i>
          <div><b>${escapeHtml(p.name)}</b><span>${escapeHtml(p.owner)}</span></div>
          <em>${escapeHtml(cuisineOf(p))} · ${arrondissementLabel(p.arr)}</em>
        </button>`).join("");

      const hidden = group.length - LIST_LIMIT;
      if (hidden > 0) {
        html += `<p class="more">+ ${hidden} more ${cat.label.toLowerCase()} places. Search or pick an area to see them.</p>`;
      }
    }
    $("list").innerHTML = html;
  }

  function renderFilters() {
    const areas = [...new Set(places.map((p) => p.arr).filter(Boolean))].sort((a, b) => a - b);
    $("area").innerHTML = `<option value="">All areas</option>` +
      areas.map((n) => `<option value="${n}">${arrondissementLabel(n)} arr.</option>`).join("");

    const types = [...new Set(places.map((p) => p.type))];
    $("type").innerHTML = `<option value="">All places</option>` +
      types.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(PLACE_TYPES[t] || t)}s</option>`).join("");
  }

  function renderLegend() {
    $("legend").innerHTML = Object.values(CATEGORIES)
      .map((cat) => `<span><i class="dot ${cat.shape}" style="--c:${cat.color}"></i>${cat.label}</span>`).join("");
  }

  /* ------------------------------------------------------------------ *
   * Selection & detail card
   * ------------------------------------------------------------------ */

  function select(id, { fly = true } = {}) {
    selectedId = id;
    const place = places.find((p) => p.id === id);

    if (map.getLayer("places-halo")) {
      map.setFilter("places-halo", ["==", ["get", "id"], place ? place.id : -1]);
    }
    document.querySelectorAll(".row").forEach((row) => row.classList.toggle("on", Number(row.dataset.id) === id));

    // Keep the URL shareable: /#place-slug
    const hash = place ? `#${place.slug}` : "";
    if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname + location.search);

    if (!place) {
      $("card").hidden = true;
      return;
    }
    renderCard(place);
    if (fly) map.flyTo({ center: [place.lng, place.lat], zoom: Math.max(map.getZoom(), 15), speed: 1.4 });
  }

  function nearestIndependents(place, count = 3) {
    return places
      .filter((p) => p.category === "independent" && p.id !== place.id)
      .map((p) => ({ place: p, meters: distance(place, p) }))
      .sort((a, b) => a.meters - b.meters)
      .slice(0, count);
  }

  function renderCard(p) {
    const cat = CATEGORIES[p.category];

    const price = p.price
      ? ` <span class="price">${"€".repeat(p.price)}<s>${"€".repeat(4 - p.price)}</s></span>`
      : "";
    const ownerLabel = p.category === "private_equity" ? "Backer" : "Owner";
    const note = p.note || (p.basis === "registry" ? registryNote(p) : "");

    let source = "";
    if (p.source) {
      let host = p.source;
      try { host = new URL(p.source).hostname.replace(/^www\./, ""); } catch { /* keep raw */ }
      source = `<a class="src" href="${escapeHtml(p.source)}" target="_blank" rel="noopener">Source: ${escapeHtml(host)} ↗</a>`;
    }

    // Alternatives only make sense for places that are not independent themselves
    const nearby = p.category === "independent" ? [] : nearestIndependents(p);
    const alternatives = nearby.length
      ? `<div class="alts"><h3>Independent nearby</h3>${nearby.map(({ place, meters }) => `
          <button class="alt" type="button" data-id="${place.id}">
            <div><b>${escapeHtml(place.name)}</b><span>${escapeHtml(cuisineOf(place))}</span></div>
            <i>${formatDistance(meters)}</i>
          </button>`).join("")}</div>`
      : "";

    const card = $("card");
    card.style.setProperty("--c", cat.color);
    card.style.setProperty("--cs", cat.soft);
    card.innerHTML = `
      <div class="card-body">
        <button class="x" type="button" aria-label="Close">×</button>
        <span class="tag"><i class="dot ${cat.shape}"></i>${cat.label}</span>
        <h2>${escapeHtml(p.name)}</h2>
        <div class="addr">${escapeHtml(cuisineOf(p))} · ${escapeHtml(p.address)}${price}</div>
        <dl>
          <dt>${ownerLabel}</dt><dd>${escapeHtml(p.owner)}</dd>
          ${p.since ? `<dt>Since</dt><dd>${escapeHtml(p.since)}</dd>` : ""}
          ${p.founded && p.founded !== p.since ? `<dt>Founded</dt><dd>${escapeHtml(p.founded)}</dd>` : ""}
        </dl>
        ${note ? `<p class="note">${escapeHtml(note)}</p>` : ""}
        ${source}
        ${alternatives}
      </div>
      <div class="card-keys">
        <button type="button" class="key-back">Back</button>
        <button type="button" class="key-share">Share</button>
      </div>`;
    card.hidden = false;
    card.querySelector(".card-body").scrollTop = 0;
  }

  async function sharePlace(button) {
    try {
      await navigator.clipboard.writeText(location.href);
      button.textContent = "Copied!";
    } catch {
      button.textContent = "Copy the URL";
    }
    setTimeout(() => { button.textContent = "Share"; }, 1600);
  }

  function selectFromHash() {
    const slug = decodeURIComponent(location.hash.slice(1));
    const place = places.find((p) => p.slug === slug);
    if (place) select(place.id);
    else if (!slug) select(null);
  }

  /* ------------------------------------------------------------------ *
   * "Suggest a place" dialog
   * ------------------------------------------------------------------ */

  function openSuggest() {
    $("suggest").hidden = false;
    setSuggestMessage("");
    setTimeout(() => $("sg-name").focus(), 50);
  }

  const closeSuggest = () => { $("suggest").hidden = true; };

  function setSuggestMessage(text, isError = false) {
    const msg = $("suggest-msg");
    msg.textContent = text;
    msg.className = isError ? "msg err" : "msg";
  }

  async function submitSuggestion(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));

    if (!data.name.trim()) {
      setSuggestMessage("Please enter the name of the place.", true);
      $("sg-name").focus();
      return;
    }
    if (data.website) return; // honeypot filled: silently drop

    const button = form.querySelector(".go");
    button.disabled = true;
    setSuggestMessage("Sending…");
    try {
      const res = await fetch(SUGGEST_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, page: location.href }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Something went wrong. Please try again later.");

      form.reset();
      setSuggestMessage("");
      button.insertAdjacentHTML("afterend",
        `<div class="done"><b>Thank you!</b>We'll check it and add it to the map if it holds up.</div>`);
      setTimeout(() => { form.querySelector(".done")?.remove(); closeSuggest(); }, 2500);
    } catch (err) {
      setSuggestMessage(err.message, true);
    } finally {
      button.disabled = false;
    }
  }

  /* ------------------------------------------------------------------ *
   * Events
   * ------------------------------------------------------------------ */

  function bindEvents() {
    $("stats").addEventListener("click", (e) => {
      const button = e.target.closest(".stat");
      if (!button) return;
      const key = button.dataset.cat;
      if (shownCategories.has(key)) shownCategories.delete(key);
      else shownCategories.add(key);
      refresh();
    });

    $("list").addEventListener("click", (e) => {
      const row = e.target.closest(".row");
      if (row) select(Number(row.dataset.id));
    });

    $("card").addEventListener("click", (e) => {
      if (e.target.closest(".x, .key-back")) return select(null);
      const share = e.target.closest(".key-share");
      if (share) return sharePlace(share);
      const alt = e.target.closest(".alt");
      if (alt) select(Number(alt.dataset.id));
    });

    ["search", "area", "type"].forEach((id) => $(id).addEventListener("input", refresh));
    $("softkey-clear").addEventListener("click", resetFilters);

    $("zin").addEventListener("click", () => map.zoomIn());
    $("zout").addEventListener("click", () => map.zoomOut());
    $("zreset").addEventListener("click", () => { select(null); map.flyTo({ ...INITIAL_VIEW, speed: 1.4 }); });

    $("softkey-suggest").addEventListener("click", openSuggest);
    $("suggest-close").addEventListener("click", closeSuggest);
    $("suggest").addEventListener("click", (e) => { if (e.target === $("suggest")) closeSuggest(); });
    $("suggest-form").addEventListener("submit", submitSuggestion);

    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      if (!$("suggest").hidden) closeSuggest();
      else select(null);
    });

    // Category headers stick right below the pinned search bar
    new ResizeObserver(() => {
      $("scroll").style.setProperty("--controls-h", `${$("controls").offsetHeight}px`);
    }).observe($("controls"));

    window.addEventListener("hashchange", selectFromHash);
  }

  /* ------------------------------------------------------------------ *
   * Start-up
   * ------------------------------------------------------------------ */

  async function init() {
    $("icons").innerHTML = iconRowHtml(3);
    bindEvents();

    const mapReady = new Promise((resolve) => map.on("load", resolve));

    try {
      const res = await fetch(DATA_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      places = data.map((p, index) => ({
        ...p,
        id: index,
        slug: p.id ? String(p.id) : slugify(p.name),
        arr: p.arr ?? arrondissementFromAddress(p.address),
        searchText: [p.name, p.owner, p.address, p.brand].filter(Boolean).join(" ").toLowerCase(),
      }));

      renderLegend();
      renderFilters();
      refresh();
      selectFromHash();
    } catch (err) {
      console.error("Could not load places:", err);
      $("list").innerHTML = `<p class="empty">The map data could not be loaded. Please refresh the page.</p>`;
      return;
    }

    await mapReady;
    styleBaseMap();
    addBuildings3d();
    addLandmarks();
    addPlacesLayers();
    refresh();
    if (selectedId !== null) select(selectedId, { fly: false });
  }

  init();
})();
