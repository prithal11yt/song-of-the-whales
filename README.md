# 🐋 Song of the Whales

A living map of the deep — **every dot is a real whale sighting**, animated through the year to reveal their migrations, with each species' song.

🌊 **[Live demo →](https://prithal11yt.github.io/song-of-the-whales/)**

## What it does

- A dark ocean globe scattered with **1,000,000+ real whale sightings** from [GBIF](https://www.gbif.org) (the Global Biodiversity Information Facility), across 8 species.
- Scrub through **Jan → Dec** and watch sightings light up in the month they actually happened — the real migration corridors emerge (the Pacific coast, the N. Atlantic right-whale route, and more).
- Click a species to isolate it, read its story (size, range, conservation status), and hear its **song** — synthesized in-browser from each species' real vocal character (moans, clicks, whistles, upcalls).

## Data

Sighting coordinates are real GBIF records, snapshotted to a static file so the site loads instantly:

```bash
python3 build-data.py   # refreshes data/whales.json from GBIF
```

The songs are honest *impressions* synthesized with the Web Audio API — not recordings.

## Run locally

```bash
python3 -m http.server 4176
# then open http://localhost:4176
```

## Tech

Vanilla JS + [three.js](https://threejs.org), a custom month-aware point shader, Web Audio synthesis. Data: [GBIF occurrence API](https://www.gbif.org/developer/summary).

Built with [Claude Code](https://claude.com/claude-code).
