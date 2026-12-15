# Milky Way Explorer

A navigable, zoomable 3D map of our galaxy built from real catalogues. Fly from a
view of the whole Milky Way down to individual stars, exoplanet systems and the
planets and moons of the Solar System. Click or search any object for its data.

![The Milky Way model](docs/screenshots/01-galaxy.jpg)

```bash
npm install      # once
npm run dev      # then open http://localhost:5173
npm run build    # static site in dist/ (relative paths: host it anywhere)
```

Requires a browser with WebGL 2 (current Chrome, Edge, Firefox or Safari). Works with mouse, trackpad and touch.

### Deploying to GitHub Pages
The workflow in `.github/workflows/deploy.yml` builds and publishes on every push to `main`. One-time setup: in the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. The site is served at **galaxy.huddlecode.com** (`public/CNAME`); its DNS needs a CNAME record `galaxy` → `navdeepcodes.github.io`.

| | |
|---|---|
| ![Earth](docs/screenshots/03-earth.jpg) | ![The Sun](docs/screenshots/10-sun.jpg) |
| ![TRAPPIST-1 system](docs/screenshots/05-trappist-1-system.jpg) | ![Sky toward Sagittarius](docs/screenshots/08-sky-sagittarius.jpg) |

## What's in it

| Layer | Source | Count |
|---|---|---|
| Stars | HYG Database v4.1 (Hipparcos, Yale Bright Star, Gliese) | ~109,000 |
| Exoplanet hosts and planets | NASA Exoplanet Archive, Planetary Systems Composite Parameters (`pscomppars`) | 4,842 systems, 6,451 planets |
| Deep star field | Gaia DR3 random sample (parallax better than 20%), streamed as octree tiles | 425,497 stars in 122 tiles (8.5 MB). Up to 260 k drawn at once, fewer on slow GPUs. |
| Deep-sky objects | SIMBAD (CDS): Messier catalogue plus notable nebulae, clusters, galaxies and black-hole binaries; distance = median of all published measurements, with spread. Globular clusters: Baumgardt & Vasiliev 2021 | 265 objects: 165 globular clusters, 43 galaxies, 33 open clusters, 21 nebulae and supernova remnants, 3 black holes |
| Solar System | JPL Keplerian elements; NASA fact sheets; IAU rotation models | 8 planets, Pluto, 21 major moons |
| Galaxy backdrop | Physical model: Reid et al. 2014 maser-parallax spiral arms, ~28° bar, 2.6 kpc disk scale length, R₀ = 8.178 kpc, Sun 20.8 pc above the plane, LMC/SMC | procedural |

### Realism notes
- **Star brightness** comes from each star's absolute magnitude and its true distance from the camera (inverse-square law). The *Limiting magnitude* slider works like exposure.
- **Star colour** is computed by integrating Planck's law against the CIE 1931 colour-matching functions for each star's effective temperature (from B–V or Gaia BP–RP).
- **Positions** use real coordinates in the galactic frame, so the Solar System's ecliptic is tilted ~60° to the galactic plane, as it really is.
- **Planets** are placed with JPL orbital elements for the current date. Earth, the Moon and the other planets are rotated with IAU prime-meridian models, so the correct hemisphere faces the Sun right now. Saturn's rings cast and receive shadows.
- **Exoplanet orbits** use the Archive's semi-major axis, eccentricity, period and inclination. The orbit plane is tilted relative to our actual line of sight, so transiting systems really are edge-on as seen from Earth. Node angle and orbital phase are not measured, so they are illustrative. Missing values are derived (Kepler's 3rd law, Chen & Kipping mass–radius, equilibrium temperature) and marked "estimated".
- **Exoplanet appearance** is a physically motivated procedural shader chosen by radius and equilibrium temperature: lava world, temperate rocky, sub-Neptune, ice giant, or Sudarsky gas-giant classes I–V with thermal glow for hot Jupiters. No photographs of these planets exist.
- **Stars up close** are spheres with Neckel–Labs limb darkening, convection cells (granulation, ~1,500 km) and supergranulation, sunspots with umbra and penumbra, faculae near the limb, and a chromosphere/corona glow. As a star's disc grows on screen, exposure drops and a white-light solar-filter palette fades in, as in observatory imagery. Without that, the photosphere would just clip to white.
- **Camera pipeline:** half-float HDR with MSAA, mip-chain bloom (Jimenez 2014), a soft-knee tone curve that keeps faint galaxy light linear, a mild lens vignette and dithering against banding.
- **Habitable zone** rings (green) use the Kopparapu et al. (2013) conservative limits.
- **The night sky:** from inside the disk, the galaxy model is rendered from the Sun's position into a cube map at startup. The Milky Way band, the bright bulge in Sagittarius and the dark rifts all appear in their true places among the real stars.
- **Not real imagery:** nobody has photographed the Milky Way from outside, so the galaxy-scale view is a model.

## Controls
- Drag (or one-finger swipe) to orbit. Scroll, trackpad-pinch or two-finger pinch to zoom (log-scale, from ~100 kpc down to a planet's surface).
- **Click/tap** a star or planet to read its info. **Double-click/double-tap**, click a label, or press **Fly here** to travel.
- The ⓘ button next to the title opens About & credits.
- `/` focuses search. It searches proper names, Bayer/Flamsteed (e.g. *Alpha Centauri*, *61 Cygni*), HIP / HD / HR / Gliese numbers, exoplanet hosts and planets, and Solar System bodies.
- Breadcrumbs (top left) show Milky Way › arm › system › body and are clickable.
- The bottom bar has time controls (pause, real time up to 1 year/s), limiting magnitude, and layer toggles.

## Performance design (target: fanless M-series MacBook Air)
- All stars are GPU point sprites in a single draw call per layer; brightness and size are computed in the vertex shader.
- Rendering is camera-relative in double precision on the CPU, with two depth layers (parsec scale and AU scale) and a logarithmic depth buffer, so you can go from 30 kpc to 1,000 km above Earth without jitter.
- Gaia tiles live in an octree (`public/data/gaia/`). Tiles are fetched by projected size within a point budget, and least-recently-used tiles are evicted.
- Interior views use a pre-rendered sky cube instead of ~300k large sprites.
- The rendering pipeline is HDR (half-float) with mip-chain bloom and a soft-knee tone map.
- **Adaptive resolution:** if the frame rate stays under ~38 fps, render resolution steps down (to 55% at most) and steps back up when there is headroom.
- The 11 MB star-name file loads after the first frame, so the app becomes interactive in about 1–2 s.

## Rebuilding the data
Raw catalogues go in `raw/` (git-ignored):

```bash
# HYG v4.1
curl -L -o raw/hyg.csv https://raw.githubusercontent.com/astronexus/HYG-Database/main/hyg/CURRENT/hygdata_v41.csv
# NASA Exoplanet Archive (composite parameters)
curl -L -o raw/exo.csv "https://exoplanetarchive.ipac.caltech.edu/TAP/sync?query=select+pl_name,hostname,hd_name,hip_name,sy_snum,sy_pnum,discoverymethod,disc_year,disc_facility,pl_orbper,pl_orbsmax,pl_rade,pl_bmasse,pl_orbeccen,pl_eqt,pl_insol,pl_orbincl,st_spectype,st_teff,st_rad,st_mass,st_lum,st_age,st_met,ra,dec,sy_dist,sy_vmag,glon,glat+from+pscomppars&format=csv"
```

For Gaia DR3, submit this ADQL as an **async** TAP job to the GAVO Data Centre (`https://dc.g-vo.org/tap`) or the ESA Gaia archive, and save the CSV as `raw/gaia.csv`:

```sql
SELECT ra, dec, parallax, phot_g_mean_mag, phot_bp_mean_mag, phot_rp_mean_mag
FROM gaia.dr3lite            -- gaiadr3.gaia_source on the ESA archive
WHERE random_index < 4000000 AND parallax > 5*parallax_error AND parallax > 0
```

Then run `npm run data` (or `python3 scripts/build_data.py stars gaia`).
Raising the `random_index` limit scales the sample linearly. The full 1.8 billion-star catalogue does not fit in a browser.

### Deep-sky objects

`python3 scripts/build_dso.py` turns the files in `raw/dso/` into `public/data/dso.json`. The raw files are SIMBAD TAP queries (Messier objects and a list of notable objects, with identifiers, `mesDistance` measurements and position angles) and Baumgardt's `orbits_table.txt` (https://people.smp.uq.edu.au/HolgerBaumgardt/globular/). Objects with no published distance are left out rather than placed at a guessed one. Each object is drawn at its true physical size and on-sky orientation with a generic light profile for its type: the app says so in each object's panel.

## Credits and licences
**Code** (everything in `src/`, `scripts/`, `index.html`): MIT. See [LICENSE](LICENSE).

**Data and imagery** keep their own licences. See [DATA-LICENSES.md](DATA-LICENSES.md):
- `public/data/stars.bin`, `stars_meta.txt`: derived from the HYG Database v4.1 (David Nash / astronexus), **CC BY-SA 4.0**. These derived files are shared under the same licence.
- `public/data/exo.json`: derived from the NASA Exoplanet Archive (Caltech/NExScI under contract with NASA). Public, with acknowledgement requested.
- Gaia DR3 tiles: ESA/Gaia/DPAC, CC BY-SA 3.0 IGO.
- `public/textures/`: Solar System Scope (solarsystemscope.com), **CC BY 4.0**, based on NASA mission imagery.
- Spiral-arm parameters: Reid et al. 2014, ApJ 783, 130. Galactic Centre distance: GRAVITY Collaboration 2019.
- Libraries: Three.js (MIT), Vite (MIT), simplex noise by Ashima Arts / Ian McEwan (MIT).

This research has made use of the NASA Exoplanet Archive, which is operated by the California Institute of Technology, under contract with the National Aeronautics and Space Administration under the Exoplanet Exploration Program.
