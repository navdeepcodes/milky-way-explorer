// Deep-sky objects: nebulae, star clusters, galaxies and black-hole binaries at their
// measured 3D positions (public/data/dso.json, built by scripts/build_dso.py).
//
// Each object is drawn as a camera-facing sprite at its true physical size
// (distance × measured angular size) and on-sky orientation. Light profiles are
// generic per object type: they show where an object is, how big it is and what kind
// of thing it is — not its detailed appearance, which these catalogues do not record.
import * as THREE from 'three';
import { DEG, radecToScene } from './astro.js';

export const DSO_KINDS = {
  galaxy:     { code: 0, label: 'Galaxy',            plural: 'Galaxies' },
  globular:   { code: 1, label: 'Globular cluster',   plural: 'Globular clusters' },
  open:       { code: 2, label: 'Open cluster',       plural: 'Open clusters' },
  asterism:   { code: 2, label: 'Star cloud',         plural: 'Star clouds' },
  emission:   { code: 3, label: 'Emission nebula',    plural: 'Emission nebulae' },
  reflection: { code: 3, label: 'Reflection nebula',  plural: 'Reflection nebulae' },
  planetary:  { code: 4, label: 'Planetary nebula',   plural: 'Planetary nebulae' },
  snr:        { code: 5, label: 'Supernova remnant',  plural: 'Supernova remnants' },
  blackhole:  { code: 6, label: 'Black hole',         plural: 'Black holes' },
  dark:       { code: 7, label: 'Dark nebula',        plural: 'Dark nebulae' },
};
// Physical radius (pc) used only for drawing when the catalogue gives no angular size.
// Flagged in the info panel as "size not measured".
const TYPICAL_R = { galaxy: 3000, globular: 20, open: 4, asterism: 30, emission: 10, reflection: 2, planetary: 0.3, snr: 5, blackhole: 0.0005, dark: 3 };

export class DeepSky {
  constructor() { this.objects = []; this.mesh = null; this.byId = new Map(); }

  async load(url = 'data/dso.json') {
    const r = await fetch(url);
    if (!r.ok) return false;
    const j = await r.json();
    for (const o of j.objects) {
      o.pos = radecToScene(o.ra, o.dec, o.dist.pc);
      if (o.size) {
        const [a, b] = o.size;
        o.radiusPc = o.dist.pc * Math.tan((a / 60) * DEG / 2);
        o.axis = b && a ? Math.min(1, b / a) : 1;
        o.measured = true;
      } else { o.radiusPc = TYPICAL_R[o.kind] ?? 5; o.axis = 1; o.measured = false; }
      // objects with an everyday name are the ones people look for; label them first
      o.famous = !/^(M\d+|NGC \d+|IC \d+)$/.test(o.name) && !o.name.startsWith('NGC ') && !/^(Pal|Terzan|ESO|Djorg|FSR|BH|Liller|Pyxis|Eridanus|AM|Arp|Lynga|Ton|HP|UKS|Whiting|Crater|E \d|2MASS|Rup|Mercer|IC)/.test(o.name);
      this.byId.set(o.id, o);
    }
    this.objects = j.objects;
    this.build();
    return true;
  }

  build() {
    const N = this.objects.length;
    const quad = new THREE.PlaneGeometry(2, 2);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index; g.setAttribute('position', quad.getAttribute('position'));
    const center = new Float32Array(N * 3), shape = new Float32Array(N * 4), seed = new Float32Array(N), gain = new Float32Array(N);
    // celestial north in scene coordinates orients each sprite like the sky image
    const north = radecToScene(0, 90, 1);
    this.objects.forEach((o, i) => {
      center.set(o.pos, i * 3);
      shape.set([o.radiusPc, o.axis, (o.pa ?? 0) * DEG, DSO_KINDS[o.kind]?.code ?? 2], i * 4);
      seed[i] = (i * 0.6180339) % 1;
      gain[i] = brightness(o);
    });
    g.setAttribute('center', new THREE.InstancedBufferAttribute(center, 3));
    g.setAttribute('shape', new THREE.InstancedBufferAttribute(shape, 4));
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 1));
    g.setAttribute('gain', new THREE.InstancedBufferAttribute(gain, 1));
    g.instanceCount = N;
    this.mat = makeDsoMaterial(north);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
  }
}

// Galaxies span a huge range of surface brightness (a dwarf spheroidal is ~100x fainter per
// square arcsecond than a bright spiral). Scale each sprite by its mean surface brightness
// from the catalogue V magnitude and size; without both, draw it faint rather than guess.
function brightness(o) {
  if (o.kind !== 'galaxy') return 1;
  if (o.vmag == null || !o.size) return 0.12;
  const sb = o.vmag + 2.5 * Math.log10(Math.PI * o.size[0] * o.size[1] * 900);   // mag / arcsec^2
  return Math.min(1.6, Math.max(0.06, Math.pow(10, -0.4 * (sb - 22.5))));
}

function makeDsoMaterial(north) {
  return new THREE.ShaderMaterial({
    uniforms: { uNorth: { value: new THREE.Vector3(...north) }, uPx: { value: 800 }, uGain: { value: 1 }, uPixelRatio: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec3 center; attribute vec4 shape; attribute float seed, gain;
      uniform vec3 uNorth; uniform float uPx, uPixelRatio;
      varying vec2 vUv; varying float vKind, vAxis, vSeed, vFade, vMinPx, vGain;
      void main(){
        vGain = gain;
        vec4 mv = modelViewMatrix * vec4(center, 1.0);
        float d = length(mv.xyz);
        float R = shape.x;
        // apparent radius in pixels; tiny objects are held at a small minimum size and faded
        float rpx = R / max(d, 1e-9) * uPx;
        float minPx = 2.5 * uPixelRatio;
        float scale = max(R, minPx * d / uPx);
        vMinPx = clamp(rpx / minPx, 0.0, 1.0);
        // inside an object (or very near): fade out so it never fills the screen as fog
        vFade = smoothstep(0.6, 2.5, d / R);
        // orient the long axis by the position angle, measured from celestial north through east
        vec3 n = normalize((viewMatrix * vec4(uNorth, 0.0)).xyz);
        vec2 up = length(n.xy) > 1e-3 ? normalize(n.xy) : vec2(0.0, 1.0);
        vec2 east = vec2(-up.y, up.x);
        vec2 major = cos(shape.z) * up + sin(shape.z) * east;
        vec2 minor = vec2(-major.y, major.x);
        vec2 p = position.xy;
        mv.xy += (major * p.y + minor * p.x) * scale;
        vUv = vec2(p.x, p.y); vKind = shape.w; vAxis = shape.y; vSeed = seed;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uGain;
      varying vec2 vUv; varying float vKind, vAxis, vSeed, vFade, vMinPx, vGain;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
        return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
      float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++){ s += a * n2(p); p *= 2.03; a *= 0.5; } return s; }
      void main(){
        int k = int(vKind + 0.5);
        // minor axis squashed by the measured axis ratio
        vec2 q = vec2(vUv.x / max(vAxis, 0.08), vUv.y);
        float r = length(q);
        if (r > 1.0 && k != 6) discard;
        vec3 c = vec3(0.0); float edge = 1.0 - smoothstep(0.75, 1.0, r);
        vec2 sp = vUv * 3.0 + vSeed * 17.0;
        if (k == 0) {          // galaxy: exponential disk + warm central bulge
          c = (vec3(0.70, 0.75, 0.95) * exp(-r * 4.5) * 0.8 + vec3(1.0, 0.82, 0.6) * exp(-r * 16.0) * 1.3) * vGain;
        } else if (k == 1) {   // globular: very concentrated old (warm) stellar light
          c = vec3(1.0, 0.86, 0.66) * (exp(-r * 9.0) * 1.8 + exp(-r * 3.0) * 0.25);
        } else if (k == 2) {   // open cluster: faint diffuse halo (member stars come from the star catalogues)
          c = vec3(0.7, 0.8, 1.0) * exp(-r * 3.0) * 0.12;
        } else if (k == 3) {   // emission nebula: H-alpha red with teal [O III] near the core
          float f = fbm(sp); float f2 = fbm(sp * 2.1 + 5.0);
          float m = smoothstep(0.25, 0.85, f * (1.25 - r));
          c = (vec3(1.0, 0.32, 0.42) * m * 0.9 + vec3(0.35, 0.85, 0.85) * exp(-r * 4.0) * f2 * 0.35);
        } else if (k == 4) {   // planetary nebula: ionised shell around a hot white dwarf
          float f = 0.7 + 0.6 * fbm(sp * 1.3);
          float shell = exp(-pow((r - 0.6) / 0.2, 2.0));
          c = (vec3(0.42, 0.78, 0.74) * shell * 0.38 + vec3(0.95, 0.42, 0.4) * exp(-pow((r - 0.84) / 0.12, 2.0)) * 0.22) * f
            + vec3(0.55, 0.7, 0.85) * exp(-r * 3.5) * 0.12 + vec3(0.9, 0.95, 1.0) * exp(-r * 60.0) * 0.8;
        } else if (k == 5) {   // supernova remnant: thin filamentary shell
          float f = fbm(sp * 1.6);
          float shell = exp(-pow((r - 0.8) / 0.12, 2.0)) * (0.4 + f);
          c = vec3(1.0, 0.45, 0.5) * shell * 0.6 + vec3(0.45, 0.7, 1.0) * exp(-r * 2.5) * f * 0.25;
        } else if (k == 6) {   // black hole binary: no glow; drawn by the marker ring in the UI
          discard;
        } else { discard; }
        float a = edge * vFade * mix(0.35, 1.0, vMinPx) * uGain;
        gl_FragColor = vec4(c * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
}
