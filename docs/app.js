require([
  "esri/Map",
  "esri/views/MapView",
  "esri/Basemap",
  "esri/layers/TileLayer",
  "esri/layers/GeoJSONLayer",
  "esri/widgets/Search",
  "esri/widgets/Legend",
  "esri/widgets/Expand",
  "esri/widgets/Home",
  "esri/widgets/ScaleBar",
  "esri/geometry/Extent",
  "esri/geometry/support/webMercatorUtils",
  "esri/core/reactiveUtils"
], (Map, MapView, Basemap, TileLayer, GeoJSONLayer, Search, Legend, Expand, Home, ScaleBar, Extent, webMercatorUtils, reactiveUtils) => {

  const AGE_CLASSES = [
    { value: "Under 25 years", color: "#1f78b4" },
    { value: "25 to 49 years", color: "#33a02c" },
    { value: "50 to 74 years", color: "#ff7f00" },
    { value: "75 years and over", color: "#d7191c" },
    { value: "Unknown", color: "#8c8c8c" }
  ];
  const OUTLETS = [{ label: "All", value: "" }, { label: "1", value: "1" }, { label: "2", value: "2" }, { label: "3", value: "3" }, { label: "4", value: "4" }];
  const LIST_LIMIT = 60;

  const state = { district: "", maker: "", age: "", outlets: "" };
  new URLSearchParams(location.search).forEach((value, key) => { if (key in state) state[key] = value; });
  let allFeatures = [];
  let layerView = null;
  let zoomedDistrict = "";
  const HOME = { center: [-72.585, 46.36], zoom: 12 };

  // ---------- Map ----------
  const basemap = new Basemap({
    baseLayers: [new TileLayer({ url: "https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Light_Gray_Base/MapServer" })],
    referenceLayers: [new TileLayer({ url: "https://services.arcgisonline.com/arcgis/rest/services/Canvas/World_Light_Gray_Reference/MapServer", minScale: 60000 })],
    title: "Light Gray Canvas"
  });

  const districts = new GeoJSONLayer({
    url: "data/districts.geojson",
    title: "Electoral districts",
    renderer: {
      type: "simple",
      symbol: { type: "simple-fill", color: [0, 0, 0, 0], outline: { color: [18, 50, 79, 0.55], width: 1.2 } }
    },
    labelingInfo: [{
      labelExpressionInfo: { expression: "$feature.district" },
      symbol: { type: "text", color: [18, 50, 79, 0.85], haloColor: "white", haloSize: 1.5, font: { size: 10, weight: "bold" } },
      minScale: 160000, maxScale: 30000
    }],
    popupEnabled: false,
    legendEnabled: false
  });

  const hydrants = new GeoJSONLayer({
    url: "data/hydrants.geojson",
    title: "Fire hydrants by age",
    outFields: ["*"],
    renderer: {
      type: "unique-value",
      field: "age_class",
      legendOptions: { title: "Age (as of 2026)" },
      uniqueValueInfos: AGE_CLASSES.map(c => ({
        value: c.value, label: c.value,
        symbol: { type: "simple-marker", size: 6.5, color: c.color, outline: { color: "white", width: 0.6 } }
      }))
    },
    popupTemplate: {
      title: "Hydrant {asset_id}",
      content: [{
        type: "fields",
        fieldInfos: [
          { fieldName: "district", label: "District" },
          { fieldName: "manufacturer", label: "Manufacturer" },
          { fieldName: "model", label: "Model" },
          { fieldName: "outlets", label: "Outlets" },
          { fieldName: "install_year", label: "Install year", format: { digitSeparator: false } },
          { fieldName: "age", label: "Age (years)" },
          { fieldName: "owner", label: "Owner" }
        ]
      }]
    }
  });

  const map = new Map({ basemap, layers: [districts, hydrants] });
  const view = new MapView({
    container: "map",
    map,
    center: HOME.center,
    zoom: HOME.zoom,
    constraints: { minZoom: 9, maxZoom: 19, rotationEnabled: false },
    popup: { dockEnabled: true, dockOptions: { position: "top-right", breakpoint: false, buttonEnabled: false } }
  });

  const search = new Search({
    view,
    includeDefaultSources: false,
    allPlaceholder: "Search an asset ID, e.g. 11P0001",
    sources: [{
      layer: hydrants,
      searchFields: ["asset_id"],
      displayField: "asset_id",
      exactMatch: false,
      outFields: ["*"],
      name: "Hydrants",
      placeholder: "Asset ID, e.g. 11P0001",
      zoomScale: 2500,
      suggestionsEnabled: true,
      minSuggestCharacters: 2
    }]
  });
  view.ui.add(search, { position: "top-left", index: 0 });
  view.ui.add(new Home({ view }), "top-left");
  view.ui.add(new Expand({ view, content: new Legend({ view }), expanded: false, expandTooltip: "Legend" }), "bottom-right");
  view.ui.add(new ScaleBar({ view, unit: "metric" }), "bottom-left");

  // ---------- Filters ----------
  const quote = v => "'" + String(v).replace(/'/g, "''") + "'";

  function whereClause() {
    const parts = [];
    if (state.district) parts.push(`district = ${quote(state.district)}`);
    if (state.maker) parts.push(`manufacturer = ${quote(state.maker)}`);
    if (state.age) parts.push(`age_class = ${quote(state.age)}`);
    if (state.outlets) parts.push(`outlets = ${Number(state.outlets)}`);
    return parts.join(" AND ");
  }

  function matches(p) {
    return (!state.district || p.district === state.district)
      && (!state.maker || p.manufacturer === state.maker)
      && (!state.age || p.age_class === state.age)
      && (!state.outlets || String(p.outlets) === state.outlets);
  }

  function applyFilters() {
    if (layerView) {
      const where = whereClause();
      layerView.featureEffect = where
        ? { filter: { where }, excludedEffect: "opacity(12%) grayscale(100%)" }
        : null;
    }
    syncControls();
    refreshPanel();
    if (allFeatures.length && state.district !== zoomedDistrict) {
      zoomedDistrict = state.district;
      zoomToFiltered();
    }
    // Keep the filters in the URL so a filtered view can be shared as a link.
    const params = new URLSearchParams(Object.entries(state).filter(([, v]) => v));
    history.replaceState(null, "", params.toString() ? `?${params}` : location.pathname);
  }

  // When the district changes, frame the matching assets (or go back to the whole city).
  function zoomToFiltered() {
    view.closePopup();
    if (!state.district) {
      view.goTo(HOME, { duration: 800 }).catch(() => {});
      return;
    }
    let shown = allFeatures.filter(f => matches(f.properties));
    if (!shown.length) shown = allFeatures.filter(f => f.properties.district === state.district);
    if (!shown.length) return;
    const xs = shown.map(f => f.geometry.coordinates[0]);
    const ys = shown.map(f => f.geometry.coordinates[1]);
    const extent = new Extent({
      xmin: Math.min(...xs), ymin: Math.min(...ys), xmax: Math.max(...xs), ymax: Math.max(...ys),
      spatialReference: { wkid: 4326 }
    });
    const target = shown.length === 1 ? { target: extent.center, zoom: 17 } : extent.expand(1.15);
    view.goTo(target, { duration: 800 }).catch(() => {});
  }

  function buildSegmented(container, options, key, withSwatch) {
    container.innerHTML = "";
    options.forEach(o => {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.value = o.value;
      b.innerHTML = (withSwatch && o.color ? `<span class="swatch" style="background:${o.color}"></span>` : "") + o.label;
      b.addEventListener("click", () => { state[key] = o.value; applyFilters(); });
      container.appendChild(b);
    });
  }

  function syncControls() {
    document.getElementById("f-district").value = state.district;
    document.getElementById("f-maker").value = state.maker;
    document.querySelectorAll("#f-age button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.value === state.age)));
    document.querySelectorAll("#f-outlets button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.value === state.outlets)));
  }

  function fillSelect(id, values) {
    const select = document.getElementById(id);
    values.forEach(v => select.add(new Option(v, v)));
  }

  // ---------- Panel: KPIs, charts, list ----------
  const fmt = n => n.toLocaleString("en-US");

  function median(values) {
    if (!values.length) return null;
    const s = [...values].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  }

  function renderBars(containerId, rows, opts = {}) {
    const el = document.getElementById(containerId);
    const max = Math.max(1, ...rows.map(r => r.count));
    el.innerHTML = "";
    rows.forEach(r => {
      const row = document.createElement(opts.onClick ? "button" : "div");
      row.className = "bar-row";
      if (opts.onClick) {
        row.type = "button";
        row.setAttribute("aria-pressed", String(opts.selected === r.label));
        row.addEventListener("click", () => opts.onClick(r.label));
      }
      row.innerHTML = `<span class="bar-label" title="${r.label}">${r.label}</span>`
        + `<span class="bar-track"><span class="bar-fill" style="display:block;width:${(r.count / max) * 100}%;background:${r.color || "var(--blue)"}"></span></span>`
        + `<span class="bar-value">${fmt(r.count)}</span>`;
      el.appendChild(row);
    });
  }

  function refreshPanel() {
    const filtered = allFeatures.filter(f => matches(f.properties));
    const ages = filtered.map(f => f.properties.age).filter(a => a !== null);
    const old = filtered.filter(f => f.properties.age_class === "75 years and over").length;
    const unknown = filtered.filter(f => f.properties.manufacturer === "Unknown").length;
    const med = median(ages);

    document.getElementById("kpi-count").textContent = fmt(filtered.length);
    document.getElementById("kpi-median").textContent = med === null ? "–" : `${med} yrs`;
    document.getElementById("kpi-old").textContent = filtered.length ? `${Math.round((old / filtered.length) * 100)} %` : "–";
    document.getElementById("kpi-unknown").textContent = fmt(unknown);

    renderBars("chart-age", AGE_CLASSES.map(c => ({
      label: c.value, color: c.color,
      count: filtered.filter(f => f.properties.age_class === c.value).length
    })));

    const byDistrict = {};
    // Counts ignore the district filter so every district stays clickable.
    allFeatures.filter(f => matches({ ...f.properties, district: state.district }))
      .forEach(f => { byDistrict[f.properties.district] = (byDistrict[f.properties.district] || 0) + 1; });
    const districtRows = Object.entries(byDistrict).map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
    renderBars("chart-district", districtRows, {
      selected: state.district,
      onClick: label => { state.district = state.district === label ? "" : label; applyFilters(); }
    });

    refreshList(filtered);
  }

  function refreshList(filtered = allFeatures.filter(f => matches(f.properties))) {
    const list = document.getElementById("asset-list");
    const extent = view.extent ? webMercatorUtils.webMercatorToGeographic(view.extent) : null;
    const inView = extent
      ? filtered.filter(f => { const [x, y] = f.geometry.coordinates; return x >= extent.xmin && x <= extent.xmax && y >= extent.ymin && y <= extent.ymax; })
      : filtered;
    const sorted = inView.filter(f => f.properties.age !== null).sort((a, b) => b.properties.age - a.properties.age).slice(0, LIST_LIMIT);

    document.getElementById("list-count").textContent = `${fmt(inView.length)} in view`;
    list.innerHTML = "";
    if (!sorted.length) {
      list.innerHTML = `<li class="asset-empty">No hydrant matches the filters in this area.</li>`;
      return;
    }
    sorted.forEach(f => {
      const p = f.properties;
      const li = document.createElement("li");
      li.innerHTML = `<button type="button"><span class="asset-id">${p.asset_id}</span>`
        + `<span>${p.manufacturer} · ${p.district}</span><span class="asset-age">${p.age} yrs</span></button>`;
      li.querySelector("button").addEventListener("click", () => zoomToAsset(p.asset_id));
      list.appendChild(li);
    });
  }

  async function zoomToAsset(assetId) {
    const result = await hydrants.queryFeatures({ where: `asset_id = ${quote(assetId)}`, outFields: ["*"], returnGeometry: true });
    const feature = result.features[0];
    if (!feature) return;
    await view.goTo({ target: feature.geometry, zoom: 17 });
    view.openPopup({ features: [feature], location: feature.geometry });
  }

  // ---------- Export ----------
  function exportCsv() {
    const cols = ["asset_id", "asset_type", "manufacturer", "model", "outlets", "install_year", "age", "age_class", "district", "owner"];
    const esc = v => (v === null || v === undefined) ? "" : `"${String(v).replace(/"/g, '""')}"`;
    const rows = allFeatures.filter(f => matches(f.properties)).map(f => {
      const p = f.properties;
      return [...cols.map(c => esc(p[c])), f.geometry.coordinates[1], f.geometry.coordinates[0]].join(",");
    });
    const csv = "﻿" + [...cols, "latitude", "longitude"].join(",") + "\n" + rows.join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "hydrants_filtered.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ---------- Start ----------
  document.getElementById("f-district").addEventListener("change", e => { state.district = e.target.value; applyFilters(); });
  document.getElementById("f-maker").addEventListener("change", e => { state.maker = e.target.value; applyFilters(); });
  document.getElementById("btn-reset").addEventListener("click", () => { Object.keys(state).forEach(k => { state[k] = ""; }); applyFilters(); });
  document.getElementById("btn-export").addEventListener("click", exportCsv);

  buildSegmented(document.getElementById("f-age"), [{ label: "All", value: "" }, ...AGE_CLASSES.map(c => ({ label: c.value, value: c.value, color: c.color }))], "age", true);
  buildSegmented(document.getElementById("f-outlets"), OUTLETS, "outlets", false);

  fetch("data/hydrants.geojson")
    .then(r => r.json())
    .then(data => {
      allFeatures = data.features;
      const uniq = key => [...new Set(allFeatures.map(f => f.properties[key]))].sort((a, b) => a.localeCompare(b));
      fillSelect("f-district", uniq("district"));
      fillSelect("f-maker", uniq("manufacturer"));
      applyFilters();
    });

  view.whenLayerView(hydrants).then(lv => { layerView = lv; applyFilters(); });
  reactiveUtils.when(() => view.stationary, () => refreshList(), { initial: false });
});
