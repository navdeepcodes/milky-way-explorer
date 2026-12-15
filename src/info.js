// Info panel content for every kind of object.
import { AU_KM, fmt, fmtDistPc, galLB, GC_POS, LY_PER_PC, M_EARTH_KG, PC_PER_AU, R_EARTH_KM, R_JUP_KM, sceneToRaDec, teffCss } from './astro.js';
import { constellationName } from './catalog.js';

const row = (k, v, note) => `<tr><th>${k}</th><td>${v}${note ? ` <span class="note">${note}</span>` : ''}</td></tr>`;
const table = (rows) => `<table class="kv">${rows.filter(Boolean).join('')}</table>`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const swatch = (T) => `<span class="swatch" style="background:${teffCss(T)}"></span>`;

// Hero figures shown above the tabs: an orb tinted like the object, and 3-4 key numbers.
const BODY_HUE = { mercury: '#a39a90', venus: '#e8cf98', earth: '#5b8fd6', moon: '#bdb8b0', mars: '#c8683e', jupiter: '#d9b88f', saturn: '#e6d3a0',
  uranus: '#a5dde3', neptune: '#4f78e0', pluto: '#c9a98a', io: '#e2cf5c', europa: '#d9cdb8', ganymede: '#a79b8d', callisto: '#7d7166', titan: '#d9a24e' };
const CLASS_HUE = { lava: '#ff6a2a', barren: '#a8927c', temperate: '#5f9ccf', icy: '#cfe2ee', subneptune: '#7fb6d9', icegiant: '#4f84d8',
  hotjupiter: '#7a3b2e', warmjupiter: '#c9b08a', jupiter: '#d9b88f' };
const lyStr = (pc) => { const ly = pc * LY_PER_PC; return ly < 1 ? `${fmt(pc / PC_PER_AU, 3)} AU` : ly < 1e4 ? `${fmt(ly, 3)} ly` : ly < 1e7 ? `${fmt(ly / 1000, 3)} kly` : `${fmt(ly / 1e6, 3)} Mly`; };

function spectralDescription(sp, teff) {
  const c = (sp || '').trim()[0] || (teff > 30000 ? 'O' : teff > 10000 ? 'B' : teff > 7500 ? 'A' : teff > 6000 ? 'F' : teff > 5200 ? 'G' : teff > 3700 ? 'K' : 'M');
  const lc = (sp || '').match(/(Ia|Ib|III|II|IV|V|VI|VII)/)?.[1];
  const cls = { O: 'very hot blue', B: 'hot blue-white', A: 'white', F: 'yellow-white', G: 'yellow (Sun-like)', K: 'orange', M: 'cool red', L: 'brown dwarf', T: 'methane brown dwarf', D: 'white dwarf', W: 'Wolf–Rayet', C: 'carbon' }[c] || '';
  const lum = { Ia: 'luminous supergiant', Ib: 'supergiant', II: 'bright giant', III: 'giant', IV: 'subgiant', V: 'main-sequence dwarf', VI: 'subdwarf', VII: 'white dwarf' }[lc] || (c === 'D' ? 'white dwarf' : 'star');
  return `${cls} ${lum}`.trim();
}

function distanceTab(posPc, extra = []) {
  const d = Math.hypot(...posPc);
  const [l, b] = galLB(posPc);
  const [ra, dec] = sceneToRaDec(posPc);
  const dgc = Math.hypot(posPc[0] - GC_POS[0], posPc[1] - GC_POS[1], posPc[2] - GC_POS[2]);
  const z = posPc[1] - GC_POS[1];
  const ly = d * LY_PER_PC;
  const raH = ra / 15, raStr = `${Math.floor(raH)}h ${Math.floor((raH % 1) * 60)}m ${((raH * 3600) % 60).toFixed(1)}s`;
  const decStr = `${dec < 0 ? '−' : '+'}${Math.floor(Math.abs(dec))}° ${Math.floor((Math.abs(dec) % 1) * 60)}′`;
  return table([
    ...extra,
    d > 0 ? row('Distance from Sun', `${fmt(d, 4)} pc · ${fmt(ly, 4)} light-years`) : row('Distance from Sun', '0 (this is the Sun)'),
    d > 0 ? row('Light travel time', ly < 1 ? `${fmt(ly * 365.25 * 24, 3)} hours` : `${fmt(ly, 4)} years — you see it as it was then`) : null,
    d > 0 ? row('Right ascension', raStr) : null,
    d > 0 ? row('Declination', decStr) : null,
    d > 0 ? row('Galactic longitude / latitude', `l = ${l.toFixed(2)}°, b = ${b.toFixed(2)}°`) : null,
    row('Distance from Galactic Centre', `${fmt(dgc / 1000, 4)} kpc (${fmt(dgc * LY_PER_PC / 1000, 4)} kly)`),
    row('Height above Galactic plane', `${fmt(z, 3)} pc`),
  ]);
}

export function infoForStar(cat, i, sys) {
  const m = cat.starMeta(i) || {};
  const exo = cat.exoByStar.get(i);
  const st = exo?.st || {};
  const pos = [cat.pos[i * 3], cat.pos[i * 3 + 1], cat.pos[i * 3 + 2]];
  const absmag = cat.absmag[i]; const teff = st.st_teff || cat.teff[i];
  const lum = m.lum ? parseFloat(m.lum) : (st.st_lum != null ? Math.pow(10, st.st_lum) : Math.pow(10, -0.4 * (absmag - 4.83)));
  const rad = st.st_rad || Math.sqrt(lum) / Math.pow(teff / 5772, 2);
  const name = cat.starName(i, m);
  const aliases = cat.aliases(i, m).filter((a) => a !== name);
  const sp = m.spect || st.st_spectype || '';
  const desc = spectralDescription(sp, teff);
  const appMag = m.mag ? parseFloat(m.mag) : null;
  const overview = `
    <p class="lead">${swatch(teff)} A ${esc(desc)}${m.con ? ` in <b>${esc(constellationName(m.con))}</b>` : ''}, ${fmt(Math.hypot(...pos) * LY_PER_PC, 3)} light-years away.
    ${exo ? `<br>Hosts <b>${exo.planets.length}</b> confirmed exoplanet${exo.planets.length > 1 ? 's' : ''}.` : ''}
    ${appMag != null ? (appMag < 6.5 ? ' Visible to the naked eye from a dark site.' : appMag < 10 ? ' Visible in binoculars.' : ' Requires a telescope.') : ''}</p>
    ${table([
      aliases.length ? row('Also known as', esc(aliases.slice(0, 6).join(' · '))) : null,
      row('Spectral type', esc(sp || '—')),
      appMag != null ? row('Apparent magnitude (V)', fmt(appMag, 3)) : null,
      row('Absolute magnitude', fmt(absmag, 3)),
      m.var ? row('Variable star', esc(m.var)) : null,
    ])}`;
  const physical = table([
    row('Effective temperature', `${fmt(teff, 4)} K ${swatch(teff)}`, st.st_teff ? 'NASA Exoplanet Archive' : 'from B–V colour index'),
    row('Luminosity', `${fmt(lum, 3)} L☉`),
    row('Radius', `${fmt(rad, 3)} R☉ · ${fmt(rad * 695700, 3)} km`, st.st_rad ? '' : 'estimated from L and T (Stefan–Boltzmann)'),
    st.st_mass ? row('Mass', `${fmt(st.st_mass, 3)} M☉`) : null,
    st.st_age ? row('Age', `${fmt(st.st_age, 3)} billion years`) : null,
    st.st_met != null ? row('Metallicity [Fe/H]', fmt(st.st_met, 3)) : null,
    m.ci ? row('Colour index B–V', m.ci) : null,
    m.rv ? row('Radial velocity', `${m.rv} km/s`) : null,
    m.pmra ? row('Proper motion', `${m.pmra}, ${m.pmdec} mas/yr`) : null,
  ]);
  let planets = '<p class="muted">No confirmed planets in the NASA Exoplanet Archive.</p>';
  if (exo) {
    planets = `<p class="muted">Click a planet to fly to it.${sys?.hz ? ` Habitable zone ≈ ${fmt(sys.hz[0], 3)}–${fmt(sys.hz[1], 3)} AU (green rings).` : ''}</p>
      <table class="list"><tr><th>Planet</th><th>Radius</th><th>Period</th><th>a</th><th>T<sub>eq</sub></th></tr>
      ${exo.planets.map((p, j) => `<tr class="click" data-planet="${j}"><td>${esc(p.pl_name)}</td><td>${p.pl_rade ? fmt(p.pl_rade, 3) + ' R⊕' : '—'}</td><td>${p.pl_orbper ? fmt(p.pl_orbper, 4) + ' d' : '—'}</td><td>${p.pl_orbsmax ? fmt(p.pl_orbsmax, 3) + ' AU' : '—'}</td><td>${p.pl_eqt ? fmt(p.pl_eqt, 3) + ' K' : '—'}</td></tr>`).join('')}
      </table>`;
  }
  const discovery = table([
    m.hip ? row('Hipparcos', `HIP ${m.hip}`) : null,
    m.hd ? row('Henry Draper', `HD ${m.hd}`) : null,
    m.hr ? row('Bright Star (Yale)', `HR ${m.hr}`) : null,
    m.gl ? row('Gliese', esc(m.gl)) : null,
    m.bayer ? row('Bayer', `${esc(m.bayer)} ${esc(m.con)}`) : null,
    m.flam ? row('Flamsteed', `${esc(m.flam)} ${esc(m.con)}`) : null,
    exo ? row('Planet discoveries', [...new Set(exo.planets.map((p) => `${p.discoverymethod} (${p.disc_year}, ${p.disc_facility})`))].map(esc).join('<br>')) : null,
    row('Catalogue source', m.src === 'exo' ? 'NASA Exoplanet Archive (host not in HYG)' : 'HYG Database v4.1 (Hipparcos, Yale, Gliese)'),
  ]);
  const hero = { color: teffCss(teff), glow: true, stats: [
    ['Distance', lyStr(Math.hypot(...pos))], ['Temp', `${fmt(teff, 3)} K`], ['Radius', `${fmt(rad, 3)} R☉`],
    exo ? ['Planets', String(exo.planets.length)] : ['Luminosity', `${fmt(lum, 3)} L☉`]] };
  return { title: name, subtitle: desc, hero, tabs: { Overview: overview, Physical: physical, Planets: planets, Discovery: discovery, Distance: distanceTab(pos) } };
}

export function infoForSun(sun) {
  return {
    title: 'Sun', subtitle: 'G2V main-sequence star · our home star',
    hero: { color: teffCss(5772), glow: true, stats: [['Temp', '5,772 K'], ['Radius', '109 R⊕'], ['Age', '4.6 Gyr'], ['Planets', '8']] },
    tabs: {
      Overview: `<p class="lead">${swatch(sun.teff)} ${esc(sun.blurb)}</p>${table([row('Spectral type', 'G2V'), row('Apparent magnitude', '−26.74'), row('Absolute magnitude', '+4.83')])}`,
      Physical: table([row('Effective temperature', `5,772 K ${swatch(5772)}`), row('Radius', '695,700 km (109 R⊕)'), row('Mass', '1.989×10^30 kg (333,000 M⊕)'),
        row('Luminosity', '3.828×10^26 W'), row('Mean density', '1.41 g/cm³'), row('Rotation period', '25.05 days (equator), ~34 days (poles)'), row('Age', '4.6 billion years'), row('Core temperature', '15.7 million K')]),
      Planets: `<p>8 planets, 5 recognised dwarf planets, ~1.4 million catalogued asteroids. Click a planet in the scene or use search.</p>`,
      Discovery: `<p>Known since prehistory. Composition first measured spectroscopically by Fraunhofer (1814) and Kirchhoff (1859).</p>`,
      Distance: distanceTab([0, 0, 0], [row('Distance from Earth', '1 AU = 149,597,870.7 km · 8 min 19 s at light speed'), row('Orbital speed around Galaxy', '≈ 230 km/s · one orbit ≈ 230 million years')]),
    },
  };
}

export function infoForSolarBody(b, posPc, sunDistAU, earthDistAU) {
  const d = b.data;
  const isMoon = b.type === 'moon';
  const tabs = {};
  tabs.Overview = `<p class="lead">${esc(d.blurb)}</p>${table([
    row('Type', isMoon ? `Moon of ${b.parentBody.name}` : (d.dwarf ? 'Dwarf planet' : 'Planet')),
    !isMoon ? row('Known moons', d.moons, 'as of 2025') : null,
  ])}`;
  tabs.Physical = table([
    row('Mean radius', `${fmt(d.radiusKm, 5)} km (${fmt(d.radiusKm / R_EARTH_KM, 3)} R⊕)`),
    row('Mass', `${fmt(d.massKg, 4)} kg (${fmt(d.massKg / M_EARTH_KG, 3)} M⊕)`),
    d.density ? row('Density', `${d.density} g/cm³`) : row('Density', `${fmt(d.massKg / (4 / 3 * Math.PI * (d.radiusKm * 1e5) ** 3), 3)} g/cm³`),
    d.gravity ? row('Surface gravity', `${d.gravity} m/s²`) : null,
    d.escape ? row('Escape velocity', `${d.escape} km/s`) : null,
    d.rotationH ? row('Sidereal rotation', `${fmt(Math.abs(d.rotationH), 5)} h${d.rotationH < 0 ? ' (retrograde)' : ''}`) : row('Rotation', 'Tidally locked'),
    d.tilt != null ? row('Axial tilt', `${d.tilt}°`) : null,
    d.tempC ? row('Temperature', `${d.tempC} °C`) : null,
    d.albedo ? row('Geometric albedo', d.albedo) : null,
  ]);
  if (isMoon) {
    tabs.Orbit = table([row('Parent', b.parentBody.name), row('Semi-major axis', `${fmt(d.aKm, 6)} km`), row('Orbital period', `${fmt(Math.abs(d.periodD), 5)} days${d.periodD < 0 ? ' (retrograde)' : ''}`)]);
  } else {
    const [a, e, I] = d.el;
    tabs.Orbit = table([row('Semi-major axis', `${fmt(a, 6)} AU · ${fmt(a * AU_KM, 4)} km`), row('Eccentricity', fmt(e, 4)), row('Inclination to ecliptic', `${fmt(I, 4)}°`),
      row('Orbital period', `${fmt(Math.pow(a, 1.5), 4)} years (${fmt(Math.pow(a, 1.5) * 365.256, 5)} days)`),
      row('Perihelion / aphelion', `${fmt(a * (1 - e), 4)} / ${fmt(a * (1 + e), 4)} AU`), row('Now from Sun', `${fmt(sunDistAU, 4)} AU`),
      row('Mean orbital speed', `${fmt(29.78 / Math.sqrt(a), 4)} km/s`)]);
  }
  tabs.Discovery = `<p>${esc(d.disc)}</p>`;
  tabs.Distance = distanceTab(posPc, [b.id !== 'earth' ? row('Distance from Earth now', `${fmt(earthDistAU, 4)} AU · ${fmt(earthDistAU * 499.005 / 60, 4)} light-minutes`) : null]);
  const g = d.gravity || (6.674e-11 * d.massKg / (d.radiusKm * 1e3) ** 2);
  const hero = { color: BODY_HUE[b.id] || '#b5aea5', stats: [
    ['Radius', `${fmt(d.radiusKm, 4)} km`], ['Gravity', `${fmt(g / 9.807, 2)} g`],
    d.tempC ? ['Temp', `${String(d.tempC).split(/\s*\(/)[0].replace(/-/g, '−')} °C`] : ['Mass', `${fmt(d.massKg / M_EARTH_KG, 3)} M⊕`],
    isMoon ? ['Orbit', `${fmt(Math.abs(d.periodD), 3)} d`] : ['Year', Math.pow(d.el[0], 1.5) < 2 ? `${fmt(Math.pow(d.el[0], 1.5) * 365.256, 3)} d` : `${fmt(Math.pow(d.el[0], 1.5), 3)} yr`]] };
  return { title: b.name, subtitle: isMoon ? `Moon of ${b.parentBody.name}` : (d.dwarf ? 'Dwarf planet' : 'Planet of the Solar System'), hero, tabs };
}

export function infoForExoplanet(b, posPc) {
  const d = b.data; const est = d.est || {};
  const e = (k) => (est[k] ? 'estimated' : '');
  const rJ = d.r * R_EARTH_KM / R_JUP_KM;
  const density = d.pl_bmasse && d.r ? (d.pl_bmasse * M_EARTH_KG * 1000) / (4 / 3 * Math.PI * (d.r * R_EARTH_KM * 1e5) ** 3) : null;
  const grav = d.pl_bmasse && d.r ? 9.807 * d.pl_bmasse / (d.r * d.r) : null;
  const sunlike = d.pl_insol;
  const inHZ = b.system.hz && d.a >= b.system.hz[0] && d.a <= b.system.hz[1];
  const tabs = {};
  tabs.Overview = `<p class="lead">${esc(d.cls.label)} orbiting <b>${esc(b.system.starObj.name)}</b>${inHZ ? ' — <span class="good">inside the habitable zone</span>' : ''}.</p>
    ${table([row('Planet class', esc(d.cls.label), 'from radius & equilibrium temperature'), row('Radius', `${fmt(d.r, 3)} R⊕`, e('r')),
      d.pl_bmasse ? row('Mass', `${fmt(d.pl_bmasse, 3)} M⊕`) : null, row('Equilibrium temperature', `${fmt(d.teq, 4)} K (${fmt(d.teq - 273.15, 3)} °C)`, e('teq')),
      row('Year length', d.pl_orbper ? `${fmt(d.pl_orbper, 5)} days` : '—')])}
    <p class="muted small">Appearance is a physically-motivated rendering from radius, temperature and class — no image of this planet exists.</p>`;
  tabs.Physical = table([
    row('Radius', `${fmt(d.r, 4)} R⊕ · ${fmt(rJ, 3)} R♃ · ${fmt(d.r * R_EARTH_KM, 4)} km`, e('r')),
    d.pl_bmasse ? row('Mass', `${fmt(d.pl_bmasse, 4)} M⊕ · ${fmt(d.pl_bmasse / 317.83, 3)} M♃`) : row('Mass', '—'),
    density ? row('Bulk density', `${fmt(density, 3)} g/cm³`) : null,
    grav ? row('Surface gravity', `${fmt(grav, 3)} m/s² (${fmt(grav / 9.807, 3)} g)`) : null,
    row('Equilibrium temperature', `${fmt(d.teq, 4)} K`, e('teq') || 'NASA Exoplanet Archive'),
    sunlike ? row('Insolation', `${fmt(sunlike, 4)} × Earth`) : null,
  ]);
  tabs.Orbit = table([
    row('Semi-major axis', `${fmt(d.a, 4)} AU · ${fmt(d.a * AU_KM, 4)} km`, e('a') || ''),
    row('Orbital period', d.pl_orbper ? `${fmt(d.pl_orbper, 6)} days` : '—'),
    row('Eccentricity', d.pl_orbeccen != null ? fmt(d.pl_orbeccen, 3) : '—'),
    row('Inclination (to sky)', `${fmt(d.inc, 4)}°`, d.pl_orbincl == null ? 'assumed' : ''),
    row('Host star', `${esc(b.system.starObj.name)} · ${fmt(d.hostTeff, 4)} K · ${fmt(d.hostR, 3)} R☉ · ${fmt(d.hostM, 3)} M☉`),
    b.system.hz ? row('Habitable zone', `${fmt(b.system.hz[0], 3)}–${fmt(b.system.hz[1], 3)} AU${inHZ ? ' (planet is inside)' : ''}`) : null,
  ]) + '<p class="muted small">Orbit orientation uses the measured inclination to our line of sight; the node angle and orbital phase are not measured and are illustrative.</p>';
  tabs.Discovery = table([row('Discovery method', esc(d.discoverymethod)), row('Year', d.disc_year), row('Facility', esc(d.disc_facility)), row('Source', 'NASA Exoplanet Archive, Planetary Systems Composite Parameters')]);
  tabs.Distance = distanceTab(posPc, [row('Distance from host', `${fmt(d.a, 4)} AU`)]);
  const hero = { color: CLASS_HUE[d.cls.kind] || '#9aa4ad', badge: inHZ ? 'Habitable zone' : null, stats: [
    ['Radius', `${fmt(d.r, 3)} R⊕`], ['Temp', `${fmt(d.teq, 3)} K`], ['Year', d.pl_orbper ? (d.pl_orbper < 1000 ? `${fmt(d.pl_orbper, 3)} d` : `${fmt(d.pl_orbper / 365.25, 3)} yr`) : '—'],
    ['Distance', lyStr(Math.hypot(...posPc))]] };
  return { title: b.name, subtitle: `Exoplanet · ${d.cls.label}`, hero, tabs };
}

export function infoForGaia(pos, absg, teff) {
  const d = Math.hypot(...pos);
  return {
    title: 'Gaia DR3 star', subtitle: 'From the Gaia DR3 random sample',
    tabs: {
      Overview: `<p class="lead">${swatch(teff)} One of ~1.8 billion stars measured by ESA's Gaia mission. This explorer streams a random subset of stars with precise parallaxes (better than 20%).</p>`,
      Physical: table([row('Absolute G magnitude', fmt(absg, 3), 'not corrected for dust extinction'), row('Temperature (est.)', `${fmt(teff, 3)} K ${swatch(teff)}`, 'from BP–RP colour'),
        row('Luminosity (approx.)', `${fmt(Math.pow(10, -0.4 * (absg - 4.67)), 3)} L☉`)]),
      Discovery: '<p>Astrometry and photometry: ESA Gaia Data Release 3 (2022), via the GAVO Data Centre mirror.</p>',
      Distance: distanceTab(pos, [row('Parallax', `${fmt(1000 / d, 3)} mas`)]),
    },
  };
}

export function infoForFeature(f) {
  const texts = {
    milkyway: { sub: 'Barred spiral galaxy (SBbc)', body: `<p class="lead">Our home galaxy: a barred spiral about 26.8 kpc (87,400 light-years) across, containing an estimated 100–400 billion stars.</p>` + table([
      row('Type', 'SBbc barred spiral'), row('Stellar disk diameter', '≈ 26.8 kpc (87,400 ly)'), row('Thin disk thickness', '≈ 0.6 kpc (scale height ~300 pc)'),
      row('Stars', '100–400 billion'), row('Total mass', '≈ 1–1.5 × 10¹² M☉ (incl. dark matter)'), row('Age', '≈ 13.6 billion years'),
      row('Sun\'s distance from centre', '8.18 kpc (26,700 ly)'), row('Rotation speed at Sun', '≈ 230 km/s'), row('Central black hole', 'Sgr A*, 4.3 million M☉')]) +
      '<p class="muted small">The backdrop is a physically-based model (arm fits from maser parallaxes, bar orientation, dust lanes). Nobody has photographed the Milky Way from outside.</p>' },
    sgra: { sub: 'Supermassive black hole', body: `<p class="lead">Sagittarius A*: a 4.3-million-solar-mass black hole at the dynamical centre of the Galaxy, imaged by the Event Horizon Telescope in 2022.</p>` + table([
      row('Mass', '4.30 × 10⁶ M☉'), row('Distance', '8.178 kpc (GRAVITY 2019)'), row('Schwarzschild radius', '≈ 12.7 million km (0.085 AU)')]) },
    lmc: { sub: 'Satellite galaxy', body: `<p class="lead">The Large Magellanic Cloud, a satellite galaxy 49.6 kpc (162,000 ly) away, with ~30 billion stars and the Tarantula Nebula.</p>` },
    smc: { sub: 'Satellite galaxy', body: `<p class="lead">The Small Magellanic Cloud, a dwarf irregular galaxy about 62 kpc (200,000 ly) away.</p>` },
  };
  const t = texts[f.id] || { sub: 'Spiral arm', body: `<p class="lead">${esc(f.name)}: a spiral arm of the Milky Way. ${f.arm ? `Its maser-parallax fit has a pitch angle of ${f.arm.pitch}° (Reid et al. 2014).` : ''}${f.arm?.spur ? ' The Sun lies near its inner edge.' : ''}</p>` };
  return { title: f.name, subtitle: t.sub, tabs: { Overview: t.body, Distance: distanceTab(f.pos) } };
}

export { fmtDistPc, PC_PER_AU };

// ---------------------------------------------------------------- deep-sky objects
const DSO_TEXT = {
  galaxy: 'A galaxy far beyond the Milky Way: a system of billions of stars, gas and dark matter. Its light left it long before it reached us.',
  globular: 'A globular cluster: a dense ball of hundreds of thousands of old stars, most formed over 10 billion years ago, orbiting in the Milky Way\'s halo.',
  open: 'An open cluster: a loose group of stars born together from one gas cloud, usually young, slowly drifting apart.',
  asterism: 'A rich, dense patch of stars seen through a gap in the Galaxy\'s dust.',
  emission: 'An emission nebula: a cloud of hydrogen gas made to glow (mostly in red H-alpha light) by ultraviolet light from young, hot stars forming inside it.',
  reflection: 'A reflection nebula: dust that shines by scattering the light of nearby stars, usually blue.',
  planetary: 'A planetary nebula: the glowing outer layers shed by a dying Sun-like star, lit by the hot white dwarf left at its centre. These shells last only some tens of thousands of years.',
  snr: 'A supernova remnant: the expanding debris of an exploded star, heated by shock waves as it ploughs into surrounding gas.',
  blackhole: 'A stellar-mass black hole in a binary system. It is detected through its companion star\'s orbit and, in X-ray binaries, by X-rays from gas falling onto it.',
  dark: 'A dark nebula: a cold, dense cloud of dust that blocks the light of stars behind it.',
};
const DSO_HUE = { galaxy: '#c9c3e8', globular: '#ffd8a6', open: '#b8cdfa', asterism: '#cfd8ff', emission: '#ff6f86', reflection: '#8fb2ff', planetary: '#5be0c8', snr: '#ff8a7a', blackhole: '#1a1a1f', dark: '#3a3530' };
const SRC = {
  simbad: 'Median of published measurements in SIMBAD (CDS, Strasbourg)',
  baumgardt: 'Baumgardt & Vasiliev 2021, MNRAS 505, 5957 (Gaia EDR3 + literature)',
  gaia: 'Gaia DR3 parallax (Gaia Collaboration 2023), inverted; uncertain at this precision',
};
const ads = (bib) => bib ? `<a href="https://ui.adsabs.harvard.edu/abs/${encodeURIComponent(bib)}/abstract" target="_blank" rel="noopener">${esc(bib)}</a>` : '';

export function infoForDSO(o, label) {
  const d = o.dist;
  const ly = d.pc * LY_PER_PC;
  const sizeLy = o.radiusPc * 2 * LY_PER_PC;
  const spread = d.n > 1 ? `${lyStr(d.lo)} – ${lyStr(d.hi)}` : (d.lo && d.hi ? `${lyStr(d.lo)} – ${lyStr(d.hi)}` : null);
  const relErr = d.hi && d.lo ? (d.hi - d.lo) / 2 / d.pc : null;
  const ids = [...new Set([...o.ids, ...o.aliases.filter((a) => /^(M|NGC|IC) /.test(a))])].filter((x) => x !== o.name);
  const overview = `<p class="lead">${esc(DSO_TEXT[o.kind] || '')}</p>` + table([
    row('Type', esc(o.otype)),
    row('Distance', `${lyStr(d.pc)}`, relErr != null && relErr > 0.005 ? `± ${Math.round(relErr * 100)}%` : ''),
    o.measured ? row('Size', `${lyStr(o.radiusPc * 2)} across`, `${fmt(o.size[0], 3)}′ on the sky`) : row('Size', '<span class="muted">not in our catalogue data</span>'),
    o.vmag != null ? row('Apparent magnitude (V)', fmt(o.vmag, 3)) : null,
    ids.length ? row('Catalogue', esc(ids.join(' · '))) : null,
  ]) + `<p class="muted small">${o.kind === 'blackhole' ? 'Black holes emit no light of their own; this one is marked with a ring.' :
    `Drawn ${o.measured ? 'at its measured size and orientation' : 'at a typical size for its type'} with a generic ${esc(label.toLowerCase())} light profile. The detailed shape you would see in a telescope image is not modelled.`}</p>`;
  const data = table([
    row('Distance', `${fmt(d.pc, 4)} pc (${fmt(ly, 4)} ly)`),
    spread ? row(d.n > 1 ? 'Range of estimates' : 'Uncertainty range', spread, d.n > 1 ? `16th–84th percentile of ${d.n} measurements` : '1σ') : null,
    row('Distance source', esc(SRC[o.distSrc] || o.distSrc)),
    d.ref ? row('Reference', ads(d.ref), d.n > 1 ? 'closest to the median' : '') : null,
    o.size ? row('Angular size', `${fmt(o.size[0], 3)}′ × ${fmt(o.size[1], 3)}′`, o.pa != null ? `PA ${Math.round(o.pa)}°` : '') : null,
    row('Position & type', 'SIMBAD astronomical database (CDS)'),
  ]);
  const hero = { color: DSO_HUE[o.kind] || '#ccc', glow: o.kind !== 'blackhole' && o.kind !== 'dark', stats: [
    ['Distance', lyStr(d.pc)], o.measured ? ['Size', lyStr(o.radiusPc * 2)] : null,
    ['Light age', ly < 1e4 ? `${fmt(ly, 3)} yr` : ly < 1e6 ? `${fmt(ly / 1e3, 3)} kyr` : `${fmt(ly / 1e6, 3)} Myr`],
  ].filter(Boolean) };
  return { title: o.name, subtitle: label + (o.ids[0] && o.ids[0] !== o.name ? ` · ${o.ids[0]}` : ''), hero, tabs: { Overview: overview, Data: data, Distance: distanceTab(o.pos) } };
}
