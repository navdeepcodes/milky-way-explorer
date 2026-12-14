// Star catalogue (HYG v4.1 + exoplanet hosts) and search index.
const GREEK = { Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ', Eta: 'η', The: 'θ', Iot: 'ι', Kap: 'κ', Lam: 'λ', Mu: 'μ',
  Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ', Tau: 'τ', Ups: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω' };
const GREEK_FULL = { Alp: 'Alpha', Bet: 'Beta', Gam: 'Gamma', Del: 'Delta', Eps: 'Epsilon', Zet: 'Zeta', Eta: 'Eta', The: 'Theta', Iot: 'Iota',
  Kap: 'Kappa', Lam: 'Lambda', Mu: 'Mu', Nu: 'Nu', Xi: 'Xi', Omi: 'Omicron', Pi: 'Pi', Rho: 'Rho', Sig: 'Sigma', Tau: 'Tau', Ups: 'Upsilon',
  Phi: 'Phi', Chi: 'Chi', Psi: 'Psi', Ome: 'Omega' };
// IAU constellation abbreviation -> (name, genitive)
const CON = Object.fromEntries(`And:Andromeda:Andromedae Ant:Antlia:Antliae Aps:Apus:Apodis Aqr:Aquarius:Aquarii Aql:Aquila:Aquilae Ara:Ara:Arae
Ari:Aries:Arietis Aur:Auriga:Aurigae Boo:Boötes:Boötis Cae:Caelum:Caeli Cam:Camelopardalis:Camelopardalis Cnc:Cancer:Cancri
CVn:Canes_Venatici:Canum_Venaticorum CMa:Canis_Major:Canis_Majoris CMi:Canis_Minor:Canis_Minoris Cap:Capricornus:Capricorni
Car:Carina:Carinae Cas:Cassiopeia:Cassiopeiae Cen:Centaurus:Centauri Cep:Cepheus:Cephei Cet:Cetus:Ceti Cha:Chamaeleon:Chamaeleontis
Cir:Circinus:Circini Col:Columba:Columbae Com:Coma_Berenices:Comae_Berenices CrA:Corona_Australis:Coronae_Australis
CrB:Corona_Borealis:Coronae_Borealis Crv:Corvus:Corvi Crt:Crater:Crateris Cru:Crux:Crucis Cyg:Cygnus:Cygni Del:Delphinus:Delphini
Dor:Dorado:Doradus Dra:Draco:Draconis Equ:Equuleus:Equulei Eri:Eridanus:Eridani For:Fornax:Fornacis Gem:Gemini:Geminorum Gru:Grus:Gruis
Her:Hercules:Herculis Hor:Horologium:Horologii Hya:Hydra:Hydrae Hyi:Hydrus:Hydri Ind:Indus:Indi Lac:Lacerta:Lacertae Leo:Leo:Leonis
LMi:Leo_Minor:Leonis_Minoris Lep:Lepus:Leporis Lib:Libra:Librae Lup:Lupus:Lupi Lyn:Lynx:Lyncis Lyr:Lyra:Lyrae Men:Mensa:Mensae
Mic:Microscopium:Microscopii Mon:Monoceros:Monocerotis Mus:Musca:Muscae Nor:Norma:Normae Oct:Octans:Octantis Oph:Ophiuchus:Ophiuchi
Ori:Orion:Orionis Pav:Pavo:Pavonis Peg:Pegasus:Pegasi Per:Perseus:Persei Phe:Phoenix:Phoenicis Pic:Pictor:Pictoris Psc:Pisces:Piscium
PsA:Piscis_Austrinus:Piscis_Austrini Pup:Puppis:Puppis Pyx:Pyxis:Pyxidis Ret:Reticulum:Reticuli Sge:Sagitta:Sagittae
Sgr:Sagittarius:Sagittarii Sco:Scorpius:Scorpii Scl:Sculptor:Sculptoris Sct:Scutum:Scuti Ser:Serpens:Serpentis Sex:Sextans:Sextantis
Tau:Taurus:Tauri Tel:Telescopium:Telescopii Tri:Triangulum:Trianguli TrA:Triangulum_Australe:Trianguli_Australis Tuc:Tucana:Tucanae
UMa:Ursa_Major:Ursae_Majoris UMi:Ursa_Minor:Ursae_Minoris Vel:Vela:Velorum Vir:Virgo:Virginis Vol:Volans:Volantis Vul:Vulpecula:Vulpeculae`
  .split(/\s+/).map((s) => { const [a, n, g] = s.split(':'); return [a, { name: n.replace(/_/g, ' '), gen: g.replace(/_/g, ' ') }]; }));
export function constellationName(abbr) { return CON[abbr]?.name || abbr || ''; }

// Well-known names the NASA Exoplanet Archive files under another designation
// Archive designations kept searchable, but displayed under the common name.
const EXO_ALIAS = { 'KOI-351': ['Kepler-90', 'KIC 11442793'] };
const EXO_DISPLAY = { 'KOI-351': 'Kepler-90' };

const FIELDS = ['hip', 'hd', 'hr', 'gl', 'proper', 'bayer', 'flam', 'con', 'spect', 'mag', 'ci', 'lum', 'var', 'ra', 'dec', 'dist', 'rv', 'pmra', 'pmdec', 'src'];

export class Catalog {
  constructor() { this.count = 0; this.meta = null; this.exo = []; this.exoByStar = new Map(); this.index = []; }

  async loadCore() {
    const [bin, exo] = await Promise.all([
      fetch('data/stars.bin').then((r) => r.arrayBuffer()),
      fetch('data/exo.json').then((r) => r.json()),
    ]);
    const f = new Float32Array(bin);
    this.count = f.length / 5;
    this.pos = new Float32Array(this.count * 3); this.absmag = new Float32Array(this.count); this.teff = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) {
      this.pos[i * 3] = f[i * 5]; this.pos[i * 3 + 1] = f[i * 5 + 1]; this.pos[i * 3 + 2] = f[i * 5 + 2];
      this.absmag[i] = f[i * 5 + 3]; this.teff[i] = f[i * 5 + 4];
    }
    for (const sy of exo) {
      const disp = EXO_DISPLAY[sy.host]; if (!disp) continue;
      for (const p of sy.planets) p.pl_name = p.pl_name.replace(sy.host, disp);
      EXO_ALIAS[disp] = [sy.host, ...EXO_ALIAS[sy.host].filter((a) => a !== disp)];
      sy.host = disp;
    }
    this.exo = exo;
    for (const s of exo) this.exoByStar.set(s.star, s);
  }

  async loadMeta() {
    const txt = await fetch('data/stars_meta.txt').then((r) => r.text());
    this.metaLines = txt.split('\n');
    this.buildIndex();
  }

  starMeta(i) {
    const line = this.metaLines?.[i];
    if (!line) return null;
    const v = line.split('|'); const o = {};
    FIELDS.forEach((k, j) => { o[k] = v[j] || ''; });
    return o;
  }

  starName(i, m = this.starMeta(i)) {
    if (i === 0) return 'Sun';
    const exo = this.exoByStar.get(i);
    if (!m) return exo?.host || `Star ${i}`;
    if (m.proper) return exo && EXO_DISPLAY[m.proper] ? exo.host : m.proper;
    if (exo) return exo.host;
    if (m.bayer && m.con) return `${GREEK[m.bayer.replace(/-?\d+$/, '')] || m.bayer}${m.bayer.match(/-?(\d+)$/)?.[1] ? m.bayer.match(/-?(\d+)$/)[1].replace('-', '') : ''} ${CON[m.con]?.gen || m.con}`;
    if (m.flam && m.con) return `${m.flam} ${CON[m.con]?.gen || m.con}`;
    if (m.gl) return m.gl.replace(/^Gl /, 'Gliese ');
    if (m.hd) return `HD ${m.hd}`;
    if (m.hip) return `HIP ${m.hip}`;
    return `Star ${i}`;
  }

  aliases(i, m = this.starMeta(i)) {
    if (!m) return [];
    const a = [];
    if (m.proper) a.push(m.proper);
    if (m.bayer && m.con) {
      const base = m.bayer.replace(/-?\d+$/, ''); const num = m.bayer.match(/-?(\d+)$/)?.[1]?.replace('-', '') || '';
      a.push(`${GREEK[base] || base}${num} ${m.con}`);
      if (GREEK_FULL[base]) a.push(`${GREEK_FULL[base]}${num ? ' ' + num : ''} ${CON[m.con]?.gen || m.con}`);
      if (num) { a.push(`${GREEK[base] || base} ${m.con}`); if (GREEK_FULL[base]) a.push(`${GREEK_FULL[base]} ${CON[m.con]?.gen || m.con}`); }
    }
    if (m.flam && m.con) a.push(`${m.flam} ${CON[m.con]?.gen || m.con}`);
    if (m.gl) a.push(m.gl.replace(/^Gl /, 'Gliese '), m.gl.replace(/^Gl /, 'GJ '));
    if (m.hip) a.push(`HIP ${m.hip}`);
    if (m.hd) a.push(`HD ${m.hd}`);
    if (m.hr) a.push(`HR ${m.hr}`);
    const exo = this.exoByStar.get(i); if (exo && !a.includes(exo.host)) a.unshift(exo.host);
    if (exo && EXO_ALIAS[exo.host]) a.push(...EXO_ALIAS[exo.host]);
    return [...new Set(a)];
  }

  buildIndex() {
    const idx = [];
    for (let i = 1; i < this.count; i++) {
      const m = this.starMeta(i);
      const names = this.aliases(i, m);
      if (!names.length) continue;
      const pri = (m.proper ? 0 : 3) + (this.exoByStar.has(i) ? -1 : 0) + (parseFloat(m.mag) || 12) * 0.05;
      idx.push({ keys: names.map((n) => n.toLowerCase()), label: this.starName(i, m), sub: names.filter((n) => n !== this.starName(i, m)).slice(0, 3).join(' · '), type: 'star', ref: i, pri });
    }
    for (const s of this.exo) {
      s.planets.forEach((p, j) => {
        const keys = [p.pl_name.toLowerCase()];
        for (const al of EXO_ALIAS[s.host] || []) keys.push(p.pl_name.replace(s.host, al).toLowerCase());
        idx.push({ keys, label: p.pl_name, sub: `exoplanet · ${s.host}`, type: 'exoplanet', ref: s.star, planet: j, pri: 1 });
      });
    }
    this.index = idx;
  }
}

export function searchIndex(entries, q, limit = 12) {
  q = q.trim().toLowerCase();
  if (!q) return [];
  const out = [];
  for (const e of entries) {
    let score = Infinity;
    for (const k of e.keys) {
      if (k === q) score = Math.min(score, 0);
      else if (k.startsWith(q)) score = Math.min(score, 1 + (k.length - q.length) * 0.01);
      else if (k.includes(' ' + q)) score = Math.min(score, 2.5);
      else if (q.length > 2 && k.includes(q)) score = Math.min(score, 3);
    }
    if (score < Infinity) out.push([score + (e.pri || 0) * 0.3, e]);
  }
  out.sort((a, b) => a[0] - b[0]);
  return out.slice(0, limit).map((x) => x[1]);
}
