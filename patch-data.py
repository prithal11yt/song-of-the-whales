#!/usr/bin/env python3
"""Top up sparse species in data/whales.json without refetching the slow ones."""
import json, urllib.request, urllib.parse, time

# species that came back too sparse -> refetch with more pages + lighter dedup
NEED = {
    "beluga": "Delphinapterus leucas",
    "gray": "Eschrichtius robustus",
    "humpback": "Megaptera novaeangliae",
    "right": "Eubalaena glacialis",
}

def get(url, tries=3):
    for a in range(tries):
        try:
            with urllib.request.urlopen(url, timeout=90) as r:
                return json.load(r)
        except Exception as e:
            print("  retry", a + 1, e); time.sleep(2)
    raise RuntimeError("failed: " + url)

d = json.load(open("data/whales.json"))
for sid, sci in NEED.items():
    print("patching", sid)
    m = get("https://api.gbif.org/v1/species/match?name=" + urllib.parse.quote(sci))
    key = m["usageKey"]
    results, total = [], 0
    for off in (0, 300, 600, 900):
        try:
            o = get(f"https://api.gbif.org/v1/occurrence/search?taxonKey={key}&hasCoordinate=true&limit=300&offset={off}")
            results += o.get("results", []); total = o.get("count", total)
        except Exception as e:
            print("  page", off, "skip", e)
    seen, pts = set(), []
    for r in results:
        lat, lon = r.get("decimalLatitude"), r.get("decimalLongitude")
        if lat is None or lon is None:
            continue
        month = r.get("month") or 0
        gk = (round(lat * 8) / 8, round(lon * 8) / 8, month)  # ~0.12 deg
        if gk in seen:
            continue
        seen.add(gk); pts.append([round(lat, 3), round(lon, 3), month])
    d["species"][sid] = {"total": total, "points": pts}
    print("  ->", len(pts), "points")

json.dump(d, open("data/whales.json", "w"), separators=(",", ":"))
print("patched.")
