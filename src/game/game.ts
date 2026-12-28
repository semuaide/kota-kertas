import * as THREE from "three";
import { Track, buildTerrain, buildSea, buildRiver, buildRoad, buildBridges, clamp, lerp, mulberry32, ROAD_HALF } from "./world";
import { Truck, Beacon, scatterProps } from "./props";
import { audio } from "./audio";

export type Mode = "senja" | "kebut" | "santai";
export interface ModeCfg { id: Mode; name: string; desc: string; target: number; time: number; speed: number; comboGain: number }
export const MODES: ModeCfg[] = [
  { id: "senja", name: "Kurir Senja", desc: "6 paket · 75 detik", target: 6, time: 75, speed: 1, comboGain: 1 },
  { id: "kebut", name: "Kebut Cepat", desc: "Lebih cepat · kombo drift tinggi", target: 8, time: 70, speed: 1.22, comboGain: 1.6 },
  { id: "santai", name: "Keliling Santai", desc: "Tanpa batas waktu", target: 6, time: 0, speed: 0.9, comboGain: 1 },
];

export interface HudState {
  delivered: number; target: number; time: number; timed: boolean; combo: number; score: number; speed: number; drifting: boolean; boost: number;
}
export interface GameEvents {
  hud: (h: HudState) => void;
  toast: (title: string, sub: string) => void;
  banner: (text: string, sub?: string) => void;
  end: (win: boolean, delivered: number, score: number) => void;
}

type State = "title" | "play" | "paused" | "ended";

export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  track = new Track();
  truck = new Truck();
  state: State = "title";
  mode: ModeCfg = MODES[0];
  events: GameEvents;

  // vehicle state
  pos = new THREE.Vector3();
  heading = 0;          // direction the truck faces
  velAngle = 0;         // direction of travel
  speed = 0;
  steer = 0;            // input -1..1
  steerSmooth = 0;
  slip = 0;
  hint = -1;
  roll = 0; pitch = 0; bounce = 0; bounceV = 0;
  wheelSpin = 0;
  springKick = false;
  kerbHit = false;
  sparks: { m: THREE.Mesh; life: number; v: THREE.Vector3 }[] = [];

  delivered = 0; score = 0; timeLeft = 75; elapsed = 0;
  combo = 0; driftTime = 0; driftActive = false; comboTimer = 0;
  boostT = 0; magnetT = 0;
  beacons: Beacon[] = [];
  beaconS: number[] = [];
  activeBeacon = 0;
  deliveryCooldown = 0;

  marks: THREE.InstancedMesh;
  markEdges!: THREE.InstancedMesh;
  markIdx = 0;
  lastMark: THREE.Vector3[] = [new THREE.Vector3(1e9, 0, 0), new THREE.Vector3(1e9, 0, 0)];
  wasDrifting = false;
  puffs: { m: THREE.Mesh; life: number; max: number; v: THREE.Vector3 }[] = [];
  confetti: { m: THREE.Mesh; v: THREE.Vector3; life: number; spin: THREE.Vector3 }[] = [];
  clock = new THREE.Clock();
  t = 0;
  camPos = new THREE.Vector3();
  titleSnap = true;
  windmill: THREE.Group | null = null;
  sun!: THREE.DirectionalLight;
  keys = new Set<string>();
  autopilot = false;
  endTimer = 0;

  constructor(canvas: HTMLCanvasElement, events: GameEvents) {
    this.events = events;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 900);

    // sky gradient dome
    const skyGeo = new THREE.SphereGeometry(600, 24, 16);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      uniforms: { top: { value: new THREE.Color("#f7c9a3") }, mid: { value: new THREE.Color("#fbe3c4") }, bot: { value: new THREE.Color("#fff3df") } },
      vertexShader: "varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: "varying vec3 vP; uniform vec3 top; uniform vec3 mid; uniform vec3 bot; void main(){ float h = normalize(vP).y; vec3 c = h > 0.15 ? mix(mid, top, smoothstep(0.15, 0.7, h)) : mix(bot, mid, smoothstep(-0.1, 0.15, h)); gl_FragColor = vec4(c, 1.0); }",
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));
    this.scene.fog = new THREE.Fog("#f8dcc0", 150, 380);

    const hemi = new THREE.HemisphereLight("#fff1dc", "#b59a78", 0.85);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight("#ffe2b8", 2.4);
    this.sun.position.set(-60, 80, 40);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 10; sc.far = 260;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 4;
    this.scene.add(this.sun, this.sun.target);

    const terr = buildTerrain(this.track);
    this.scene.add(terr.mesh);
    this.scene.add(buildSea());
    this.scene.add(buildRiver());
    this.scene.add(buildRoad(this.track));
    this.scene.add(buildBridges(this.track));

    // height lookup via raycast
    terr.mesh.updateMatrixWorld(true);
    const ray = new THREE.Raycaster();
    const down = new THREE.Vector3(0, -1, 0);
    const heightAt = (x: number, z: number) => {
      ray.set(new THREE.Vector3(x, 80, z), down);
      const hit = ray.intersectObject(terr.mesh, false)[0];
      return hit ? hit.point.y : 0;
    };
    const props = scatterProps(this.track, terr.nearestRoad, heightAt);
    this.windmill = (props.userData.windmill as THREE.Group) || null;
    this.scene.add(props);

    this.scene.add(this.truck.root);

    // beacons
    for (let i = 0; i < 4; i++) { const b = new Beacon(i === 0 ? "#ffb347" : "#f3c98a"); this.beacons.push(b); this.scene.add(b.group); }

    // tire marks
    const mg = new THREE.PlaneGeometry(0.42, 1.25); mg.rotateX(-Math.PI / 2);
    this.marks = new THREE.InstancedMesh(mg, new THREE.MeshBasicMaterial({ color: "#fffdf7", transparent: true, opacity: 0.96, depthWrite: false }), 900);
    const eg = new THREE.PlaneGeometry(0.62, 1.3); eg.rotateX(-Math.PI / 2);
    this.markEdges = new THREE.InstancedMesh(eg, new THREE.MeshBasicMaterial({ color: "#8a5a3c", transparent: true, opacity: 0.28, depthWrite: false }), 900);
    const hide = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < 900; i++) { this.marks.setMatrixAt(i, hide); this.markEdges.setMatrixAt(i, hide); }
    this.marks.renderOrder = 3;
    this.marks.frustumCulled = false;
    this.markEdges.renderOrder = 2;
    this.markEdges.frustumCulled = false;
    this.scene.add(this.markEdges, this.marks);

    // puffs pool
    const puffGeo = new THREE.IcosahedronGeometry(0.28, 0);
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(puffGeo, new THREE.MeshStandardMaterial({ color: "#fffaf0", transparent: true, opacity: 0, flatShading: true, roughness: 1 }));
      m.visible = false;
      this.scene.add(m);
      this.puffs.push({ m, life: 0, max: 1, v: new THREE.Vector3() });
    }
    const sparkGeo = new THREE.TetrahedronGeometry(0.16, 0);
    const sparkCols = ["#ffd166", "#ff8a4c", "#fff4cf"];
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(sparkGeo, new THREE.MeshBasicMaterial({ color: sparkCols[i % 3], transparent: true, opacity: 0.95 }));
      m.visible = false; this.scene.add(m);
      this.sparks.push({ m, life: 0, v: new THREE.Vector3() });
    }
    const confGeo = new THREE.PlaneGeometry(0.35, 0.5);
    const confCols = ["#d9664c", "#f3c26b", "#8aa56a", "#fff6e6", "#e7a3a0"];
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(confGeo, new THREE.MeshBasicMaterial({ color: confCols[i % confCols.length], side: THREE.DoubleSide }));
      m.visible = false; this.scene.add(m);
      this.confetti.push({ m, v: new THREE.Vector3(), life: 0, spin: new THREE.Vector3() });
    }

    this.resetTruck(0);
    this.resize();
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("keydown", (e) => { this.keys.add(e.key); });
    window.addEventListener("keyup", (e) => { this.keys.delete(e.key); });
    this.renderer.setAnimationLoop(() => this.frame());
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < 0.8 ? 58 : 50;
    this.camera.updateProjectionMatrix();
  }

  resetTruck(s: number) {
    const sm = this.track.at(s);
    this.pos.copy(sm.p);
    this.heading = Math.atan2(sm.t.x, sm.t.z);
    this.velAngle = this.heading;
    this.speed = 0; this.slip = 0; this.steerSmooth = 0;
    this.hint = Math.floor(sm.s / this.track.length * this.track.N);
  }

  start(mode: Mode) {
    this.mode = MODES.find((m) => m.id === mode)!;
    this.state = "play";
    this.delivered = 0; this.score = 0; this.elapsed = 0;
    this.timeLeft = this.mode.time;
    this.combo = 0; this.driftTime = 0; this.comboTimer = 0; this.boostT = 0; this.magnetT = 0;
    this.resetTruck(0);
    this.speed = 6;
    this.beaconS = [];
    this.activeBeacon = 0;
    this.placeBeacons(30);
    this.events.banner(this.mode.name, this.mode.time ? `Antar ${this.mode.target} paket dalam ${this.mode.time} detik` : "Santai saja, antar 6 paket");
  }
  toTitle() { this.state = "title"; this.resetTruck(46); this.camPos.set(0, 0, 0); this.titleSnap = true; this.beacons.forEach((b) => (b.group.visible = false)); }
  pause() { if (this.state === "play") { this.state = "paused"; audio.engine(0, false); audio.drift(0); } }
  resume() { if (this.state === "paused") this.state = "play"; }

  placeBeacons(firstAhead: number) {
    const nr = this.track.nearest(this.pos.x, this.pos.z, this.hint);
    let s = nr.s + firstAhead;
    this.beaconS = [];
    const rnd = mulberry32(Math.floor(this.elapsed * 100) + this.delivered * 17 + 5);
    for (let i = 0; i < this.beacons.length; i++) {
      this.beaconS.push(s);
      s += 55 + rnd() * 45;
    }
    this.syncBeacons();
  }
  syncBeacons() {
    this.beacons.forEach((b, i) => {
      const sm = this.track.at(this.beaconS[i]);
      const side = i % 2 === 0 ? 0 : 0;
      b.group.position.set(sm.p.x + sm.n.x * side, sm.p.y + 0.05, sm.p.z + sm.n.z * side);
      b.group.visible = true;
      const active = i === 0;
      (b.ring.material as THREE.MeshBasicMaterial).opacity = active ? 0.9 : 0.28;
      (b.beam.material as THREE.MeshBasicMaterial).opacity = active ? 0.22 : 0.06;
      b.pin.visible = active;
      b.parcelMesh.visible = true;
      b.group.scale.setScalar(active ? 1 : 0.75);
    });
  }

  // ---------- input ----------
  setSteer(v: number) { this.steer = clamp(v, -1, 1); }

  puff(x: number, y: number, z: number, big = 1) {
    const p = this.puffs.find((q) => q.life <= 0);
    if (!p) return;
    p.life = p.max = 0.7 + Math.random() * 0.4;
    p.m.visible = true;
    p.m.position.set(x, y, z);
    p.m.scale.setScalar(0.4 * big);
    p.v.set((Math.random() - 0.5) * 0.8, 0.6 + Math.random() * 0.5, (Math.random() - 0.5) * 0.8);
  }
  spark(x: number, y: number, z: number) {
    const p = this.sparks.find((q) => q.life <= 0);
    if (!p) return;
    p.life = 0.45 + Math.random() * 0.25;
    p.m.visible = true;
    p.m.position.set(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 0.6);
    p.m.scale.setScalar(0.6 + Math.random() * 0.5);
    p.v.set(-Math.sin(this.heading) * 3 + (Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, -Math.cos(this.heading) * 3 + (Math.random() - 0.5) * 2);
  }
  burst(at: THREE.Vector3) {
    let n = 0;
    for (const c of this.confetti) {
      if (c.life > 0) continue;
      c.life = 1.4 + Math.random() * 0.6;
      c.m.visible = true;
      c.m.position.copy(at).add(new THREE.Vector3(0, 1.5, 0));
      c.v.set((Math.random() - 0.5) * 7, 5 + Math.random() * 5, (Math.random() - 0.5) * 7);
      c.spin.set(Math.random() * 8, Math.random() * 8, Math.random() * 8);
      if (++n >= 26) break;
    }
  }
  addMark(x: number, y: number, z: number, ang: number) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang);
    const one = new THREE.Vector3(1, 1, 1);
    this.markEdges.setMatrixAt(this.markIdx, new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.006, z), q, one));
    this.marks.setMatrixAt(this.markIdx, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, one));
    this.markIdx = (this.markIdx + 1) % 900;
    this.marks.instanceMatrix.needsUpdate = true;
    this.markEdges.instanceMatrix.needsUpdate = true;
  }
  // continuous chalk streak: fill the gap between the previous stamp and the current wheel position
  streak(i: number, x: number, y: number, z: number, ang: number) {
    const last = this.lastMark[i];
    const d = Math.hypot(x - last.x, z - last.z);
    if (d > 6) { last.set(x, y, z); this.addMark(x, y, z, ang); return; }
    const step = 0.32;
    if (d < step) return;
    const n = Math.min(12, Math.floor(d / step));
    for (let k = 1; k <= n; k++) {
      const f = (k * step) / d;
      this.addMark(last.x + (x - last.x) * f, y, last.z + (z - last.z) * f, ang);
    }
    const f = (n * step) / d;
    last.set(last.x + (x - last.x) * f, y, last.z + (z - last.z) * f);
  }

  deliver() {
    this.delivered++;
    const bonus = 100 + this.combo * 25;
    this.score += bonus;
    audio.deliver();
    const b = this.beacons[0];
    this.burst(b.group.position);
    this.bounceV += 3;
    // shift beacons
    this.beaconS.shift();
    const last = this.beaconS[this.beaconS.length - 1];
    this.beaconS.push(last + 55 + Math.random() * 45);
    this.syncBeacons();
    this.deliveryCooldown = 0.6;
    // auto power-up, non-blocking
    const k = this.delivered % 3;
    if (this.mode.time && k === 0) { this.timeLeft += 8; this.events.toast("Waktu +8d", "Bonus antar paket"); }
    else if (k === 1) { this.boostT = 3.2; audio.boost(); this.events.toast("Turbo Kertas", "Kecepatan bertambah sesaat"); }
    else { this.magnetT = 9; this.events.toast("Magnet Paket", "Area antar paket melebar"); }
    if (this.delivered >= this.mode.target) this.finish(true);
  }

  finish(win: boolean) {
    if (this.state !== "play") return;
    this.state = "ended";
    audio.engine(0, false); audio.drift(0);
    audio.finish(win);
    this.events.end(win, this.delivered, this.score);
  }

  update(dt: number) {
    const playing = this.state === "play";
    const title = this.state === "title";
    let steerIn = this.steer;
    if (this.keys.has("ArrowLeft") || this.keys.has("a")) steerIn = -1;
    if (this.keys.has("ArrowRight") || this.keys.has("d")) steerIn = 1;

    const nr = this.track.nearest(this.pos.x, this.pos.z, this.hint);
    this.hint = nr.idx;

    if (this.autopilot && !title) {
      // gentle autopilot following the road, with drift on curves
      const ahead = this.track.at(nr.s + 9 + this.speed * 0.25);
      const want = Math.atan2(ahead.p.x - this.pos.x, ahead.p.z - this.pos.z);
      let diff = want - this.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      steerIn = clamp(diff * 2.4 + nr.lat * 0.10, -1, 1);
    }
    if (this.state === "ended" || this.state === "paused") steerIn = 0;

    const maxSpeed = (title ? 15 : 23) * this.mode.speed * (this.boostT > 0 ? 1.35 : 1);
    const driving = playing || this.autopilot;
    if (driving && this.state !== "ended") {
      const accel = 11 * this.mode.speed;
      this.speed += (accel - this.speed * 0.18) * dt;
      if (this.speed > maxSpeed) this.speed = lerp(this.speed, maxSpeed, 1 - Math.exp(-3 * dt));
    } else {
      this.speed = lerp(this.speed, 0, 1 - Math.exp(-1.5 * dt));
    }

    this.steerSmooth = lerp(this.steerSmooth, steerIn, 1 - Math.exp(-9 * dt));
    const sp = this.speed;
    const speedFactor = clamp(sp / 10, 0, 1);
    // steering turns the heading
    const turnRate = 2.1 * speedFactor * (1 - clamp(sp / 60, 0, 0.35));
    this.heading += this.steerSmooth * turnRate * dt;

    // slip: velocity direction follows heading with grip; hard steering at speed loosens grip
    let hd = this.heading - this.velAngle;
    while (hd > Math.PI) hd -= Math.PI * 2;
    while (hd < -Math.PI) hd += Math.PI * 2;
    const hard = Math.abs(this.steerSmooth);
    const driftWant = hard > 0.45 && sp > 8;
    const grip = driftWant ? 1.5 - hard * 0.4 : 7.5;
    // counter-steer: steering opposite to slip restores grip
    const counter = Math.sign(this.steerSmooth) !== Math.sign(hd) && Math.abs(hd) > 0.08;
    const g = counter ? grip + 4 : grip;
    this.velAngle += hd * (1 - Math.exp(-g * dt));
    let slip = this.heading - this.velAngle;
    while (slip > Math.PI) slip -= Math.PI * 2;
    while (slip < -Math.PI) slip += Math.PI * 2;
    this.slip = slip;
    const drifting = Math.abs(slip) > 0.14 && sp > 7 && driving;
    if (drifting) this.speed -= Math.abs(slip) * 3.2 * dt;

    // off-road slowdown & soft boundary
    const lat = nr.lat;
    const offroad = Math.abs(lat) > ROAD_HALF + 0.4;
    if (offroad) this.speed -= (Math.abs(lat) - ROAD_HALF) * 2.2 * dt;
    if (Math.abs(lat) > ROAD_HALF + 1.6) {
      // push back toward road
      const sm = this.track.at(nr.s);
      const push = (Math.abs(lat) - ROAD_HALF - 1.6) * 9 * dt * Math.sign(lat);
      this.pos.x -= sm.n.x * push; this.pos.z -= sm.n.z * push;
      this.speed *= 1 - 0.8 * dt;
      // kerb bump: scrub the outward part of the slide and turn the truck back toward the road
      const outward = Math.sin(this.velAngle) * sm.n.x + Math.cos(this.velAngle) * sm.n.z;
      if (Math.sign(outward) === Math.sign(lat)) {
        const tang = Math.atan2(sm.t.x, sm.t.z);
        let dv = tang - this.velAngle; while (dv > Math.PI) dv -= Math.PI * 2; while (dv < -Math.PI) dv += Math.PI * 2;
        const k = 1 - Math.exp(-5 * dt);
        this.velAngle += dv * k;
        this.heading += dv * k * 0.6;
        if (!this.kerbHit) { this.bounceV += 2.2; this.kerbHit = true; }
      }
    } else if (Math.abs(lat) < ROAD_HALF) this.kerbHit = false;

    // cruise assist: with no steering the kei-truck gently follows the road curve and eases back to centre,
    // so a one-thumb player only steers for corners and drifts; hard steering switches it off for drifting
    if (playing && this.speed > 1) {
      const assist = 1 - clamp((Math.abs(this.steerSmooth) - 0.12) / 0.33, 0, 1);
      if (assist > 0) {
        const na0 = this.track.nearest(this.pos.x, this.pos.z, this.hint);
        const sm0 = this.track.at(na0.s);
        const tang = Math.atan2(sm0.t.x, sm0.t.z);
        let dh = tang - this.heading; while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
        let dv = tang - this.velAngle; while (dv > Math.PI) dv -= Math.PI * 2; while (dv < -Math.PI) dv += Math.PI * 2;
        const k = (1 - Math.exp(-7 * dt)) * assist;
        this.heading += dh * k;
        this.velAngle += dv * k;
        const pull = na0.lat * (1 - Math.exp(-2.2 * dt)) * assist;
        this.pos.x -= sm0.n.x * pull; this.pos.z -= sm0.n.z * pull;
      }
    }
    this.pos.x += Math.sin(this.velAngle) * this.speed * dt;
    this.pos.z += Math.cos(this.velAngle) * this.speed * dt;
    if (playing) {
      // hard limit after moving: the kei-truck never leaves the road shoulder
      const na = this.track.nearest(this.pos.x, this.pos.z, this.hint);
      if (Math.abs(na.lat) > ROAD_HALF + 1.3) {
        const sm3 = this.track.at(na.s);
        const over = (Math.abs(na.lat) - ROAD_HALF - 1.3) * Math.sign(na.lat);
        this.pos.x -= sm3.n.x * over; this.pos.z -= sm3.n.z * over;
      }
    }
    if (this.autopilot && !title) {
      // demo driver: stay glued to the road centre line
      const nn = this.track.nearest(this.pos.x, this.pos.z, this.hint);
      const c = this.track.at(nn.s);
      const pull = nn.lat * (1 - Math.exp(-3 * dt));
      this.pos.x -= c.n.x * pull; this.pos.z -= c.n.z * pull;
      const tang = Math.atan2(c.t.x, c.t.z);
      let dh = tang - this.heading; while (dh > Math.PI) dh -= Math.PI * 2; while (dh < -Math.PI) dh += Math.PI * 2;
      this.heading += dh * (1 - Math.exp(-4 * dt));
      let dv = tang - this.velAngle; while (dv > Math.PI) dv -= Math.PI * 2; while (dv < -Math.PI) dv += Math.PI * 2;
      this.velAngle += dv * (1 - Math.exp(-4 * dt));
    }
    const sm = this.track.at(nr.s);
    const groundY = sm.p.y;

    // drift combo
    if (playing) {
      if (drifting && Math.abs(lat) < ROAD_HALF + 1.8) {
        this.driftTime += dt;
        this.driftActive = true;
        this.comboTimer = 1.6;
      } else if (this.driftActive) {
        if (this.driftTime > 0.55) {
          this.combo++;
          const pts = Math.round(50 * this.combo * this.mode.comboGain);
          this.score += pts;
          audio.combo(this.combo);
          if (this.combo >= 2) { this.boostT = Math.max(this.boostT, 1.6 + this.combo * 0.25); audio.boost(); this.events.toast(`Drift Bersih ×${this.combo}`, `+${pts} poin · dorongan kecepatan`); }
          else this.events.toast("Drift Bersih", `+${pts} poin`);
        }
        this.driftActive = false; this.driftTime = 0;
      }
      if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0 && !this.driftActive) this.combo = 0; }
      this.boostT = Math.max(0, this.boostT - dt);
      this.magnetT = Math.max(0, this.magnetT - dt);
      this.elapsed += dt;
      if (this.mode.time) {
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) { this.timeLeft = 0; this.finish(false); }
      }
      // delivery check
      this.deliveryCooldown -= dt;
      const b = this.beacons[0].group.position;
      const dist = Math.hypot(b.x - this.pos.x, b.z - this.pos.z);
      if (dist < (this.magnetT > 0 ? 9.0 : 6.4) && this.deliveryCooldown <= 0) this.deliver();
      // passed beacon? recycle it ahead
      const bs = this.track.nearest(b.x, b.z).s;
      let ds = bs - nr.s;
      while (ds > this.track.length / 2) ds -= this.track.length;
      while (ds < -this.track.length / 2) ds += this.track.length;
      if (ds < -8) {
        this.beaconS.shift();
        this.beaconS.push(this.beaconS[this.beaconS.length - 1] + 50 + Math.random() * 40);
        this.syncBeacons();
      }
    }

    // ---- visuals: truck transform ----
    const tr = this.truck;
    tr.root.position.set(this.pos.x, groundY + 0.05, this.pos.z);
    tr.root.rotation.y = this.heading;
    // suspension bounce
    const bump = Math.sin(this.t * 15) * 0.035 * clamp(sp / 15, 0, 1) + Math.sin(this.t * 9.3 + 1) * 0.02 * clamp(sp / 15, 0, 1) + (offroad ? Math.sin(this.t * 31) * 0.06 : 0);
    this.bounceV += (-this.bounce * 42 - this.bounceV * 5.2) * dt;
    // drift entry kicks the springs
    if (drifting && !this.springKick) { this.bounceV += 1.6; this.springKick = true; }
    if (!drifting) this.springKick = false;
    this.bounce += this.bounceV * dt;
    const targetRoll = -this.steerSmooth * 0.11 * speedFactor - slip * 0.25;
    this.roll = lerp(this.roll, targetRoll, 1 - Math.exp(-8 * dt));
    const targetPitch = -(driving ? 0.025 : 0) + (this.state === "ended" ? 0 : 0);
    this.pitch = lerp(this.pitch, targetPitch, 1 - Math.exp(-5 * dt));
    tr.body.rotation.z = this.roll * 1.35;
    tr.body.rotation.x = this.pitch;
    tr.body.position.y = bump + this.bounce;
    tr.parcels.forEach((p, i) => { p.rotation.z = this.roll * (1.5 + i * 0.3); p.position.y = (i === 3 ? 1.66 : 0.97) + Math.abs(Math.sin(this.t * 12 + i)) * 0.02 * speedFactor + Math.max(0, this.bounce) * 0.5; });
    for (const fw of tr.frontWheels) fw.rotation.y = this.steerSmooth * 0.45;
    this.wheelSpin += sp * dt / 0.46;
    for (const w of tr.wheels) w.rotation.x = this.wheelSpin;

    // arrow points to next beacon
    if (playing) {
      const b = this.beacons[0].group.position;
      const a = Math.atan2(b.x - this.pos.x, b.z - this.pos.z);
      let rel = a - this.heading;
      tr.arrow.rotation.y = rel;
      tr.arrow.visible = true;
      tr.arrow.position.y = 3.35 + Math.sin(this.t * 3) * 0.12;
    } else tr.arrow.visible = false;

    // tire marks & smoke
    if (drifting) {
      const back = new THREE.Vector3(-Math.sin(this.heading), 0, -Math.cos(this.heading));
      const side = new THREE.Vector3(Math.cos(this.heading), 0, -Math.sin(this.heading));
      for (let wi = 0; wi < 2; wi++) {
        const s = wi === 0 ? -1 : 1;
        const x = this.pos.x + back.x * 1.2 + side.x * s * 0.98;
        const z = this.pos.z + back.z * 1.2 + side.z * s * 0.98;
        if (!this.wasDrifting) this.lastMark[wi].set(x, 0, z);
        this.streak(wi, x, groundY + 0.08, z, this.velAngle);
        if (Math.random() < 0.45) this.puff(x, groundY + 0.3, z, 1.5);
      }
    }
    this.wasDrifting = drifting;
    // turbo: warm paper sparks trailing from the exhaust
    if (this.boostT > 0 && driving && Math.random() < 0.8) {
      const bx = this.pos.x - Math.sin(this.heading) * 2.3, bz = this.pos.z - Math.cos(this.heading) * 2.3;
      this.spark(bx, groundY + 0.6, bz);
    }
    // exhaust puffs
    if (driving && Math.random() < dt * (4 + sp * 0.3)) {
      const bx = this.pos.x - Math.sin(this.heading) * 2.2 + Math.cos(this.heading) * 0.6;
      const bz = this.pos.z - Math.cos(this.heading) * 2.2 - Math.sin(this.heading) * 0.6;
      this.puff(bx, groundY + 0.55, bz, 0.8);
    }

    // audio
    if (playing) { audio.engine(clamp(sp / 26, 0, 1), true); audio.drift(drifting ? clamp(Math.abs(slip) * 2.2, 0.2, 1) : 0); }
    else if (title) { audio.engine(0.3, true); audio.drift(0); }

    // beacons animate
    this.beacons.forEach((b) => b.update(this.t));
    if (this.windmill) (this.windmill.userData.blades as THREE.Group).rotation.z += dt * 0.6;

    // particles
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.m.position.addScaledVector(p.v, dt);
      const k = 1 - p.life / p.max;
      p.m.scale.setScalar(0.4 + k * 1.1);
      (p.m.material as THREE.MeshStandardMaterial).opacity = Math.max(0, 0.75 * (1 - k));
      if (p.life <= 0) p.m.visible = false;
    }
    for (const p of this.sparks) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += dt * 6; p.m.rotation.y += dt * 5;
      p.m.scale.multiplyScalar(1 - dt * 1.6);
      if (p.life <= 0) p.m.visible = false;
    }
    for (const c of this.confetti) {
      if (c.life <= 0) continue;
      c.life -= dt;
      c.v.y -= 9 * dt;
      c.m.position.addScaledVector(c.v, dt);
      c.m.rotation.x += c.spin.x * dt; c.m.rotation.y += c.spin.y * dt;
      if (c.life <= 0) c.m.visible = false;
    }

    // ---- camera ----
    this.truck.root.scale.setScalar(title ? 1.15 : 1);
    if (title) {
      const a = 0.55 + Math.sin(this.t * 0.05) * 0.22;
      const portrait = this.camera.aspect < 0.8;
      // three-quarter front view, close enough that the kei-truck reads clearly
      const R = portrait ? 10.8 : 11.5;
      const ang = this.heading + Math.PI + 0.62 + (a - 0.55) * 0.3;
      const cx = this.pos.x, cz = this.pos.z;
      const desired = new THREE.Vector3(cx + Math.sin(ang) * R, groundY + (portrait ? 4.8 : 5.4), cz + Math.cos(ang) * R);
      if (this.titleSnap) { this.camPos.copy(desired); this.titleSnap = false; }
      else this.camPos.lerp(desired, 1 - Math.exp(-1.5 * dt));
      this.camera.position.copy(this.camPos);
      // aim above the truck so it sits below centre, in the gap between tagline and route panel
      const fwd = portrait ? 0 : 0;
      this.camera.lookAt(cx + Math.sin(this.heading) * fwd, groundY + (portrait ? 1.7 : 1.8), cz + Math.cos(this.heading) * fwd);
    } else {
      const portrait = this.camera.aspect < 0.8;
      const back = portrait ? 11.8 : 11;
      const hgt = portrait ? 7.4 : 6.2;
      // camera follows velocity direction blended with heading
      let ca = this.velAngle;
      const bx = this.pos.x - Math.sin(ca) * back, bz = this.pos.z - Math.cos(ca) * back;
      const desired = new THREE.Vector3(bx, groundY + hgt, bz);
      this.camPos.lerp(desired, 1 - Math.exp(-4.5 * dt));
      this.camera.position.copy(this.camPos);
      const look = new THREE.Vector3(this.pos.x + Math.sin(this.velAngle) * 7, groundY + 1.2, this.pos.z + Math.cos(this.velAngle) * 7);
      this.camera.lookAt(look);
      if (drifting) this.camera.rotateZ(slip * 0.08);
    }
    // shadow follows truck
    this.sun.position.set(this.pos.x - 60, 80, this.pos.z + 40);
    this.sun.target.position.set(this.pos.x, 0, this.pos.z);

    if (playing) {
      this.events.hud({ delivered: this.delivered, target: this.mode.target, time: this.timeLeft, timed: !!this.mode.time, combo: this.combo, score: this.score, speed: this.speed, drifting, boost: this.boostT });
    }
  }

  frame() {
    const dt = Math.min(this.clock.getDelta(), 0.12);
    this.t += dt;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }
}
