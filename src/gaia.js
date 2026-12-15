// Gaia DR3 sample streamed from an octree of binary tiles (level of detail by
// projected node size; lazily fetched, least-recently-used tiles evicted).
import * as THREE from 'three';

export class GaiaLOD {
  constructor(material, group) {
    this.material = material; this.group = group;
    this.nodes = new Map(); this.root = null; this.loaded = new Map(); this.inflight = 0;
    // point budget ~60% of the sample: keeps fanless laptops smooth at kpc distances
    this.budget = 260_000; this.points = 0; this.enabled = true; this.total = 0;
  }
  async init() {
    try {
      const r = await fetch('data/gaia/index.json');
      if (!r.ok) return false;
      const idx = await r.json();
      if (!idx.count) return false;              // placeholder index: no tiles deployed
      this.total = idx.count;
      for (const n of idx.nodes) this.nodes.set(n.n, n);
      this.root = this.nodes.get('r');
      return true;
    } catch { return false; }
  }
  update(camPc, frustumTest) {
    if (!this.root || !this.enabled) { this.group.visible = false; return; }
    this.group.visible = true;
    const want = [];
    const stack = [this.root];
    while (stack.length) {
      const n = stack.pop();
      const dx = camPc[0] - n.c[0], dy = camPc[1] - n.c[1], dz = camPc[2] - n.c[2];
      const d = Math.max(Math.hypot(dx, dy, dz) - n.h * 1.732, n.h * 0.05, 1e-3);
      const pri = n.h / d;
      if (n !== this.root && pri < 0.7) continue;
      if (n !== this.root && !frustumTest(n)) continue;
      want.push([pri, n]);
      for (const c of n.ch) stack.push(this.nodes.get(c));
    }
    want.sort((a, b) => b[0] - a[0]);
    let pts = 0; const keep = new Set();
    for (const [, n] of want) {
      if (pts + n.k > this.budget) break;
      pts += n.k; keep.add(n.n);
      const L = this.loaded.get(n.n);
      if (L) { L.used = performance.now(); L.obj.visible = true; }
      else if (this.inflight < 6 && !n.loading) this.load(n);
    }
    for (const [name, L] of this.loaded) {
      if (!keep.has(name)) {
        L.obj.visible = false;
        if (performance.now() - L.used > 20000) { this.group.remove(L.obj); L.obj.geometry.dispose(); this.loaded.delete(name); this.points -= L.n; }
      }
    }
  }
  async load(n) {
    n.loading = true; this.inflight++;
    try {
      const buf = await fetch(`data/gaia/${n.n}.bin`).then((r) => r.arrayBuffer());
      const f = new Float32Array(buf); const N = f.length / 5;
      const pos = new Float32Array(N * 3), mag = new Float32Array(N), teff = new Float32Array(N);
      for (let i = 0; i < N; i++) { pos[i * 3] = f[i * 5]; pos[i * 3 + 1] = f[i * 5 + 1]; pos[i * 3 + 2] = f[i * 5 + 2]; mag[i] = f[i * 5 + 3]; teff[i] = f[i * 5 + 4]; }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('absmag', new THREE.BufferAttribute(mag, 1));
      g.setAttribute('teff', new THREE.BufferAttribute(teff, 1));
      const obj = new THREE.Points(g, this.material); obj.frustumCulled = false;
      this.group.add(obj);
      this.loaded.set(n.n, { obj, n: N, used: performance.now(), pos, mag, teff });
      this.points += N;
    } finally { this.inflight--; n.loading = false; }
  }
  // iterate loaded visible stars (for picking)
  *visibleStars() {
    for (const L of this.loaded.values()) {
      if (!L.obj.visible) continue;
      for (let i = 0; i < L.n; i++) yield [L, i];
    }
  }
}
