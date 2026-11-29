"""Build the demo Excel asset register from Trois-Rivieres open data.

In a client project this file already exists: it is the client's own
spreadsheet. Here it is produced from the city's fire hydrant open data
(Donnees Quebec, CC-BY 4.0) so the demo starts from a realistic Excel file.

Usage: python build_excel_register.py <hydrants.geojson> <districts.geojson> <out.xlsx>
"""
import sys

import geopandas as gpd
import pandas as pd

MANUFACTURERS = {
    "CANRON": "Canron",
    "CONCORD": "Concord",
    "LUDLOW": "Ludlow",
    "MCAVITY": "McAvity",
    "MUELLER": "Mueller",
    "DAIGLE": "Daigle",
    "SENTINEL": "Sentinel",
    "CANADA IRON": "Canada Iron",
    "DROLET": "Drolet",
    "AVK": "AVK",
}


def manufacturer(model):
    if not isinstance(model, str) or "inconnu" in model.lower():
        return "Unknown"
    upper = model.upper()
    for key, name in MANUFACTURERS.items():
        if upper.startswith(key):
            return name
    return "Other"


def main(hydrants_path, districts_path, out_path):
    hydrants = gpd.read_file(hydrants_path).to_crs(4326)
    districts = gpd.read_file(districts_path).to_crs(4326)[["NOM", "geometry"]]
    districts["District"] = districts["NOM"].str.replace(r"^(de la |de l'|des |de |du )", "", regex=True)

    joined = gpd.sjoin(hydrants, districts[["District", "geometry"]], how="left", predicate="within")

    outlets = joined["NBRE_SORTIE"].str.extract(r"(\d+)")[0]
    register = pd.DataFrame({
        "Asset ID": joined["ID_POT_INC"],
        "Asset type": "Fire hydrant",
        "Manufacturer": joined["MODELE"].map(manufacturer),
        "Model": joined["MODELE"].where(~joined["MODELE"].fillna("").str.contains("Inconnu"), None),
        "Outlets": pd.to_numeric(outlets, errors="coerce").astype("Int64"),
        "Install year": pd.to_numeric(joined["ANNEE_INSTALL"], errors="coerce").astype("Int64"),
        "District": joined["District"],
        "Owner": "City",
        "Latitude": joined.geometry.y.round(6),
        "Longitude": joined.geometry.x.round(6),
    }).sort_values("Asset ID")

    with pd.ExcelWriter(out_path, engine="openpyxl") as writer:
        register.to_excel(writer, sheet_name="Hydrants", index=False)
        sheet = writer.sheets["Hydrants"]
        sheet.freeze_panes = "A2"
        for column, width in zip("ABCDEFGHIJ", (12, 13, 14, 24, 9, 12, 22, 8, 11, 12)):
            sheet.column_dimensions[column].width = width
    print(f"{len(register)} rows written to {out_path}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
