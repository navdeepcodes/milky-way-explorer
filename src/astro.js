// Physical constants, colour science and coordinate frames.
import * as THREE from 'three';

export const PC_PER_AU = 1 / 206264.806;
export const AU_KM = 149597870.7;
export const PC_KM = AU_KM * 206264.806;
export const LY_PER_PC = 3.26156;
export const R0_GC = 8178; // pc, Sun to Galactic Centre (GRAVITY 2019)
export const Z_SUN = 20.8; // pc above the mid-plane (Bennett & Bovy 2019)
export const R_EARTH_KM = 6371.0;
export const R_JUP_KM = 69911;
export const R_SUN_KM = 695700;
export const M_EARTH_KG = 5.9722e24;
export const DEG = Math.PI / 180;

// ---------------------------------------------------------------------------
// Black-body colour: integrate Planck's law against the CIE 1931 2° colour
// matching functions (multi-lobe fit, Wyman, Sloan & Shirley 2013) and convert
// XYZ -> linear sRGB. Chromaticity only (normalised to max channel = 1).
function cie(l) {
  const g = (x, mu, s1, s2) => { const t = (x - mu) / (x < mu ? s1 : s2); return Math.exp(-0.5 * t * t); };
  const x = 1.056 * g(l, 599.8, 37.9, 31.0) + 0.362 * g(l, 442.0, 16.0, 26.7) - 0.065 * g(l, 501.1, 20.4, 26.2);
  const y = 0.821 * g(l, 568.8, 46.9, 40.5) + 0.286 * g(l, 530.9, 16.3, 31.1);
  const z = 1.217 * g(l, 437.0, 11.8, 36.0) + 0.681 * g(l, 459.0, 26.0, 13.8);
  return [x, y, z];
}
function planck(lnm, T) {
  const l = lnm * 1e-9;
  const c1 = 3.741771e-16, c2 = 1.438777e-2;
  return c1 / (Math.pow(l, 5) * (Math.exp(c2 / (l * T)) - 1));
}
export function blackbodyRGB(T) {
  let X = 0, Y = 0, Z = 0;
  for (let l = 380; l <= 780; l += 5) {
    const p = planck(l, T); const [x, y, z] = cie(l);
    X += p * x; Y += p * y; Z += p * z;
  }
  let r = 3.2406 * X - 1.5372 * Y - 0.4986 * Z;
  let g = -0.9689 * X + 1.8758 * Y + 0.0415 * Z;
  let b = 0.0557 * X - 0.2040 * Y + 1.0570 * Z;
  r = Math.max(r, 0); g = Math.max(g, 0); b = Math.max(b, 0);
  const m = Math.max(r, g, b) || 1;
  return [r / m, g / m, b / m];
}

// 1D lookup texture: u = (log10(T) - 3) / (log10(50000) - 3)
export const TEFF_MIN_LOG = 3.0, TEFF_MAX_LOG = Math.log10(50000);
export function makeBlackbodyTexture() {
  const N = 256, data = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const T = Math.pow(10, TEFF_MIN_LOG + (i / (N - 1)) * (TEFF_MAX_LOG - TEFF_MIN_LOG));
    const [r, g, b] = blackbodyRGB(T);
    // store in sRGB-encoded space for display
    const enc = (c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
    data[i * 4] = enc(r); data[i * 4 + 1] = enc(g); data[i * 4 + 2] = enc(b); data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, 1, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
export function teffCss(T) {
  const [r, g, b] = blackbodyRGB(Math.max(1000, Math.min(50000, T || 5800)));
  const enc = (c) => Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055));
  return `rgb(${enc(r)},${enc(g)},${enc(b)})`;
}

// ---------------------------------------------------------------------------
// Frames. Scene frame = galactic (x->GC, y->l=90, z->NGP) mapped to (x, z, -y).
const EQ2GAL = [
  [-0.0548755604162154, -0.8734370902348850, -0.4838350155487132],
  [+0.4941094278755837, -0.4448296299600112, +0.7469822444972189],
  [-0.8676661490190047, -0.1980763734312015, +0.4559837761750669]];
export function eqToScene(x, y, z) {
  const gx = EQ2GAL[0][0] * x + EQ2GAL[0][1] * y + EQ2GAL[0][2] * z;
  const gy = EQ2GAL[1][0] * x + EQ2GAL[1][1] * y + EQ2GAL[1][2] * z;
  const gz = EQ2GAL[2][0] * x + EQ2GAL[2][1] * y + EQ2GAL[2][2] * z;
  return [gx, gz, -gy];
}
export function sceneToGal(v) { return [v[0], -v[2], v[1]]; }
export function galLB(v) {
  const [x, y, z] = sceneToGal(v);
  const r = Math.hypot(x, y, z) || 1;
  let l = Math.atan2(y, x) / DEG; if (l < 0) l += 360;
  return [l, Math.asin(z / r) / DEG];
}
const OBL = 23.43928 * DEG;
export function eclToScene(x, y, z) {
  // ecliptic J2000 -> equatorial J2000 -> scene
  const ye = y * Math.cos(OBL) - z * Math.sin(OBL);
  const ze = y * Math.sin(OBL) + z * Math.cos(OBL);
  return eqToScene(x, ye, ze);
}
export function radecToScene(raDeg, decDeg, d = 1) {
  const ra = raDeg * DEG, dec = decDeg * DEG;
  return eqToScene(d * Math.cos(dec) * Math.cos(ra), d * Math.cos(dec) * Math.sin(ra), d * Math.sin(dec));
}
export function sceneToRaDec(v) {
  // inverse of eqToScene (transpose of rotation)
  const gx = v[0], gy = -v[2], gz = v[1];
  const x = EQ2GAL[0][0] * gx + EQ2GAL[1][0] * gy + EQ2GAL[2][0] * gz;
  const y = EQ2GAL[0][1] * gx + EQ2GAL[1][1] * gy + EQ2GAL[2][1] * gz;
  const z = EQ2GAL[0][2] * gx + EQ2GAL[1][2] * gy + EQ2GAL[2][2] * gz;
  const r = Math.hypot(x, y, z) || 1;
  let ra = Math.atan2(y, x) / DEG; if (ra < 0) ra += 360;
  return [ra, Math.asin(z / r) / DEG];
}
// Galactic Centre position in scene frame (pc). The Sun sits Z_SUN above the plane.
export const GC_POS = [R0_GC, -Z_SUN, 0];

// ---------------------------------------------------------------------------
// Kepler
export function solveKepler(M, e) {
  let E = e < 0.8 ? M : Math.PI;
  for (let i = 0; i < 12; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d; if (Math.abs(d) < 1e-12) break;
  }
  return E;
}
// Position in orbital plane coordinates (periapsis along +x), units of a.
export function orbitXY(M, e) {
  const E = solveKepler(M, e);
  return [Math.cos(E) - e, Math.sqrt(1 - e * e) * Math.sin(E)];
}

export function julianDate(ms) { return ms / 86400000 + 2440587.5; }

// ---------------------------------------------------------------------------
// Formatting helpers
export function fmt(v, digits = 3) {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return v.toExponential(2).replace('e+', '×10^').replace('e-', '×10^-');
  return Number(v.toPrecision(digits)).toLocaleString('en-US');
}
export function fmtDistPc(pc) {
  if (pc < 0.01) {
    const au = pc / PC_PER_AU;
    if (au < 0.01) return `${fmt(au * AU_KM, 3)} km`;
    return `${fmt(au, 3)} AU`;
  }
  if (pc < 1000) return `${fmt(pc * LY_PER_PC, 3)} ly`;
  return `${fmt(pc * LY_PER_PC / 1000, 3)} kly`;
}

// Planet classification (used by shaders and info text)
export function classifyPlanet(rEarth, teq) {
  const t = teq ?? 300;
  if (rEarth < 1.6) {
    if (t > 1000) return { kind: 'lava', label: 'Lava world (rocky, molten dayside)' };
    if (t > 400) return { kind: 'barren', label: 'Hot rocky world' };
    if (t >= 180 && t <= 320) return { kind: 'temperate', label: 'Temperate rocky world' };
    if (t < 180) return { kind: 'icy', label: 'Frozen rocky world' };
    return { kind: 'barren', label: 'Rocky world' };
  }
  if (rEarth < 4) return { kind: 'subneptune', label: t > 700 ? 'Hot sub-Neptune' : 'Sub-Neptune' };
  if (rEarth < 8) return { kind: 'icegiant', label: 'Neptune-like ice giant' };
  if (t > 1400) return { kind: 'hotjupiter', label: 'Hot Jupiter (Sudarsky class IV/V)' };
  if (t > 350) return { kind: 'warmjupiter', label: 'Warm gas giant (Sudarsky class II/III)' };
  return { kind: 'jupiter', label: 'Cool gas giant (Sudarsky class I)' };
}
