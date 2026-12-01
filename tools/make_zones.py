"""Builds zones.json (quest ID -> zone, zone names in English and French) from the
WoW 7.3.5.26972 DB2 tables on wago.tools.

    python tools/make_zones.py

QuestPOIBlob gives each quest's map area; WorldMapArea gives that area's parent and its
AreaTable ID; AreaTable gives the localized name. Only the Broken Isles (map 1220) and
Argus (map 1669) are kept, which is where Legion world quests are.
"""

import collections
import csv
import io
import json
import pathlib
import urllib.request

BUILD = "7.3.5.26972"
LEGION_MAPS = {"1220", "1669"}
# Zones the page groups quests under (WorldMapArea IDs), in display order.
ZONES = [1015, 1018, 1024, 1017, 1033, 1021, 1014, 1096, 1135, 1171, 1170]
OUT = pathlib.Path(__file__).resolve().parent.parent / "zones.json"


def table(name, locale=None):
    url = f"https://wago.tools/db2/{name}/csv?build={BUILD}"
    if locale:
        url += f"&locale={locale}"
    req = urllib.request.Request(url, headers={"User-Agent": "tauri-world-quests"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return list(csv.DictReader(io.StringIO(resp.read().decode("utf-8"))))


def main():
    wma = {int(r["ID"]): r for r in table("WorldMapArea")}
    names = {
        loc: {int(r["ID"]): r["AreaName_lang"] for r in table("AreaTable", locale)}
        for loc, locale in (("en", None), ("fr", "frFR"))
    }

    def zone_of(area):
        # Climb to the first parent that is one of ZONES (Thunder Totem -> Highmountain).
        seen = set()
        while area and area not in ZONES and area not in seen:
            seen.add(area)
            area = int(wma.get(area, {}).get("ParentWorldMapID") or 0)
        return area if area in ZONES else None

    votes = collections.defaultdict(collections.Counter)
    for r in table("QuestPOIBlob"):
        if r["MapID"] in LEGION_MAPS:
            zone = zone_of(int(r["WorldMapAreaID"]))
            if zone:
                votes[int(r["QuestID"])][zone] += 1

    quests = collections.defaultdict(list)
    for quest, counter in sorted(votes.items()):
        quests[counter.most_common(1)[0][0]].append(quest)

    zones = []
    for z in ZONES:
        area = int(wma[z]["AreaID"])
        zones.append({
            "id": z,
            "en": names["en"].get(area, wma[z]["AreaName"]),
            "fr": names["fr"].get(area, wma[z]["AreaName"]),
            "quests": quests.get(z, []),
        })
    OUT.write_text(json.dumps({"build": BUILD, "zones": zones}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    for z in zones:
        print(f'{z["id"]:>5} {z["en"]:<20} {z["fr"]:<25} {len(z["quests"])} quests')


if __name__ == "__main__":
    main()
