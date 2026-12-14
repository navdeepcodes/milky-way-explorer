"""Build compact browser data files from the raw catalogs in raw/.

Inputs (raw/):
  hyg.csv   HYG v4.1 star database (astronexus)
  exo.csv   NASA Exoplanet Archive, Planetary Systems Composite (pscomppars)
  gaia.csv  Gaia DR3 random sample (ra, dec, parallax, G, BP, RP), optional

Outputs (public/data/):
  stars.bin        float32 x,y,z (pc, scene frame), absmag (V), teff (K)
  stars_meta.txt   one line per star, '|' separated catalog fields
  exo.json         exoplanet systems with planets, keyed to star indices
  gaia/index.json  octree node list; gaia/<node>.bin float32 x,y,z,absG,teff

Scene frame: galactic coordinates with Sun at origin, mapped to three.js
axes as (x_gal, z_gal, -y_gal): +X toward the Galactic Centre, +Y toward the
North Galactic Pole.  1 unit = 1 parsec.
"""
import csv, json, math, os, random, struct, sys
from array import array

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw")
OUT = os.path.join(ROOT, "public", "data")
os.makedirs(OUT, exist_ok=True)

# ICRS -> Galactic rotation (Hipparcos / ESA 1997)
M = ((-0.0548755604162154, -0.8734370902348850, -0.4838350155487132),
     (+0.4941094278755837, -0.4448296299600112, +0.7469822444972189),
     (-0.8676661490190047, -0.1980763734312015, +0.4559837761750669))


def eq_to_scene(x, y, z):
    gx = M[0][0] * x + M[0][1] * y + M[0][2] * z
    gy = M[1][0] * x + M[1][1] * y + M[1][2] * z
    gz = M[2][0] * x + M[2][1] * y + M[2][2] * z
    return gx, gz, -gy


def radec_to_scene(ra_deg, dec_deg, dist):
    ra, dec = math.radians(ra_deg), math.radians(dec_deg)
    x = dist * math.cos(dec) * math.cos(ra)
    y = dist * math.cos(dec) * math.sin(ra)
    z = dist * math.sin(dec)
    return eq_to_scene(x, y, z)


def teff_from_bv(bv):
    """Ballesteros (2012) black-body fit."""
    bv = max(-0.4, min(2.0, bv))
    return 4600.0 * (1.0 / (0.92 * bv + 1.7) + 1.0 / (0.92 * bv + 0.62))


TEFF_BY_CLASS = {"O": 35000, "B": 15000, "A": 8500, "F": 6600, "G": 5600,
                 "K": 4400, "M": 3200, "L": 2000, "T": 1200, "Y": 500,
                 "W": 50000, "C": 3000, "S": 3200, "D": 12000}


def teff_from_spect(sp):
    sp = (sp or "").strip()
    for ch in sp:
        if ch in TEFF_BY_CLASS:
            return TEFF_BY_CLASS[ch]
    return 5600


def teff_from_bprp(c):
    """Mucciarelli & Bellazzini (2020) dwarf relation, clamped."""
    c = max(-0.2, min(3.5, c))
    if c < 0.39:
        return teff_from_bv(c * 0.75)
    th = 0.4929 + 0.5092 * c - 0.0353 * c * c
    return max(2300.0, 5040.0 / th)


def f(v, default=None):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


# ---------------------------------------------------------------- HYG stars
def build_stars():
    pos, meta = [], []
    hip_idx, hd_idx, name_idx = {}, {}, {}
    radec = []
    with open(os.path.join(RAW, "hyg.csv"), newline="") as fh:
        for row in csv.DictReader(fh):
            dist = f(row["dist"])
            is_sun = row["proper"] == "Sol"
            if not is_sun and (dist is None or dist <= 0 or dist >= 100000):
                continue
            x, y, z = (0.0, 0.0, 0.0) if is_sun else eq_to_scene(f(row["x"]), f(row["y"]), f(row["z"]))
            ci = f(row["ci"])
            teff = teff_from_bv(ci) if ci is not None else teff_from_spect(row["spect"])
            absmag = f(row["absmag"], 5.0)
            i = len(pos)
            pos.append((x, y, z, absmag, teff))
            meta.append([row["hip"], row["hd"], row["hr"], row["gl"], row["proper"],
                         row["bayer"], row["flam"], row["con"], row["spect"],
                         row["mag"], row["ci"], row["lum"], row["var"],
                         row["ra"], row["dec"], row["dist"], row["rv"],
                         row["pmra"], row["pmdec"], "hyg"])
            if row["hip"]:
                hip_idx[row["hip"]] = i
            if row["hd"]:
                hd_idx[row["hd"]] = i
            if row["proper"]:
                name_idx[row["proper"].lower()] = i
            if row["gl"]:
                name_idx[row["gl"].lower().replace("gl ", "gj ")] = i
            radec.append((f(row["ra"]) * 15.0, f(row["dec"]), dist, i))
    print("HYG stars:", len(pos))
    return pos, meta, hip_idx, hd_idx, name_idx, radec


def build_exo(pos, meta, hip_idx, hd_idx, name_idx, radec):
    systems = {}
    with open(os.path.join(RAW, "exo.csv"), newline="") as fh:
        for row in csv.DictReader(fh):
            systems.setdefault(row["hostname"], []).append(row)

    # spatial hash on ra/dec for positional matching
    grid = {}
    for ra, dec, dist, i in radec:
        grid.setdefault((int(ra), int(dec + 90)), []).append((ra, dec, dist, i))

    def pos_match(ra, dec, dist):
        best, bd = None, 1e9
        for dra in (-1, 0, 1):
            for dde in (-1, 0, 1):
                for r2, d2, dist2, i in grid.get((int(ra) + dra, int(dec + 90) + dde), ()):
                    dd = math.hypot((r2 - ra) * math.cos(math.radians(dec)), d2 - dec)
                    if dd < 30 / 3600 and (dist is None or abs(dist2 - dist) < 0.25 * dist + 1) and dd < bd:
                        best, bd = i, dd
        return best

    out, matched, added = [], 0, 0
    for host, rows in systems.items():
        r0 = rows[0]
        idx = None
        hip = (r0["hip_name"] or "").replace("HIP ", "").strip()
        hd = (r0["hd_name"] or "").replace("HD ", "").strip()
        if hip and hip in hip_idx:
            idx = hip_idx[hip]
        elif hd and hd in hd_idx:
            idx = hd_idx[hd]
        elif host.lower() in name_idx:
            idx = name_idx[host.lower()]
        else:
            idx = pos_match(f(r0["ra"]), f(r0["dec"]), f(r0["sy_dist"]))
        dist = f(r0["sy_dist"])
        if idx is None:
            if dist is None:
                continue
            x, y, z = radec_to_scene(f(r0["ra"]), f(r0["dec"]), dist)
            teff = f(r0["st_teff"]) or teff_from_spect(r0["st_spectype"])
            vmag = f(r0["sy_vmag"])
            if vmag is not None:
                absmag = vmag - 5 * (math.log10(dist) - 1)
            else:
                lum = f(r0["st_lum"])  # log10(L/Lsun)
                absmag = 4.83 - 2.5 * lum if lum is not None else 5.0
            idx = len(pos)
            pos.append((x, y, z, absmag, teff))
            meta.append(["", "", "", "", host, "", "", "", r0["st_spectype"],
                         r0["sy_vmag"], "", "", "", f"{f(r0['ra'])/15.0:.6f}",
                         r0["dec"], r0["sy_dist"], "", "", "", "exo"])
            added += 1
        else:
            matched += 1
        planets = []
        for r in sorted(rows, key=lambda r: f(r["pl_orbper"], 1e12)):
            planets.append({k: (f(r[k]) if k not in ("pl_name", "discoverymethod", "disc_facility") else r[k])
                            for k in ("pl_name", "discoverymethod", "disc_year", "disc_facility",
                                      "pl_orbper", "pl_orbsmax", "pl_rade", "pl_bmasse",
                                      "pl_orbeccen", "pl_eqt", "pl_insol", "pl_orbincl")})
        star = {k: f(r0[k]) for k in ("st_teff", "st_rad", "st_mass", "st_lum", "st_age",
                                      "st_met", "sy_dist", "sy_vmag", "ra", "dec", "sy_snum")}
        star["st_spectype"] = r0["st_spectype"]
        out.append({"host": host, "star": idx, "st": star, "planets": planets})
    print(f"exo systems: {len(out)} (matched to HYG {matched}, added {added})")
    return out


def write_stars(pos, meta, exo):
    buf = array("f")
    for p in pos:
        buf.extend(p)
    with open(os.path.join(OUT, "stars.bin"), "wb") as fh:
        buf.tofile(fh)
    with open(os.path.join(OUT, "stars_meta.txt"), "w") as fh:
        for m in meta:
            fh.write("|".join((s or "").replace("|", "/") for s in m) + "\n")
    with open(os.path.join(OUT, "exo.json"), "w") as fh:
        json.dump(exo, fh, separators=(",", ":"))


# ---------------------------------------------------------------- Gaia octree
NODE_CAP = 16000
MAX_DEPTH = 7


def build_gaia():
    path = os.path.join(RAW, "gaia.csv")
    if not os.path.exists(path):
        print("no raw/gaia.csv, skipping Gaia tiles")
        return
    pts = []
    with open(path, newline="") as fh:
        for row in csv.DictReader(fh):
            plx = f(row["parallax"])
            g = f(row["phot_g_mean_mag"])
            if not plx or plx <= 0 or g is None:
                continue
            dist = 1000.0 / plx
            bp, rp = f(row["phot_bp_mean_mag"]), f(row["phot_rp_mean_mag"])
            teff = teff_from_bprp(bp - rp) if bp is not None and rp is not None else 5000.0
            x, y, z = radec_to_scene(f(row["ra"]), f(row["dec"]), dist)
            absg = g - 5 * (math.log10(dist) - 1)
            pts.append((x, y, z, absg, teff))
    print("Gaia stars:", len(pts))
    random.seed(42)
    random.shuffle(pts)
    half = 1
    for p in pts:
        half = max(half, abs(p[0]), abs(p[1]), abs(p[2]))
    half = 2 ** math.ceil(math.log2(half))
    gdir = os.path.join(OUT, "gaia")
    os.makedirs(gdir, exist_ok=True)
    for fn in os.listdir(gdir):
        os.remove(os.path.join(gdir, fn))
    nodes = []

    def build(name, cx, cy, cz, h, items, depth):
        # take a random subset for this node (items are already shuffled)
        keep = items[:NODE_CAP] if depth < MAX_DEPTH else items
        rest = items[len(keep):]
        buf = array("f")
        for p in keep:
            buf.extend(p)
        with open(os.path.join(gdir, name + ".bin"), "wb") as fh:
            buf.tofile(fh)
        node = {"n": name, "c": [cx, cy, cz], "h": h, "k": len(keep), "ch": []}
        nodes.append(node)
        if not rest:
            return
        buckets = {}
        for p in rest:
            o = (p[0] >= cx) | ((p[1] >= cy) << 1) | ((p[2] >= cz) << 2)
            buckets.setdefault(o, []).append(p)
        for o, its in sorted(buckets.items()):
            q = h / 2
            build(name + str(o), cx + (q if o & 1 else -q), cy + (q if o & 2 else -q),
                  cz + (q if o & 4 else -q), q, its, depth + 1)
            node["ch"].append(name + str(o))

    build("r", 0.0, 0.0, 0.0, float(half), pts, 0)
    with open(os.path.join(gdir, "index.json"), "w") as fh:
        json.dump({"count": len(pts), "nodes": nodes}, fh, separators=(",", ":"))
    print("Gaia octree nodes:", len(nodes))


if __name__ == "__main__":
    what = sys.argv[1:] or ["stars", "gaia"]
    if "stars" in what:
        s = build_stars()
        exo = build_exo(*s)
        write_stars(s[0], s[1], exo)
    if "gaia" in what:
        build_gaia()
