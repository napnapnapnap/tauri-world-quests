"""Builds bonuses.json (item bonus ID -> item level change and quality) from the WoW
7.3.5.26972 ItemBonus DB2 table on wago.tools.

    python tools/make_bonuses.py

World quest gear comes with bonus IDs; the page adds their item levels (type 1) to the item's
base level and takes the highest quality they set (type 3), as the game does.
"""

import csv
import io
import json
import pathlib
import urllib.request

BUILD = "7.3.5.26972"
OUT = pathlib.Path(__file__).resolve().parent.parent / "bonuses.json"
ITEM_LEVEL, QUALITY = "1", "3"


def main():
    url = f"https://wago.tools/db2/ItemBonus/csv?build={BUILD}"
    req = urllib.request.Request(url, headers={"User-Agent": "tauri-world-quests"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        rows = list(csv.DictReader(io.StringIO(resp.read().decode("utf-8"))))
    ilvl, quality = {}, {}
    for r in rows:
        bonus, value = int(r["ParentItemBonusListID"]), int(r["Value_0"])
        if r["Type"] == ITEM_LEVEL and value:
            ilvl[bonus] = ilvl.get(bonus, 0) + value
        elif r["Type"] == QUALITY:
            quality[bonus] = max(quality.get(bonus, 0), value)
    doc = {"build": BUILD, "ilvl": dict(sorted(ilvl.items())), "quality": dict(sorted(quality.items()))}
    OUT.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(ilvl)} item level bonuses, {len(quality)} quality bonuses")


if __name__ == "__main__":
    main()
