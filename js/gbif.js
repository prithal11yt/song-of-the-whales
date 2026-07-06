// Real whale sightings from GBIF. At runtime we serve a static snapshot
// (data/whales.json) built by build-data.py — GBIF's occurrence endpoint is
// too slow/flaky to hit live on every visit. Live fetch stays as a fallback.
const DAY = new Date().toISOString().slice(0, 10);

// Load the pre-built snapshot of real GBIF data. Returns a map keyed by
// species id -> { total, points:[{lat,lon,month}] }, or null if missing.
export async function loadSnapshot() {
  try {
    const res = await fetch("data/whales.json", { cache: "no-cache" });
    if (!res.ok) return null;
    const j = await res.json();
    const out = {};
    for (const id in j.species) {
      const s = j.species[id];
      out[id] = {
        total: s.total,
        points: s.points.map((p) => ({ lat: p[0], lon: p[1], month: p[2] })),
      };
    }
    out.__generated = j.generated;
    return out;
  } catch (_) { return null; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function j(url, ms = 12000, retries = 2) {
  for (let attempt = 0; ; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error("gbif " + res.status);
      return await res.json();
    } catch (e) {
      clearTimeout(timer);
      if (attempt >= retries) throw e;
      await sleep(500 + attempt * 600); // back off, let the connection settle
    }
  }
}

export async function fetchSightings(sci) {
  const cacheKey = `whale-${sci}-${DAY}`;
  try {
    const c = localStorage.getItem(cacheKey);
    if (c) return JSON.parse(c);
  } catch (_) {}

  const match = await j("https://api.gbif.org/v1/species/match?name=" + encodeURIComponent(sci), 8000);
  if (!match.usageKey) throw new Error("no taxon for " + sci);

  // one focused page — the occurrence endpoint is genuinely slow (6-11s)
  const p0 = await j(`https://api.gbif.org/v1/occurrence/search?taxonKey=${match.usageKey}&hasCoordinate=true&limit=150`, 24000);

  const seen = new Set();
  const pts = [];
  for (const r of (p0.results || [])) {
    const lat = r.decimalLatitude, lon = r.decimalLongitude;
    if (typeof lat !== "number" || typeof lon !== "number") continue;
    const month = r.month || 0; // 0 = unknown
    // thin out near-duplicate coordinates so the globe isn't just clumps
    const gk = Math.round(lat * 2) / 2 + "," + Math.round(lon * 2) / 2 + ":" + month;
    if (seen.has(gk)) continue;
    seen.add(gk);
    pts.push({ lat, lon, month });
  }

  const out = { total: p0.count || pts.length, points: pts };
  try { localStorage.setItem(cacheKey, JSON.stringify(out)); } catch (_) {}
  return out;
}

// Load with a small concurrency pool. 8-wide saturates the connection pool
// and trips GBIF; 1-wide is slow. 2-wide is the sweet spot. onOne(spec,data)
// fires as each arrives so the globe fills in progressively.
export async function fetchAllPooled(speciesList, onOne, onProgress, concurrency = 2) {
  let idx = 0, done = 0;
  const worker = async () => {
    while (idx < speciesList.length) {
      const spec = speciesList[idx++];
      try {
        onOne(spec, await fetchSightings(spec.sci));
      } catch (e) {
        console.warn("[whales]", spec.name, "failed:", e.message);
        onOne(spec, null);
      }
      onProgress(++done, speciesList.length);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
}
