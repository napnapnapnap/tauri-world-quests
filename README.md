# Legion world quests

A static page listing the world quests and emissaries running now, world quests grouped by zone,
with the time each one has left and its rewards. English by default, French when the browser is in French; the flags switch it.

- `worldquests.json` holds the running quests: their IDs, when each ends (Unix seconds), the
  world boss when there is one, the emissary's faction for the three running emissary quests, and each quest's rewards (`money` in copper, `currencies`,
  `items` and `choice` as `[id, quantity]` pairs; an item rolled for this run of a world quest
  adds its bonus IDs, `[id, quantity, [bonus IDs]]`, which set the item level Wowhead shows). It is updated automatically; don't edit it by hand.
- `zones.json` maps each quest to its zone, with the zone names in English and French. It comes
  from the 7.3.5.26972 DB2 tables on wago.tools; run `python tools/make_zones.py` to rebuild it.
- `bonuses.json` gives each item bonus ID's item level change and quality, from the 7.3.5.26972
  ItemBonus table; run `python tools/make_bonuses.py` to rebuild it. A rolled item's level and
  quality are worked out from it.
- Quest names and currency icons come from Wowhead's tooltip script. Items (name, icon, tooltip)
  come from legion-shoot.tauri.hu, through `items` in `worldquests.json`.

GitHub Pages serves the repository root of `main`.

To try it locally: `python -m http.server` in this folder, then open http://localhost:8000.
