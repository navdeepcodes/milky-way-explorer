import * as THREE from 'three';
import './style.css';
import { AU_KM, blackbodyRGB, fmt, fmtDistPc, GC_POS, makeBlackbodyTexture, PC_KM, PC_PER_AU } from './astro.js';
import { Catalog, searchIndex } from './catalog.js';
import { ARMS, armPoint, buildGalaxy, galaxyFeatures } from './galaxy.js';
import { GaiaLOD } from './gaia.js';
import { DeepSky, DSO_KINDS } from './dso.js';
import { infoForDSO, infoForExoplanet, infoForFeature, infoForGaia, infoForSolarBody, infoForStar, infoForSun } from './info.js';
import { makeMarkerMaterial, makeStarMaterial } from './shaders.js';
import { PLANETS, MOONS, SUN } from './solar.js';
import { PostFX } from './post.js';
import { buildExoSystem, buildSolarSystem, StarSystem } from './system.js';

const $ = (s) => document.querySelector(s);
const status = (t) => { $('#loading-text').textContent = t; };

// ---------------------------------------------------------------- renderer
const canvas = $('#c');
// WebGL 2 with half-float render targets is required; say so plainly instead of a blank page
{
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl || !gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
    $('#loading-text').innerHTML = 'This explorer needs WebGL 2, which this browser or device does not provide.<br>Try a recent Chrome, Edge, Firefox or Safari with hardware acceleration on.';
    $('.ld-bar').style.display = 'none';
    throw new Error('WebGL 2 unavailable');
  }
}
const renderer = new THREE.WebGLRenderer({ canvas, alpha: false, premultipliedAlpha: false, antialias: true, logarithmicDepthBuffer: true, powerPreference: 'high-performance' });
const DPR = Math.min(window.devicePixelRatio || 1, 1.75);
// Adaptive resolution: qScale drops when frames run slow and recovers with headroom,
// so weaker GPUs stay smooth. PR is the effective pixel ratio actually rendered.
let qScale = 1, PR = DPR, qLow = 0, qHigh = 0;
renderer.setPixelRatio(PR);
renderer.autoClear = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x000000, 1);

const farScene = new THREE.Scene(), nearScene = new THREE.Scene();
const farCam = new THREE.PerspectiveCamera(55, 1, 1e-6, 1e8);
const nearCam = new THREE.PerspectiveCamera(55, 1, 1e-10, 1e7);
const bbTex = makeBlackbodyTexture();

// HDR pipeline: render both layers into a half-float MSAA target, then bloom,
// tone-map, vignette and dither in PostFX (src/post.js).
const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
const post = new PostFX(renderer);

const opts = { galaxy: true, gaia: true, dso: true, orbits: true, labels: true, markers: true, magLimit: 8.0 };
let simMs = Date.now(), timeScale = 1;

// ---------------------------------------------------------------- data
const cat = new Catalog();
let solar, galaxy, gaia, starPoints, starMat, gaiaMat, markers, features = [];
const dso = new DeepSky();
const exoSystems = new Map();

// ---------------------------------------------------------------- targets
// A target: { key, name, type, pos(ms) -> [pc], radiusPc, viewDist, system, body, info() }
function featureTarget(f) {
  // portrait screens need more distance to fit the same width
  const fit = Math.max(1, (innerHeight / innerWidth) * 0.8);
  return { key: 'f:' + f.id, name: f.name, type: f.kind, pos: () => f.pos, radiusPc: 1, viewDist: f.view * fit, feature: f, info: () => infoForFeature(f) };
}
function starPosPc(i) { return [cat.pos[i * 3], cat.pos[i * 3 + 1], cat.pos[i * 3 + 2]]; }
function getExoSystem(i) {
  const exo = cat.exoByStar.get(i); if (!exo) return null;
  if (!exoSystems.has(i)) {
    const sys = buildExoSystem(exo, starPosPc(i), cat.absmag[i], cat.teff[i], bbTex, cat.starName(i));
    exoSystems.set(i, sys);
    if (exoSystems.size > 12) {
      for (const [k, v] of exoSystems) {
        if (v !== activeSystem && v !== nav.target?.system && v !== nav.fly?.to?.system && k !== i) { v.dispose(); exoSystems.delete(k); break; }
      }
    }
  }
  return exoSystems.get(i);
}
// Stars without known planets still get a near-layer body (true-scale sphere + glow)
function getBareSystem(i) {
  const key = 'bare:' + i;
  if (!exoSystems.has(key)) {
    const L = Math.pow(10, -0.4 * (cat.absmag[i] - 4.83));
    const rSun = Math.min(Math.max(Math.sqrt(L) / Math.pow(cat.teff[i] / 5772, 2), 0.008), 1500);
    const sys = new StarSystem({ id: key, name: cat.starName(i), hostIdx: i, hostPc: starPosPc(i), bbTex,
      star: { teff: cat.teff[i], radiusKm: rSun * 695700, absmag: cat.absmag[i] } });
    sys.starObj.name = cat.starName(i);
    exoSystems.set(key, sys);
  }
  return exoSystems.get(key);
}
function starTarget(i) {
  if (i === 0) return sunTarget();
  const sys = getExoSystem(i) || getBareSystem(i);
  const pos = starPosPc(i);
  let rPc;
  rPc = sys.star.radiusKm / PC_KM;
  let view = rPc * 12;
  if (sys.bodies.length) { const amax = Math.max(...sys.bodies.map((b) => b.data.a || 0.05)); view = Math.max(view, amax * 3.2 * PC_PER_AU); }
  return { key: 's:' + i, name: cat.starName(i), type: 'star', pos: () => pos, radiusPc: rPc, viewDist: view, starIdx: i, system: sys,
    info: () => infoForStar(cat, i, sys) };
}
function dsoTarget(o) {
  const label = DSO_KINDS[o.kind]?.label || 'Deep-sky object';
  // frame the whole object; point-like ones (black holes) get a fixed close view
  const view = o.kind === 'blackhole' ? 0.02 : o.radiusPc * 3.2 * Math.max(1, (innerHeight / innerWidth) * 0.8);
  return { key: 'd:' + o.id, name: o.name, type: 'dso', kind: o.kind, pos: () => o.pos, radiusPc: o.kind === 'blackhole' ? 1e-6 : o.radiusPc * 0.3, viewDist: view, dso: o, info: () => infoForDSO(o, label) };
}
function sunTarget() {
  return { key: 's:0', name: 'Sun', type: 'star', pos: () => [0, 0, 0], radiusPc: SUN.radiusKm / PC_KM, viewDist: 38 * PC_PER_AU, starIdx: 0, system: solar,
    info: () => infoForSun(SUN) };
}
function bodyTarget(b) {
  const sys = b.system;
  const view = b.type === 'exoplanet' ? Math.max(b.radiusKm / PC_KM * 5, 0) : (b.radiusKm / PC_KM) * (b.rings ? 7 : 4.5);
  return { key: 'b:' + sys.id + ':' + b.id, name: b.name, type: b.type, pos: (ms) => sys.bodyPosPc(b, ms), radiusPc: b.radiusKm / PC_KM, viewDist: view, body: b, system: sys,
    info: () => {
      const p = sys.bodyPosPc(b, simMs);
      if (b.type === 'exoplanet') return infoForExoplanet(b, p);
      const earth = solar.bodies.find((x) => x.id === 'earth'); const ep = sys.bodyPosPc(earth, simMs);
      const hp = sys.posAU.get(b.id);
      return infoForSolarBody(b, p, Math.hypot(...hp), Math.hypot(p[0] - ep[0], p[1] - ep[1], p[2] - ep[2]) / PC_PER_AU);
    } };
}
function gaiaTarget(L, i) {
  const pos = [L.pos[i * 3], L.pos[i * 3 + 1], L.pos[i * 3 + 2]];
  const absg = L.mag[i], teff = L.teff[i];
  const Lsun = Math.pow(10, -0.4 * (absg - 4.67));
  const rPc = (Math.sqrt(Lsun) / Math.pow(teff / 5772, 2)) * 695700 / PC_KM;
  return { key: 'g:' + pos.join(','), name: 'Gaia DR3 star', type: 'gaia', pos: () => pos, radiusPc: rPc, viewDist: rPc * 12, info: () => infoForGaia(pos, absg, teff) };
}

// ---------------------------------------------------------------- navigation
const nav = { target: null, dist: 30000, desired: 30000, yaw: -1.9, pitch: 0.85, fly: null, focus: [0, 0, 0] };
const camPc = [0, 0, 0];
const camDir = () => [Math.cos(nav.pitch) * Math.sin(nav.yaw), Math.sin(nav.pitch), Math.cos(nav.pitch) * Math.cos(nav.yaw)];

function flyTo(t, dist) {
  const endDist = dist ?? t.viewDist;
  const from = nav.focus.slice();
  const to = t.pos(simMs);
  const D = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const ratio = Math.abs(Math.log(Math.max(D, endDist, nav.dist) / Math.min(endDist, nav.dist)));
  nav.fly = { from, fromDist: nav.dist, to: t, toDist: endDist, t: 0, dur: Math.min(7, Math.max(1.6, 1.2 + ratio * 0.17)), yaw0: nav.yaw, pitch0: nav.pitch, yaw1: nav.yaw, pitch1: nav.pitch };
  if (t.body) {
    // arrive on the sunlit side: 40° off the star direction, slightly above the orbit
    const p = t.body.system.posAU.get(t.body.id) || [1, 0, 0];
    const L = [-p[0], -p[1], -p[2]]; const n = Math.hypot(...L) || 1;
    const yawL = Math.atan2(L[0] / n, L[2] / n), pitchL = Math.asin(L[1] / n);
    nav.fly.yaw1 = yawL + 0.7; nav.fly.pitch1 = Math.max(-1.2, Math.min(1.2, pitchL + 0.25));
    let dy = nav.fly.yaw1 - nav.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); nav.fly.yaw1 = nav.yaw + dy;
  }
  setTarget(t, false);
}
function setTarget(t, jump = true, info = true) {
  nav.target = t;
  if (jump) { nav.focus = t.pos(simMs); nav.dist = nav.desired = t.viewDist; }
  if (info) showInfo(t);
  updateBreadcrumbs();
}
const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function updateNav(dt) {
  if (nav.fly) {
    const F = nav.fly; F.t = Math.min(1, F.t + dt / F.dur);
    const s = ease(F.t);
    const to = F.to.pos(simMs);
    const D = Math.hypot(to[0] - F.from[0], to[1] - F.from[1], to[2] - F.from[2]);
    const l0 = Math.log(F.fromDist), l1 = Math.log(F.toDist);
    const base = l0 + (l1 - l0) * s;
    const peak = Math.log(Math.max(D * 1.1, 1e-12));
    const lift = Math.max(0, peak - base) * Math.pow(Math.sin(Math.PI * s), 0.8);
    nav.dist = nav.desired = Math.exp(base + lift);
    const u = Math.min(1, Math.max(0, (s - 0.12) / 0.76)); const uu = u * u * (3 - 2 * u);
    nav.focus = [F.from[0] + (to[0] - F.from[0]) * uu, F.from[1] + (to[1] - F.from[1]) * uu, F.from[2] + (to[2] - F.from[2]) * uu];
    nav.yaw = F.yaw0 + (F.yaw1 - F.yaw0) * s; nav.pitch = F.pitch0 + (F.pitch1 - F.pitch0) * s;
    // galactic-scale jumps: swing the camera high above the disk mid-flight
    const hi = Math.min(1, Math.max(0, (Math.log(Math.exp(base + lift)) - Math.log(300)) / 2.5)) * Math.sin(Math.PI * s);
    nav.pitch = nav.pitch + (1.35 - nav.pitch) * hi;
    if (F.t >= 1) { nav.fly = null; nav.focus = to; }
  } else if (nav.target) {
    nav.focus = nav.target.pos(simMs);
    const minD = nav.target.radiusPc * 1.08;
    nav.desired = Math.max(nav.desired, minD);
    const k = 1 - Math.exp(-dt * 7);
    nav.dist = Math.exp(Math.log(nav.dist) + (Math.log(nav.desired) - Math.log(nav.dist)) * k);
  }
  const d = camDir();
  camPc[0] = nav.focus[0] + d[0] * nav.dist; camPc[1] = nav.focus[1] + d[1] * nav.dist; camPc[2] = nav.focus[2] + d[2] * nav.dist;
  const look = new THREE.Matrix4().lookAt(new THREE.Vector3(d[0], d[1], d[2]), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0));
  farCam.quaternion.setFromRotationMatrix(look); nearCam.quaternion.copy(farCam.quaternion);
  invQ.copy(farCam.quaternion).invert();
}

// input: mouse and touch through pointer events. One pointer orbits, two pinch-zoom;
// tap inspects, double-tap (or double-click) travels.
let drag = null;
const ptrs = new Map();
let pinch0 = null, lastTap = { t: 0, x: 0, y: 0 };
function zoomBy(f) { if (nav.fly) return; nav.desired = Math.min(3e5, Math.max(nav.target ? nav.target.radiusPc * 1.08 : 1e-12, nav.desired * f)); }
canvas.addEventListener('pointerdown', (e) => {
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
  if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: 0 };
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), desired: nav.desired }; if (drag) drag.moved = 99; }
});
canvas.addEventListener('pointermove', (e) => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size >= 2 && pinch0) {
    const [a, b] = [...ptrs.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (!nav.fly && d > 0) nav.desired = Math.min(3e5, Math.max(nav.target ? nav.target.radiusPc * 1.08 : 1e-12, pinch0.desired * Math.pow(pinch0.d / d, 1.6)));
    return;
  }
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY; drag.moved += Math.abs(dx) + Math.abs(dy);
  const k = e.pointerType === 'touch' ? 0.007 : 0.005;
  nav.yaw -= dx * k; nav.pitch = Math.max(-1.55, Math.min(1.55, nav.pitch + dy * k));
});
function endPointer(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch0 = null;
  if (ptrs.size === 0) {
    if (drag && drag.moved < 6 && e.type === 'pointerup') {
      if (e.pointerType === 'touch') {
        const now = performance.now();
        const dbl = now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
        pick(e.clientX, e.clientY, dbl);
        lastTap = dbl ? { t: 0, x: 0, y: 0 } : { t: now, x: e.clientX, y: e.clientY };
      } else pick(e.clientX, e.clientY, false);
    }
    drag = null;
  } else if (ptrs.size === 1) {
    const [q] = [...ptrs.values()]; drag = { x: q.x, y: q.y, sx: q.x, sy: q.y, moved: 99 };
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('dblclick', (e) => pick(e.clientX, e.clientY, true));
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (nav.fly) return;
  const dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
  zoomBy(Math.exp(dy * (e.ctrlKey ? 0.01 : 0.0016)));   // ctrlKey = trackpad pinch
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.key === '/' ) { e.preventDefault(); $('#search').focus(); }
  if (e.key === 'Escape') $('#panel').classList.add('hidden');
});

// ---------------------------------------------------------------- picking
const _v = new THREE.Vector3(), _p = new THREE.Vector3(), invQ = new THREE.Quaternion();
function projectRel(rel, cam) { // rel = position relative to camera (scene units); both cameras share invQ
  _v.set(rel[0], rel[1], rel[2]).applyQuaternion(invQ);
  if (_v.z >= 0) return null;
  _p.copy(_v).applyMatrix4(cam.projectionMatrix);
  return [(_p.x * 0.5 + 0.5) * innerWidth, (-_p.y * 0.5 + 0.5) * innerHeight, -_v.z];
}
function apparentFlux(absmag, dPc, boost = 0) {
  let m = absmag + 5 * (Math.log10(Math.max(dPc, 1e-9)) - 1);
  m -= boost; return Math.pow(10, -0.4 * (m - opts.magLimit));
}
function pick(x, y, fly) {
  let best = null, bestScore = 1e9;
  // 1. bodies of the active system
  if (activeSystem) {
    const sys = activeSystem;
    const camRel = [(camPc[0] - sys.hostPc[0]) / PC_PER_AU, (camPc[1] - sys.hostPc[1]) / PC_PER_AU, (camPc[2] - sys.hostPc[2]) / PC_PER_AU];
    const cands = [[sys.starObj, [0, 0, 0], sys.star.radiusKm / AU_KM], ...sys.bodies.map((b) => [b, sys.posAU.get(b.id), b.radiusKm / AU_KM])];
    for (const [o, p, r] of cands) {
      const pr = projectRel([p[0] - camRel[0], p[1] - camRel[1], p[2] - camRel[2]], nearCam); if (!pr) continue;
      const rpx = r / pr[2] * (innerHeight / 2) / Math.tan(nearCam.fov * Math.PI / 360);
      const dd = Math.hypot(pr[0] - x, pr[1] - y);
      if (dd < Math.max(12, rpx)) { const sc = dd - 30; if (sc < bestScore) { bestScore = sc; best = o === sys.starObj ? (sys === solar ? sunTarget() : starTarget(sys.hostIdx)) : bodyTarget(o); } }
    }
  }
  // 2. catalogue stars
  if (!best) {
    for (let i = 0; i < cat.count; i++) {
      const rel = [cat.pos[i * 3] - camPc[0], cat.pos[i * 3 + 1] - camPc[1], cat.pos[i * 3 + 2] - camPc[2]];
      const d = Math.hypot(...rel);
      let f = apparentFlux(cat.absmag[i], d);
      const isExo = cat.exoByStar.has(i);
      if (isExo && opts.markers && d < markerFade()) f = Math.max(f, 1);
      if (f < 0.05) continue;
      const pr = projectRel(rel, farCam); if (!pr) continue;
      const dd = Math.hypot(pr[0] - x, pr[1] - y);
      if (dd > 14) continue;
      const sc = dd - 3 * Math.log10(f) - (isExo ? 2 : 0);
      if (sc < bestScore) { bestScore = sc; best = { i }; }
    }
    if (best) best = starTarget(best.i);
  }
  // 3. deep-sky objects
  if (!best && opts.dso && dso.mesh) {
    const fpx = (innerHeight / 2) / Math.tan(farCam.fov * Math.PI / 360);
    let bd = null, bs = 1e9;
    for (const o of dso.objects) {
      const pr = projectRel([o.pos[0] - camPc[0], o.pos[1] - camPc[1], o.pos[2] - camPc[2]], farCam); if (!pr) continue;
      const rpx = o.radiusPc / pr[2] * fpx;
      const dd = Math.hypot(pr[0] - x, pr[1] - y);
      if (dd > Math.max(12, rpx * 0.8) || rpx > innerHeight * 1.5) continue;
      const sc = dd / Math.max(12, rpx) - (o.famous ? 0.3 : 0);
      if (sc < bs) { bs = sc; bd = o; }
    }
    if (bd) best = dsoTarget(bd);
  }
  // 4. Gaia sample
  if (!best && gaia?.group.visible) {
    let bl = null, bi = -1;
    for (const L of gaia.loaded.values()) {
      if (!L.obj.visible) continue;
      for (let i = 0; i < L.n; i++) {
        const rel = [L.pos[i * 3] - camPc[0], L.pos[i * 3 + 1] - camPc[1], L.pos[i * 3 + 2] - camPc[2]];
        const d = Math.hypot(...rel);
        const f = apparentFlux(L.mag[i], d, 6.6 * smooth(30, 1500, d)); if (f < 0.08) continue;
        const pr = projectRel(rel, farCam); if (!pr) continue;
        const dd = Math.hypot(pr[0] - x, pr[1] - y); if (dd > 10) continue;
        const sc = dd - 3 * Math.log10(f); if (sc < bestScore) { bestScore = sc; bl = L; bi = i; }
      }
    }
    if (bl) best = gaiaTarget(bl, bi);
  }
  // 5. galaxy features when far out
  if (!best) {
    for (const f of features) {
      const pr = projectRel([f.pos[0] - camPc[0], f.pos[1] - camPc[1], f.pos[2] - camPc[2]], farCam); if (!pr) continue;
      if (Math.hypot(pr[0] - x, pr[1] - y) < 18 && Math.hypot(...camPc) > 2000) { best = featureTarget(f); break; }
    }
  }
  if (best) { if (fly) flyTo(best); else { showInfo(best); selected = best; } }
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const markerFade = () => 90;
let selected = null;

// ---------------------------------------------------------------- active system (near layer)
let activeSystem = null;
function chooseActiveSystem() {
  let sys = null;
  const t = nav.fly ? nav.fly.to : nav.target;
  if (t?.system) sys = t.system;
  if (!sys && Math.hypot(...camPc) < 0.5) sys = solar;
  if (sys) {
    const d = Math.hypot(camPc[0] - sys.hostPc[0], camPc[1] - sys.hostPc[1], camPc[2] - sys.hostPc[2]);
    if (d > 0.6) sys = null;
  }
  if (sys !== activeSystem) {
    if (activeSystem) nearScene.remove(activeSystem.group);
    activeSystem = sys;
    if (sys) nearScene.add(sys.group);
  }
}

// ---------------------------------------------------------------- labels
const labelLayer = $('#labels');
const labelPool = [];
let labelSet = [], lastLabelPick = 0;
function getLabel(i) {
  while (labelPool.length <= i) {
    const el = document.createElement('div'); el.className = 'label';
    el.addEventListener('click', (e) => { e.stopPropagation(); const t = el._target?.(); if (t) flyTo(t); });
    labelLayer.appendChild(el); labelPool.push(el);
  }
  return labelPool[i];
}
function chooseLabels() {
  const set = [];
  const dSun = Math.hypot(...camPc);
  // galaxy-scale features
  if (dSun > 1500) {
    for (const f of features) set.push({ text: f.name, cls: 'feature ' + f.kind, pos: f.pos, layer: 'far', target: () => featureTarget(f) });
    set.push({ text: 'Sun · you are here', cls: 'sun-marker', pos: [0, 0, 0], layer: 'far', target: () => sunTarget() });
  }
  // deep-sky objects: everyday-named ones first, then whatever is large on screen
  if (opts.dso && dso.mesh) {
    const fpx = (innerHeight / 2) / Math.tan(farCam.fov * Math.PI / 360);
    const cands = [];
    for (const o of dso.objects) {
      const rel = [o.pos[0] - camPc[0], o.pos[1] - camPc[1], o.pos[2] - camPc[2]];
      const d = Math.hypot(...rel);
      const rpx = o.radiusPc / d * fpx;
      if (rpx > innerHeight * 0.7) continue;
      const near = d < (o.kind === 'galaxy' ? 3e6 : dSun > 1500 ? 12000 : 3000);
      if (!(rpx > 5 || (o.famous && near))) continue;
      const pr = projectRel(rel, farCam); if (!pr) continue;
      if (pr[0] < 0 || pr[1] < 0 || pr[0] > innerWidth || pr[1] > innerHeight) continue;
      cands.push([Math.min(rpx, 60) + (o.famous ? 40 : 0) - Math.log10(d) * 4, o]);
    }
    cands.sort((a, b) => b[0] - a[0]);
    for (const [, o] of cands.slice(0, 10)) set.push({ text: o.name, cls: 'dso ' + o.kind, pos: o.pos, layer: 'far', target: () => dsoTarget(o) });
  }
  // system bodies
  if (activeSystem) {
    const sys = activeSystem;
    const camRel = [(camPc[0] - sys.hostPc[0]) / PC_PER_AU, (camPc[1] - sys.hostPc[1]) / PC_PER_AU, (camPc[2] - sys.hostPc[2]) / PC_PER_AU];
    const dHost = Math.hypot(...camRel);
    if (dHost > sys.star.radiusKm / AU_KM * 6) set.push({ text: sys.starObj.name, cls: 'star', posAU: [0, 0, 0], layer: 'near', target: () => (sys === solar ? sunTarget() : starTarget(sys.hostIdx)) });
    for (const b of sys.bodies) {
      const p = sys.posAU.get(b.id);
      if (b.parentBody) {
        const pp = sys.posAU.get(b.parentBody.id);
        const dPar = Math.hypot(camRel[0] - pp[0], camRel[1] - pp[1], camRel[2] - pp[2]);
        if (dPar > b.data.aKm / AU_KM * 40) continue;
      }
      set.push({ text: b.name, cls: b.parentBody ? 'moon' : 'planet', posAU: p, layer: 'near', target: () => bodyTarget(b) });
    }
  }
  // brightest named stars in view
  if (cat.metaLines && dSun < 6000) {
    const cands = [];
    for (const i of namedStars) {
      if (activeSystem && i === activeSystem.hostIdx) continue;
      const rel = [cat.pos[i * 3] - camPc[0], cat.pos[i * 3 + 1] - camPc[1], cat.pos[i * 3 + 2] - camPc[2]];
      const d = Math.hypot(...rel);
      let f = apparentFlux(cat.absmag[i], d);
      if (opts.markers && cat.exoByStar.has(i) && d < markerFade()) f = Math.max(f, 0.6) * 3 / (1 + d / 20);
      if (f < 0.4) continue;
      const pr = projectRel(rel, farCam); if (!pr) continue;
      if (pr[0] < 0 || pr[1] < 0 || pr[0] > innerWidth || pr[1] > innerHeight) continue;
      cands.push([f, i]);
    }
    cands.sort((a, b) => b[0] - a[0]);
    for (const [, i] of cands.slice(0, 16)) set.push({ text: cat.starName(i), cls: cat.exoByStar.has(i) ? 'star exo' : 'star', pos: starPosPc(i), layer: 'far', target: () => starTarget(i) });
  }
  labelSet = set;
}
let namedStars = [];
function bodyDisks() {
  const out = [];
  if (!activeSystem) return out;
  const s = activeSystem; const c = [(camPc[0] - s.hostPc[0]) / PC_PER_AU, (camPc[1] - s.hostPc[1]) / PC_PER_AU, (camPc[2] - s.hostPc[2]) / PC_PER_AU];
  const f = (innerHeight / 2) / Math.tan(nearCam.fov * Math.PI / 360);
  const add = (p, r) => { const pr = projectRel([p[0] - c[0], p[1] - c[1], p[2] - c[2]], nearCam); if (pr) { const rp = r / pr[2] * f; if (rp > 6) out.push([pr[0], pr[1], rp, pr[2]]); } };
  add([0, 0, 0], s.star.radiusKm / AU_KM);
  for (const b of s.bodies) add(s.posAU.get(b.id), b.radiusKm / AU_KM);
  return out;
}
// screen rectangles occupied by the interface; labels never draw underneath them
let uiBoxes = [];
function measureUI() {
  uiBoxes = [];
  for (const el of document.querySelectorAll('.brand, #crumbs, .searchwrap, #panel:not(.hidden), .dock')) {
    const r = el.getBoundingClientRect(); if (r.width && r.height) uiBoxes.push([r.left - 90, r.top - 10, r.right + 6, r.bottom + 6]);   // labels run rightward from their anchor, so pad the left side
  }
}
function drawLabels() {
  let n = 0; const placed = [];
  const disks = bodyDisks();
  if (opts.labels) {
    for (const L of labelSet) {
      let pr;
      if (L.layer === 'far') pr = projectRel([L.pos[0] - camPc[0], L.pos[1] - camPc[1], L.pos[2] - camPc[2]], farCam);
      else if (activeSystem) {
        const s = activeSystem; const c = [(camPc[0] - s.hostPc[0]) / PC_PER_AU, (camPc[1] - s.hostPc[1]) / PC_PER_AU, (camPc[2] - s.hostPc[2]) / PC_PER_AU];
        pr = projectRel([L.posAU[0] - c[0], L.posAU[1] - c[1], L.posAU[2] - c[2]], nearCam);
      }
      if (!pr || pr[0] < -50 || pr[1] < -20 || pr[0] > innerWidth + 50 || pr[1] > innerHeight + 20) continue;
      const depthAU = L.layer === 'far' ? Infinity : pr[2] - 1e-12;
      if (disks.some((d) => d[3] < depthAU && Math.hypot(d[0] - pr[0], d[1] - pr[1]) < d[2] * 0.98 && !(Math.hypot(d[0] - pr[0], d[1] - pr[1]) < 1))) continue;
      if (uiBoxes.some((b) => pr[0] > b[0] && pr[0] < b[2] && pr[1] > b[1] && pr[1] < b[3])) continue;
      if (placed.some((q) => Math.abs(q[0] - pr[0]) < 90 && Math.abs(q[1] - pr[1]) < 18)) continue;
      placed.push(pr);
      const el = getLabel(n++);
      if (el._text !== L.text) { el.textContent = L.text; el._text = L.text; }
      el.className = 'label ' + L.cls; el._target = L.target;
      el.style.transform = `translate(${pr[0].toFixed(1)}px, ${pr[1].toFixed(1)}px)`;
      el.style.display = '';
    }
  }
  for (let i = n; i < labelPool.length; i++) labelPool[i].style.display = 'none';
  // selection reticle
  const ret = $('#reticle');
  const t = selected || nav.target;
  if (t && !nav.fly) {
    const p = t.pos(simMs);
    const pr = projectRel([p[0] - camPc[0], p[1] - camPc[1], p[2] - camPc[2]], farCam);
    if (pr) {
      const rpx = t.radiusPc / pr[2] * (innerHeight / 2) / Math.tan(farCam.fov * Math.PI / 360);
      const size = Math.max(22, rpx * 2.3);
      ret.style.display = size > innerHeight * 0.9 ? 'none' : '';
      ret.style.transform = `translate(${pr[0] - size / 2}px, ${pr[1] - size / 2}px)`; ret.style.width = ret.style.height = size + 'px';
    } else ret.style.display = 'none';
  } else ret.style.display = 'none';
}

// ---------------------------------------------------------------- UI: info panel, search, breadcrumbs
let currentInfo = null, currentTab = 'Overview', infoTarget = null;
function showInfo(t) {
  infoTarget = t; selected = t;
  currentInfo = t.info();
  if (!currentInfo.tabs[currentTab]) currentTab = 'Overview';
  renderInfo();
  $('#panel').classList.remove('hidden');
}
function renderInfo() {
  const I = currentInfo; if (!I) return;
  $('#p-title').textContent = I.title; $('#p-sub').textContent = I.subtitle || '';
  const KICK = { star: 'Star', planet: 'Planet', moon: 'Moon', exoplanet: 'Exoplanet', gaia: 'Star · Gaia DR3', galaxy: 'Galaxy', arm: 'Spiral arm', feature: 'Galactic feature' };
  const ty = infoTarget?.type;
  if (ty === 'dso') KICK.dso = DSO_KINDS[infoTarget.kind]?.label || 'Deep-sky object';
  $('#p-kicker').textContent = infoTarget?.key === 's:0' ? 'Our star' : (KICK[ty] || (ty ? ty[0].toUpperCase() + ty.slice(1) : ''));
  const orb = $('#p-orb'), H = I.hero;
  orb.style.display = H ? '' : 'none';
  if (H) { orb.style.setProperty('--c', H.color); orb.classList.toggle('glow', !!H.glow); }
  $('#p-stats').innerHTML = H?.stats ? H.stats.map(([k, v]) => `<div class="stat"><div class="k">${k}</div><div class="v" title="${v}">${v}</div></div>`).join('') : '';
  const sub = $('#p-sub'); if (H?.badge) sub.insertAdjacentHTML('beforeend', `<br><span class="badge">${H.badge}</span>`);
  $('#p-tabs').innerHTML = Object.keys(I.tabs).map((k) => `<button class="tab ${k === currentTab ? 'on' : ''}" data-tab="${k}">${k}</button>`).join('');
  $('#p-body').innerHTML = I.tabs[currentTab];
  const goBtn = $('#p-go');
  goBtn.style.display = !infoTarget || (nav.target && nav.target.key === infoTarget.key) ? 'none' : '';
  if (!infoTarget && I.kicker) $('#p-kicker').textContent = I.kicker;
}
$('#p-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { currentTab = b.dataset.tab; renderInfo(); } });
$('#p-go').addEventListener('click', () => { if (infoTarget) flyTo(infoTarget); });
$('#p-close').addEventListener('click', () => $('#panel').classList.add('hidden'));

// About & credits: attribution required by the data and texture licences, shown in-app
const ABOUT = {
  kicker: 'About', title: 'Milky Way Explorer', subtitle: 'A navigable atlas built from real catalogues',
  tabs: {
    About: `<p class="lead">Every star, planet and moon here is placed from published measurements. Fly from the whole Galaxy down to a single world and inspect its data.</p>
      <h3>What is measured, what is modelled</h3>
      <ul><li>Star positions, brightness and colour: catalogue values (inverse-square brightness; colour from blackbody temperature).</li>
      <li>Solar System: JPL orbital elements and IAU rotation models for the current date.</li>
      <li>Exoplanets: NASA Exoplanet Archive parameters. Their appearance is a physically motivated rendering, since no images exist.</li>
      <li>The Galaxy seen from outside is a model (Reid et al. 2014 spiral arms). Nobody has photographed it.</li></ul>
      <h3>Controls</h3>
      <ul><li>Drag or one-finger swipe to orbit. Scroll or pinch to zoom.</li><li>Click or tap to inspect. Double-click or double-tap to travel. Press <b>/</b> to search.</li></ul>`,
    Credits: `<ul>
      <li><b>Stars:</b> <a href="https://github.com/astronexus/HYG-Database" target="_blank" rel="noopener">HYG Database v4.1</a>, David Nash / astronexus. Derived data © CC BY-SA 4.0.</li>
      <li><b>Exoplanets:</b> <a href="https://exoplanetarchive.ipac.caltech.edu" target="_blank" rel="noopener">NASA Exoplanet Archive</a>, operated by Caltech under contract with NASA under the Exoplanet Exploration Program.</li>
      <li><b>Planet and Sun maps:</b> <a href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noopener">Solar System Scope</a>, CC BY 4.0, based on NASA imagery.</li>
      <li><b>Nebulae, clusters, galaxies:</b> positions, types, sizes and distances from the <a href="https://simbad.cds.unistra.fr" target="_blank" rel="noopener">SIMBAD database</a>, CDS, Strasbourg (Wenger et al. 2000). Globular-cluster distances: Baumgardt &amp; Vasiliev 2021 (MNRAS 505, 5957).</li>
      <li><b>Galaxy model:</b> Reid et al. 2014 (ApJ 783, 130); Galactic Centre distance from GRAVITY Collaboration 2019.</li>
      <li><b>Software:</b> Three.js, Vite (MIT); simplex noise by Ashima Arts / Ian McEwan (MIT).</li></ul>
      <p class="muted small">Code under the MIT licence. Data and textures keep their own licences.</p>`,
  },
};
$('#about').addEventListener('click', () => {
  infoTarget = null; currentInfo = ABOUT; currentTab = 'About';
  renderInfo(); $('#panel').classList.remove('hidden');
});
$('#p-body').addEventListener('click', (e) => {
  const r = e.target.closest('[data-planet]'); if (!r || !infoTarget?.starIdx) return;
  const sys = getExoSystem(infoTarget.starIdx); const b = sys.bodies[+r.dataset.planet];
  flyTo(bodyTarget(b));
});

function regionName(p) {
  const R = Math.hypot(p[0] - GC_POS[0], p[2] - GC_POS[2]) / 1000;
  const z = Math.abs(p[1] - GC_POS[1]);
  if (R > 30) return 'Intergalactic space';
  if (z > 3000) return 'Galactic halo';
  if (R < 3) return 'Galactic bulge & bar';
  let best = null, bd = 1e9;
  for (const a of ARMS) for (let b = -180; b <= 360; b += 1.5) {
    const q = armPoint(a, b); const d = Math.hypot(q[0] - p[0], q[2] - p[2]);
    if (d < bd) { bd = d; best = a; }
  }
  return bd < 700 ? best.name : 'Galactic disk (inter-arm)';
}
function updateBreadcrumbs() {
  const t = nav.fly ? nav.fly.to : nav.target; if (!t) return;
  const crumbs = [{ name: 'Milky Way', t: () => featureTarget(features[0]) }];
  if (t.feature?.id !== 'milkyway') {
    const p = t.pos(simMs);
    if (t.type !== 'feature' && t.type !== 'arm' && t.type !== 'galaxy') crumbs.push({ name: regionName(p), t: null });
    if (t.system && t.system.bodies.length) {
      crumbs.push({ name: t.system.name, t: () => (t.system === solar ? sunTarget() : starTarget(t.system.hostIdx)) });
      if (t.body?.parentBody) crumbs.push({ name: t.body.parentBody.name, t: () => bodyTarget(t.body.parentBody) });
    }
    crumbs.push({ name: t.name, t: null });
  }
  const el = $('#crumbs'); el.innerHTML = '';
  crumbs.forEach((c, i) => {
    const s = document.createElement(c.t ? 'button' : 'span'); s.textContent = c.name; s.className = 'crumb';
    if (c.t) s.onclick = () => flyTo(c.t());
    el.appendChild(s);
    if (i < crumbs.length - 1) el.appendChild(Object.assign(document.createElement('span'), { className: 'sep', textContent: '›' }));
  });
}

const solarIndex = () => [
  { keys: ['sun', 'sol'], label: 'Sun', sub: 'our star', type: 'solar', make: () => sunTarget(), pri: -2 },
  ...solar.bodies.map((b) => ({ keys: [b.name.toLowerCase()], label: b.name, sub: b.parentBody ? `moon of ${b.parentBody.name}` : (b.data.dwarf ? 'dwarf planet' : 'planet'), type: 'solar', make: () => bodyTarget(b), pri: -2 })),
  ...features.map((f) => ({ keys: [f.name.toLowerCase(), ...(f.id === 'sgra' ? ['sgr a*', 'sagittarius a*', 'galactic center', 'black hole'] : [])], label: f.name, sub: 'galaxy', type: 'feature', make: () => featureTarget(f), pri: -1 })),
];
const dsoIndex = () => dso.objects.map((o) => {
  const keys = new Set([o.name, ...o.ids, ...o.aliases].map((k) => k.toLowerCase()));
  for (const k of [...keys]) { const m = k.match(/^m ?(\d+)$/); if (m) { keys.add('m' + m[1]); keys.add('m ' + m[1]); keys.add('messier ' + m[1]); } }
  if (o.kind === 'blackhole') keys.add('black hole');
  return { keys: [...keys], label: o.name, sub: `${(DSO_KINDS[o.kind]?.label || '').toLowerCase()} · ${fmtDistPc(o.dist.pc)}`, type: 'dso', make: () => dsoTarget(o), pri: o.famous ? -1.5 : -0.5 };
});
let searchEntries = [];
const sInput = $('#search'), sRes = $('#results');
if (innerWidth < 640) sInput.placeholder = 'Search';
let sSel = 0, sItems = [];
function runSearch() {
  sItems = searchIndex(searchEntries, sInput.value, 12); sSel = 0;
  sRes.innerHTML = sItems.map((e, i) => `<div class="res ${i === 0 ? 'on' : ''}" data-i="${i}"><span>${e.label}</span><small>${e.sub || e.type}</small></div>`).join('');
  sRes.style.display = sItems.length ? '' : 'none';
}
function choose(e) {
  sRes.style.display = 'none'; sInput.value = ''; sInput.blur();
  if (e.make) return flyTo(e.make());
  if (e.type === 'exoplanet') { const sys = getExoSystem(e.ref); return flyTo(bodyTarget(sys.bodies[e.planet])); }
  flyTo(starTarget(e.ref));
}
sInput.addEventListener('input', runSearch);
sInput.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sSel = (sSel + (e.key === 'ArrowDown' ? 1 : -1) + sItems.length) % Math.max(1, sItems.length); [...sRes.children].forEach((c, i) => c.classList.toggle('on', i === sSel)); }
  if (e.key === 'Enter' && sItems[sSel]) choose(sItems[sSel]);
  if (e.key === 'Escape') { sRes.style.display = 'none'; sInput.blur(); }
});
sRes.addEventListener('mousedown', (e) => { const r = e.target.closest('[data-i]'); if (r) { e.preventDefault(); choose(sItems[+r.dataset.i]); } });
sInput.addEventListener('blur', () => setTimeout(() => (sRes.style.display = 'none'), 150));

// toolbar
const speeds = [[0, 'Pause'], [1, 'Live'], [3600, '1 h/s'], [86400, '1 d/s'], [86400 * 30, '30 d/s'], [86400 * 365.25, '1 yr/s']];
$('#speeds').innerHTML = speeds.map(([v, l], i) => `<button data-s="${v}" class="${i === 1 ? 'on' : ''}">${l}</button>`).join('') + '<button data-now="1">Now</button>';
$('#speeds').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.now) { simMs = Date.now(); return; }
  timeScale = +b.dataset.s; [...$('#speeds').children].forEach((c) => c.classList.toggle('on', c === b));
});
for (const k of ['galaxy', 'gaia', 'dso', 'orbits', 'labels', 'markers']) {
  const el = $('#t-' + k); el.checked = opts[k]; el.addEventListener('change', () => { opts[k] = el.checked; });
}
$('#mag').addEventListener('input', (e) => { opts.magLimit = +e.target.value; $('#mag-v').textContent = (+e.target.value).toFixed(1); });

// ---------------------------------------------------------------- sky cube
// The galaxy model rendered once from the Sun into a cube map: used for interior
// views (the night sky) where drawing 300k large sprites every frame is too slow.
let skyMesh, skyFade = 0;
function buildSky() {
  const cubeRT = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType });
  const cubeCam = new THREE.CubeCamera(0.5, 1e7, cubeRT);
  const tmp = new THREE.Scene();
  const parent = galaxy.group.parent;
  tmp.add(galaxy.group);
  galaxy.group.position.set(0, 0, 0); galaxy.disk.visible = false;
  const mats = [galaxy.emission.material, galaxy.dust.material];
  for (const m of mats) { m.uniforms.uPixelScale.value = 512; m.uniforms.uMaxPs.value = 900; m.uniforms.uGain.value = 1; }
  cubeCam.update(renderer, tmp);
  for (const m of mats) m.uniforms.uMaxPs.value = 110;
  parent.add(galaxy.group); galaxy.disk.visible = true;
  skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 64, 32), new THREE.ShaderMaterial({
    uniforms: { tCube: { value: cubeRT.texture }, uFade: { value: 1 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform samplerCube tCube; uniform float uFade; varying vec3 vDir; void main(){ gl_FragColor = vec4(textureCube(tCube, normalize(vDir)).rgb * uFade * 0.3, 1.0); }',
    side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
  }));
  skyMesh.renderOrder = -5; skyMesh.frustumCulled = false;
  farScene.add(skyMesh);
}

// ---------------------------------------------------------------- frame loop
let lastW = 0, lastH = 0;
function resize() {
  const w = innerWidth, h = innerHeight;
  lastW = w; lastH = h;
  PR = DPR * qScale;
  renderer.setPixelRatio(PR);
  renderer.setSize(w, h, false);
  hdr.setSize(Math.round(w * PR), Math.round(h * PR));
  post.setSize(Math.round(w * PR), Math.round(h * PR));
  for (const m of [starMat, gaiaMat, markers?.material]) if (m?.uniforms?.uPixelRatio) m.uniforms.uPixelRatio.value = PR;
  farCam.aspect = nearCam.aspect = w / h; farCam.updateProjectionMatrix(); nearCam.updateProjectionMatrix();
  const ps = (h / 2) / Math.tan(farCam.fov * Math.PI / 360);
  if (galaxy) for (const o of [galaxy.emission, galaxy.dust]) { o.material.uniforms.uPixelScale.value = ps * PR; o.material.uniforms.uPixelRatio.value = 1; }
  if (dso.mat) { dso.mat.uniforms.uPx.value = ps * PR; dso.mat.uniforms.uPixelRatio.value = PR; }
}
window.addEventListener('resize', resize);

function adaptQuality(f) {
  if (document.hidden || nav.fly) return;              // flights and background tabs give misleading timings
  if (f < 38) { qLow++; qHigh = 0; } else if (f > 56) { qHigh++; qLow = 0; } else { qLow = 0; qHigh = 0; }
  if (qLow >= 4 && qScale > 0.55) { qScale = Math.max(0.55, qScale - 0.15); qLow = 0; resize(); }
  else if (qLow >= 4 && gaia && gaia.enabled && gaia.points > 0.8 * gaia.budget && gaia.budget > 80_000) { gaia.budget = Math.round(gaia.budget * 0.7); qLow = 0; }   // still slow at lowest resolution: thin out Gaia
  else if (qHigh >= 12 && qScale < 1) { qScale = Math.min(1, qScale + 0.1); qHigh = 0; resize(); }
  else if (qHigh >= 12 && gaia && gaia.budget < 260_000) { gaia.budget = Math.min(260_000, Math.round(gaia.budget * 1.3)); qHigh = 0; }
}
let last = performance.now(), fpsAcc = 0, fpsN = 0, fps = 0, lastHud = 0;
const frustum = new THREE.Frustum(), projView = new THREE.Matrix4(), box = new THREE.Box3();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  fpsAcc += dt; fpsN++; if (fpsAcc > 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; adaptQuality(fps); }
  simMs += dt * 1000 * timeScale;
  if (innerWidth !== lastW || innerHeight !== lastH) resize();
  updateNav(dt);
  chooseActiveSystem();

  // far layer: everything relative to the camera
  const off = [-camPc[0], -camPc[1], -camPc[2]];
  for (const o of [galaxy.group, starPoints, gaia.group, markers]) o.position.set(off[0], off[1], off[2]);
  if (dso.mesh) { dso.mesh.position.set(off[0], off[1], off[2]); dso.mesh.visible = opts.dso; }
  galaxy.group.visible = opts.galaxy;
  // interior: cube-map sky; exterior: live particles (cross-fade 300–900 pc from the Sun)
  skyFade = 1 - smooth(300, 900, Math.hypot(...camPc));
  if (skyMesh) { skyMesh.visible = opts.galaxy && skyFade > 0.001; skyMesh.material.uniforms.uFade.value = skyFade; }
  galaxy.emission.visible = galaxy.dust.visible = skyFade < 0.999;
  // dim the galaxy backdrop when close to real stars so the true catalogue dominates
  const dSun = Math.hypot(...camPc);
  galaxy.emission.material.uniforms.uGain.value = 0.55 + 0.45 * smooth(300, 3000, dSun);
  // bloom is a lens effect on point-like highlights; at galactic scale the bulge is
  // extended light, so keep it subtle there
  post.final.uniforms.uBloom.value = 0.45 - 0.33 * smooth(400, 4000, dSun);
  {
    // the analytic disk is a thin sheet: show it only when seen from well outside the plane
    const h = Math.abs(camPc[1] - GC_POS[1]);
    const dGC = Math.hypot(camPc[0] - GC_POS[0], camPc[2] - GC_POS[2]);
    const fade = smooth(0.06, 0.35, h / Math.max(dGC, h, 1)) * smooth(400, 2500, h);
    galaxy.disk.material.uniforms.uFade.value = fade;
    galaxy.disk.visible = fade > 0.002;
    galaxy.emission.material.uniforms.uGain.value *= (1 - 0.6 * fade) * (1 - skyFade);
    galaxy.dust.material.uniforms.uGain.value = (1 - 0.7 * fade) * (1 - skyFade);
  }
  for (const m of [starMat, gaiaMat]) { m.uniforms.uMagLimit.value = opts.magLimit; }
  if (activeSystem) {
    activeSystem.glowMat.uniforms.uMagLimit.value = opts.magLimit;
    const h = activeSystem.hostPc;
    starMat.uniforms.uHidePos.value.set(h[0] + off[0], h[1] + off[1], h[2] + off[2]); starMat.uniforms.uHideR.value = 0.002;
  } else starMat.uniforms.uHideR.value = 0;
  markers.visible = opts.markers && !(activeSystem && Math.hypot(camPc[0] - activeSystem.hostPc[0], camPc[1] - activeSystem.hostPc[1], camPc[2] - activeSystem.hostPc[2]) < 0.05);
  farCam.updateMatrixWorld();
  projView.multiplyMatrices(farCam.projectionMatrix, farCam.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projView);
  gaia.enabled = opts.gaia;
  gaia.update(camPc, (n) => frustum.intersectsBox(box.set(
    new THREE.Vector3(n.c[0] - n.h + off[0], n.c[1] - n.h + off[1], n.c[2] - n.h + off[2]),
    new THREE.Vector3(n.c[0] + n.h + off[0], n.c[1] + n.h + off[1], n.c[2] + n.h + off[2]))));

  renderer.setRenderTarget(hdr);
  renderer.clear();
  renderer.render(farScene, farCam);
  if (activeSystem) {
    const s = activeSystem;
    const camRel = [(camPc[0] - s.hostPc[0]) / PC_PER_AU, (camPc[1] - s.hostPc[1]) / PC_PER_AU, (camPc[2] - s.hostPc[2]) / PC_PER_AU];
    const [r, g, b] = blackbodyRGB(s.star.teff); const m = Math.max(r, g, b);
    s.lightColor.set(r / m, g / m, b / m).lerp(new THREE.Vector3(1, 1, 1), 0.15);
    s.update(simMs, camRel, opts);
    renderer.clearDepth();
    renderer.render(nearScene, nearCam);
  }
  post.render(hdr, now / 1000);
  if (now - lastLabelPick > 250) { chooseLabels(); measureUI(); lastLabelPick = now; }
  drawLabels();
  if (now - lastHud > 250) {
    lastHud = now;
    const t = nav.target;
    const distToTarget = t ? nav.dist - (t.radiusPc || 0) : nav.dist;
    const D = new Date(simMs);
    $('#clock-date').textContent = D.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    $('#clock-time').textContent = D.toISOString().slice(11, 19) + ' UTC';
    $('#hud').innerHTML = `<b>${fmtDistPc(Math.max(distToTarget, 1e-15))}</b> from ${t ? t.name : '—'} &nbsp;·&nbsp; <b>${fmtDistPc(dSun || 1e-15)}</b> from Sun &nbsp;·&nbsp; ${Math.round(fps)} fps${gaia.points ? ` &nbsp;·&nbsp; Gaia ${fmt(gaia.points, 3)}` : ''}`;
    if (infoTarget?.body && $('#panel').classList.contains('hidden') === false && (currentTab === 'Distance' || currentTab === 'Orbit')) { currentInfo = infoTarget.info(); renderInfo(); }
  }
}

// ---------------------------------------------------------------- boot
async function boot() {
  status('Loading star catalogue…');
  await cat.loadCore();
  status('Building galaxy…');
  galaxy = buildGalaxy();
  farScene.add(galaxy.group);
  features = galaxyFeatures(galaxy.lmc, galaxy.smc);

  starMat = makeStarMaterial(bbTex); starMat.uniforms.uPixelRatio.value = DPR;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(cat.pos, 3));
  g.setAttribute('absmag', new THREE.BufferAttribute(cat.absmag, 1));
  g.setAttribute('teff', new THREE.BufferAttribute(cat.teff, 1));
  starPoints = new THREE.Points(g, starMat); starPoints.frustumCulled = false; starPoints.renderOrder = 3;
  farScene.add(starPoints);

  // exoplanet host markers
  const mp = [], mc = [];
  for (const s of cat.exo) { mp.push(...starPosPc(s.star)); const c = s.planets.length > 1 ? [0.45, 0.95, 0.65] : [0.4, 0.75, 1.0]; mc.push(...c); }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3)); mg.setAttribute('color', new THREE.Float32BufferAttribute(mc, 3));
  const mm = makeMarkerMaterial(); mm.uniforms.uPixelRatio.value = DPR; mm.uniforms.uFadeDist.value = markerFade();
  markers = new THREE.Points(mg, mm); markers.frustumCulled = false; markers.renderOrder = 4;
  farScene.add(markers);

  gaiaMat = makeStarMaterial(bbTex, { gaia: true }); gaiaMat.uniforms.uPixelRatio.value = DPR;
  const gg = new THREE.Group(); gg.renderOrder = 2; farScene.add(gg);
  gaia = new GaiaLOD(gaiaMat, gg);
  const hasGaia = await gaia.init();
  // the Gaia layer is optional (built offline); hide its switch when no tiles are deployed
  if (!hasGaia) $('#t-gaia').parentElement.style.display = 'none';

  solar = buildSolarSystem(bbTex);
  resize();
  status('Rendering the night sky…');
  await new Promise((r) => setTimeout(r, 0));
  buildSky();
  resize();
  setTarget(featureTarget(features[0]), true, false);
  nav.dist = nav.desired = 30000 * Math.max(1, (innerHeight / innerWidth) * 0.8);
  $('#loading').classList.add('done');
  requestAnimationFrame(frame);

  // deep-sky catalogue: small, loads in the background
  const dsoReady = dso.load().then((ok) => {
    if (!ok) { $('#t-dso').parentElement.style.display = 'none'; return; }
    dso.mesh.material.uniforms.uPixelRatio.value = PR; resize();
    farScene.add(dso.mesh);
  }).catch(() => { $('#t-dso').parentElement.style.display = 'none'; });
  // lazy: metadata, names, search index
  cat.loadMeta().then(async () => {
    await dsoReady;
    namedStars = [];
    for (let i = 1; i < cat.count; i++) {
      const m = cat.starMeta(i);
      if (!m) continue;
      if (m.proper || cat.exoByStar.has(i) || (m.bayer && parseFloat(m.mag) < 4.5)) namedStars.push(i);
    }
    searchEntries = [...solarIndex(), ...dsoIndex(), ...cat.index];
    $('#tagline').textContent = `${fmt(cat.count, 3)} stars · ${fmt(cat.exo.reduce((a, s) => a + s.planets.length, 0), 4)} exoplanets · real positions`;
    if (infoTarget) { currentInfo = infoTarget.info(); renderInfo(); }
  });
  window.__app = { dso, dsoTarget, galaxy: () => galaxy, renderer, nav, flyTo, starTarget, sunTarget, bodyTarget, featureTarget, getExoSystem, cat, solar: () => solar, search: (q) => searchIndex(searchEntries, q), choose, gaia: () => gaia, opts };
}
boot();

// the controls hint fades after a while or on first interaction
{
  const help = $('#help'); const hide = () => help.classList.add('gone');
  setTimeout(hide, 9000); canvas.addEventListener('pointerdown', () => setTimeout(hide, 2500), { once: true });
}
