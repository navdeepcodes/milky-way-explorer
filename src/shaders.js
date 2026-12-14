import * as THREE from 'three';
import { TEFF_MIN_LOG, TEFF_MAX_LOG } from './astro.js';

// 3D simplex noise (Ashima Arts / Ian McEwan, MIT licence)
export const NOISE = /* glsl */`
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<6;i++){ s+=a*snoise(p); p*=2.03; a*=0.5; } return s; }
float fbm3(vec3 p){ float a=0.5, s=0.0; for(int i=0;i<3;i++){ s+=a*snoise(p); p*=2.03; a*=0.5; } return s; }
`;

const BB = /* glsl */`
uniform sampler2D uBB;
vec3 bbColor(float teff){
  float u = clamp((log(max(teff,1000.0))/2.302585 - ${TEFF_MIN_LOG.toFixed(4)}) / ${(TEFF_MAX_LOG - TEFF_MIN_LOG).toFixed(5)}, 0.0, 1.0);
  return texture2D(uBB, vec2(u, 0.5)).rgb;
}`;

// ---------------------------------------------------------------------------
// Stars as point-spread functions. Apparent magnitude from absolute magnitude
// and true distance; light per star scales as 10^(-0.4 m).
export function makeStarMaterial(bbTex, { gaia = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uBB: { value: bbTex },
      uMagLimit: { value: 8.0 },
      uPixelRatio: { value: 1 },
      uUnitPc: { value: 1.0 },          // scene units -> parsecs
      uHidePos: { value: new THREE.Vector3(1e9, 0, 0) },
      uHideR: { value: 0.0 },
      uBoost: { value: gaia ? 6.6 : 0.0 }, // mags of representative boost (Gaia sample)
      uOpacity: { value: 1.0 },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      attribute float absmag; attribute float teff;
      uniform float uMagLimit, uPixelRatio, uUnitPc, uHideR, uBoost;
      uniform vec3 uHidePos;
      varying vec3 vColor; varying float vI; varying float vHalo;
      ${BB}
      void main(){
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 wp = (modelMatrix * vec4(position,1.0)).xyz;
        float d = max(length(mv.xyz) * uUnitPc, 1e-9);
        float m = absmag + 5.0 * (log(d)/2.302585 - 1.0);
        m -= uBoost * smoothstep(30.0, 1500.0, d);
        float f = pow(10.0, -0.4 * (m - uMagLimit));
        float size = 2.2 * pow(max(f, 1.0), 0.22);
        vI = min(f, 1.0);
        vHalo = clamp(log(max(f,1.0))/2.302585 / 6.0, 0.0, 1.0);
        if (length(wp - uHidePos) < uHideR) vI = 0.0;
        if (vI < 0.004) { gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize = 0.0; return; }
        vColor = bbColor(teff);
        gl_PointSize = min(size, 90.0) * uPixelRatio;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <logdepthbuf_pars_fragment>
      uniform float uOpacity;
      varying vec3 vColor; varying float vI; varying float vHalo;
      void main(){
        vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0;
        if (r > 1.0) discard;
        #include <logdepthbuf_fragment>
        float core = exp(-r*r*10.0);
        float halo = vHalo * exp(-r*4.0) * 0.35;
        float a = (core + halo) * vI * uOpacity;
        gl_FragColor = vec4(vColor * a, 1.0);
      }`,
    transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
  });
}

// ---------------------------------------------------------------------------
// Galaxy backdrop: emission particles (surface brightness preserving) and dust.
export function makeGalaxyMaterial({ dust = false } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uPixelScale: { value: 800 }, uPixelRatio: { value: 1 }, uGain: { value: 1.0 }, uMaxPs: { value: 110.0 } },
    vertexShader: /* glsl */`
      attribute vec3 color; attribute float size; attribute float alpha;
      uniform float uPixelScale, uPixelRatio, uGain, uMaxPs;
      varying vec3 vColor; varying float vA;
      void main(){
        vec4 mv = modelViewMatrix * vec4(position,1.0);
        float d = length(mv.xyz);
        float ps = size * uPixelScale / max(d, 1e-3);
        float a = alpha * uGain;
        a *= smoothstep(size * 1.2, size * 5.0, d);    // dissolve when flying through
        if (ps < 1.5) { a *= (ps*ps)/(2.25); ps = 1.5; }
        a *= 1.0 - smoothstep(uMaxPs * 0.6, uMaxPs, ps);   // very close sprites: drop (fill-rate), far band dominates
        vColor = color; vA = a;
        if (a < 0.0005) { gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize = 0.0; return; }
        gl_PointSize = ps * uPixelRatio;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: dust ? /* glsl */`
      varying vec3 vColor; varying float vA;
      void main(){ vec2 c = gl_PointCoord-0.5; float r2 = dot(c,c)*4.0; if(r2>1.0) discard;
        float g = exp(-r2*3.0) * vA; gl_FragColor = vec4(vColor * g, 1.0); }`
      : /* glsl */`
      varying vec3 vColor; varying float vA;
      void main(){ vec2 c = gl_PointCoord-0.5; float r2 = dot(c,c)*4.0; if(r2>1.0) discard;
        float g = exp(-r2*4.0) * vA; gl_FragColor = vec4(vColor * g, 1.0); }`,
    transparent: true, depthWrite: false, depthTest: false,
    blending: dust ? THREE.CustomBlending : THREE.AdditiveBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: dust ? THREE.ZeroFactor : THREE.OneFactor,
    blendDst: dust ? THREE.OneMinusSrcColorFactor : THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
}

// ---------------------------------------------------------------------------
// Stellar surface: limb darkening + granulation, colour from Teff.
export function makeStarSurfaceMaterial(bbTex, teff, tex = null) {
  return new THREE.ShaderMaterial({
    uniforms: { uBB: { value: bbTex }, uTeff: { value: teff }, uTime: { value: 0 }, uMap: { value: tex }, uHasMap: { value: tex ? 1 : 0 },
      uExposure: { value: 2.2 }, uDetail: { value: 0 }, uFilter: { value: 0 }, uSeed: { value: (teff * 0.137) % 17 } },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vN; varying vec3 vP; varying vec3 vView;
      void main(){ vP = position; vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position,1.0); vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <logdepthbuf_pars_fragment>
      uniform float uTeff, uTime, uHasMap, uExposure, uDetail, uFilter, uSeed; uniform sampler2D uMap;
      varying vec3 vN; varying vec3 vP; varying vec3 vView;
      ${BB}
      ${NOISE}
      vec3 h3(vec3 p){ p = vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6)));
        return fract(sin(p)*43758.5453); }
      // Worley F1/F2: convection cells with dark intergranular lanes
      vec2 worley(vec3 p, float t){
        vec3 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
        for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) for (int z=-1;z<=1;z++){
          vec3 g = vec3(x,y,z); vec3 o = h3(i+g); o = 0.5 + 0.45*sin(t + 6.2831*o);
          vec3 r = g + o - f; float d = dot(r,r);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
        return vec2(sqrt(d1), sqrt(d2));
      }
      void main(){
        #include <logdepthbuf_fragment>
        float mu = clamp(dot(normalize(vN), normalize(vView)), 0.0, 1.0);
        vec3 p = normalize(vP);
        // Neckel & Labs-style limb darkening (5th order fit, ~550 nm)
        float u = mu;
        float ld = 0.30505 + 1.13123*u - 0.78604*u*u + 0.40560*u*u*u + 0.02297*u*u*u*u - 0.07880*u*u*u*u*u;
        // supergranulation and large-scale mottling
        float sg = snoise(p*18.0 + uSeed) * 0.5 + snoise(p*45.0 - uSeed) * 0.3;
        float I = 1.0 + 0.035 * sg;
        // sunspots: rare, latitude-belted, umbra + penumbra
        float lat = abs(p.z);
        float belt = smoothstep(0.05, 0.18, lat) * (1.0 - smoothstep(0.45, 0.6, lat));
        float sp = snoise(p*7.0 + vec3(uSeed, 0.0, uSeed*0.3)) + 0.35*snoise(p*23.0 + uSeed);
        float spot = belt * smoothstep(0.78, 0.98, sp);
        float umbra = belt * smoothstep(1.0, 1.12, sp);
        // faculae: bright patches near spots, visible toward the limb
        float fac = belt * smoothstep(0.45, 0.8, sp) * (1.0 - spot) * pow(1.0 - mu, 1.5) * 0.9;
        if (uHasMap > 0.5) {
          vec2 uv = vec2(0.5 + atan(p.y, p.x)/6.2831853, 0.5 + asin(clamp(p.z,-1.0,1.0))/3.14159265);
          float l = dot(texture2D(uMap, uv).rgb, vec3(0.3,0.5,0.2));
          I *= 0.82 + 0.3 * l;
        }
        // granulation (~1,500 km cells => ~3,000 across the disk); resolved only up close
        // domain-warp so cells are irregular, not a polygon mesh
        vec3 q = p * 420.0; q += 0.55 * vec3(snoise(p*300.0), snoise(p*300.0 + 7.1), snoise(p*300.0 + 13.7));
        vec2 w = worley(q, uTime * 0.05);
        float edge = w.y - w.x;
        float cell = pow(smoothstep(0.0, 0.55, edge), 0.6);           // rounded bright tops
        float lane = 1.0 - smoothstep(0.0, 0.12, edge);               // thin dark lanes
        float cv = h3(floor(q + 0.5)).x;                               // per-cell brightness scatter
        float gran = 0.84 + 0.2 * cell * (0.8 + 0.4 * cv) - 0.16 * lane + 0.04 * snoise(p*1800.0);
        vec2 w2 = worley(p * 150.0 + 0.4*vec3(snoise(p*90.0)), uTime * 0.03 + 3.0);
        float meso = mix(0.94, 1.02, smoothstep(0.0, 0.4, w2.y - w2.x));
        I *= mix(1.0, gran * meso, uDetail) * mix(1.0, 0.985 + 0.03*snoise(p*240.0), 1.0 - uDetail);
        I *= mix(1.0, 0.55, spot) * mix(1.0, 0.35, umbra);
        I += fac * 0.35;
        // spectrum: cooler limb and lanes redden (effective T drops with I^(1/4))
        float T = uTeff * pow(clamp(ld * I, 0.05, 2.0), 0.25);
        vec3 col = bbColor(T);
        // up close, view through a white-light solar filter, as in observatory imagery
        // colour ramp of filtered white-light imagery: deep orange at the limb and
        // in lanes, pale gold at disc centre
        float x = clamp(ld * mix(1.0, I, 0.35), 0.0, 1.3);   // hue follows the limb; granulation mostly modulates brightness
        vec3 filt = mix(vec3(0.42, 0.09, 0.01), vec3(0.98, 0.46, 0.08), smoothstep(0.2, 0.7, x));
        filt = mix(filt, vec3(1.0, 0.86, 0.52), smoothstep(0.7, 1.08, x));
        vec3 outc = mix(col * ld * I, filt * (0.75 + 0.35 * x) * I, uFilter);
        gl_FragColor = vec4(outc * uExposure, 1.0);
      }`,
  });
}

// Corona / chromosphere: a camera-facing disc around the star, additive. Inner
// rim is the chromosphere glow; outer part is K-corona with radial streamers.
export function makeCoronaMaterial(bbTex, teff) {
  return new THREE.ShaderMaterial({
    uniforms: { uBB: { value: bbTex }, uTeff: { value: teff }, uTime: { value: 0 }, uR: { value: 1 }, uIntensity: { value: 1 }, uSeed: { value: (teff * 0.31) % 11 } },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      uniform float uR; varying vec2 vQ;
      void main(){
        vQ = position.xy;   // in units of stellar radii
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        // billboard, scaled so the quad spans +-6 R in view space, pushed just behind the star
        mv.xy += position.xy * uR;
        mv.xyz += normalize(mv.xyz) * uR * 1.02;
        gl_Position = projectionMatrix * mv;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <logdepthbuf_pars_fragment>
      uniform float uTeff, uTime, uIntensity, uSeed; varying vec2 vQ;
      ${BB}
      ${NOISE}
      void main(){
        #include <logdepthbuf_fragment>
        float r = length(vQ); if (r < 0.98 || r > 6.0) discard;
        float a = atan(vQ.y, vQ.x);
        float h = r - 1.0;
        float chromo = exp(-h * 38.0) * 0.9;
        float streak = 0.55 + 0.45 * snoise(vec3(cos(a)*3.0, sin(a)*3.0, uSeed + uTime*0.002))
                     + 0.25 * snoise(vec3(cos(a)*11.0, sin(a)*11.0, uSeed*2.0));
        float k = pow(1.0 / r, 5.0) * (0.75 + 0.5 * max(streak, 0.0)) * 0.35 + exp(-h * 3.2) * 0.12;
        float fade = 1.0 - smoothstep(4.0, 6.0, r);
        vec3 col = bbColor(uTeff * 0.85);
        vec3 c = (col * k + bbColor(uTeff * 0.7) * chromo * 0.6) * fade * uIntensity;
        gl_FragColor = vec4(c, 1.0);
      }`,
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending,
  });
}

// ---------------------------------------------------------------------------
// Planet surface material. Textured (Solar System) or procedural by class.
const KIND_ID = { rocky: 0, barren: 0, icy: 1, io: 2, gas: 3, jupiter: 3, warmjupiter: 4, hotjupiter: 5,
  ice: 6, icegiant: 6, subneptune: 7, temperate: 8, lava: 9, cloudy: 10, earth: 11 };
export function makePlanetMaterial(bbTex, opts) {
  const {
    kind = 'rocky', map = null, night = null, clouds = null, color = [0.6, 0.6, 0.6], seed = 0,
    atmosphere = null, teq = 300, ring = null,
  } = opts;
  return new THREE.ShaderMaterial({
    uniforms: {
      uBB: { value: bbTex }, uKind: { value: KIND_ID[kind] ?? 0 },
      uMap: { value: map }, uNight: { value: night }, uClouds: { value: clouds },
      uHasMap: { value: map ? 1 : 0 }, uHasNight: { value: night ? 1 : 0 }, uHasClouds: { value: clouds ? 1 : 0 },
      uColor: { value: new THREE.Vector3(...color) }, uSeed: { value: seed },
      uAtmo: { value: new THREE.Vector3(...(atmosphere || [0, 0, 0])) }, uHasAtmo: { value: atmosphere ? 1 : 0 },
      uLightPos: { value: new THREE.Vector3() }, uLightColor: { value: new THREE.Vector3(1, 1, 1) },
      uTeq: { value: teq }, uCloudRot: { value: 0 },
      uRing: { value: new THREE.Vector4(0, 0, 0, 0) }, uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
      uRingTex: { value: ring },
    },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vP; varying vec3 vWN; varying vec3 vWP;
      void main(){ vP = position; vWN = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position,1.0); vWP = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <logdepthbuf_pars_fragment>
      uniform int uKind; uniform sampler2D uMap, uNight, uClouds, uRingTex;
      uniform float uHasMap, uHasNight, uHasClouds, uHasAtmo, uSeed, uTeq, uCloudRot;
      uniform vec3 uColor, uAtmo, uLightPos, uLightColor, uRingNormal; uniform vec4 uRing;
      varying vec3 vP; varying vec3 vWN; varying vec3 vWP;
      ${BB}
      ${NOISE}
      vec2 sphUV(vec3 p){ return vec2(0.5 + atan(p.y, p.x)/6.2831853, 0.5 + asin(clamp(p.z,-1.0,1.0))/3.14159265); }
      vec3 bands(vec3 p, vec3 c1, vec3 c2, vec3 c3, float freq, float turb){
        float lat = p.z;
        float t = fbm3(p*vec3(3.0,3.0,1.0)*2.0 + uSeed) * turb;
        float b = sin((lat + t*0.15) * freq + uSeed*3.0);
        float b2 = sin((lat + t*0.1) * freq * 2.7 + uSeed);
        vec3 c = mix(c1, c2, smoothstep(-0.6, 0.6, b));
        c = mix(c, c3, smoothstep(0.55, 1.0, b2) * 0.5);
        return c * (0.92 + 0.08 * snoise(p*14.0 + uSeed));
      }
      void main(){
        #include <logdepthbuf_fragment>
        vec3 p = normalize(vP);
        vec3 n = normalize(vWN);
        vec3 L = normalize(uLightPos - vWP);
        vec3 V = normalize(-vWP);
        float ndl = dot(n, L);
        float day = smoothstep(-0.05, 0.12, ndl);
        float lam = max(ndl, 0.0);
        vec3 alb = uColor; vec3 emit = vec3(0.0); float spec = 0.0;
        if (uHasMap > 0.5) {
          vec2 uv = sphUV(p);
          alb = texture2D(uMap, uv).rgb;
          alb = pow(alb, vec3(2.2)); // sRGB -> linear
          if (uKind == 11) {
            float water = smoothstep(0.05, 0.25, alb.b - alb.r);
            spec = water;
            if (uHasClouds > 0.5) {
              vec2 cuv = sphUV(p); cuv.x = fract(cuv.x + uCloudRot);
              float cl = texture2D(uClouds, cuv).r;
              alb = mix(alb, vec3(0.9), cl * 0.9); spec *= (1.0 - cl);
            }
            if (uHasNight > 0.5) {
              vec3 lights = pow(texture2D(uNight, sphUV(p)).rgb, vec3(2.2));
              emit += lights * (1.0 - smoothstep(-0.15, 0.05, ndl)) * 1.4;
            }
          }
        } else if (uKind == 0) {            // rocky / barren
          float h = fbm(p*4.0 + uSeed); float cr = smoothstep(0.55, 0.62, abs(snoise(p*18.0+uSeed)));
          alb = uColor * (0.75 + 0.35*h) * (1.0 - 0.15*cr);
        } else if (uKind == 1) {            // icy
          float h = fbm(p*5.0 + uSeed); float cracks = 1.0 - smoothstep(0.0, 0.04, abs(snoise(p*7.0+uSeed*2.0)));
          alb = mix(uColor, uColor*vec3(0.75,0.6,0.5), cracks*0.6) * (0.9 + 0.15*h);
        } else if (uKind == 2) {            // Io
          float h = fbm(p*6.0 + uSeed); float spots = smoothstep(0.55, 0.7, snoise(p*9.0+uSeed));
          alb = mix(vec3(0.85,0.75,0.3), vec3(0.95,0.9,0.6), h*0.5+0.5); alb = mix(alb, vec3(0.25,0.12,0.05), spots);
        } else if (uKind == 3) {            // cool gas giant (ammonia clouds)
          alb = bands(p, vec3(0.80,0.70,0.55), vec3(0.95,0.92,0.85), vec3(0.65,0.42,0.28), 14.0, 1.0);
        } else if (uKind == 4) {            // warm giant: water clouds (Sudarsky II) / clear (III)
          vec3 c1 = uTeq < 700.0 ? vec3(0.92,0.93,0.95) : vec3(0.35,0.45,0.75);
          vec3 c2 = uTeq < 700.0 ? vec3(0.80,0.82,0.86) : vec3(0.25,0.35,0.65);
          alb = bands(p, c1, c2, c2*0.9, 10.0, 0.7);
        } else if (uKind == 5) {            // hot Jupiter: dark, thermal glow
          alb = bands(p, vec3(0.12,0.10,0.10), vec3(0.20,0.15,0.12), vec3(0.08), 8.0, 1.2);
        } else if (uKind == 6) {            // ice giant
          alb = bands(p, uColor, uColor*1.08, uColor*0.9, 9.0, 0.3);
        } else if (uKind == 7) {            // sub-Neptune haze
          vec3 c = uTeq > 700.0 ? vec3(0.75,0.65,0.5) : vec3(0.62,0.78,0.88);
          alb = bands(p, c, c*1.06, c*0.92, 7.0, 0.25);
        } else if (uKind == 8) {            // temperate terrestrial
          float h = fbm(p*2.5 + uSeed) + 0.06 * fbm(p*11.0 - uSeed);   // continents + ragged coasts
          float land = smoothstep(0.02, 0.05, h);
          float lat = abs(p.z);
          float shelf = smoothstep(-0.12, 0.03, h) * (1.0 - land);           // shallow seas lighten near coasts
          vec3 ocean = mix(vec3(0.012,0.05,0.14), vec3(0.03,0.16,0.26), shelf);
          float moist = fbm(p*4.0 + uSeed*2.3) * 0.5 + 0.5 - 0.3 * exp(-pow((lat - 0.35) / 0.1, 2.0));   // subtropical dry belts
          float alt = smoothstep(0.12, 0.45, h);
          vec3 veg = mix(vec3(0.10,0.17,0.07), vec3(0.20,0.24,0.10), fbm(p*16.0));
          vec3 arid = mix(vec3(0.46,0.38,0.24), vec3(0.62,0.50,0.34), fbm(p*14.0 + 3.0));
          vec3 ground = mix(arid, veg, smoothstep(0.35, 0.65, moist));
          ground = mix(ground, vec3(0.38,0.34,0.30), alt * 0.7);              // highlands
          ground *= 0.85 + 0.3 * fbm(p*30.0 + uSeed);                       // terrain texture
          alb = mix(ocean, ground, land);
          float ice = smoothstep(0.78, 0.88, lat + 0.08*snoise(p*6.0));
          alb = mix(alb, vec3(0.9), ice);
          spec = (1.0-land)*(1.0-ice);
          float cl = smoothstep(0.1, 0.5, fbm(p*3.0 + vec3(uSeed*1.7, uCloudRot, 0.0)));
          alb = mix(alb, vec3(0.92), cl*0.85); spec *= 1.0-cl;
        } else if (uKind == 9) {            // lava world
          float h = fbm(p*5.0 + uSeed);
          float cracks = 1.0 - smoothstep(0.0, 0.08, abs(snoise(p*6.0+uSeed)));
          alb = vec3(0.08,0.07,0.07) * (0.8 + 0.4*h);
          emit += bbColor(1400.0) * cracks * 1.2 + bbColor(1100.0) * smoothstep(0.3,0.7,h) * 0.4;
        } else if (uKind == 10) {           // thick cloud deck (Venus/Titan procedural)
          alb = bands(p, uColor, uColor*1.05, uColor*0.9, 5.0, 0.6);
        }
        // thermal emission for hot worlds (both hemispheres, brighter on dayside)
        if (uTeq > 900.0) {
          float k = smoothstep(900.0, 2600.0, uTeq);
          emit += bbColor(uTeq) * k * (0.35 + 0.65*day) * 0.8;
        }
        // ring shadow on planet
        float rs = 1.0;
        if (uRing.w > 0.0) {
          vec3 rn = normalize(uRingNormal);
          float t = dot(uRing.xyz - vWP, rn) / dot(L, rn);
          if (t > 0.0) {
            vec3 hit = vWP + L*t; float r = length(hit - uRing.xyz);
            float u = (r - uRing.w) / (uRing.w * 0.836);
            if (u > 0.0 && u < 1.0) rs = 1.0 - texture2D(uRingTex, vec2(u, 0.5)).a * 0.85;
          }
        }
        vec3 col = alb * lam * uLightColor * rs;
        if (spec > 0.0) {
          // sun glint: tight core plus faint sheen, stronger at grazing angles (Fresnel)
          vec3 H = normalize(L+V); float nh = max(dot(n,H),0.0);
          float F = 0.02 + 0.98 * pow(1.0 - max(dot(V,H), 0.0), 5.0);
          col += uLightColor * spec * (pow(nh, 400.0) * 1.2 + pow(nh, 40.0) * 0.06) * (0.4 + 4.0 * F) * day * rs;
        }
        if (uHasAtmo > 0.5) {
          float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);
          col += uAtmo * fres * smoothstep(-0.2, 0.4, ndl) * 0.9 * uLightColor;
        }
        col += emit;
        gl_FragColor = vec4(pow(max(col, 0.0), vec3(1.0/2.2)), 1.0);
      }`,
  });
}

// Atmosphere halo beyond the limb
export function makeAtmosphereMaterial(color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Vector3(...color) }, uLightPos: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWN; varying vec3 vWP;
      void main(){ vWN = normalize(mat3(modelMatrix)*normal); vec4 wp = modelMatrix*vec4(position,1.0); vWP = wp.xyz;
        gl_Position = projectionMatrix*viewMatrix*wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <logdepthbuf_pars_fragment>
      uniform vec3 uColor, uLightPos; varying vec3 vWN; varying vec3 vWP;
      void main(){
        #include <logdepthbuf_fragment>
        vec3 n = normalize(vWN); vec3 V = normalize(-vWP); vec3 L = normalize(uLightPos - vWP);
        float rim = pow(clamp(1.0 + dot(n, V) * 1.0, 0.0, 1.0), 5.0);
        float lit = smoothstep(-0.35, 0.3, dot(n, L));
        gl_FragColor = vec4(uColor * rim * lit * 0.9, 1.0);
      }`,
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

// Planetary rings with planet shadow
export function makeRingMaterial(tex) {
  return new THREE.ShaderMaterial({
    uniforms: { uTex: { value: tex }, uLightPos: { value: new THREE.Vector3() }, uPlanet: { value: new THREE.Vector4() },
      uInner: { value: 1 }, uOuter: { value: 2 } },
    vertexShader: /* glsl */`
      #include <common>
      #include <logdepthbuf_pars_vertex>
      varying vec3 vWP; varying float vR;
      uniform float uInner, uOuter;
      void main(){ vR = (length(position.xy) - uInner) / (uOuter - uInner);
        vec4 wp = modelMatrix*vec4(position,1.0); vWP = wp.xyz;
        gl_Position = projectionMatrix*viewMatrix*wp;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: /* glsl */`
      #include <logdepthbuf_pars_fragment>
      uniform sampler2D uTex; uniform vec3 uLightPos; uniform vec4 uPlanet;
      varying vec3 vWP; varying float vR;
      void main(){
        #include <logdepthbuf_fragment>
        vec4 t = texture2D(uTex, vec2(clamp(vR,0.0,1.0), 0.5));
        vec3 L = normalize(uLightPos - vWP);
        // shadow of the planet: ray from fragment toward the star vs planet sphere
        vec3 oc = vWP - uPlanet.xyz; float b = dot(oc, L); float c = dot(oc,oc) - uPlanet.w*uPlanet.w;
        float sh = (b < 0.0 && b*b - c > 0.0) ? 0.04 : 1.0;
        vec3 col = pow(t.rgb, vec3(2.2)) * sh * 1.1;
        gl_FragColor = vec4(pow(col, vec3(1.0/2.2)) * t.a, t.a);
      }`,
    side: THREE.DoubleSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  });
}

// Simple screen-sized marker points (exoplanet hosts, planets)
export function makeMarkerMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uPixelRatio: { value: 1 }, uFadeDist: { value: 300 }, uUnitPc: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec3 color; uniform float uPixelRatio, uFadeDist, uUnitPc; varying vec3 vC; varying float vA;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); float d = length(mv.xyz)*uUnitPc;
        vA = 1.0 - smoothstep(uFadeDist*0.5, uFadeDist, d); vC = color;
        if (vA < 0.01) { gl_Position = vec4(2.0,2.0,2.0,1.0); gl_PointSize = 0.0; return; }
        gl_PointSize = 9.0 * uPixelRatio; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: /* glsl */`
      varying vec3 vC; varying float vA;
      void main(){ float r = length(gl_PointCoord-0.5)*2.0; float ring = smoothstep(0.62,0.72,r)*(1.0-smoothstep(0.86,0.98,r));
        if (ring < 0.01) discard; gl_FragColor = vec4(vC * ring * vA * 0.5, 1.0); }`,
    blending: THREE.AdditiveBlending,
    transparent: true, depthWrite: false, depthTest: false,
  });
}
