"""Take portfolio screenshots of the running demo (python -m http.server on port 8765).

Usage: python take_screenshots.py <output_folder>
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = "http://localhost:8765/"
SHOTS = [
    ("03_arcgis_app_overview.png", "", None),
    ("04_arcgis_app_filter_oldest.png", "?age=75%20years%20and%20over", None),
    ("05_arcgis_app_asset_popup.png", "?age=75%20years%20and%20over&district=Carmel", "list"),
]


def main(out_dir):
    out = Path(out_dir)
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        page = browser.new_page(viewport={"width": 1600, "height": 1000}, device_scale_factor=1.25)
        for name, query, action in SHOTS:
            page.goto(BASE + query)
            page.wait_for_selector("#asset-list li button", timeout=60000)
            page.wait_for_timeout(6000)
            if action == "list":
                page.click("#asset-list li:nth-child(3) button")
                page.wait_for_selector(".esri-popup, .esri-features", timeout=20000)
                page.wait_for_timeout(5000)
            page.screenshot(path=str(out / name))
            print("saved", name)
        browser.close()


if __name__ == "__main__":
    main(sys.argv[1])
