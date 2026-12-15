#!/usr/bin/env python3
"""
Hutres-Export (Format: docs/hutres-export.md) aus der lokalen SQLite-Datenbank des
Hutres-Projekts erzeugen. Die Datenbank wird nur lesend geoeffnet (mode=ro, immutable).

  python scripts/export-hutres-sqlite.py <pfad/zu/huts.db> <ausgabe.json> [--hutinfos <ordner>] [--with-warden]

--hutinfos   Ordner mit hutinfo_<id>.json (hut-reservation.org), liefert Telefon der HR-Huetten
--with-warden  Huettenwirt-Namen mitexportieren (personenbezogen; Standard: weglassen)
Es werden keine Zugangsdaten und keine Tabellen mit Nutzerdaten gelesen.
"""
import json
import re
import sqlite3
import sys
from pathlib import Path
from urllib.parse import quote

args = [a for a in sys.argv[1:] if not a.startswith("--")]
flags = sys.argv[1:]
if len(args) < 2:
    sys.exit(__doc__)
db_path, out_path = Path(args[0]).resolve(), Path(args[1])
with_warden = "--with-warden" in flags
hutinfos = None
if "--hutinfos" in flags:
    hutinfos = Path(flags[flags.index("--hutinfos") + 1])

con = sqlite3.connect(f"file:{quote(db_path.as_posix(), safe='/:')}?mode=ro&immutable=1", uri=True)
con.row_factory = sqlite3.Row


def clean(v):
    if v is None:
        return None
    v = str(v).strip()
    return v if v and v != "-" else None


def num(v):
    try:
        return None if v is None or v == "" else float(re.sub(r"[^\d.+-]", "", str(v)))
    except ValueError:
        return None


def drop_none(d):
    return {k: v for k, v in d.items() if v is not None}


hr_info = {}
if hutinfos and hutinfos.is_dir():
    for f in hutinfos.glob("hutinfo_*.json"):
        try:
            j = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        hr_info[int(j.get("hutId", 0))] = {"phone": clean(j.get("phone")), "warden": clean(j.get("hutWarden"))}

huts = []
# hut-reservation.org + Huetten-Holiday (ohne bestaetigte Dubletten): Sicht v_all_huts
for r in con.execute("select * from v_all_huts where source in ('hut-reservation','huetten-holiday')"):
    lat, lon = (r["lat"], r["lng"]) if r["lat"] is not None else (None, None)
    if lat is None and r["coordinates"]:
        m = re.match(r"\s*(-?\d+(?:\.\d+)?)\s*[,;/ ]\s*(-?\d+(?:\.\d+)?)", r["coordinates"])
        if m:
            lat, lon = float(m.group(1)), float(m.group(2))
    info = hr_info.get(r["id"], {}) if r["source"] == "hut-reservation" else {}
    huts.append(drop_none({
        "id": r["id"], "source": r["source"], "name": clean(r["hutName"]), "country": clean(r["hutCountry"]),
        "lat": lat, "lon": lon, "ele": num(r["altitude"]), "beds": num(r["totalBedsInfo"]),
        "mountainRange": clean(r["regionName"]), "tenantCode": clean(r["tenantCode"]), "slug": clean(r["hutSlug"]),
        "emailInquiry": bool(r["emailInquiry"]) if r["source"] == "huetten-holiday" else None,
        "phone": info.get("phone"), "website": clean(r["hutWebsite"]),
        "warden": info.get("warden") if with_warden else None,
    }))

# CAA: alle Eintraege; solche mit ohrsHutId gehoeren zu einer hut-reservation-Huette (linkedHutId)
q = """select c.*, r.name as regionName from caa_huts c left join regions r on r.id = c.regionId
       where not exists (select 1 from hut_duplicate_links l where l.hide_hut_id = c.id + 20000)"""
for c in con.execute(q):
    huts.append(drop_none({
        "id": c["id"] + 20000, "source": "caa", "name": clean(c["hutName"]), "country": clean(c["hutCountry"]),
        "lat": c["lat"], "lon": c["lng"], "ele": num(c["altitude"]), "club": clean(c["verein_name"]),
        "mountainRange": clean(c["regionName"]) or clean(c["gruppe"]), "category": clean(c["kategorie"]),
        "email": clean(c["email"]), "phone": clean(c["telefon"]), "website": clean(c["homepage"]),
        "warden": clean(c["huettenwirtName"]) if with_warden else None,
        "linkedHutId": c["ohrsHutId"],
    }))

huts = [h for h in huts if h.get("name")]
out = {"format": "tourenbuch-hutres-export", "version": 1, "huts": huts}
out_path.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
by = {}
for h in huts:
    by[h["source"]] = by.get(h["source"], 0) + 1
print(f"{out_path}: {len(huts)} Eintraege {by}")
