"""Ships and cabin types for the app (CruisePrices/Catalog.json), from the tracker's own lists. Run after a fleet refresh,
with the folder that holds the tracker (it is in a private repository):
    python3 ios/make_catalog.py ../check-cruise-prices"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, sys.argv[1])
import form_sync as F  # noqa: E402

CABINS = {"Royal Caribbean": F.ROOM_MAIN_RC, "Holland America": F.ROOM_MAIN["HAL"]}
PARTY = {"RCCL": "adults", "CELEBRITY": "adults", "HAL": "adults", "SEABOURN": "none", "VIKING": "none"}
EXTRA = {"NCL": "nights", "PRINCESS": "voyage", "HAL": "voyage", "SEABOURN": "voyage"}
out = []
for code, name in F.PREFIX.items():
    ships = F.FLEET["VIKING_ITINERARIES" if code == "VIKING" else code]
    out.append({"name": name, "ships": sorted(s[0] for s in ships), "cabins": CABINS.get(name) or list(F.CABINS[code]),
                "party": PARTY.get(code, "guests"), "extra": EXTRA.get(code, ""), "category": code in F.PICK_LINES})
json.dump({"lines": out, "drops": F.DROP_CHOICES,
           "booked": {"watching": "Just watching", "deposit": "Booked, deposit paid", "full": "Paid in full"}},
          (HERE / "CruisePrices" / "Catalog.json").open("w"), indent=1, ensure_ascii=False)
