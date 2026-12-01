# Legion world quests

A static page listing the world quests running now, grouped by zone, with the time each one has
left. English by default, French when the browser is in French; the flags switch it.

- `worldquests.json` holds the running quests: their IDs, when each ends (Unix seconds), and the
  world boss when there is one. It is updated automatically; don't edit it by hand.
- `zones.json` maps each quest to its zone, with the zone names in English and French. It comes
  from the 7.3.5.26972 DB2 tables on wago.tools; run `python tools/make_zones.py` to rebuild it.
- Quest names, icons and tooltips come from Wowhead's tooltip script.

GitHub Pages serves the repository root of `main`.

To try it locally: `python -m http.server` in this folder, then open http://localhost:8000.
