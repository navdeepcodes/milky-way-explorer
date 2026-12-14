// Procedural Milky Way backdrop driven by measured structure:
//  - spiral arms: log-spiral fits from Reid et al. 2014 (ApJ 783, 130), maser parallaxes
//  - bar: half-length ~5 kpc, ~28° to the Sun–GC line, near end at positive longitude
//  - exponential disk scale length 2.6 kpc, thin-disk scale heights 100–300 pc
//  - Sun at R0 = 8.178 kpc, 20.8 pc above the plane
//  - LMC / SMC at their real galactic positions and distances
import * as THREE from 'three';
import { blackbodyRGB, DEG, GC_POS, R0_GC, radecToScene, Z_SUN as Z_SUN_PC } from './astro.js';
import { makeGalaxyMaterial, NOISE as NOISE_SRC } from './shaders.js';

function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// name, pitch deg, Rref kpc, beta_ref deg, beta range mapped by masers
export const ARMS = [
  { name: 'Scutum–Centaurus Arm', pitch: 19.8, R: 5.0, b: 27.6, range: [3, 101], w: 0.42, major: true },
  { name: 'Sagittarius–Carina Arm', pitch: 6.9, R: 6.6, b: 25.6, range: [-2, 68], w: 0.30, major: false },
  { name: 'Orion–Cygnus Arm (Local Arm)', pitch: 12.8, R: 8.4, b: 8.9, range: [-8, 27], w: 0.28, major: false, spur: true },
  { name: 'Perseus Arm', pitch: 9.4, R: 9.9, b: 14.2, range: [-21, 88], w: 0.38, major: true },
  { name: 'Norma–Outer Arm', pitch: 13.8, R: 13.0, b: 18.6, range: [-6, 56], w: 0.45, major: false },
];

export function armSpan(arm) {
  if (arm.spur) return [arm.range[0] - 12, arm.range[1] + 25];
  return arm.major ? [arm.range[0] - 110, arm.range[1] + 170] : [arm.range[0] - 50, arm.range[1] + 90];
}
function armR(arm, beta) {
  const t = Math.tan(arm.pitch * DEG), t0 = Math.tan(12 * DEG);
  const [b0, b1] = arm.range;
  if (beta < b0) return arm.R * Math.exp(-(b0 - arm.b) * DEG * t) * Math.exp(-(beta - b0) * DEG * t0);
  if (beta > b1) return arm.R * Math.exp(-(b1 - arm.b) * DEG * t) * Math.exp(-(beta - b1) * DEG * t0);
  return arm.R * Math.exp(-(beta - arm.b) * DEG * t);
}

// galactocentric (R kpc, beta deg, z pc) -> scene pc
export function gcToScene(Rkpc, betaDeg, zpc = 0) {
  const R = Rkpc * 1000, b = betaDeg * DEG;
  return [R0_GC - R * Math.cos(b), GC_POS[1] + zpc, -(R * Math.sin(b))];
}

export function armPoint(arm, beta) { return gcToScene(armR(arm, beta), beta); }

const col = (T, k = 1) => blackbodyRGB(T).map((c) => c * k);

export function buildGalaxy() {
  const r = rng(1234567);
  const gauss = () => { let u = 0, v = 0; while (u === 0) u = r(); v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const E = { pos: [], color: [], size: [], alpha: [] };
  const D = { pos: [], color: [], size: [], alpha: [] };
  const push = (B, p, c, s, a) => { B.pos.push(...p); B.color.push(...c); B.size.push(s); B.alpha.push(a); };

  // bar + bulge (old, K-giant dominated light)
  const barAng = 28 * DEG; const bx = [-Math.cos(barAng), Math.sin(barAng)];
  for (let i = 0; i < 45000; i++) {
    const along = gauss() * 1700, across = gauss() * 650, z = gauss() * 420 * (1 - Math.min(Math.abs(along) / 6000, 0.6));
    if (Math.abs(along) > 5200) continue;
    const gx = bx[0] * along - bx[1] * across, gy = bx[1] * along + bx[0] * across;
    const p = [GC_POS[0] + gx, GC_POS[1] + z, -gy];
    const T = 3900 + r() * 900;
    push(E, p, col(T, 1.0), 160 + r() * 200, 0.010);
  }
  // nuclear bulge core
  for (let i = 0; i < 9000; i++) {
    const rr = Math.abs(gauss()) * 420;
    const th = r() * Math.PI * 2, ph = Math.acos(2 * r() - 1);
    const p = [GC_POS[0] + rr * Math.sin(ph) * Math.cos(th), GC_POS[1] + rr * Math.cos(ph) * 0.7, rr * Math.sin(ph) * Math.sin(th)];
    push(E, p, col(4300, 1.0), 90 + r() * 100, 0.016);
  }
  // smooth exponential disk (mixed population)
  for (let i = 0; i < 90000; i++) {
    let R; do { R = -2.6 * Math.log(r() * r() + 1e-9) * 0.75 + 0.3; } while (R > 17 || R < 1.5);
    const beta = r() * 360;
    const z = gauss() * 280;
    const p = gcToScene(R, beta, z);
    const T = 4600 + r() * 2200;
    push(E, p, col(T, 0.9), 220 + r() * 160, 0.024 * Math.min(1, (R - 1.5) / 2));
  }
  // spiral arms: young blue-white populations, HII regions, dust lanes on the inner edge
  for (const arm of ARMS) {
    const span = armSpan(arm);
    const n = arm.spur ? 9000 : (arm.major ? 30000 : 20000);
    for (let i = 0; i < n; i++) {
      const beta = span[0] + r() * (span[1] - span[0]);
      const R = armR(arm, beta);
      if (R < 3.2 || R > 17) continue;
      const fall = Math.exp(-(R - 4) / 6);
      const dR = gauss() * arm.w;
      const z = gauss() * 110;
      const p = gcToScene(R + dR, beta + gauss() * 1.2, z);
      const T = 7000 + Math.pow(r(), 2) * 18000;
      push(E, p, col(T, 1.1), 120 + r() * 140, 0.05 * fall + 0.012);
      if (r() < 0.12) {         // HII regions: H-alpha + H-beta -> pink
        push(E, gcToScene(R + dR * 0.6, beta, gauss() * 60), [1.0, 0.32, 0.45], 50 + r() * 70, 0.18 * fall + 0.05);
      }
      if (r() < 0.75) {         // dust lanes, concentrated on the inner (concave) side of arms
        const pd = gcToScene(R - arm.w * 0.55 + gauss() * arm.w * 0.35, beta + gauss() * 1.5, gauss() * 95);
        // reddening: blue light absorbed more strongly than red; clumpy molecular clouds
        const clump = Math.pow(r(), 2.5);
        push(D, pd, [0.55, 0.70, 0.85], 90 + r() * 200, 0.05 * clump * (0.6 + 0.4 * fall));
      }
    }
  }
  // dust lanes along the bar's leading edges
  for (let i = 0; i < 6000; i++) {
    const s = r() < 0.5 ? -1 : 1, along = (r() * 2 - 1) * 4200, across = s * (500 + gauss() * 120);
    const gx = bx[0] * along - bx[1] * across, gy = bx[1] * along + bx[0] * across;
    push(D, [GC_POS[0] + gx, GC_POS[1] + gauss() * 40, -gy], [0.6, 0.75, 0.9], 120 + r() * 120, 0.02);
  }
  // general diffuse dust in the disk
  for (let i = 0; i < 25000; i++) {
    let R; do { R = -3.0 * Math.log(r() + 1e-9) + 2.5; } while (R > 15);
    const p = gcToScene(R, r() * 360, gauss() * 120);
    push(D, p, [0.55, 0.68, 0.85], 120 + r() * 240, 0.03 * Math.pow(r(), 2));
  }
  // nearby molecular clouds / dark nebulae (within ~1.5 kpc): these form the patchy
  // dark rifts seen across the Milky Way band from Earth (Great Rift, Coalsack…)
  for (let i = 0; i < 5000; i++) {
    const rr = 120 + Math.pow(r(), 0.7) * 1500, th = r() * Math.PI * 2;
    const cl = Math.pow(r(), 3);
    push(D, [rr * Math.cos(th), -Z_SUN_PC + gauss() * 45, rr * Math.sin(th)], [0.5, 0.65, 0.85], 25 + r() * 90, 0.35 * cl);
  }
  // Magellanic Clouds (l, b, d): LMC (280.47, -32.89, 49.6 kpc), SMC (302.80, -44.30, 62 kpc)
  const mc = (l, b, d, n, rad) => {
    const L = l * DEG, B = b * DEG;
    const c = [d * Math.cos(B) * Math.cos(L), d * Math.sin(B), -d * Math.cos(B) * Math.sin(L)];
    for (let i = 0; i < n; i++) {
      const p = [c[0] + gauss() * rad, c[1] + gauss() * rad * 0.5, c[2] + gauss() * rad];
      push(E, p, col(6000 + r() * 9000, 1.0), 120 + r() * 160, 0.05);
    }
    return c;
  };
  const lmc = mc(280.47, -32.89, 49600, 14000, 1300);
  const smc = mc(302.80, -44.30, 62000, 6000, 800);

  const mk = (B, dust) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(B.color, 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute(B.size, 1));
    g.setAttribute('alpha', new THREE.Float32BufferAttribute(B.alpha, 1));
    const pts = new THREE.Points(g, makeGalaxyMaterial({ dust }));
    pts.frustumCulled = false;
    return pts;
  };
  const group = new THREE.Group();
  const emission = mk(E, false), dust = mk(D, true);
  emission.renderOrder = 0; dust.renderOrder = 1;
  const disk = makeDiskPlane(); disk.renderOrder = -1;
  group.add(disk, emission, dust);
  return { group, emission, dust, disk, lmc, smc };
}

export function galaxyFeatures(lmc, smc) {
  const f = [
    { id: 'milkyway', name: 'Milky Way', kind: 'galaxy', pos: GC_POS, view: 30000 },
    { id: 'sgra', name: 'Galactic Centre (Sagittarius A*)', kind: 'feature', pos: GC_POS, view: 2500 },
    { id: 'lmc', name: 'Large Magellanic Cloud', kind: 'feature', pos: lmc, view: 9000 },
    { id: 'smc', name: 'Small Magellanic Cloud', kind: 'feature', pos: smc, view: 6000 },
  ];
  const labelBeta = { 'Scutum–Centaurus Arm': 70, 'Sagittarius–Carina Arm': 40, 'Orion–Cygnus Arm (Local Arm)': 18, 'Perseus Arm': 60, 'Norma–Outer Arm': 35 };
  for (const a of ARMS) {
    f.push({ id: 'arm-' + a.name, name: a.name, kind: 'arm', pos: armPoint(a, labelBeta[a.name]), view: a.spur ? 4000 : 14000, arm: a });
  }
  return f;
}

// Smooth analytic surface-brightness model of the disk, seen from outside.
function makeDiskPlane() {
  const SIZE = 44000;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const armU = ARMS.map((a) => { const sp = armSpan(a); return new THREE.Vector4(Math.log(a.R), a.b, Math.tan(a.pitch * DEG), a.w); });
  const armR = ARMS.map((a) => { const sp = armSpan(a); return new THREE.Vector4(a.range[0], a.range[1], sp[0], sp[1]); });
  const mat = new THREE.ShaderMaterial({
    uniforms: { uArmA: { value: armU }, uArmB: { value: armR }, uFade: { value: 1 }, uBB: { value: null } },
    vertexShader: /* glsl */`
      varying vec2 vP;
      void main(){ vP = vec2(position.x, -position.z) / 1000.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: /* glsl */`
      uniform vec4 uArmA[5]; uniform vec4 uArmB[5]; uniform float uFade;
      varying vec2 vP;
      ${NOISE_SRC}
      const float T0 = 0.21256; // tan 12 deg
      float lnArm(int i, float beta){
        vec4 A = uArmA[i]; vec4 B = uArmB[i];
        float lb = clamp(beta, B.x, B.y);
        float ln = A.x - (lb - A.y) * 0.0174533 * A.z;
        ln -= (beta - lb) * 0.0174533 * T0;
        return ln;
      }
      void main(){
        // galactocentric coordinates (kpc): u toward the Sun's side reversed
        float u = vP.x, w = vP.y;
        float R = length(vP);
        float beta = degrees(atan(w, -u));
        // exponential disk
        float disk = exp(-R / 2.6) * smoothstep(17.0, 12.0, R);
        float arms = 0.0, dust = 0.0;
        for (int i = 0; i < 5; i++) {
          for (int k = -1; k <= 1; k++) {
            float b = beta + float(k) * 360.0;
            if (b < uArmB[i].z || b > uArmB[i].w) continue;
            float taper = smoothstep(uArmB[i].z, uArmB[i].z + 40.0, b) * smoothstep(uArmB[i].w, uArmB[i].w - 40.0, b);
            float Ra = exp(lnArm(i, b));
            // fade arms smoothly where they wind into the bar or out of the disk
            // (a hard cut here left straight-edged seams beside the bulge)
            float rw = smoothstep(2.4, 4.0, Ra) * smoothstep(17.5, 15.0, Ra);
            if (rw <= 0.0) continue;
            float wd = uArmA[i].w * (1.0 + 0.04 * Ra);
            float d = R - Ra;
            arms += exp(-d*d / (2.0*wd*wd)) * taper * rw * exp(-(Ra - 4.0) / 7.0);
            float dd = d + wd * 0.6;
            dust += exp(-dd*dd / (2.0*0.09*wd*wd)) * taper * rw;
          }
        }
        // bar (28 deg to Sun-GC line, near end at +l)
        float ca = cos(radians(28.0)), sa = sin(radians(28.0));
        vec2 bx = vec2(-ca, sa);
        float along = dot(vP, bx), across = dot(vP, vec2(-bx.y, bx.x));
        float bar = exp(-pow(along/3.2, 2.0) - pow(across/1.05, 2.0));
        float bulge = exp(-R*R/(0.9*0.9));
        float n = snoise(vec3(vP * 1.3, 1.0)) * 0.5 + snoise(vec3(vP * 4.0, 2.0)) * 0.3 + snoise(vec3(vP*11.0, 3.0))*0.2;
        float clump = clamp(0.75 + 0.5 * n, 0.2, 1.6);
        float barDust = exp(-pow(along/3.6, 2.0)) * exp(-pow((abs(across) - 0.55)/0.16, 2.0));
        vec3 cOld = vec3(1.0, 0.78, 0.52), cDisk = vec3(1.0, 0.9, 0.78), cYoung = vec3(0.62, 0.75, 1.0);
        float fine = 0.8 + 0.4 * (snoise(vec3(vP * 28.0, 7.0)) * 0.6 + snoise(vec3(vP * 70.0, 9.0)) * 0.4);
        vec3 col = (cOld * (bar * 0.8 + bulge * 1.3) + cDisk * disk * 2.6 + cYoung * arms * 0.75 * clump) * fine;
        float hii = smoothstep(0.55, 0.9, snoise(vec3(vP * 6.0, 5.0))) * arms;
        col += vec3(1.0, 0.3, 0.45) * hii * 0.35;
        float fil = smoothstep(-0.2, 0.6, snoise(vec3(vP * 16.0, 4.0)));
        float ext = clamp(dust * 0.65 * (0.5 + 0.7 * n) * (0.6 + 0.8 * fil) + barDust * 0.4 * (0.5 + fil), 0.0, 0.85);
        col *= vec3(1.0) - ext * vec3(0.75, 0.82, 0.9);
        col *= smoothstep(22.0, 15.0, R);
        col = vec3(1.0) - exp(-col * 0.9);
        gl_FragColor = vec4(col * uFade, 1.0);
      }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(GC_POS[0], GC_POS[1], GC_POS[2]);
  m.frustumCulled = false;
  return m;
}
