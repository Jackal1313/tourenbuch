"""Extract peaks and huts from an OSM .pbf into compact gzipped JSON.

Usage: python scripts/build-osm-data.py <in.osm.pbf> <outdir>
Writes <outdir>/peaks.json.gz and <outdir>/huts-osm.json.gz (short keys, see lib/peaks.ts / lib/huts-osm.ts).
Two passes: (1) tagged nodes + ways and their node refs, (2) coordinates of way nodes (centroid = mean).
"""
import gzip
import json
import os
import re
import sys
import time

import osmium
from osmium.filter import IdFilter, TagFilter

PAIRS = [
    ("natural", "peak"), ("natural", "volcano"),
    ("tourism", "alpine_hut"), ("tourism", "wilderness_hut"),
]
ELE_MIN, ELE_MAX = 0, 4900
_NUM = re.compile(r"^\s*(-?\d+(?:[.,]\d+)?)\s*(?:m|meter|metres|meters)?\s*\.?\s*$", re.I)
_THOUSANDS = re.compile(r"^\d{1,2}[.,]\d{3}$")


def parse_ele(raw):
    """'3798 m' / '3.798' / '3,798' / '1234.5' -> int meters, else None."""
    if not raw:
        return None
    m = _NUM.match(raw.replace("\u00a0", " "))
    if not m:
        return None
    s = m.group(1)
    if _THOUSANDS.match(s):  # '3.798' -> 3798 (decimal metres with 3 digits are not realistic)
        s = s.replace(".", "").replace(",", "")
    else:
        s = s.replace(",", ".")
    try:
        return int(round(float(s)))
    except ValueError:
        return None


def clean(v):
    if v is None:
        return None
    v = re.sub(r"\s+", " ", v).strip()
    return v or None


def r5(x):
    return round(x, 5)


def peak_record(o, tags):
    name = clean(tags.get("name"))
    if not name or not o.location.valid():
        return None
    ele = parse_ele(tags.get("ele"))
    if ele is not None and (ele < ELE_MIN or ele > ELE_MAX):
        ele = None  # sanitize: implausible elevation -> drop value, keep peak
    rec = {"i": o.id, "n": name, "e": ele, "la": r5(o.location.lat), "lo": r5(o.location.lon)}
    w = clean(tags.get("wikidata"))
    if w:
        rec["w"] = w
    d = clean(tags.get("name:de"))
    if d and d != name:
        rec["d"] = d
    return rec


def hut_record(ref, kind, tags, lat, lon):
    name = clean(tags.get("name"))
    ele = parse_ele(tags.get("ele"))
    if ele is not None and (ele < ELE_MIN or ele > ELE_MAX):
        ele = None
    if not name and not (kind == "wilderness_hut" and ele is not None):
        return None
    rec = {"i": ref, "n": name or "Biwak", "k": "a" if kind == "alpine_hut" else "w",
           "e": ele, "la": r5(lat), "lo": r5(lon)}
    for key, short in (("operator", "o"), ("website", "u"), ("contact:website", "u"), ("phone", "p"),
                       ("contact:phone", "p"), ("email", "m"), ("contact:email", "m"), ("capacity", "c"),
                       ("beds", "c"), ("winter_room", "wr"), ("winter_room:capacity", "wc"),
                       ("self_catering", "sc"), ("access", "ac")):
        v = clean(tags.get(key))
        if v and short not in rec:
            rec[short] = v
    if "ac" in rec and rec["ac"] in ("yes", "permissive"):
        del rec["ac"]  # default, not interesting
    return rec


def write_gz(path, data):
    with gzip.GzipFile(path, "wb", compresslevel=9, mtime=0) as f:
        f.write(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    return os.path.getsize(path)


def main(src, outdir):
    t = time.time()
    os.makedirs(outdir, exist_ok=True)
    peaks, huts, way_refs, needed = [], [], {}, set()
    for o in osmium.FileProcessor(src, osmium.osm.NODE | osmium.osm.WAY).with_filter(TagFilter(*PAIRS)):
        tags = {tg.k: tg.v for tg in o.tags}
        if o.is_node():
            if tags.get("natural") in ("peak", "volcano"):
                rec = peak_record(o, tags)
                if rec:
                    peaks.append(rec)
            kind = tags.get("tourism")
            if kind in ("alpine_hut", "wilderness_hut") and o.location.valid():
                rec = hut_record(f"n{o.id}", kind, tags, o.location.lat, o.location.lon)
                if rec:
                    huts.append(rec)
        else:
            kind = tags.get("tourism")
            if kind in ("alpine_hut", "wilderness_hut"):
                refs = [n.ref for n in o.nodes]
                way_refs[o.id] = (refs, kind, tags)
                needed.update(refs)
    print(f"pass 1: {len(peaks)} peaks, {len(huts)} hut nodes, {len(way_refs)} hut ways ({time.time() - t:.0f} s)", flush=True)

    coords = {}
    if needed:
        for n in osmium.FileProcessor(src, osmium.osm.NODE).with_filter(IdFilter(needed)):
            if n.location.valid():
                coords[n.id] = (n.location.lat, n.location.lon)
    way_huts = 0
    for wid, (refs, kind, tags) in way_refs.items():
        pts = [coords[r] for r in dict.fromkeys(refs) if r in coords]
        if not pts:
            continue
        lat = sum(p[0] for p in pts) / len(pts)
        lon = sum(p[1] for p in pts) / len(pts)
        rec = hut_record(f"w{wid}", kind, tags, lat, lon)
        if rec:
            huts.append(rec)
            way_huts += 1
    print(f"pass 2: {way_huts} hut ways kept ({time.time() - t:.0f} s)", flush=True)

    peaks.sort(key=lambda r: r["i"])
    huts.sort(key=lambda r: (r["i"][0], int(r["i"][1:])))
    ps = write_gz(os.path.join(outdir, "peaks.json.gz"), peaks)
    hs = write_gz(os.path.join(outdir, "huts-osm.json.gz"), huts)
    print(f"peaks: {len(peaks)} ({sum(1 for p in peaks if p['e'] is not None)} with ele, "
          f"{sum(1 for p in peaks if 'd' in p)} with name:de) -> {ps / 1e6:.2f} MB")
    print(f"huts: {len(huts)} (alpine {sum(1 for h in huts if h['k'] == 'a')}, wilderness {sum(1 for h in huts if h['k'] == 'w')}) -> {hs / 1e6:.2f} MB")
    print(f"total {time.time() - t:.0f} s")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: python scripts/build-osm-data.py <in.osm.pbf> <outdir>")
    main(sys.argv[1], sys.argv[2])
