"""Turn the Excel asset register into the map layer.

Excel stays the source of truth: staff edit the spreadsheet, then this script
checks it and rewrites the GeoJSON the web map reads. Rows that fail a check
are left off the map and listed in a QA report, so nothing breaks silently.

Usage: python excel_to_geojson.py <register.xlsx> <out.geojson> <qa_report.csv> [reference_year]
"""
import json
import sys
from datetime import date

import pandas as pd

# Rough extent of Trois-Rivieres; a point outside it is a coordinate error.
BOUNDS = {"lat": (46.20, 46.55), "lon": (-72.85, -72.35)}
AGE_CLASSES = [(0, 25, "Under 25 years"), (25, 50, "25 to 49 years"), (50, 75, "50 to 74 years"), (75, 999, "75 years and over")]


def age_class(age):
    if pd.isna(age):
        return "Unknown"
    for low, high, label in AGE_CLASSES:
        if low <= age < high:
            return label
    return "Unknown"


def check(register, reference_year):
    problems = []

    def flag(mask, reason):
        for asset_id in register.loc[mask, "Asset ID"]:
            problems.append({"Asset ID": asset_id, "Problem": reason})

    flag(register["Latitude"].isna() | register["Longitude"].isna(), "Missing coordinates")
    outside = ~register["Latitude"].between(*BOUNDS["lat"]) | ~register["Longitude"].between(*BOUNDS["lon"])
    flag(outside & register["Latitude"].notna(), "Coordinates outside the city")
    flag(register["Asset ID"].duplicated(keep=False), "Duplicate asset ID")
    year = register["Install year"]
    flag(year.notna() & ~year.between(1850, reference_year), "Install year out of range")
    flag(year.isna(), "Missing install year (kept on map)")
    # An old year shared by many rows is often a default typed when the real date was unknown.
    counts = year.value_counts()
    suspicious = counts[(counts > 0.02 * len(register)) & (counts.index < 1950)].index
    flag(year.isin(suspicious), "Possible default install year, to confirm (kept on map)")
    flag(register["District"].isna(), "Outside district boundaries (kept on map)")
    return pd.DataFrame(problems, columns=["Asset ID", "Problem"])


def main(register_path, out_path, report_path, reference_year=None):
    reference_year = int(reference_year or date.today().year)
    register = pd.read_excel(register_path, sheet_name=0)
    report = check(register, reference_year)

    blocking = report[~report["Problem"].str.contains("kept on map")]["Asset ID"]
    mapped = register[~register["Asset ID"].isin(blocking)].copy()
    mapped["Age"] = reference_year - mapped["Install year"]
    mapped["Age class"] = mapped["Age"].map(age_class)
    mapped["District"] = mapped["District"].fillna("Outside districts")

    features = []
    for _, row in mapped.iterrows():
        properties = {
            "asset_id": row["Asset ID"],
            "asset_type": row["Asset type"],
            "manufacturer": row["Manufacturer"],
            "model": None if pd.isna(row["Model"]) else row["Model"],
            "outlets": None if pd.isna(row["Outlets"]) else int(row["Outlets"]),
            "install_year": None if pd.isna(row["Install year"]) else int(row["Install year"]),
            "age": None if pd.isna(row["Age"]) else int(row["Age"]),
            "age_class": row["Age class"],
            "district": row["District"],
            "owner": row["Owner"],
        }
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [float(row["Longitude"]), float(row["Latitude"])]},
            "properties": properties,
        })

    with open(out_path, "w", encoding="utf-8") as handle:
        json.dump({"type": "FeatureCollection", "features": features}, handle, ensure_ascii=False, separators=(",", ":"))
    report.to_csv(report_path, index=False, encoding="utf-8-sig")
    print(f"{len(features)} assets mapped, {blocking.nunique()} left off, {len(report)} QA notes -> {report_path}")


if __name__ == "__main__":
    main(*sys.argv[1:5])
