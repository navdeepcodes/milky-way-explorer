// Solar System reference data.
// Orbits: JPL "Keplerian Elements for Approximate Positions of the Major Planets"
// (Standish, valid 1800–2050): [a AU, e, I deg, L deg, long.peri deg, long.node deg]
// with rates per Julian century. Physical data: NASA Planetary Fact Sheets.
// Pole orientation: IAU WGCCRE 2015 (RA/Dec of north pole, J2000).
import { DEG, eclToScene, julianDate, orbitXY, radecToScene } from './astro.js';

export const SUN = {
  id: 'sol', name: 'Sun', kind: 'star', teff: 5772, radiusKm: 695700, massKg: 1.9885e30,
  spect: 'G2V', absmag: 4.83, lumW: 3.828e26, rotationDays: 25.05, ageGyr: 4.6, pole: [286.13, 63.87],
  texture: '2k_sun.jpg',
  blurb: 'Our star: a middle-aged G-type main-sequence star holding 99.86% of the Solar System\'s mass. It orbits the Galactic Centre once every ~230 million years at about 230 km/s.',
};

const P = (o) => ({ kind: 'planet', parent: 'sol', ...o });
export const PLANETS = [
  P({ id: 'mercury', name: 'Mercury', radiusKm: 2439.7, massKg: 3.3011e23, density: 5.427, gravity: 3.70, escape: 4.25,
    rotationH: 1407.6, tilt: 0.034, tempC: '−173 to 427 (mean 167)', albedo: 0.142, moons: 0, pole: [281.01, 61.42],
    el: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593],
    rt: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081],
    texture: '2k_mercury.jpg', shader: 'rocky', disc: 'Known since antiquity; first spacecraft: Mariner 10 (1974).',
    blurb: 'Smallest planet and closest to the Sun, with a heavily cratered surface and a huge iron core (~85% of its radius).' }),
  P({ id: 'venus', name: 'Venus', radiusKm: 6051.8, massKg: 4.8675e24, density: 5.243, gravity: 8.87, escape: 10.36,
    rotationH: -5832.5, tilt: 177.36, tempC: '464 (surface)', albedo: 0.689, moons: 0, pole: [272.76, 67.16],
    el: [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255],
    rt: [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418],
    texture: '2k_venus_atmosphere.jpg', atmosphere: [0.95, 0.85, 0.6], shader: 'cloudy',
    disc: 'Known since antiquity; first planetary flyby: Mariner 2 (1962).',
    blurb: 'Shrouded in sulfuric-acid clouds over a 92-bar CO₂ atmosphere; the hottest planetary surface in the Solar System. Rotates backwards.' }),
  P({ id: 'earth', name: 'Earth', radiusKm: 6371.0, massKg: 5.9722e24, density: 5.514, gravity: 9.807, escape: 11.19,
    rotationH: 23.9345, tilt: 23.44, tempC: '15 (mean)', albedo: 0.434, moons: 1, pole: [0, 90],
    el: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
    rt: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0],
    texture: '2k_earth_daymap.jpg', night: '2k_earth_nightmap.jpg', clouds: '2k_earth_clouds.jpg',
    atmosphere: [0.35, 0.55, 1.0], shader: 'earth', disc: 'Home.',
    blurb: 'The only world known to host life. 71% of its surface is liquid water; its nitrogen–oxygen atmosphere scatters blue light.' }),
  P({ id: 'mars', name: 'Mars', radiusKm: 3389.5, massKg: 6.4171e23, density: 3.934, gravity: 3.721, escape: 5.03,
    rotationH: 24.6229, tilt: 25.19, tempC: '−65 (mean)', albedo: 0.170, moons: 2, pole: [317.68, 52.89],
    el: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    rt: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343],
    texture: '2k_mars.jpg', atmosphere: [0.9, 0.6, 0.4], shader: 'rocky',
    disc: 'Known since antiquity; first flyby Mariner 4 (1965), first landing Viking 1 (1976).',
    blurb: 'A cold desert world coloured by iron oxide dust, home to Olympus Mons and Valles Marineris, with polar ice caps of water and CO₂.' }),
  P({ id: 'jupiter', name: 'Jupiter', radiusKm: 69911, massKg: 1.89819e27, density: 1.326, gravity: 24.79, escape: 59.5,
    rotationH: 9.925, tilt: 3.13, tempC: '−110 (1 bar)', albedo: 0.538, moons: 97, pole: [268.06, 64.50],
    el: [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    rt: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106],
    texture: '2k_jupiter.jpg', atmosphere: [0.9, 0.8, 0.7], shader: 'gas',
    disc: 'Known since antiquity; moons discovered by Galileo (1610).',
    blurb: 'The largest planet: 318 Earth masses of hydrogen and helium, banded by jet streams, with the centuries-old Great Red Spot.' }),
  P({ id: 'saturn', name: 'Saturn', radiusKm: 58232, massKg: 5.6834e26, density: 0.687, gravity: 10.44, escape: 35.5,
    rotationH: 10.656, tilt: 26.73, tempC: '−140 (1 bar)', albedo: 0.499, moons: 274, pole: [40.59, 83.54],
    el: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    rt: [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794],
    texture: '2k_saturn.jpg', rings: { inner: 74500, outer: 136780, texture: '2k_saturn_ring_alpha.png' },
    atmosphere: [0.95, 0.88, 0.7], shader: 'gas',
    disc: 'Known since antiquity; rings first seen by Galileo (1610), explained by Huygens (1655).',
    blurb: 'A gas giant less dense than water, girdled by a ring system 280,000 km wide but mostly only ~10 m thick.' }),
  P({ id: 'uranus', name: 'Uranus', radiusKm: 25362, massKg: 8.6810e25, density: 1.270, gravity: 8.87, escape: 21.3,
    rotationH: -17.24, tilt: 97.77, tempC: '−195 (1 bar)', albedo: 0.488, moons: 29, pole: [257.31, -15.18],
    el: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503],
    rt: [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589],
    texture: '2k_uranus.jpg', atmosphere: [0.6, 0.85, 0.95], shader: 'ice',
    disc: 'Discovered by William Herschel, 13 March 1781 — the first planet found with a telescope.',
    blurb: 'An ice giant tipped on its side (98° tilt), so each pole gets 42 years of continuous sunlight. Methane gives its cyan hue.' }),
  P({ id: 'neptune', name: 'Neptune', radiusKm: 24622, massKg: 1.02413e26, density: 1.638, gravity: 11.15, escape: 23.5,
    rotationH: 16.11, tilt: 28.32, tempC: '−200 (1 bar)', albedo: 0.442, moons: 16, pole: [299.36, 43.46],
    el: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
    rt: [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664],
    texture: '2k_neptune.jpg', atmosphere: [0.4, 0.6, 1.0], shader: 'ice',
    disc: 'Discovered by Johann Galle, 23 Sept 1846, from Le Verrier\'s mathematical prediction.',
    blurb: 'The windiest planet (up to 2,100 km/h). Its deep blue comes from methane absorbing red light.' }),
  P({ id: 'pluto', name: 'Pluto', radiusKm: 1188.3, massKg: 1.303e22, density: 1.854, gravity: 0.62, escape: 1.21,
    rotationH: -153.29, tilt: 122.53, tempC: '−229 (mean)', albedo: 0.52, moons: 5, pole: [132.99, -6.16],
    el: [39.48211675, 0.24882730, 17.14001206, 238.92903833, 224.06891629, 110.30393684],
    rt: [-0.00031596, 0.00005170, 0.00004818, 145.20780515, -0.04062942, -0.01183482],
    shader: 'icy', procColor: [0.82, 0.72, 0.6], dwarf: true,
    disc: 'Discovered by Clyde Tombaugh, 18 Feb 1930; reclassified as a dwarf planet in 2006. New Horizons flyby 2015.',
    blurb: 'A dwarf planet in the Kuiper Belt with nitrogen-ice plains (Sputnik Planitia), mountains of water ice, and a thin hazy atmosphere.' }),
];

// Major moons: a (km), sidereal period (days, negative = retrograde), radius (km), mass (kg)
const MO = (parent, name, a, period, r, m, procColor, blurb, disc, extra = {}) =>
  ({ id: name.toLowerCase(), name, kind: 'moon', parent, aKm: a, periodD: period, radiusKm: r, massKg: m,
     procColor, blurb, disc, shader: 'rocky', ...extra });
export const MOONS = [
  MO('earth', 'Moon', 384400, 27.321661, 1737.4, 7.342e22, [0.6, 0.6, 0.6],
    'Earth\'s only natural satellite, probably formed from debris of a giant impact 4.5 billion years ago. Tidally locked.',
    'Known since prehistory; first human landing Apollo 11, 20 July 1969.', { texture: '2k_moon.jpg' }),
  MO('mars', 'Phobos', 9376, 0.31891, 11.27, 1.0659e16, [0.45, 0.4, 0.36], 'Lumpy inner moon of Mars, slowly spiralling inward.', 'Asaph Hall, 1877.'),
  MO('mars', 'Deimos', 23463, 1.26244, 6.2, 1.4762e15, [0.55, 0.5, 0.45], 'The smaller, outer moon of Mars.', 'Asaph Hall, 1877.'),
  MO('jupiter', 'Io', 421700, 1.769138, 1821.6, 8.9319e22, [0.9, 0.8, 0.35], 'The most volcanically active body known, painted by sulfur.', 'Galileo Galilei, 1610.', { shader: 'io' }),
  MO('jupiter', 'Europa', 671034, 3.551181, 1560.8, 4.7998e22, [0.85, 0.8, 0.72], 'Ice shell over a global salt-water ocean — a prime target in the search for life.', 'Galileo Galilei, 1610.', { shader: 'icy' }),
  MO('jupiter', 'Ganymede', 1070412, 7.154553, 2634.1, 1.4819e23, [0.6, 0.56, 0.5], 'The largest moon in the Solar System, bigger than Mercury, with its own magnetic field.', 'Galileo Galilei, 1610.'),
  MO('jupiter', 'Callisto', 1882709, 16.689018, 2410.3, 1.0759e23, [0.42, 0.38, 0.33], 'One of the most heavily cratered surfaces known.', 'Galileo Galilei, 1610.'),
  MO('saturn', 'Mimas', 185539, 0.942422, 198.2, 3.75e19, [0.75, 0.75, 0.73], 'Marked by the giant Herschel crater.', 'William Herschel, 1789.', { shader: 'icy' }),
  MO('saturn', 'Enceladus', 237948, 1.370218, 252.1, 1.08e20, [0.95, 0.96, 0.98], 'Brilliant icy moon venting water plumes from a subsurface ocean.', 'William Herschel, 1789.', { shader: 'icy' }),
  MO('saturn', 'Tethys', 294619, 1.887802, 531.1, 6.17e20, [0.85, 0.85, 0.83], 'Icy moon with the vast Ithaca Chasma.', 'G. D. Cassini, 1684.', { shader: 'icy' }),
  MO('saturn', 'Dione', 377396, 2.736915, 561.4, 1.095e21, [0.8, 0.8, 0.78], 'Icy moon with bright wispy fracture terrain.', 'G. D. Cassini, 1684.', { shader: 'icy' }),
  MO('saturn', 'Rhea', 527108, 4.518212, 763.8, 2.307e21, [0.78, 0.77, 0.75], 'Saturn\'s second-largest moon.', 'G. D. Cassini, 1672.', { shader: 'icy' }),
  MO('saturn', 'Titan', 1221870, 15.945421, 2574.7, 1.3452e23, [0.85, 0.6, 0.3], 'The only moon with a thick atmosphere, and lakes of liquid methane. Huygens landed here in 2005.', 'Christiaan Huygens, 1655.', { shader: 'cloudy', atmosphere: [0.9, 0.6, 0.3] }),
  MO('saturn', 'Iapetus', 3560820, 79.3215, 734.5, 1.806e21, [0.5, 0.45, 0.4], 'Two-toned moon: one hemisphere dark as coal, the other bright as snow.', 'G. D. Cassini, 1671.'),
  MO('uranus', 'Miranda', 129390, 1.413479, 235.8, 6.4e19, [0.7, 0.7, 0.7], 'A patchwork of bizarre terrains and 20 km cliffs.', 'Gerard Kuiper, 1948.', { shader: 'icy' }),
  MO('uranus', 'Ariel', 191020, 2.520379, 578.9, 1.25e21, [0.75, 0.74, 0.72], 'Brightest of Uranus\'s moons.', 'William Lassell, 1851.', { shader: 'icy' }),
  MO('uranus', 'Umbriel', 266000, 4.144177, 584.7, 1.27e21, [0.45, 0.45, 0.45], 'The darkest of the large Uranian moons.', 'William Lassell, 1851.'),
  MO('uranus', 'Titania', 435910, 8.705872, 788.4, 3.4e21, [0.65, 0.63, 0.6], 'Largest moon of Uranus.', 'William Herschel, 1787.', { shader: 'icy' }),
  MO('uranus', 'Oberon', 583520, 13.463239, 761.4, 3.08e21, [0.6, 0.57, 0.55], 'Outermost large moon of Uranus.', 'William Herschel, 1787.'),
  MO('neptune', 'Triton', 354759, -5.876854, 1353.4, 2.14e22, [0.85, 0.8, 0.78], 'Orbits backwards — probably a captured Kuiper Belt object. Has nitrogen geysers.', 'William Lassell, 1846.', { shader: 'icy' }),
  MO('pluto', 'Charon', 19591, 6.3872, 606.0, 1.586e21, [0.6, 0.58, 0.56], 'Half Pluto\'s size; the two are mutually tidally locked.', 'James Christy, 1978.'),
];

// Heliocentric ecliptic position (AU) at time ms -> scene-frame AU vector
export function planetPosAU(p, ms) {
  const T = (julianDate(ms) - 2451545.0) / 36525;
  const [a, e, I, L, wbar, Om] = p.el.map((v, i) => v + p.rt[i] * T);
  const w = wbar - Om;
  let M = ((L - wbar) % 360) * DEG;
  const [xp, yp] = orbitXY(M, e);
  const X = a * xp, Y = a * yp;
  const cw = Math.cos(w * DEG), sw = Math.sin(w * DEG), cO = Math.cos(Om * DEG), sO = Math.sin(Om * DEG), cI = Math.cos(I * DEG), sI = Math.sin(I * DEG);
  const x = (cw * cO - sw * sO * cI) * X + (-sw * cO - cw * sO * cI) * Y;
  const y = (cw * sO + sw * cO * cI) * X + (-sw * sO + cw * cO * cI) * Y;
  const z = (sw * sI) * X + (cw * sI) * Y;
  return eclToScene(x, y, z);
}

// Orbit polyline for planet p (scene AU), sampled on its current elements
export function planetOrbitAU(p, ms, n = 256) {
  const T = (julianDate(ms) - 2451545.0) / 36525;
  const [a, e, I, , wbar, Om] = p.el.map((v, i) => v + p.rt[i] * T);
  const w = wbar - Om;
  const pts = [];
  const cw = Math.cos(w * DEG), sw = Math.sin(w * DEG), cO = Math.cos(Om * DEG), sO = Math.sin(Om * DEG), cI = Math.cos(I * DEG), sI = Math.sin(I * DEG);
  for (let i = 0; i <= n; i++) {
    const E = (i / n) * Math.PI * 2;
    const X = a * (Math.cos(E) - e), Y = a * Math.sqrt(1 - e * e) * Math.sin(E);
    const x = (cw * cO - sw * sO * cI) * X + (-sw * cO - cw * sO * cI) * Y;
    const y = (cw * sO + sw * cO * cI) * X + (-sw * sO + cw * cO * cI) * Y;
    const z = (sw * sI) * X + (cw * sI) * Y;
    pts.push(eclToScene(x, y, z));
  }
  return pts;
}

// The Moon: low-precision lunar theory (Astronomical Almanac), geocentric ecliptic.
export function moonGeoKm(ms) {
  const d = julianDate(ms) - 2451545.0;
  const L = (218.316 + 13.176396 * d) * DEG;
  const Mm = (134.963 + 13.064993 * d) * DEG;
  const F = (93.272 + 13.229350 * d) * DEG;
  const lon = L + 6.289 * DEG * Math.sin(Mm);
  const lat = 5.128 * DEG * Math.sin(F);
  const r = 385001 - 20905 * Math.cos(Mm);
  return eclToScene(r * Math.cos(lat) * Math.cos(lon), r * Math.cos(lat) * Math.sin(lon), r * Math.sin(lat));
}

export function poleVec(pole) { return radecToScene(pole[0], pole[1], 1); }
