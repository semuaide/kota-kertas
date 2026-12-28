import * as THREE from "three";
import { mulberry32, paperTexture, Track, ROAD_HALF, riverDist, islandRadius } from "./world";

const std = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...o });

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true;
  return b;
}

// gable roof from a triangular prism
function gableRoof(w: number, h: number, d: number, m: THREE.Material) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(0, h); shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  const mesh = new THREE.Mesh(g, m);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

const WALLS = ["#f6e7cf", "#f3d9c4", "#e9c9b0", "#f8efe0", "#e6d3b8", "#f1dcc0", "#dfe3cf"];
const ROOFS = ["#c8624a", "#b5553f", "#d98a5b", "#8a9a6b", "#c9755a", "#a8564a", "#7f8f86"];

export function house(rnd: () => number, scale = 1) {
  const g = new THREE.Group();
  const w = 4 + rnd() * 2.2, d = 3.6 + rnd() * 1.8, h = 2.8 + rnd() * 1.4;
  const wall = std(WALLS[Math.floor(rnd() * WALLS.length)], { map: paperTexture("#ffffff", 12) });
  const roofM = std(ROOFS[Math.floor(rnd() * ROOFS.length)], { map: paperTexture("#ffffff", 12) });
  g.add(box(w, h, d, wall, 0, h / 2, 0));
  const roof = gableRoof(w + 0.9, 1.6 + rnd() * 0.8, d + 0.8, roofM);
  roof.position.y = h;
  g.add(roof);
  // door
  const doorM = std("#7a4b32");
  g.add(box(0.9, 1.6, 0.08, doorM, (rnd() - 0.5) * w * 0.3, 0.8, d / 2 + 0.04));
  // windows with warm frames
  const winM = new THREE.MeshStandardMaterial({ color: "#ffe3a3", emissive: "#f6c36a", emissiveIntensity: 0.35, roughness: 0.5 });
  const frameM = std("#fffaf0");
  const nw = w > 5 ? 2 : 1;
  for (let i = 0; i < nw; i++) {
    const x = nw === 1 ? w * 0.28 : -w * 0.28 + i * w * 0.56;
    g.add(box(0.95, 0.95, 0.06, frameM, x, h * 0.62, d / 2 + 0.03));
    g.add(box(0.72, 0.72, 0.08, winM, x, h * 0.62, d / 2 + 0.05));
  }
  // side window
  g.add(box(0.06, 0.8, 0.8, winM, w / 2 + 0.03, h * 0.6, 0));
  // chimney
  if (rnd() > 0.4) g.add(box(0.55, 1.4, 0.55, std("#d8c3a5"), w * 0.25, h + 1.3, -d * 0.15));
  // striped awning sometimes (shop)
  if (rnd() > 0.55) {
    const aw = new THREE.Group();
    const stripes = 6;
    for (let i = 0; i < stripes; i++) {
      const m = std(i % 2 ? "#fff6e6" : "#d9664c");
      const s = box(w / stripes, 0.08, 1.3, m, -w / 2 + (i + 0.5) * (w / stripes), 0, 0.6);
      aw.add(s);
    }
    aw.position.set(0, h * 0.78, d / 2);
    aw.rotation.x = 0.35;
    g.add(aw);
  }
  g.scale.setScalar(scale);
  return g;
}

export function pine(rnd: () => number) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 1.2, 6), std("#8a5a3a"));
  trunk.position.y = 0.6; trunk.castShadow = true;
  g.add(trunk);
  const greens = ["#6f8f5a", "#7f9d63", "#5f7f52", "#8aa56a"];
  const base = greens[Math.floor(rnd() * greens.length)];
  const layers = 3;
  for (let i = 0; i < layers; i++) {
    const r = 1.7 - i * 0.42, h = 1.7 - i * 0.2;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), std(base));
    cone.position.y = 1.3 + i * 0.95 + h / 2 - 0.3;
    cone.rotation.y = rnd() * Math.PI;
    cone.castShadow = true; cone.receiveShadow = true;
    g.add(cone);
  }
  g.scale.setScalar(0.8 + rnd() * 0.7);
  return g;
}

export function roundTree(rnd: () => number) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.3, 6), std("#8a5a3a"));
  trunk.position.y = 0.65; trunk.castShadow = true; g.add(trunk);
  const cols = ["#e7a3a0", "#f0c27a", "#a9bf78", "#d98f7a"];
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35 + rnd() * 0.4, 0), std(cols[Math.floor(rnd() * cols.length)]));
  crown.position.y = 2.1; crown.castShadow = true; crown.receiveShadow = true;
  g.add(crown);
  return g;
}

export function lamp() {
  const g = new THREE.Group();
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 3.4, 6), std("#4d4640"));
  post.position.y = 1.7; post.castShadow = true; g.add(post);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.5), new THREE.MeshStandardMaterial({ color: "#ffe7b0", emissive: "#ffc766", emissiveIntensity: 0.8 }));
  head.position.y = 3.55; g.add(head);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.35, 4), std("#3f3a36"));
  cap.position.y = 4.0; cap.rotation.y = Math.PI / 4; g.add(cap);
  return g;
}

export function windmill() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.3, 6, 8), std("#f4e6cf", { map: paperTexture("#ffffff", 12) }));
  body.position.y = 3; body.castShadow = true; body.receiveShadow = true; g.add(body);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.2, 2.2, 8), std("#b5553f"));
  roof.position.y = 7.1; roof.castShadow = true; g.add(roof);
  const hub = new THREE.Group();
  hub.position.set(0, 5.4, 1.9);
  const blades = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const arm = new THREE.Group();
    const stick = box(0.16, 4.2, 0.1, std("#7a5236"), 0, 2.1, 0);
    const sail = box(0.9, 2.8, 0.05, std("#fff8ea"), 0.5, 2.6, 0.02);
    arm.add(stick, sail);
    arm.rotation.z = (i * Math.PI) / 2;
    blades.add(arm);
  }
  hub.add(blades);
  g.add(hub);
  g.userData.blades = blades;
  g.add(box(0.8, 1.5, 0.1, std("#7a4b32"), 0, 0.75, 2.25));
  return g;
}

export function parcel(color = "#d9a066") {
  const g = new THREE.Group();
  const b = box(0.9, 0.7, 0.8, std(color, { map: paperTexture("#ffffff", 14) }), 0, 0.35, 0);
  g.add(b);
  const tape = std("#f6ead2");
  g.add(box(0.16, 0.72, 0.82, tape, 0, 0.35, 0));
  g.add(box(0.92, 0.72, 0.16, tape, 0, 0.35, 0));
  return g;
}

// ---------- delivery kei-truck ----------
export class Truck {
  root = new THREE.Group();
  body = new THREE.Group();
  wheels: THREE.Mesh[] = [];
  frontWheels: THREE.Group[] = [];
  parcels: THREE.Group[] = [];
  arrow = new THREE.Group();
  constructor() {
    const cream = std("#fbf3e2", { map: paperTexture("#ffffff", 10) });
    const terra = std("#d9664c", { map: paperTexture("#ffffff", 10) });
    const dark = std("#3b3430");
    const glass = new THREE.MeshStandardMaterial({ color: "#9fc6cf", roughness: 0.25, metalness: 0.1 });
    const b = this.body;
    // chassis
    b.add(box(1.9, 0.35, 3.9, dark, 0, 0.62, 0));
    // cab (front = +z)
    b.add(box(1.86, 1.55, 1.55, cream, 0, 1.55, 1.05));
    // cab roof
    b.add(box(1.96, 0.14, 1.66, terra, 0, 2.38, 1.05));
    // windshield
    const ws = box(1.62, 0.78, 0.06, glass, 0, 1.85, 1.84);
    b.add(ws);
    // side windows
    b.add(box(0.05, 0.66, 1.1, glass, 0.94, 1.86, 1.05));
    b.add(box(0.05, 0.66, 1.1, glass, -0.94, 1.86, 1.05));
    // hood stripe
    b.add(box(1.88, 0.5, 0.1, terra, 0, 1.05, 1.84));
    // headlights
    const hl = new THREE.MeshStandardMaterial({ color: "#fff6d8", emissive: "#ffe3a0", emissiveIntensity: 0.9 });
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 14), hl);
      h.rotation.x = Math.PI / 2; h.position.set(s * 0.62, 1.08, 1.9);
      b.add(h);
    }
    // bumper
    b.add(box(1.95, 0.22, 0.16, std("#e8dcc6"), 0, 0.62, 1.95));
    // cargo bed
    b.add(box(1.9, 0.18, 2.2, terra, 0, 0.88, -0.85));
    for (const s of [-1, 1]) b.add(box(0.1, 0.55, 2.2, terra, s * 0.9, 1.2, -0.85));
    b.add(box(1.9, 0.55, 0.1, terra, 0, 1.2, -1.92));
    b.add(box(1.9, 0.5, 0.1, terra, 0, 1.18, 0.22));
    // parcels in bed
    const cols = ["#d9a066", "#e8c48a", "#c98b5a", "#e2b27a"];
    const spots: [number, number, number, number][] = [[-0.42, 0.97, -0.5, 0.1], [0.45, 0.97, -0.6, -0.2], [0.0, 0.97, -1.45, 0.3], [-0.2, 1.66, -0.9, 0.5]];
    spots.forEach(([x, y, z, r], i) => {
      const p = parcel(cols[i]);
      p.position.set(x, y, z); p.rotation.y = r;
      b.add(p); this.parcels.push(p);
    });
    // tail lights
    const tl = new THREE.MeshStandardMaterial({ color: "#c0392b", emissive: "#a02020", emissiveIntensity: 0.5 });
    for (const s of [-1, 1]) b.add(box(0.3, 0.16, 0.05, tl, s * 0.7, 0.75, -1.97));
    // exhaust pipe
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.4, 8), std("#8d8a86"));
    ex.rotation.x = Math.PI / 2; ex.position.set(0.6, 0.5, -2.05); b.add(ex);

    // wheels
    const tireM = std("#2f2a28");
    const hubM = std("#f1e6d2");
    const wheelGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.36, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const positions: [number, number, boolean][] = [[-0.98, 1.25, true], [0.98, 1.25, true], [-0.98, -1.2, false], [0.98, -1.2, false]];
    for (const [x, z, front] of positions) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.46, z);
      const w = new THREE.Mesh(wheelGeo, tireM);
      w.castShadow = true;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.38, 10), hubM);
      hub.rotation.z = Math.PI / 2;
      w.add(hub);
      pivot.add(w);
      this.wheels.push(w);
      if (front) this.frontWheels.push(pivot);
      this.root.add(pivot);
    }
    this.root.add(b);

    // roof arrow: a crisp flat paper arrow on a glowing disc, readable from the chase camera
    const arrowM = new THREE.MeshStandardMaterial({ color: "#ff6a2a", emissive: "#ff4d12", emissiveIntensity: 0.85, roughness: 0.45, flatShading: true });
    const outlineM = new THREE.MeshBasicMaterial({ color: "#fff8ea" });
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 1.25);
    arrowShape.lineTo(0.78, 0.25);
    arrowShape.lineTo(0.3, 0.25);
    arrowShape.lineTo(0.3, -0.95);
    arrowShape.lineTo(-0.3, -0.95);
    arrowShape.lineTo(-0.3, 0.25);
    arrowShape.lineTo(-0.78, 0.25);
    arrowShape.closePath();
    const outlineShape = new THREE.Shape();
    const pts = arrowShape.getPoints();
    const cx0 = 0, cy0 = 0.12;
    outlineShape.moveTo(cx0 + (pts[0].x - cx0) * 1.22, cy0 + (pts[0].y - cy0) * 1.22);
    for (let i = 1; i < pts.length; i++) outlineShape.lineTo(cx0 + (pts[i].x - cx0) * 1.22, cy0 + (pts[i].y - cy0) * 1.22);
    const flat = (shape: THREE.Shape) => { const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); return g; };
    const outline = new THREE.Mesh(flat(outlineShape), outlineM);
    const arrowMesh = new THREE.Mesh(flat(arrowShape), arrowM);
    arrowMesh.position.y = 0.03;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.25, 28), new THREE.MeshBasicMaterial({ color: "#fff3d6", transparent: true, opacity: 0.55, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -0.02;
    const halo = new THREE.Mesh(new THREE.RingGeometry(1.25, 1.5, 32), new THREE.MeshBasicMaterial({ color: "#ffb347", transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -0.01;
    this.arrow.add(disc, halo, outline, arrowMesh);
    this.arrow.position.set(0, 3.05, -0.75);
    this.arrow.scale.setScalar(1.25);
    // shape tip points toward -z after flattening; flip so the tip points along the truck's forward (+z)
    for (const ch of this.arrow.children) ch.rotation.y += Math.PI;
    this.root.add(this.arrow);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), std("#7a4b32"));
    mast.position.set(0, 2.45, -0.75);
    this.root.add(mast);

    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
  }
}

// ---------- delivery beacon ----------
export class Beacon {
  group = new THREE.Group();
  ring: THREE.Mesh;
  beam: THREE.Mesh;
  pin: THREE.Group;
  parcelMesh: THREE.Group;
  phase = Math.random() * 6;
  glowRing!: THREE.Mesh;
  core!: THREE.Mesh;
  constructor(color = "#ffb347") {
    const col = new THREE.Color(color);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(2.7, 3.9, 44), new THREE.MeshBasicMaterial({ color: "#ffd166", transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.12;
    this.group.add(this.ring);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(2.7, 40), new THREE.MeshBasicMaterial({ color: "#ffe08a", transparent: true, opacity: 0.42, depthWrite: false }));
    const glowRing = new THREE.Mesh(new THREE.RingGeometry(3.9, 5.2, 44), new THREE.MeshBasicMaterial({ color: "#ffb347", transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }));
    glowRing.rotation.x = -Math.PI / 2; glowRing.position.y = 0.11;
    this.group.add(glowRing);
    this.glowRing = glowRing;
    inner.rotation.x = -Math.PI / 2; inner.position.y = 0.1;
    this.group.add(inner);
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.4, 22, 24, 1, true), new THREE.MeshBasicMaterial({ color: "#ffc65a", transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beam.position.y = 11.5;
    this.core = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.8, 22, 16, 1, true), new THREE.MeshBasicMaterial({ color: "#fff4cf", transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.core.position.y = 11.5;
    this.group.add(this.core);
    this.group.add(this.beam);
    this.pin = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.8, 12), new THREE.MeshStandardMaterial({ color: "#e2543c", emissive: "#b3331f", emissiveIntensity: 0.35, flatShading: true }));
    cone.rotation.x = Math.PI; cone.position.y = 0.9;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 16, 12), new THREE.MeshStandardMaterial({ color: "#e2543c", emissive: "#b3331f", emissiveIntensity: 0.35 }));
    ball.position.y = 1.9;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), new THREE.MeshBasicMaterial({ color: "#fff6e6" }));
    dot.position.set(0, 1.95, 0.78);
    this.pin.add(cone, ball, dot);
    this.pin.position.y = 4.2;
    this.group.add(this.pin);
    this.parcelMesh = parcel("#e2b27a");
    this.parcelMesh.position.y = 0.0;
    this.parcelMesh.scale.setScalar(1.3);
    this.group.add(this.parcelMesh);
  }
  update(t: number) {
    this.pin.position.y = 4.4 + Math.sin(t * 2.2 + this.phase) * 0.45;
    this.pin.rotation.y = t * 0.8;
    this.parcelMesh.rotation.y = t * 1.2;
    this.parcelMesh.position.y = 0.6 + Math.sin(t * 2.2 + this.phase) * 0.2;
    const s = 1 + Math.sin(t * 3 + this.phase) * 0.08;
    this.ring.scale.setScalar(s);
    if (this.glowRing) {
      const k = 1 + ((t * 0.9 + this.phase) % 1) * 0.35;
      this.glowRing.scale.setScalar(k);
      (this.glowRing.material as THREE.MeshBasicMaterial).opacity = 0.38 * (1 - ((t * 0.9 + this.phase) % 1)) + 0.08;
    }
    if (this.core) (this.core.material as THREE.MeshBasicMaterial).opacity = 0.45 + Math.sin(t * 4 + this.phase) * 0.15;
  }
}

// ---------- scatter props ----------
export function scatterProps(track: Track, nearestRoad: (x: number, z: number) => { d: number; h: number }, heightAt: (x: number, z: number) => number) {
  const grp = new THREE.Group();
  const rnd = mulberry32(42);
  const placed: { x: number; z: number; r: number }[] = [];
  const ok = (x: number, z: number, r: number, roadGap: number) => {
    const rad = Math.hypot(x, z), a = Math.atan2(z, x);
    if (rad > islandRadius(a) - 8) return false;
    if (nearestRoad(x, z).d < ROAD_HALF + roadGap) return false;
    if (riverDist(x, z) < 8) return false;
    for (const p of placed) if ((p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + r) ** 2) return false;
    return true;
  };
  // houses along the road, alternating sides
  let s = 6;
  let side = 1;
  while (s < track.length) {
    const sm = track.at(s);
    const off = ROAD_HALF + 5.5 + rnd() * 3;
    const x = sm.p.x + sm.n.x * side * off, z = sm.p.z + sm.n.z * side * off;
    if (ok(x, z, 3.6, 4.5)) {
      const h = house(rnd, 0.9 + rnd() * 0.25);
      h.position.set(x, heightAt(x, z) - 0.05, z);
      // face the road
      h.rotation.y = Math.atan2(-sm.n.x * side, -sm.n.z * side);
      grp.add(h);
      placed.push({ x, z, r: 3.6 });
    }
    side *= -1;
    s += 11 + rnd() * 7;
  }
  // lamps
  for (let ls = 0; ls < track.length; ls += 26) {
    const sm = track.at(ls);
    const sd = (Math.floor(ls / 26) % 2) ? 1 : -1;
    const x = sm.p.x + sm.n.x * sd * (ROAD_HALF + 1.6), z = sm.p.z + sm.n.z * sd * (ROAD_HALF + 1.6);
    if (riverDist(x, z) < 9) continue;
    const l = lamp();
    l.position.set(x, sm.p.y, z);
    grp.add(l);
  }
  // trees
  for (let i = 0; i < 420; i++) {
    const x = (rnd() - 0.5) * 220, z = (rnd() - 0.5) * 220;
    const piney = rnd() > 0.35;
    if (!ok(x, z, 1.8, 2.6)) continue;
    const t = piney ? pine(rnd) : roundTree(rnd);
    t.position.set(x, heightAt(x, z) - 0.05, z);
    t.rotation.y = rnd() * Math.PI * 2;
    grp.add(t);
    placed.push({ x, z, r: 1.6 });
  }
  // windmill on a hill
  for (let i = 0; i < 60; i++) {
    const x = (rnd() - 0.5) * 120, z = -30 - rnd() * 60;
    if (!ok(x, z, 4, 6)) continue;
    const w = windmill();
    w.position.set(x, heightAt(x, z) - 0.1, z);
    w.rotation.y = rnd() * 1 - 0.5;
    grp.add(w);
    grp.userData.windmill = w;
    break;
  }
  return grp;
}
