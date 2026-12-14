// Star systems at true scale (units: AU, positions relative to the host star).
import * as THREE from 'three';
import { AU_KM, classifyPlanet, DEG, eqToScene, julianDate, orbitXY, PC_PER_AU, R_EARTH_KM, R_SUN_KM } from './astro.js';
import { makeAtmosphereMaterial, makeCoronaMaterial, makePlanetMaterial, makeRingMaterial, makeStarMaterial, makeStarSurfaceMaterial } from './shaders.js';
import { MOONS, moonGeoKm, PLANETS, planetOrbitAU, planetPosAU, poleVec, SUN } from './solar.js';

const texLoader = new THREE.TextureLoader();
const texCache = new Map();
function tex(name) {
  if (!name) return null;
  if (!texCache.has(name)) {
    const t = texLoader.load('textures/' + name);
    t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace;
    texCache.set(name, t);
  }
  return texCache.get(name);
}
const SPHERE = new THREE.SphereGeometry(1, 128, 64);
const ZEQ = eqToScene(0, 0, 1);
const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// IAU rotation: prime meridian angle W = W0 + Wd * days since J2000
const IAU_W = { sol: [84.176, 14.1844], mercury: [329.5469, 6.1385025], venus: [160.20, -1.4813688], earth: [190.147, 360.9856235],
  mars: [176.630, 350.89198226], jupiter: [284.95, 870.536], saturn: [38.90, 810.7939024], uranus: [203.81, -501.1600928],
  neptune: [249.978, 541.1397757], pluto: [302.695, 56.3625225], moon: [38.3213, 13.17635815] };

function hashSeed(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10000) / 100; }

// IAU: the prime meridian angle W is measured from Q, the ascending node of the
// body's equator on the ICRF equator, which lies at RA = alpha0 + 90 deg.
function bodyBasis(pole, Wdeg, out, poleRaDeg = null) {
  const p = v3(pole).normalize();
  let Q;
  if (poleRaDeg !== null) { const a = (poleRaDeg + 90) * DEG; Q = v3(eqToScene(Math.cos(a), Math.sin(a), 0)); }
  else { Q = new THREE.Vector3().crossVectors(v3(ZEQ), p); if (Q.lengthSq() < 1e-8) Q = v3(eqToScene(0, 1, 0)); }
  Q.addScaledVector(p, -Q.dot(p)).normalize();
  const W = Wdeg * DEG;
  const PQ = new THREE.Vector3().crossVectors(p, Q);
  const x = Q.clone().multiplyScalar(Math.cos(W)).addScaledVector(PQ, Math.sin(W));
  const y = new THREE.Vector3().crossVectors(p, x);
  return out.makeBasis(x, y, p);
}
function planeBasis(normal) {
  const n = v3(normal).normalize();
  const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const e1 = new THREE.Vector3().crossVectors(ref, n).normalize();
  const e2 = new THREE.Vector3().crossVectors(n, e1);
  return [e1, e2, n];
}

export class StarSystem {
  constructor({ id, name, hostIdx, hostPc, star, bbTex }) {
    this.id = id; this.name = name; this.hostIdx = hostIdx; this.hostPc = hostPc; this.star = star;
    this.bbTex = bbTex; this.group = new THREE.Group(); this.bodies = []; this.orbitLines = [];
    this.posAU = new Map();
    // host star
    const surf = makeStarSurfaceMaterial(bbTex, star.teff, star.texture ? tex(star.texture) : null);
    this.starMesh = new THREE.Mesh(SPHERE, surf);
    this.starMesh.scale.setScalar(star.radiusKm / AU_KM);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3));
    g.setAttribute('absmag', new THREE.Float32BufferAttribute([star.absmag], 1));
    g.setAttribute('teff', new THREE.Float32BufferAttribute([star.teff], 1));
    this.glowMat = makeStarMaterial(bbTex); this.glowMat.uniforms.uUnitPc.value = PC_PER_AU;
    this.glow = new THREE.Points(g, this.glowMat); this.glow.frustumCulled = false; this.glow.renderOrder = 5;
    this.coronaMat = makeCoronaMaterial(bbTex, star.teff);
    this.coronaMat.uniforms.uR.value = star.radiusKm / AU_KM;
    this.corona = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), this.coronaMat); this.corona.frustumCulled = false; this.corona.renderOrder = -1;
    this.starGroup = new THREE.Group(); this.starGroup.add(this.corona, this.starMesh, this.glow);
    this.group.add(this.starGroup);
    this.starObj = { id: id + ':star', name, type: 'star', system: this, radiusKm: star.radiusKm, info: star.info, starIdx: hostIdx };
    this.lightColor = new THREE.Vector3(1, 1, 1);
  }

  addBody(b) {
    b.system = this;
    const mat = makePlanetMaterial(this.bbTex, {
      kind: b.shader, map: tex(b.texture), night: tex(b.night), clouds: tex(b.clouds), color: b.procColor || [0.6, 0.6, 0.6],
      seed: hashSeed(b.name), atmosphere: b.atmosphere, teq: b.teq ?? 300, ring: b.rings ? tex(b.rings.texture) : null,
    });
    b.mesh = new THREE.Mesh(SPHERE, mat);
    b.mesh.scale.setScalar(b.radiusKm / AU_KM);
    b.mesh.matrixAutoUpdate = false;
    b.node = new THREE.Group(); b.node.add(b.mesh);
    if (b.atmosphere) {
      b.atmo = new THREE.Mesh(SPHERE, makeAtmosphereMaterial(b.atmosphere));
      b.atmo.scale.setScalar((b.radiusKm * (b.id === 'venus' || b.shader === 'gas' ? 1.02 : 1.035)) / AU_KM);
      b.node.add(b.atmo);
    }
    if (b.rings) {
      const ri = b.rings.inner / AU_KM, ro = b.rings.outer / AU_KM;
      const geo = new THREE.RingGeometry(ri, ro, 256, 1);
      b.ringMat = makeRingMaterial(tex(b.rings.texture));
      b.ringMat.uniforms.uInner.value = ri; b.ringMat.uniforms.uOuter.value = ro;
      b.ring = new THREE.Mesh(geo, b.ringMat); b.ring.matrixAutoUpdate = false;
      b.node.add(b.ring);
    }
    this.group.add(b.node);
    this.bodies.push(b);
    return b;
  }

  addOrbitLine(points, color, parent = null) {
    const g = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.38, depthWrite: false }));
    line.frustumCulled = false; line.userData.parent = parent;
    this.group.add(line); this.orbitLines.push(line);
    return line;
  }

  // positions of all bodies (AU, relative to host) at time ms
  computePositions(ms) {
    for (const b of this.bodies) {
      const local = b.orbit(ms);
      if (b.parentBody) {
        const pp = this.posAU.get(b.parentBody.id);
        this.posAU.set(b.id, [pp[0] + local[0], pp[1] + local[1], pp[2] + local[2]]);
      } else this.posAU.set(b.id, local);
    }
  }

  bodyPosPc(b, ms) {
    this.computePositions(ms);
    const p = this.posAU.get(b.id);
    return [this.hostPc[0] + p[0] * PC_PER_AU, this.hostPc[1] + p[1] * PC_PER_AU, this.hostPc[2] + p[2] * PC_PER_AU];
  }

  // camRelAU: camera position relative to host, in AU (double precision)
  update(ms, camRelAU, opts) {
    this.computePositions(ms);
    const off = [-camRelAU[0], -camRelAU[1], -camRelAU[2]];
    this.starGroup.position.set(off[0], off[1], off[2]);
    this.starMesh.material.uniforms.uTime.value = ms / 1000 % 100000;
    // Like a solar filter: as the disk grows on screen, lower exposure so the
    // photosphere (limb darkening, granulation) stays readable instead of clipping
    // to white, and fade the point-spread glow, which only stands in for an
    // unresolved disk.
    const dAU = Math.hypot(camRelAU[0], camRelAU[1], camRelAU[2]);
    const ang = Math.asin(Math.min(1, (this.star.radiusKm / AU_KM) / Math.max(dAU, 1e-12)));
    const su = this.starMesh.material.uniforms;
    const near = THREE.MathUtils.smoothstep(ang, 0.01, 0.25);
    // far: a dazzling white disc that blooms; near: filtered so the photosphere reads
    su.uExposure.value = 2.4 + (1.0 - 2.4) * near;
    su.uFilter.value = near;
    this.coronaMat.uniforms.uTime.value = ms / 1000 % 100000;
    this.coronaMat.uniforms.uIntensity.value = 0.9 - 0.3 * near;
    su.uDetail.value = THREE.MathUtils.smoothstep(ang, 0.15, 0.6);
    this.glowMat.uniforms.uOpacity.value = 1 - THREE.MathUtils.smoothstep(ang, 0.004, 0.05);
    const days = julianDate(ms) - 2451545.0;
    if (this.star.pole) {
      const w = IAU_W.sol; bodyBasis(poleVec(this.star.pole), w[0] + w[1] * days, this.starMesh.matrix, this.star.pole[0]);
      this.starMesh.matrix.scale(new THREE.Vector3().setScalar(this.star.radiusKm / AU_KM)); this.starMesh.matrixAutoUpdate = false;
    }
    const lightPos = new THREE.Vector3(off[0], off[1], off[2]);
    for (const b of this.bodies) {
      const p = this.posAU.get(b.id);
      const rel = [p[0] + off[0], p[1] + off[1], p[2] + off[2]];
      b.node.position.set(rel[0], rel[1], rel[2]);
      b.node.updateMatrix();
      // orientation
      const M = b.mesh.matrix;
      if (b.pole && IAU_W[b.id]) { const w = IAU_W[b.id]; bodyBasis(b.pole, w[0] + w[1] * days, M, b.poleRa ?? null); }
      else if (b.parentBody) {   // tidally locked: +x faces the parent
        const pp = this.posAU.get(b.parentBody.id);
        const toP = new THREE.Vector3(pp[0] - p[0], pp[1] - p[1], pp[2] - p[2]).normalize();
        const n = b.planeN || new THREE.Vector3(0, 1, 0);
        const y = new THREE.Vector3().crossVectors(n, toP).normalize();
        M.makeBasis(toP, y, new THREE.Vector3().crossVectors(toP, y));
      } else if (b.pole) {
        bodyBasis(b.pole, (b.spinDeg || 0) * days, M);
      }
      M.scale(new THREE.Vector3().setScalar(b.radiusKm / AU_KM));
      const u = b.mesh.material.uniforms;
      u.uLightPos.value.copy(lightPos); u.uLightColor.value.copy(this.lightColor);
      u.uCloudRot.value = (days * 0.15) % 1;
      if (b.atmo) b.atmo.material.uniforms.uLightPos.value.copy(lightPos);
      if (b.ring) {
        const R = new THREE.Matrix4().extractRotation(M);
        b.ring.matrix.copy(R);
        b.ringMat.uniforms.uLightPos.value.copy(lightPos);
        b.ringMat.uniforms.uPlanet.value.set(rel[0], rel[1], rel[2], b.radiusKm / AU_KM);
        const rn = new THREE.Vector3(0, 0, 1).applyMatrix4(R);
        u.uRing.value.set(rel[0], rel[1], rel[2], b.rings.inner / AU_KM); u.uRingNormal.value.copy(rn);
      }
    }
    for (const L of this.orbitLines) {
      const par = L.userData.parent;
      if (par) { const pp = this.posAU.get(par.id); L.position.set(pp[0] + off[0], pp[1] + off[1], pp[2] + off[2]); }
      else L.position.set(off[0], off[1], off[2]);
      L.visible = opts.orbits;
    }
  }

  dispose() {
    this.group.traverse((o) => { if (o.geometry && o.geometry !== SPHERE) o.geometry.dispose(); if (o.material) o.material.dispose?.(); });
  }
}

// ---------------------------------------------------------------------------
export function buildSolarSystem(bbTex) {
  const sys = new StarSystem({ id: 'sol', name: 'Solar System', hostIdx: 0, hostPc: [0, 0, 0], bbTex,
    star: { ...SUN, teff: SUN.teff, radiusKm: SUN.radiusKm, absmag: SUN.absmag, texture: SUN.texture, pole: SUN.pole } });
  sys.starObj.name = 'Sun'; sys.starObj.solar = SUN;
  const byId = {};
  const now = Date.now();
  for (const p of PLANETS) {
    const b = sys.addBody({ ...p, type: 'planet', pole: poleVec(p.pole), poleRa: p.pole[0], orbit: (ms) => planetPosAU(p, ms), data: p });
    byId[p.id] = b;
    sys.addOrbitLine(planetOrbitAU(p, now), p.dwarf ? 0x8899aa : 0x6fa8dc);
  }
  for (const m of MOONS) {
    const parent = byId[m.parent];
    const aAU = m.aKm / AU_KM;
    let orbit, line;
    if (m.id === 'moon') {
      orbit = (ms) => moonGeoKm(ms).map((v) => v / AU_KM);
      const pts = []; for (let i = 0; i <= 160; i++) pts.push(orbit(now + (i / 160) * 27.55 * 86400000));
      line = pts;
    } else {
      const [e1, e2, n] = planeBasis(parent.pole);
      const retro = m.periodD < 0 ? -1 : 1; const P = Math.abs(m.periodD) * 86400000;
      const ph = hashSeed(m.name) * 0.0628;
      orbit = (ms) => { const th = retro * (2 * Math.PI * ((ms / P) % 1)) + ph; return [aAU * (Math.cos(th) * e1.x + Math.sin(th) * e2.x), aAU * (Math.cos(th) * e1.y + Math.sin(th) * e2.y), aAU * (Math.cos(th) * e1.z + Math.sin(th) * e2.z)]; };
      line = []; for (let i = 0; i <= 128; i++) { const th = (i / 128) * Math.PI * 2; line.push([aAU * (Math.cos(th) * e1.x + Math.sin(th) * e2.x), aAU * (Math.cos(th) * e1.y + Math.sin(th) * e2.y), aAU * (Math.cos(th) * e1.z + Math.sin(th) * e2.z)]); }
      m.planeN = n;
    }
    const b = sys.addBody({ ...m, type: 'moon', parentBody: parent, orbit, data: m, planeN: m.planeN,
      pole: m.id === 'moon' ? poleVec([269.9949, 66.5392]) : null, poleRa: m.id === 'moon' ? 269.9949 : null });
    sys.addOrbitLine(line, 0x7f8c99, parent);
  }
  return sys;
}

// Exoplanet system from NASA Exoplanet Archive composite parameters
export function buildExoSystem(exo, hostPc, starAbsmag, starTeff, bbTex, name) {
  const st = exo.st;
  const teff = st.st_teff || starTeff || 5000;
  let rSun = st.st_rad;
  if (!rSun) { const L = Math.pow(10, -0.4 * (starAbsmag - 4.83)); rSun = Math.sqrt(L) / Math.pow(teff / 5772, 2); }
  const mSun = st.st_mass || Math.pow(rSun, 1.25);
  const sys = new StarSystem({ id: 'exo:' + exo.host, name: exo.host + ' system', hostIdx: exo.star, hostPc, bbTex,
    star: { teff, radiusKm: rSun * R_SUN_KM, absmag: starAbsmag } });
  sys.starObj.name = name || exo.host; sys.starObj.exo = exo;
  // orbit plane orientation relative to our line of sight
  const los = new THREE.Vector3(...hostPc).normalize();
  const northEq = new THREE.Vector3(...ZEQ);
  const skyN = northEq.clone().addScaledVector(los, -northEq.dot(los)).normalize();
  const skyE = new THREE.Vector3().crossVectors(skyN, los).normalize();
  for (const pl of exo.planets) {
    const est = {};
    let a = pl.pl_orbsmax;
    if (!a && pl.pl_orbper) { a = Math.cbrt(mSun * Math.pow(pl.pl_orbper / 365.25, 2)); est.a = true; }
    if (!a) a = 0.05;
    let r = pl.pl_rade;
    if (!r && pl.pl_bmasse) {
      const M = pl.pl_bmasse; r = M < 2 ? Math.pow(M, 0.279) : M < 130 ? 0.808 * Math.pow(M, 0.589) : 17.7 * Math.pow(M, -0.044) * 0.9; est.r = true;
    }
    if (!r) { r = 1; est.r = true; }
    let teq = pl.pl_eqt;
    if (!teq) { teq = teff * Math.sqrt((rSun * R_SUN_KM / AU_KM) / (2 * a)) * Math.pow(0.7, 0.25); est.teq = true; }
    const cls = classifyPlanet(r, teq);
    const inc = (pl.pl_orbincl ?? (pl.discoverymethod === 'Transit' ? 89.5 : 60)) * DEG;
    // orbit normal: tilted by inclination from the line of sight (i = 90° -> edge-on)
    const normal = los.clone().multiplyScalar(-Math.cos(inc)).addScaledVector(skyN, Math.sin(inc)).normalize();
    const e1 = skyE.clone(); const e2 = new THREE.Vector3().crossVectors(normal, e1).normalize();
    const e = Math.min(pl.pl_orbeccen || 0, 0.95);
    const P = (pl.pl_orbper || 365.25 * Math.sqrt(a ** 3 / mSun)) * 86400000;
    const ph = hashSeed(pl.pl_name) / 100;
    const orbit = (ms) => {
      const M = 2 * Math.PI * (((ms / P) + ph) % 1);
      const [x, y] = orbitXY(M, e);
      return [a * (x * e1.x + y * e2.x), a * (x * e1.y + y * e2.y), a * (x * e1.z + y * e2.z)];
    };
    const line = []; for (let i = 0; i <= 192; i++) { const E = (i / 192) * Math.PI * 2; const x = Math.cos(E) - e, y = Math.sqrt(1 - e * e) * Math.sin(E); line.push([a * (x * e1.x + y * e2.x), a * (x * e1.y + y * e2.y), a * (x * e1.z + y * e2.z)]); }
    const kindToShader = { lava: 'lava', barren: 'rocky', temperate: 'temperate', icy: 'icy', subneptune: 'subneptune', icegiant: 'ice', hotjupiter: 'hotjupiter', warmjupiter: 'warmjupiter', jupiter: 'gas' };
    const iceCol = teq < 120 ? [0.38, 0.55, 0.85] : [0.55, 0.78, 0.86];
    const rockCol = teq > 400 ? [0.45, 0.38, 0.33] : [0.55, 0.5, 0.45];
    const atmo = { temperate: [0.35, 0.55, 1.0], subneptune: [0.6, 0.8, 1.0], icegiant: [0.45, 0.65, 1.0], jupiter: [0.9, 0.8, 0.7], warmjupiter: [0.7, 0.8, 1.0], hotjupiter: [0.9, 0.4, 0.2] }[cls.kind] || null;
    sys.addBody({
      id: pl.pl_name, name: pl.pl_name, type: 'exoplanet', radiusKm: r * R_EARTH_KM, shader: kindToShader[cls.kind],
      procColor: cls.kind === 'icegiant' ? iceCol : rockCol, atmosphere: atmo, teq, orbit, pole: normal.toArray(), spinDeg: 360 / Math.max(0.3, (pl.pl_orbper || 10)),
      data: { ...pl, a, r, teq, cls, est, inc: inc / DEG, hostTeff: teff, hostR: rSun, hostM: mSun },
    });
    sys.addOrbitLine(line, cls.kind === 'temperate' ? 0x7fd98f : 0x6fa8dc);
  }
  // habitable zone (Kopparapu et al. 2013 conservative limits, approx.)
  const L = st.st_lum != null ? Math.pow(10, st.st_lum) : Math.pow(rSun, 2) * Math.pow(teff / 5772, 4);
  sys.hz = [Math.sqrt(L / 1.1), Math.sqrt(L / 0.36)];
  const n = new THREE.Vector3(...(sys.bodies[0]?.pole || [0, 1, 0]));
  const [h1, h2] = planeBasis(n.toArray());
  for (const rr of sys.hz) {
    const pts = []; for (let i = 0; i <= 128; i++) { const t = (i / 128) * Math.PI * 2; pts.push([rr * (Math.cos(t) * h1.x + Math.sin(t) * h2.x), rr * (Math.cos(t) * h1.y + Math.sin(t) * h2.y), rr * (Math.cos(t) * h1.z + Math.sin(t) * h2.z)]); }
    const l = sys.addOrbitLine(pts, 0x2e7d32); l.material.opacity = 0.5;
  }
  return sys;
}
