import * as THREE from "three";

// ---------- deterministic rng & noise ----------
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash2(x: number, y: number) {
  let h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
}
export function vnoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- paper grain texture ----------
export function paperTexture(base: string, strength = 18, size = 256) {
  const cv = document.createElement("canvas"); cv.width = cv.height = size;
  const g = cv.getContext("2d")!;
  g.fillStyle = base; g.fillRect(0, 0, size, size);
  const img = g.getImageData(0, 0, size, size);
  const rnd = mulberry32(7);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * strength;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  // faint fibres
  g.globalAlpha = 0.06;
  for (let i = 0; i < 140; i++) {
    g.strokeStyle = rnd() > 0.5 ? "#ffffff" : "#6b4a30";
    g.lineWidth = 0.6;
    const x = rnd() * size, y = rnd() * size, a = rnd() * Math.PI, l = 4 + rnd() * 14;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const PAL = {
  grass: new THREE.Color("#b9c68a"),
  grassDark: new THREE.Color("#9fb073"),
  hill: new THREE.Color("#cfd3a0"),
  sand: new THREE.Color("#e9d3a8"),
  road: new THREE.Color("#e7d6bb"),
  roadEdge: new THREE.Color("#f6ecda"),
  water: new THREE.Color("#8fc3c9"),
  waterDeep: new THREE.Color("#6fa9b3"),
};

// ---------- track ----------
export const ROAD_HALF = 4.6;
export interface TrackSample { p: THREE.Vector3; t: THREE.Vector3; n: THREE.Vector3; s: number }

export class Track {
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[] = [];
  length = 0;
  N = 900;
  bridges: [number, number][] = []; // s ranges
  constructor() {
    const pts: THREE.Vector3[] = [];
    const raw: [number, number][] = [
      [0, 62], [30, 66], [58, 52], [74, 26], [70, -4], [52, -22], [40, -44],
      [14, -62], [-16, -66], [-44, -54], [-66, -30], [-74, 0], [-64, 28], [-44, 44], [-22, 52],
    ];
    for (const [x, z] of raw) pts.push(new THREE.Vector3(x, 0, z));
    this.curve = new THREE.CatmullRomCurve3(pts, true, "centripetal", 0.5);
    this.curve.arcLengthDivisions = 2000;
    this.length = this.curve.getLength();
    for (let i = 0; i < this.N; i++) {
      const u = i / this.N;
      const p = this.curve.getPointAt(u);
      const t = this.curve.getTangentAt(u).setY(0).normalize();
      const n = new THREE.Vector3(-t.z, 0, t.x);
      p.y = roadHeight(p.x, p.z);
      this.samples.push({ p, t, n, s: u * this.length });
    }
    // bridges: where road crosses the river
    let start = -1;
    for (let i = 0; i <= this.N; i++) {
      const sm = this.samples[i % this.N];
      const inRiver = riverDist(sm.p.x, sm.p.z) < 7.5;
      if (inRiver && start < 0) start = i;
      if (!inRiver && start >= 0) { this.bridges.push([this.samples[start].s, this.samples[(i - 1) % this.N].s]); start = -1; }
    }
  }
  at(s: number): TrackSample {
    s = ((s % this.length) + this.length) % this.length;
    const f = (s / this.length) * this.N;
    const i = Math.floor(f) % this.N, j = (i + 1) % this.N;
    const k = f - Math.floor(f);
    const a = this.samples[i], b = this.samples[j];
    return {
      p: a.p.clone().lerp(b.p, k),
      t: a.t.clone().lerp(b.t, k).normalize(),
      n: a.n.clone().lerp(b.n, k).normalize(),
      s,
    };
  }
  nearest(x: number, z: number, hint = -1): { s: number; lat: number; idx: number } {
    let best = Infinity, bi = 0;
    const lo = hint >= 0 ? hint - 40 : 0, hi = hint >= 0 ? hint + 40 : this.N;
    for (let k = lo; k < hi; k++) {
      const i = ((k % this.N) + this.N) % this.N;
      const p = this.samples[i].p;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < best) { best = d; bi = i; }
    }
    const sm = this.samples[bi];
    const lat = (x - sm.p.x) * sm.n.x + (z - sm.p.z) * sm.n.z;
    const along = (x - sm.p.x) * sm.t.x + (z - sm.p.z) * sm.t.z;
    return { s: sm.s + along, lat, idx: bi };
  }
  curvature(s: number) {
    const a = this.at(s - 3).t, b = this.at(s + 3).t;
    return Math.atan2(a.x * b.z - a.z * b.x, a.x * b.x + a.z * b.z) / 6 * -1; // signed
  }
}

// river: a winding band crossing the diorama
export function riverCenter(x: number) { return 8 + Math.sin(x * 0.035) * 14 + Math.sin(x * 0.09) * 3; }
export function riverDist(x: number, z: number) { return Math.abs(z - riverCenter(x)); }

export function roadHeight(x: number, z: number) {
  return 2.2 + 1.6 * Math.sin(x * 0.028 + 0.6) * Math.cos(z * 0.03) + 0.9 * Math.sin((x - z) * 0.05);
}

export function islandRadius(a: number) {
  return 104 + 6 * Math.sin(a * 3 + 1) + 4 * Math.sin(a * 5 + 0.3) + 3 * Math.cos(a * 7);
}

// ---------- terrain ----------
export function buildTerrain(track: Track) {
  const size = 250, seg = 170;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const grid = new Map<string, number[]>();
  const cell = 8;
  track.samples.forEach((sm, i) => {
    const key = Math.floor(sm.p.x / cell) + "," + Math.floor(sm.p.z / cell);
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key)!.push(i);
  });
  const nearestRoad = (x: number, z: number) => {
    let best = Infinity, h = 0;
    const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      const arr = grid.get((cx + dx) + "," + (cz + dz));
      if (!arr) continue;
      for (const i of arr) {
        const p = track.samples[i].p;
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < best) { best = d; h = p.y; }
      }
    }
    return { d: Math.sqrt(best), h };
  };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const r = Math.hypot(x, z), a = Math.atan2(z, x);
    const R = islandRadius(a);
    let h = 1.2 + 3.2 * vnoise(x * 0.025 + 10, z * 0.025 + 10) + 1.4 * vnoise(x * 0.07, z * 0.07) + 0.4 * vnoise(x * 0.2, z * 0.2);
    // folded paper hills at the back
    const hillMask = smooth(40, 90, -z) * smooth(R + 4, R - 20, r);
    h += hillMask * (5 + 6 * vnoise(x * 0.04 + 3, z * 0.04));
    const nr = nearestRoad(x, z);
    if (nr.d < 40) {
      const k = smooth(ROAD_HALF + 1.2, ROAD_HALF + 12, nr.d);
      h = lerp(nr.h - 0.12, h, k);
    }
    // river carve
    const rd = riverDist(x, z);
    const riverK = 1 - smooth(4.5, 8.5, rd);
    const inRoad = nr.d < ROAD_HALF + 2.5;
    if (!inRoad) h = lerp(h, -0.9, riverK);
    // island edge: drop to sea, layered paper
    const edge = smooth(R - 6, R + 2, r);
    h = lerp(h, -3.2, edge);
    // stepped paper layers on hills (origami facets)
    pos.setY(i, h);
    // colour
    c.copy(PAL.grass).lerp(PAL.grassDark, vnoise(x * 0.08 + 5, z * 0.08) * 0.8);
    c.lerp(PAL.hill, hillMask * 0.6);
    c.lerp(PAL.sand, (1 - smooth(5.5, 9.5, rd)) * (inRoad ? 0 : 0.9));
    if (nr.d < ROAD_HALF + 1.4) c.lerp(PAL.sand, 0.35);
    c.lerp(new THREE.Color("#f0dfbd"), edge * 0.8);
    const shade = 0.94 + 0.1 * vnoise(x * 0.3, z * 0.3);
    colors[i * 3] = c.r * shade; colors[i * 3 + 1] = c.g * shade; colors[i * 3 + 2] = c.b * shade;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0, map: paperTexture("#ffffff", 14) });
  const mesh = new THREE.Mesh(flat, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, nearestRoad };
}

export function buildSea() {
  const geo = new THREE.CircleGeometry(420, 64);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({ color: "#9ccbd0", roughness: 0.8, map: paperTexture("#ffffff", 10) });
  const m = new THREE.Mesh(geo, mat);
  m.position.y = -3.0;
  m.receiveShadow = true;
  // paper wave strips
  const grp = new THREE.Group();
  grp.add(m);
  const rnd = mulberry32(3);
  const waveMat = new THREE.MeshStandardMaterial({ color: "#c4e2e2", roughness: 0.9, flatShading: true });
  for (let i = 0; i < 46; i++) {
    const a = rnd() * Math.PI * 2, r = 118 + rnd() * 120;
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 1.2, 5 + rnd() * 8, 3), waveMat);
    w.rotation.z = Math.PI / 2; w.rotation.y = a + Math.PI / 2;
    w.scale.y = 0.35;
    w.position.set(Math.cos(a) * r, -2.85, Math.sin(a) * r);
    grp.add(w);
  }
  return grp;
}

// river water surface
export function buildRiver() {
  const pts: number[] = [];
  const idx: number[] = [];
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const x = -130 + (260 * i) / steps;
    const zc = riverCenter(x);
    pts.push(x, -0.35, zc - 6.2, x, -0.35, zc + 6.2);
    if (i < steps) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: "#86bcc6", roughness: 0.35, metalness: 0.05, transparent: true, opacity: 0.92, side: THREE.DoubleSide }));
  return m;
}

// ---------- road ----------
export function buildRoad(track: Track) {
  const grp = new THREE.Group();
  const N = track.N;
  const mk = (inner: number, outer: number, yOff: number, color: string, yOff2 = yOff) => {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const sm = track.samples[i % N];
      pos.push(sm.p.x + sm.n.x * inner, sm.p.y + yOff, sm.p.z + sm.n.z * inner);
      pos.push(sm.p.x + sm.n.x * outer, sm.p.y + yOff2, sm.p.z + sm.n.z * outer);
    }
    for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.95, side: THREE.DoubleSide, map: paperTexture("#ffffff", 16) }));
    m.receiveShadow = true;
    return m;
  };
  // road bed with slight thickness: shoulders
  grp.add(mk(-ROAD_HALF - 0.9, ROAD_HALF + 0.9, -0.02, "#f3e4c8", -0.02));
  grp.add(mk(-ROAD_HALF, ROAD_HALF, 0.04, "#c9a27c"));
  // dashed centre line (chalk)
  const dashMat = new THREE.MeshStandardMaterial({ color: "#fffaf0", roughness: 1 });
  const dashGeo = new THREE.PlaneGeometry(0.28, 2.2); dashGeo.rotateX(-Math.PI / 2);
  const count = Math.floor(track.length / 5.2);
  const dashes = new THREE.InstancedMesh(dashGeo, dashMat, count);
  const M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < count; i++) {
    const sm = track.at(i * 5.2);
    q.setFromAxisAngle(up, Math.atan2(sm.t.x, sm.t.z));
    M.compose(new THREE.Vector3(sm.p.x, sm.p.y + 0.06, sm.p.z), q, new THREE.Vector3(1, 1, 1));
    dashes.setMatrixAt(i, M);
  }
  grp.add(dashes);
  // kerb stones alternating terracotta / cream on outer edges
  const kerbGeo = new THREE.BoxGeometry(0.55, 0.32, 1.5);
  const kerbCount = Math.floor(track.length / 1.6);
  const kerbA = new THREE.InstancedMesh(kerbGeo, new THREE.MeshStandardMaterial({ color: "#cf7355", roughness: 0.9, flatShading: true }), kerbCount);
  const kerbB = new THREE.InstancedMesh(kerbGeo, new THREE.MeshStandardMaterial({ color: "#fbf1e0", roughness: 0.9, flatShading: true }), kerbCount);
  let ia = 0, ib = 0;
  for (let i = 0; i < kerbCount; i++) {
    const sm = track.at(i * 1.6 + 0.75);
    const onBridge = track.bridges.some(([a, b]) => sm.s > a - 3 && sm.s < b + 3);
    if (onBridge) continue;
    for (const side of [-1, 1]) {
      q.setFromAxisAngle(up, Math.atan2(sm.t.x, sm.t.z));
      M.compose(new THREE.Vector3(sm.p.x + sm.n.x * side * (ROAD_HALF + 0.35), sm.p.y + 0.12, sm.p.z + sm.n.z * side * (ROAD_HALF + 0.35)), q, new THREE.Vector3(1, 1, 1));
      if (i % 2 === 0) kerbA.setMatrixAt(ia++, M); else kerbB.setMatrixAt(ib++, M);
    }
  }
  kerbA.count = ia; kerbB.count = ib;
  kerbA.castShadow = kerbB.castShadow = true; kerbA.receiveShadow = kerbB.receiveShadow = true;
  grp.add(kerbA, kerbB);
  return grp;
}

// ---------- wooden bridges ----------
export function buildBridges(track: Track) {
  const grp = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: "#b9824f", roughness: 0.85, flatShading: true, map: paperTexture("#ffffff", 14) });
  const woodDark = new THREE.MeshStandardMaterial({ color: "#8d5c36", roughness: 0.85, flatShading: true });
  for (const [a, b] of track.bridges) {
    let len = b - a; if (len < 0) len += track.length;
    const s0 = a - 4, L = len + 8;
    const planks = Math.floor(L / 0.9);
    for (let i = 0; i < planks; i++) {
      const sm = track.at(s0 + i * 0.9);
      const p = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF * 2 + 1.6, 0.16, 0.78), i % 3 === 0 ? woodDark : wood);
      p.position.set(sm.p.x, sm.p.y + 0.1, sm.p.z);
      p.rotation.y = Math.atan2(sm.t.x, sm.t.z);
      p.receiveShadow = true;
      grp.add(p);
    }
    for (const side of [-1, 1]) {
      const posts = Math.floor(L / 3);
      for (let i = 0; i <= posts; i++) {
        const sm = track.at(s0 + (i * L) / posts);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.7, 0.32), woodDark);
        post.position.set(sm.p.x + sm.n.x * side * (ROAD_HALF + 0.7), sm.p.y + 0.95, sm.p.z + sm.n.z * side * (ROAD_HALF + 0.7));
        post.castShadow = true;
        grp.add(post);
      }
      // rails as segments
      const segs = Math.floor(L / 1.5);
      for (let i = 0; i < segs; i++) {
        const sm = track.at(s0 + (i + 0.5) * 1.5);
        for (const hy of [1.55, 0.95]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 1.55), wood);
          rail.position.set(sm.p.x + sm.n.x * side * (ROAD_HALF + 0.7), sm.p.y + hy, sm.p.z + sm.n.z * side * (ROAD_HALF + 0.7));
          rail.rotation.y = Math.atan2(sm.t.x, sm.t.z);
          rail.castShadow = true;
          grp.add(rail);
        }
      }
    }
    // support pillars down to water
    for (const f of [0.25, 0.75]) {
      const sm = track.at(s0 + L * f);
      for (const side of [-1, 1]) {
        const pil = new THREE.Mesh(new THREE.BoxGeometry(0.6, 4, 0.6), woodDark);
        pil.position.set(sm.p.x + sm.n.x * side * (ROAD_HALF + 0.2), sm.p.y - 2, sm.p.z + sm.n.z * side * (ROAD_HALF + 0.2));
        grp.add(pil);
      }
    }
  }
  return grp;
}
