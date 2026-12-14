// HDR post-processing: physically-motivated bloom (mip-chain, 13-tap
// downsample / 3x3 tent upsample, as in Jimenez 2014 "Next-Gen Post Processing
// in Call of Duty"), then filmic tone mapping, vignette and grain.
import * as THREE from 'three';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const DOWN = /* glsl */`
  uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst, uThreshold, uKnee; varying vec2 vUv;
  vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel).rgb; }
  float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  // Karis average on the first pass kills single-pixel fireflies from star cores
  vec3 kw(vec3 c){ return c / (1.0 + lum(c)); }
  void main(){
    vec3 a=s(vec2(-2,2)), b=s(vec2(0,2)), c=s(vec2(2,2));
    vec3 d=s(vec2(-2,0)), e=s(vec2(0,0)), f=s(vec2(2,0));
    vec3 g=s(vec2(-2,-2)), h=s(vec2(0,-2)), i=s(vec2(2,-2));
    vec3 j=s(vec2(-1,1)), k=s(vec2(1,1)), l=s(vec2(-1,-1)), m=s(vec2(1,-1));
    vec3 o;
    if (uFirst > 0.5) {
      vec3 g0 = (kw(a)+kw(b)+kw(d)+kw(e)) * 0.125 * 0.25 + (kw(b)+kw(c)+kw(e)+kw(f)) * 0.125 * 0.25
              + (kw(d)+kw(e)+kw(g)+kw(h)) * 0.125 * 0.25 + (kw(e)+kw(f)+kw(h)+kw(i)) * 0.125 * 0.25
              + (kw(j)+kw(k)+kw(l)+kw(m)) * 0.5 * 0.25;
      o = g0 / max(1.0 - lum(g0), 1e-3);
      // soft threshold: only light brighter than ~display white blooms strongly
      float br = lum(o);
      float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
      rq = rq * rq / (4.0 * uKnee + 1e-5);
      o *= max(rq, br - uThreshold) / max(br, 1e-5);
    } else {
      o = e*0.125 + (a+c+g+i)*0.03125 + (b+d+f+h)*0.0625 + (j+k+l+m)*0.125;
    }
    gl_FragColor = vec4(max(o, 0.0), 1.0);
  }`;

const UP = /* glsl */`
  uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uRadius; varying vec2 vUv;
  vec3 s(vec2 o){ return texture2D(tSrc, vUv + o * uTexel * uRadius).rgb; }
  void main(){
    vec3 o = s(vec2(0,0))*4.0 + (s(vec2(-1,0))+s(vec2(1,0))+s(vec2(0,-1))+s(vec2(0,1)))*2.0
           + s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1));
    gl_FragColor = vec4(o / 16.0, 1.0);
  }`;

const FINAL = /* glsl */`
  uniform sampler2D tSrc, tBloom; uniform float uBloom, uExposure, uTime, uVignette; uniform vec2 uRes; varying vec2 vUv;
  // soft knee: values below k pass through untouched (keeps faint galaxy light
  // linear), highlights roll off smoothly toward white
  vec3 knee(vec3 c){ const float k = 0.72; vec3 o = k + (1.0 - k) * (1.0 - exp(-(c - k) / (1.0 - k))); return mix(c, o, step(k, c)); }
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
  void main(){
    vec3 c = max(texture2D(tSrc, vUv).rgb, 0.0);
    vec3 b = texture2D(tBloom, vUv).rgb;
    c = (c + b * uBloom) * uExposure;
    // highlights desaturate toward white as they clip, like film / a real sensor
    float L = max(c.r, max(c.g, c.b));
    c = mix(c, vec3(L), smoothstep(1.2, 6.0, L) * 0.85);
    c = knee(c);
    // lens vignette (cos^4 falloff, mild)
    vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0);
    c *= mix(1.0, pow(max(0.0, 1.0 - dot(q, q) * 0.55), 2.0), uVignette);
    // dither to kill 8-bit banding in the galaxy gradients
    c += (hash(vUv * uRes) - 0.5) / 255.0;
    gl_FragColor = vec4(c, 1.0);
  }`;

export class PostFX {
  constructor(renderer, levels = 6) {
    this.r = renderer; this.levels = levels;
    this.scene = new THREE.Scene(); this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.scene.add(this.quad);
    const mk = (frag, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
    this.down = mk(DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 }, uThreshold: { value: 1.1 }, uKnee: { value: 0.5 } });
    this.up = mk(UP, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 1.0 } });
    this.up.blending = THREE.AdditiveBlending; this.up.transparent = true;
    this.final = mk(FINAL, { tSrc: { value: null }, tBloom: { value: null }, uBloom: { value: 0.45 }, uExposure: { value: 1.0 },
      uTime: { value: 0 }, uVignette: { value: 1.0 }, uRes: { value: new THREE.Vector2(1, 1) } });
    this.mips = [];
    for (let i = 0; i < levels; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));
  }
  setSize(w, h) {
    let mw = Math.max(1, w >> 1), mh = Math.max(1, h >> 1);
    for (const m of this.mips) { m.setSize(mw, mh); mw = Math.max(1, mw >> 1); mh = Math.max(1, mh >> 1); }
    this.final.uniforms.uRes.value.set(w, h);
  }
  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  render(src, time) {
    const r = this.r, prevAuto = r.autoClear; r.autoClear = false;
    // downsample chain
    let prev = src;
    for (let i = 0; i < this.levels; i++) {
      const u = this.down.uniforms; u.tSrc.value = prev.texture; u.uFirst.value = i === 0 ? 1 : 0;
      u.uTexel.value.set(1 / prev.width, 1 / prev.height);
      r.setRenderTarget(this.mips[i]); r.clear(true, false, false);
      this.pass(this.down, this.mips[i]); prev = this.mips[i];
    }
    // upsample, accumulating into each larger mip
    for (let i = this.levels - 1; i > 0; i--) {
      const u = this.up.uniforms; u.tSrc.value = this.mips[i].texture; u.uTexel.value.set(1 / this.mips[i].width, 1 / this.mips[i].height);
      this.pass(this.up, this.mips[i - 1]);
    }
    const f = this.final.uniforms; f.tSrc.value = src.texture; f.tBloom.value = this.mips[0].texture; f.uTime.value = time % 100;
    this.pass(this.final, null);
    r.autoClear = prevAuto;
  }
}
