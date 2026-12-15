#!/usr/bin/env python3
"""Build public/data/dso.json: deep-sky objects at their measured 3D positions.

Inputs (raw/dso/, fetched as documented in README "Deep-sky objects"):
  messier.csv, mnames.csv, mdist.csv, mang.csv   SIMBAD TAP: Messier objects, identifiers,
                                                 published distances (mesDistance), position angles
  extra.csv, enames.csv, edist.csv, eang.csv     SIMBAD TAP: a hand-picked list of notable objects
  b_orbits_table.txt                             Baumgardt & Vasiliev 2021 (MNRAS 505, 5957),
                                                 Milky Way globular clusters with Gaia EDR3 distances

Distance rule: for SIMBAD objects we take the median of all published measurements and keep the
count and the 16th–84th percentile spread, so the app can show how uncertain each distance is.
Objects with no published distance are dropped (we cannot place them in 3D honestly).
"""
import csv, json, math, os, re, statistics, sys

RAW = os.path.join(os.path.dirname(__file__), '..', 'raw', 'dso')
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'data', 'dso.json')
UNIT = {'pc': 1.0, 'kpc': 1e3, 'Mpc': 1e6}

GALAXY = {'G', 'GiG', 'GiP', 'GiC', 'Sy1', 'Sy2', 'SyG', 'AGN', 'LIN', 'SBG', 'H2G', 'BLL', 'rG', 'IG', 'PaG', 'GrG', 'LSB', 'EmG', 'bCG', 'QSO'}
KIND = {'GlC': 'globular', 'OpC': 'open', 'Cl*': 'open', 'As*': 'asterism', 'HII': 'emission', 'ISM': 'emission', 'RNe': 'reflection',
        'DNe': 'dark', 'PN': 'planetary', 'SNR': 'snr', 'HXB': 'blackhole', 'XB': 'blackhole', 'BH': 'blackhole'}
# Objects whose SIMBAD main type is a star or X-ray source, but which are known black-hole systems
BLACK_HOLES = {'Cyg X-1', 'V* V404 Cyg', 'Gaia BH1', 'Gaia BH3'}
# SIMBAD lists these nebulae under their exciting star / X-ray source; classify by what people mean
KIND_OVERRIDE = {'NGC 7635': 'emission', 'NAME Vela SNR': 'snr', 'NAME Cas A': 'snr'}
SKIP = {'M 40', 'M 102',     # M40 is a double star (no nebula), M102's identity is disputed
        'NAME LMC', 'NAME SMC'}  # the Magellanic Clouds are already modelled in galaxy.js
# Standard English names (SIMBAD's NAME identifiers are often abbreviated or historical)
COMMON = {'M 31': 'Andromeda Galaxy', 'M 42': 'Orion Nebula', 'M 27': 'Dumbbell Nebula', 'M 17': 'Omega Nebula', 'M 87': 'M87 (Virgo A)',
          'M 13': 'Hercules Cluster', 'M 44': 'Beehive Cluster', 'M 45': 'Pleiades', 'M 1': 'Crab Nebula', 'M 8': 'Lagoon Nebula',
          'M 16': 'Eagle Nebula', 'M 20': 'Trifid Nebula', 'M 57': 'Ring Nebula', 'M 97': 'Owl Nebula', 'M 101': 'Pinwheel Galaxy', 'M 51': 'Whirlpool Galaxy',
          'M 104': 'Sombrero Galaxy', 'M 64': 'Black Eye Galaxy', 'M 99': 'Coma Pinwheel Galaxy', 'M 76': 'Little Dumbbell Nebula', 'M 7': "Ptolemy's Cluster",
          'M 22': 'Sagittarius Cluster', 'M 6': 'Butterfly Cluster', 'M 11': 'Wild Duck Cluster', 'M 33': 'Triangulum Galaxy', 'M 81': "Bode's Galaxy", 'M 82': 'Cigar Galaxy', 'M 83': 'Southern Pinwheel Galaxy', 'M 63': 'Sunflower Galaxy', 'HD 226868': 'Cygnus X-1', 'NGC 3372': 'Carina Nebula', 'NGC 6543': "Cat's Eye Nebula", 'NGC 4755': 'Jewel Box Cluster',
          'NGC 5139': 'Omega Centauri', 'NGC 104': '47 Tucanae', 'NGC 5128': 'Centaurus A', 'NAME Cas A': 'Cassiopeia A', 'NGC 7293': 'Helix Nebula',
          'NGC 2392': 'Eskimo Nebula', 'NGC 7009': 'Saturn Nebula', 'NGC 7000': 'North America Nebula', 'NGC 869': 'Double Cluster (h Persei)',
          'NGC 884': 'Double Cluster (χ Persei)', 'IC 1805': 'Heart Nebula', 'NGC 6611': 'Eagle Nebula Cluster', 'NGC 2070': 'Tarantula Nebula',
          'NGC 7635': 'Bubble Nebula', 'NGC 6822': "Barnard's Galaxy", 'NGC 2516': 'Southern Beehive', 'NGC 3532': 'Wishing Well Cluster',
          'NAME Hyades': 'Hyades', 'Cl Melotte 25': 'Hyades', 'NAME Sgr dSph': 'Sagittarius Dwarf Galaxy', 'NGC 2440': 'NGC 2440', 'Gaia BH1': 'Gaia BH1',
          'Gaia BH3': 'Gaia BH3', 'Cyg X-1': 'Cygnus X-1', 'NGC 1569': 'NGC 1569'}
# nebula + embedded cluster: SIMBAD's main type is the cluster, but the object is known as a nebula
NEBULA_WITH_CLUSTER = {'M 8', 'M 16', 'M 17', 'M 20', 'IC 1805', 'NGC 3603'}


def rows(name):
    path = os.path.join(RAW, name)
    if not os.path.exists(path): return []
    with open(path, newline='') as f: return list(csv.DictReader(f))


def norm_id(s):
    return re.sub(r'\s+', ' ', s.strip())


def fnum(s):
    try: return float(s)
    except (TypeError, ValueError): return None


def pctl(v, p):
    v = sorted(v); k = (len(v) - 1) * p; i = int(k)
    return v[i] if i + 1 >= len(v) else v[i] + (v[i + 1] - v[i]) * (k - i)


def distances(drows):
    by = {}
    for r in drows:
        d, u = fnum(r['dist']), r['unit'].strip()
        if d is None or d <= 0 or u not in UNIT: continue
        by.setdefault(r['oidref'], []).append((d * UNIT[u], r['bibcode'].strip(), (r['method'] or '').strip()))
    out = {}
    for oid, m in by.items():
        v = [x[0] for x in m]
        med = statistics.median(v)
        # the publication closest to the median is cited as the representative source
        rep = min(m, key=lambda x: abs(math.log(x[0] / med)))
        out[oid] = {'pc': med, 'n': len(v), 'lo': pctl(v, 0.16), 'hi': pctl(v, 0.84), 'ref': rep[1]}
    return out


def names(nrows):
    by = {}
    for r in nrows: by.setdefault(r['oidref'], []).append(norm_id(r['id']))
    return by


def kind_of(otype, ids):
    if any(i in BLACK_HOLES for i in ids): return 'blackhole'
    for i in ids:
        if i in KIND_OVERRIDE: return KIND_OVERRIDE[i]
    if otype in GALAXY: return 'galaxy'
    return KIND.get(otype)


def display_name(ids, main):
    common = [i[5:] for i in ids if i.startswith('NAME ')]
    # prefer the longest everyday name ("Orion Nebula" over "Ori Nebula"), skip catalogue-like ones
    common = [c for c in common if not re.match(r'^[A-Z]{1,4} ?\d', c) and len(c) > 3]
    m = next((i for i in ids if re.match(r'^M \d+$', i)), None)
    ngc = next((i for i in ids if re.match(r'^(NGC|IC) \d+[A-Z]?$', i)), None)
    for i in [m, ngc, main, *ids]:
        if i in COMMON: return COMMON[i], m, ngc
    # without a curated name, use the catalogue designation: SIMBAD's leftover names are mostly abbreviations
    return None, m, ngc


def build_simbad(basic, nrows, drows, arows, objs, seen):
    nm, ds = names(nrows), distances(drows)
    ang = {r['oid']: r for r in arows}
    for r in basic:
        oid = r['oid']
        if oid in seen: continue
        ids = sorted(set(nm.get(oid, []) + [norm_id(r['id']), norm_id(r['main_id'])]))
        if any(i in SKIP for i in ids): continue
        kind = kind_of(r['otype'].strip(), ids)
        d = ds.get(oid)
        if kind == 'globular':
            for k in ids:
                if k in GCD:
                    r_, e_ = GCD[k]
                    d = {'pc': r_ * 1e3, 'n': 1, 'lo': (r_ - e_) * 1e3, 'hi': (r_ + e_) * 1e3, 'ref': '2021MNRAS.505.5957B'}; break
        if not kind or not d: print('  skip', ids[:3], r['otype'], 'no distance' if not d else 'type'); continue
        seen.add(oid)
        base, m, ngc = display_name(ids, norm_id(r['main_id']))
        name = base or (m and m.replace(' ', '')) or ngc or norm_id(r['main_id']).replace('NAME ', '')
        if kind == 'open' and any(i in NEBULA_WITH_CLUSTER for i in ids): kind = 'emission'
        cat_ids = [x for x in (m, ngc) if x and x != name and x.replace(' ', '') != name]
        maj, mnr = fnum(r['galdim_majaxis']), fnum(r['galdim_minaxis'])
        a = ang.get(oid, {})
        objs.append({
            'id': (m or ngc or name).replace(' ', '').lower(), 'name': name, 'ids': cat_ids,
            'aliases': sorted({i.replace('NAME ', '') for i in ids if i.startswith(('NAME ', 'M ', 'NGC ', 'IC '))} - {name}),
            'kind': kind, 'otype': (a.get('description') or r['otype']).strip(),
            'ra': round(float(r['ra']), 5), 'dec': round(float(r['dec']), 5),
            'dist': {k: (round(v, 4) if isinstance(v, float) else v) for k, v in d.items()}, 'distSrc': 'baumgardt' if d['ref'] == '2021MNRAS.505.5957B' else 'simbad',
            'size': [maj, mnr or maj] if maj else None, 'pa': fnum(a.get('galdim_angle')),
            'vmag': fnum(r.get('V')),
        })


def build_gc(objs):
    path = os.path.join(RAW, 'b_orbits_table.txt')
    if not os.path.exists(path): return
    have = {i for o in objs for i in [o['name'], *o['ids'], *o['aliases']]}
    n = 0
    for line in open(path):
        if line.startswith('#') or not line.strip(): continue
        p = line.split()
        name = p[0].replace('_', ' ')
        if name in have: continue          # already present from Messier / SIMBAD with richer metadata
        ra, dec, rsun, err = float(p[1]), float(p[2]), float(p[5]), float(p[6])
        objs.append({'id': p[0].lower(), 'name': name, 'ids': [], 'aliases': [], 'kind': 'globular', 'otype': 'Globular Cluster',
                     'ra': round(ra, 5), 'dec': round(dec, 5),
                     'dist': {'pc': rsun * 1e3, 'n': 1, 'lo': (rsun - err) * 1e3, 'hi': (rsun + err) * 1e3, 'ref': '2021MNRAS.505.5957B'},
                     'distSrc': 'baumgardt', 'size': None, 'pa': None, 'vmag': None})
        n += 1
    print('  globular clusters added from Baumgardt & Vasiliev:', n)


GCD = {}


def load_gcd():
    path = os.path.join(RAW, 'b_orbits_table.txt')
    if not os.path.exists(path): return
    for line in open(path):
        if line.startswith('#') or not line.strip(): continue
        p = line.split(); GCD[p[0].replace('_', ' ')] = (float(p[5]), float(p[6]))


def main():
    load_gcd()
    objs, seen = [], set()
    build_simbad(rows('messier.csv'), rows('mnames.csv'), rows('mdist.csv'), rows('mang.csv'), objs, seen)
    build_simbad(rows('extra.csv'), rows('enames.csv'), rows('edist.csv'), rows('eang.csv'), objs, seen)
    # X-ray binaries with no published distance in mesDistance: use the Gaia DR3 parallax (1/plx), with its error
    for r in rows('bhplx.csv'):
        plx, e = fnum(r['plx_value']), fnum(r['plx_err'])
        if not plx or plx <= 0: continue
        nm_ = {'V* V404 Cyg': 'V404 Cygni', 'V* V616 Mon': 'V616 Monocerotis (A0620-00)'}.get(norm_id(r['id']), norm_id(r['id']))
        objs.append({'id': norm_id(r['id']).replace('V* ', '').replace(' ', '').lower(), 'name': nm_, 'ids': [], 'aliases': [norm_id(r['main_id']).replace('V* ', '')],
                     'kind': 'blackhole', 'otype': 'High Mass X-ray Binary' if r['otype'].strip() == 'HMXB' else 'X-ray binary with a black hole',
                     'ra': round(float(r['ra']), 5), 'dec': round(float(r['dec']), 5),
                     'dist': {'pc': 1000 / plx, 'n': 1, 'lo': 1000 / (plx + e), 'hi': 1000 / max(plx - e, 1e-3), 'ref': r['plx_bibcode'].strip(), 'plx': True},
                     'distSrc': 'gaia', 'size': None, 'pa': None, 'vmag': None})
    build_gc(objs)
    kinds = {}
    for o in objs: kinds[o['kind']] = kinds.get(o['kind'], 0) + 1
    print('  objects:', len(objs), kinds)
    with open(OUT, 'w') as f: json.dump({'version': 1, 'objects': objs}, f, separators=(',', ':'))
    print('  wrote', OUT, os.path.getsize(OUT) // 1024, 'kB')


if __name__ == '__main__':
    main()
