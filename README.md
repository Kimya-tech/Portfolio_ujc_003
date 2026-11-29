# Hydrant Asset Explorer: Excel to interactive ArcGIS map (demo)

**Live demo:** https://kimya-tech.github.io/hydrant-asset-explorer/

A portfolio project by Jules Cheryl UMM, GIS consultant, built to show how an asset register
kept in Excel becomes an interactive map that people can search, filter and analyze. It runs
on real open data: an Excel asset register, a Python script that checks it and turns it into
a map layer, and a web app built with the ArcGIS Maps SDK for JavaScript (map, search, filters,
KPIs, charts, list, CSV export). The same approach applies to any asset inventory: water and
sewer networks, street lights, signs, buildings or equipment.

Data: Ville de Trois-Rivières, fire hydrants and electoral districts, Données Québec, CC-BY 4.0,
downloaded on 2026-11-28 (4,947 hydrants).

## Folders

| Folder | Contents |
|---|---|
| `data_source/` | Raw GeoJSON from Données Québec |
| `excel/` | `hydrant_register.xlsx` (the sample asset register) and `qa_report.csv` |
| `scripts/` | `build_excel_register.py`, `excel_to_geojson.py`, `take_screenshots.py` |
| `docs/` | The app (served by GitHub Pages): `index.html`, `app.js`, `style.css`, `data/` |

## Run it again

```
python scripts/build_excel_register.py data_source/poteaux_incendie_v3r.geojson data_source/districts_v3r.geojson excel/hydrant_register.xlsx
python scripts/excel_to_geojson.py excel/hydrant_register.xlsx docs/data/hydrants.geojson excel/qa_report.csv 2026
python -m http.server 8765 --directory docs
```

Then open http://localhost:8765. The filters live in the URL, for example
`?age=75%20years%20and%20over&district=Carmel`, so a filtered view can be shared as a link.

In a client project, step 1 is skipped: the client's own Excel file is the source and only
step 2 is rerun after each update (by hand, by Windows Task Scheduler, or as a scheduled
ArcGIS Notebook that overwrites a hosted feature layer).

## QA checks done by `excel_to_geojson.py`

- Blocking (row left off the map): missing coordinates, coordinates outside the city, duplicate
  asset ID, install year out of range.
- Warning (row kept): missing install year, point outside district boundaries, an old install year
  shared by many rows (likely a default value). On this data: 127 hydrants dated exactly 1920 and
  4 without a year, so the "oldest" list mostly shows the 1920 records.

## Limits

- No API key: the basemap is Esri's public Light Gray Canvas tile service; the search box looks up
  asset IDs only (no address geocoding, which needs a key or ArcGIS Online credits).
- Data is loaded as GeoJSON in the browser; for a client with ArcGIS Online, the same app reads a
  hosted feature layer instead (one line to change) and Dashboards or Experience Builder can be
  built on that layer.
- Ages are computed for 2026.
