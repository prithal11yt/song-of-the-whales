#!/usr/bin/env python3
"""Snapshot real GBIF whale sightings into a static JSON the site serves.
Re-run to refresh. Keeps the app instant and independent of GBIF's slow
occurrence endpoint at runtime."""
import json, urllib.request, urllib.parse, time, os

SPECIES = [
    ("humpback", "Megaptera novaeangliae"),
    ("blue", "Balaenoptera musculus"),
    ("gray", "Eschrichtius robustus"),
    ("sperm", "Physeter macrocephalus"),
    ("orca", "Orcinus orca"),
    ("fin", "Balaenoptera physalus"),
    ("right", "Eubalaena glacialis"),
    ("beluga", "Delphinapterus leucas"),
]

def get(url, tries=3):
    for a in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=90) as r:
                return json.load(r)
        except Exception as e:
            print("  retry", a + 1, e)
            time.sleep(2)
    raise RuntimeError("failed: " + url)

out = {}
for sid, sci in SPECIES:
    print("fetching", sid, sci)
    m = get("https://api.gbif.org/v1/species/match?name=" + urllib.parse.quote(sci))
    key = m.get("usageKey")
    # pull a few pages for geographic variety (host network handles it)
    results = []
    for off in (0, 300, 600):
        try:
            o = get(f"https://api.gbif.org/v1/occurrence/search?taxonKey={key}&hasCoordinate=true&limit=300&offset={off}")
            results += o.get("results", [])
            total = o.get("count", 0)
        except Exception as e:
            print("  page", off, "skipped", e)
    seen, pts = set(), []
    for r in results:
        lat, lon = r.get("decimalLatitude"), r.get("decimalLongitude")
        if lat is None or lon is None:
            continue
        month = r.get("month") or 0
        # light thinning at ~0.15° so dense grounds don't become one blob
        gk = (round(lat * 6) / 6, round(lon * 6) / 6, month)
        if gk in seen:
            continue
        seen.add(gk)
        pts.append([round(lat, 3), round(lon, 3), month])
    out[sid] = {"total": total, "points": pts}
    print("  ->", len(pts), "points of", total, "total")

os.makedirs("data", exist_ok=True)
with open("data/whales.json", "w") as f:
    json.dump({"generated": time.strftime("%Y-%m-%d"), "species": out}, f, separators=(",", ":"))
print("wrote data/whales.json")
