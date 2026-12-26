/**
 * „Fuchs im Anflug“ – die Bühne: setzt Modelle, Kamera, Licht, Animationen und Partikel zusammen.
 * Bekommt pro Bild den Flug-Zustand + Serverzeit; entscheidet nichts über das Spiel.
 */
import {
  P_MAX,
  P_STRIDE,
  RX,
  RY,
  RZ,
  Renderer,
  S,
  T,
  apply,
  basis,
  chain,
  cross,
  lookAt,
  mix,
  mul,
  norm,
  perspective,
  rgb,
  rod,
  type Draw,
  type Light,
  type M4,
  type Mesh,
  type V3,
} from "./client-gl";
import * as M from "./client-models";
import { HENS, IDEAL, LATE, ORBIT, advance, alive, cloneFlight, pose, type Flight, type FlightEvent, type Seg } from "./logic";

const HALF = Math.PI / 2;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const FOV = 0.6;

interface Particle {
  p: V3;
  v: V3;
  c: V3;
  a: number;
  s0: number;
  s1: number;
  rot: number;
  vr: number;
  type: number;
  t: number;
  life: number;
  grav: number;
  drag: number;
}
interface Runaway {
  seat: number;
  k: number;
  p: V3;
  v: V3;
  t: number;
  spin: V3;
}

const DAY: Omit<Light, "sun" | "lamps"> = {
  sunC: [3.3, 2.6, 1.75], skyC: [0.46, 0.68, 1.12], gndC: [0.3, 0.3, 0.24],
  top: [0.13, 0.4, 0.92], mid: [0.55, 0.85, 1.15], fog: [0.3, 0.62, 1.05], cloud: [3.6, 3.4, 3.3], night: 0, expo: 0.56,
};
const NIGHT: Omit<Light, "sun" | "lamps"> = {
  sunC: [0.3, 0.46, 1.0], skyC: [0.07, 0.11, 0.34], gndC: [0.05, 0.05, 0.12],
  top: [0.012, 0.018, 0.085], mid: [0.09, 0.09, 0.3], fog: [0.05, 0.06, 0.2], cloud: [0.13, 0.15, 0.4], night: 1, expo: 0.85,
};

export interface SceneState {
  flight: Flight | null;
  /** Platz, aus dessen Sicht gezeigt wird (null = Rundflug der Kamera) */
  seat: number | null;
  full: boolean;
}

export class Scene {
  private r: Renderer;
  private m: Record<string, Mesh> = {};
  private stations: Mesh[];
  private levers: Mesh[];
  private hens: Mesh[][];
  private brollies: Mesh[];
  private wings: Mesh[];
  private clouds: { mesh: Mesh; r: number; a: number; y: number; s: number; v: number }[] = [];
  private parts: Particle[] = [];
  private pData = new Float32Array(P_MAX * P_STRIDE);
  private runaways: Runaway[] = [];
  /** angezeigte Hühner je Platz + Zeitpunkt, zu dem ein Huhn zurückkam */
  private shown = [HENS, HENS, HENS, HENS];
  private popIn = [-9, -9, -9, -9];
  private joy = [-9, -9, -9, -9];
  /** Wippen: Winkel + Geschwindigkeit (Feder) */
  private lev = [0, 1, 2, 3].map(() => ({ a: 0, v: 0, glow: 0 }));
  private henYaw: number[][] = [0, 1, 2, 3].map(() => [0, 0, 0]);
  private time = 0;
  private az = 0.6;
  private el = 0.8;
  private dist = 30;
  private shiftY = 0;
  private shake = 0;
  private spin = 0;
  private propA = 0;
  private seg: Seg | null = null;
  private offA = 0;
  private offH = 0;
  private fwd: V3 = [1, 0, 0];
  private up: V3 = [0, 1, 0];
  private pos: V3 = [0, 3, ORBIT];
  private lastPos: V3 = [0, 3, ORBIT];
  private vel: V3 = [0, 0, 0];
  private puff = 0;
  private presumed: { n: number; f: Flight } | null = null;
  private vp: M4 = S(1);
  private scale = 1;
  private slow = 0;
  private laugh = -9;
  private yelp = -9;
  night = false;
  calm = false;
  w = 1;
  h = 1;
  /** Flughöhe und Tempo – für das Motorgeräusch */
  engine = { h: 1, speed: 0 };

  constructor(readonly canvas: HTMLCanvasElement) {
    this.r = new Renderer(canvas);
    const mk = this.r.mesh.bind(this.r);
    this.m = {
      island: mk(M.island()), tower: mk(M.tower()), head: mk(M.head()), sails: mk(M.sails()), boom: mk(M.boom()), rope: mk(M.rope()),
      plane: mk(M.plane()), tail: mk(M.foxTail()), prop: mk(M.propeller()), scarf: mk(M.scarfBit()), patch: mk(M.patch()), egg: mk(M.egg()),
      gear: mk(M.gear(0.86, 26, 0.12, "#e2a63a")), gearS: mk(M.gear(0.2, 8, 0.11, "#c97f4a")),
    };
    this.stations = M.SEAT_HEX.map((c) => mk(M.station(c)));
    this.levers = M.SEAT_HEX.map((c) => mk(M.lever(c)));
    this.hens = M.SEAT_HEX.map((c) => [0, 1, 2].map((k) => mk(M.hen(c, k))));
    this.brollies = M.SEAT_HEX.map((c) => mk(M.brolly(c)));
    this.wings = [0, 1, 2].map((k) => mk(M.henWing(k)));
    const cl = [mk(M.cloud(5)), mk(M.cloud(9)), mk(M.cloud(14))];
    for (let i = 0; i < 13; i++) this.clouds.push({ mesh: cl[i % 3], r: 10.5 + ((i * 37) % 10) * 0.95, a: i * 0.97, y: -9.5 + ((i * 53) % 9) * 0.6, s: 1 + ((i * 29) % 7) * 0.16, v: 0.008 + (i % 4) * 0.004 });
  }

  resize(w: number, h: number): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    const d = Math.min(window.devicePixelRatio || 1, 2) * this.scale;
    const cw = Math.round(this.w * d), ch = Math.round(this.h * d);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
  }

  /** Neuer Flug (Rundenbeginn, Neuladen): Anzeige ohne Effekte angleichen */
  reset(f: Flight | null): void {
    this.shown = f ? [...f.hens] : [HENS, HENS, HENS, HENS];
    this.runaways = [];
    this.seg = null;
    this.presumed = null;
    this.offA = this.offH = 0;
    this.joy = [-9, -9, -9, -9];
  }

  // ---------------------------------------------------------------- Ereignisse → Effekte

  event(e: FlightEvent, mine: boolean): void {
    const col = rgb(M.SEAT_HEX[e.seat]);
    const local = (p: V3) => apply(M.stationMatrix(e.seat), p);
    const L = this.lev[e.seat];
    if (e.type === "flip" || e.type === "whiff") {
      L.v = e.type === "flip" ? 17 : 11;
      L.glow = 1;
      const p = local([0, 0.8, 3.95]);
      if (e.type === "whiff") {
        this.burst(6, p, [1, 0.97, 0.9], 0, 0.9, 0.12, 0.35, 0.5);
        return;
      }
      this.joy[e.seat] = this.time;
      this.yelp = this.time;
      const n = [8, 14, 26][e.q];
      this.add({ p, v: [0, 0.4, 0], c: e.q === 2 ? [1, 0.75, 0.15] : [1, 1, 1], a: 0.95, s0: 0.3, s1: [1.1, 1.7, 2.6][e.q], type: 5, life: 0.4 });
      this.burst(n, p, e.q === 2 ? [1, 0.72, 0.12] : mix(col, [1, 1, 1], 0.4), 2, 3.4, 0.16, 0.05, 0.75, 5);
      this.burst(7, p, [1, 0.97, 0.9], 0, 1.5, 0.2, 0.55, 0.55);
      this.add({ p, v: [0, 0, 0], c: [1.2, 0.8, 0.35], a: 0.9, s0: 1.3, s1: 0.4, type: 4, life: 0.25 });
      this.shake = Math.max(this.shake, mine ? 0.1 + e.q * 0.08 : 0.05);
    } else if (e.type === "hit") {
      const k = Math.max(0, this.shown[e.seat] - 1);
      this.shown[e.seat] = k;
      const p = local([M.HEN_X[k], M.HEN_Y + 0.35, M.HEN_Z]);
      const out = local([M.HEN_X[k] * 0.5, 0, 1]);
      const t = this.vel;
      this.runaways.push({ seat: e.seat, k, p: [...p], v: [out[0] * 0.9 + t[0] * 0.2, 6.4, out[2] * 0.9 + t[2] * 0.2], t: 0, spin: [9, 4, 7] });
      this.burst(26, p, [1, 0.96, 0.88], 1, 3.2, 0.17, 0.15, 2.1, 1.3, 1.8);
      this.burst(9, p, mix(col, [1, 1, 1], 0.2), 1, 3.6, 0.15, 0.13, 2, 1.3, 1.8);
      this.burst(9, p, [1, 0.95, 0.85], 0, 1.7, 0.25, 0.75, 0.6);
      this.burst(6, p, [1, 0.72, 0.12], 2, 3, 0.14, 0.04, 0.6, 4);
      this.shake = Math.max(this.shake, mine ? 0.5 : 0.24);
      this.laugh = this.time;
    } else if (e.type === "egg") {
      this.shown[e.seat] = Math.min(HENS, this.shown[e.seat] + 1);
      this.popIn[e.seat] = this.time;
      const p = local([M.HEN_X[this.shown[e.seat] - 1], M.HEN_Y + 0.4, M.HEN_Z]);
      this.burst(30, p, [1, 0.75, 0.15], 2, 3, 0.15, 0.04, 1, 3);
      this.add({ p, v: [0, 0, 0], c: [1.3, 0.85, 0.25], a: 1, s0: 0.4, s1: 1.8, type: 4, life: 0.7 });
    } else if (e.type === "out") {
      const p = local([0, 0.8, 5.3]);
      this.burst(34, p, [1, 0.96, 0.88], 1, 4.4, 0.18, 0.15, 2.6, 1.2, 1.6);
      this.shake = Math.max(this.shake, 0.4);
    }
  }

  private add(o: Partial<Particle> & { p: V3; v: V3; c: V3 }): void {
    if (this.parts.length >= P_MAX - 40) this.parts.shift();
    this.parts.push({ a: 1, s0: 0.1, s1: 0.1, rot: 0, vr: 0, type: 0, t: 0, life: 1, grav: 0, drag: 0.5, ...o, p: [...o.p] });
  }
  private burst(n: number, p: V3, c: V3, type: number, v: number, s0: number, s1: number, life: number, grav = 0, drag = 1.2): void {
    if (this.calm) n = Math.ceil(n / 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, e = Math.random() * 1.5 - 0.25, s = v * (0.4 + Math.random() * 0.8);
      const k = 0.85 + Math.random() * 0.25;
      this.add({
        p: [p[0] + (Math.random() - 0.5) * 0.3, p[1] + (Math.random() - 0.5) * 0.3, p[2] + (Math.random() - 0.5) * 0.3],
        v: [Math.cos(a) * Math.cos(e) * s, Math.sin(e) * s + v * 0.35, Math.sin(a) * Math.cos(e) * s],
        c: [c[0] * k, c[1] * k, c[2] * k],
        s0: s0 * (0.7 + Math.random() * 0.6), s1, type, life: life * (0.6 + Math.random() * 0.6), grav, drag,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 9, a: type === 0 ? 0.6 : 1,
      });
    }
  }

  // ---------------------------------------------------------------- Bild

  /** Ein Bild zeichnen. `now` = Serverzeit in ms, dt = Sekunden seit dem letzten Bild */
  frame(st: SceneState, now: number, dt: number): void {
    // Langsames Gerät → Auflösung schrittweise senken
    this.slow = dt > 0.026 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    if (this.slow > 45 && this.scale > 0.55) {
      this.scale *= 0.85;
      this.slow = 0;
      this.resize(this.w, this.h);
    }
    dt = Math.min(dt, 0.05);
    this.time += dt;
    const t = this.time;
    const f = st.flight;
    const draws: Draw[] = [];
    const put = (mesh: Mesh, m: M4, o: Partial<Draw> = {}) => draws.push({ mesh, m, ...o });

    if (f) this.fly(f, now, dt);
    const camAz = this.camera(st, dt);

    put(this.m.island, S(1));
    put(this.m.tower, S(1));
    // Drehkopf folgt dem Flieger
    const th = Math.atan2(this.pos[0], this.pos[2]);
    const H = RY(th);
    put(this.m.gear, chain(T(0, 2.08, 0), RY(th)));
    for (let i = 0; i < 4; i++) {
      const a = i * HALF + HALF / 2;
      put(this.m.gearS, chain(T(Math.sin(a) * 1.1, 2.085, Math.cos(a) * 1.1), RY(-th * 4.3 + i)));
    }
    put(this.m.head, H);
    this.spin += dt * (1.2 + this.engine.speed * 0.5);
    put(this.m.sails, chain(H, T(0, 2.75, -1.03), RZ(this.spin)));

    this.drawPlane(put, H, t, dt);
    const lamps = this.drawYards(put, f, now, t, dt);
    this.drawRunaways(put, dt);
    for (const c of this.clouds) {
      const a = c.a + t * c.v;
      put(c.mesh, chain(T(Math.sin(a) * c.r, c.y + Math.sin(t * 0.3 + c.a) * 0.15, Math.cos(a) * c.r), RY(a + 1.2), S(c.s)), { shadow: false, tint: this.night ? [0.28, 0.32, 0.62] : [1.5, 1.45, 1.45] });
    }

    // Zeitmarke auf der eigenen Pfanne: Ring zieht sich zusammen – klein = jetzt drücken
    if (f && st.seat !== null && st.full && f.winner === null && f.seg.target === st.seat && alive(f, st.seat)) {
      const left = f.seg.T + IDEAL - now;
      if (left < 1000 && left > -130) {
        const k = clamp(left / 1000, 0, 1);
        const c: V3 = Math.abs(left) < 95 ? [1, 1, 0.75] : rgb(M.SEAT_HEX[st.seat]);
        this.once(apply(M.stationMatrix(st.seat), [0, 0.62, 3.96]), c, 0.62 + k * 1.5, 6, (k > 0.09 ? 0.75 : 1) * Math.min(1, (1000 - left) / 250));
      }
    }
    const count = this.particles(dt, lamps);

    const base = this.night ? NIGHT : DAY;
    // Sonne steht für jeden Spieler links hinter der Kamera → überall schöne Schatten
    const sa = camAz - 0.95;
    const sun = norm([Math.sin(sa) * 0.75, 1.12, Math.cos(sa) * 0.75]);
    const L: Light = { ...base, sun, lamps: [...lamps, [this.pos[0], this.pos[1] - 0.1, this.pos[2]]] };
    this.r.render(this.view, this.proj, this.eye, draws, this.pData, count, L, t);
  }

  private view: M4 = S(1);
  private proj: M4 = S(1);
  private eye: V3 = [0, 10, 20];

  /** Kamera: im Spiel hinter dem eigenen Hof, sonst langsamer Rundflug. Liefert den Blickwinkel. */
  private camera(st: SceneState, dt: number): number {
    const asp = this.w / this.h;
    const portrait = asp < 0.95;
    const lock = st.full && st.seat !== null;
    if (lock) {
      let d = st.seat! * HALF - this.az;
      d = ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      this.az += d * (1 - Math.exp(-dt * 2.6));
    } else this.az += dt * (this.calm ? 0.02 : 0.1);
    const el = st.full ? (portrait ? 0.86 : 0.66) : 0.56;
    const k = 1 - Math.exp(-dt * 3);
    this.el = lerp(this.el, el, k);
    // Abstand suchen, bei dem die ganze Insel ins Bild passt
    const yLo = st.full ? (portrait ? -0.6 : -0.64) : -0.9, yHi = st.full ? (portrait ? 0.8 : 0.84) : 0.94;
    const pts: V3[] = [[0, 4.4, 0]];
    const rad = st.full ? 6.15 : 7;
    for (let i = 0; i < 16; i++) for (const y of [0, 1.1]) pts.push([Math.sin((i * Math.PI) / 8) * rad, y, Math.cos((i * Math.PI) / 8) * rad]);
    const P = perspective(FOV, asp, 1, 140);
    const see = (d: number) => {
      const eye: V3 = [0, Math.sin(this.el) * d, Math.cos(this.el) * d];
      const m = mul(P, lookAt(eye, [0, 0.4, 0]));
      let x = 0, lo = 9, hi = -9;
      for (const p of pts) {
        const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
        const q = apply(m, p);
        x = Math.max(x, Math.abs(q[0] / w));
        lo = Math.min(lo, q[1] / w);
        hi = Math.max(hi, q[1] / w);
      }
      return { x, lo, hi };
    };
    let a = 9, b = 80;
    for (let i = 0; i < 18; i++) {
      const d = (a + b) / 2, s = see(d);
      if (s.x > 0.985 || s.hi - s.lo > yHi - yLo) a = d;
      else b = d;
    }
    const s = see(b);
    const first = this.dist === 30;
    this.dist = first ? b : lerp(this.dist, b, k);
    const wantShift = (yLo + yHi) / 2 - (s.lo + s.hi) / 2;
    this.shiftY = first ? wantShift : lerp(this.shiftY, wantShift, k);
    // Wackeln
    this.shake = Math.max(0, this.shake - dt * 1.5);
    const q = this.calm ? 0 : this.shake * this.shake * 0.55 + this.shake * 0.1;
    const t = this.time;
    const sx = Math.sin(t * 61) * q, sy = Math.sin(t * 53 + 1) * q;
    const breathe = this.calm ? 0 : Math.sin(t * 0.4) * 0.012;
    const A = this.az + breathe;
    const c = Math.cos(this.el) * this.dist;
    this.eye = [Math.sin(A) * c + sx, Math.sin(this.el) * this.dist + sy, Math.cos(A) * c];
    this.view = lookAt(this.eye, [sx, 0.4 + sy, 0]);
    this.proj = P;
    this.proj[9] = -this.shiftY;
    this.vp = mul(this.proj, this.view);
    return this.az;
  }

  /** Bildschirm-Position (px) eines Punktes in Stations-Koordinaten */
  project(seat: number, p: V3): [number, number] {
    const q = apply(M.stationMatrix(seat), p);
    const m = this.vp;
    const w = m[3] * q[0] + m[7] * q[1] + m[11] * q[2] + m[15];
    const c = apply(m, q);
    return [(c[0] / w / 2 + 0.5) * this.w, (0.5 - c[1] / w / 2) * this.h];
  }

  // ---------------------------------------------------------------- Flugzeug

  private fly(f: Flight, now: number, dt: number): void {
    // Wartet der Server noch auf einen späten Tastendruck, zeigen wir schon den wahrscheinlichen Fortgang
    let g = f;
    if (f.winner === null && f.seg.botAt === null && now > f.seg.T + LATE) {
      if (this.presumed?.n !== f.seg.n) this.presumed = { n: f.seg.n, f: advance(cloneFlight(f), f.seg.T + LATE + 1, () => 0) };
      g = this.presumed.f;
    }
    const s = g.seg;
    const p = pose(s, now);
    if (this.seg && (this.seg.n !== s.n || this.seg.t0 !== s.t0)) {
      // Kurswechsel, der rückwirkend gilt (Netzweg): Unterschied weich ausblenden
      const o = pose(this.seg, now);
      const da = o.a + this.offA - p.a, dh = o.h + this.offH - p.h;
      this.offA = Math.abs(da) < 1.2 ? da : 0;
      this.offH = Math.abs(dh) < 3 ? dh : 0;
    }
    this.seg = s;
    const dec = Math.exp(-dt * 9);
    this.offA *= dec;
    this.offH *= dec;
    const th = (p.a + this.offA) * HALF;
    const wob = Math.sin(this.time * 7) * 0.02;
    const y = p.h + this.offH + wob;
    // Ausleger ist starr: oben etwas näher an der Mühle
    const rr = ORBIT - Math.max(0, y - 2.6) * 0.12;
    this.lastPos = this.pos;
    this.pos = [Math.sin(th) * rr, y, Math.cos(th) * rr];
    if (dt > 0) this.vel = [0, 1, 2].map((i) => lerp(this.vel[i], (this.pos[i] - this.lastPos[i]) / dt, 0.3)) as V3;
    const sp = Math.hypot(...this.vel);
    this.engine = { h: y, speed: Math.min(12, sp) };
    const tan: V3 = [Math.cos(th) * p.face, 0, -Math.sin(th) * p.face];
    const out: V3 = [Math.sin(th), 0, Math.cos(th)];
    const c = Math.cos(p.pitch), sn = Math.sin(p.pitch);
    const F: V3 = [tan[0] * c, sn, tan[2] * c];
    let U: V3 = [-tan[0] * sn, c, -tan[2] * sn];
    const side = cross(F, U);
    const jig = Math.sin(this.time * 3.1) * 0.05 + (this.time - this.yelp < 0.6 ? Math.sin(this.time * 38) * 0.16 * (1 - (this.time - this.yelp) / 0.6) : 0);
    const rc = Math.cos(p.roll + jig), rs = Math.sin(p.roll + jig);
    U = [0, 1, 2].map((i) => U[i] * rc + side[i] * rs - out[i] * 0.2) as V3;
    const kk = 1 - Math.exp(-dt * 24);
    this.fwd = norm(mix(this.fwd, F, kk));
    this.up = norm(mix(this.up, U, kk));
    // Rauchfahne
    this.puff -= dt;
    if (this.puff <= 0 && !(now < s.t0)) {
      this.puff = this.calm ? 0.12 : 0.04;
      const e: V3 = [0, 1, 2].map((i) => this.pos[i] - this.fwd[i] * 0.95 - this.up[i] * 0.05) as V3;
      const hot = s.kind === "flip" && now - s.t0 < 700;
      this.add({ p: e, v: [this.vel[0] * 0.05, 0.25, this.vel[2] * 0.05], c: hot ? [1, 0.93, 0.8] : [0.96, 0.97, 1], a: hot ? 0.75 : 0.42, s0: 0.1, s1: hot ? 0.55 : 0.4, type: 0, life: hot ? 1.15 : 0.85, drag: 1 });
      if (hot && !this.calm)
        for (const z of [-1, 1]) {
          const sd = cross(this.fwd, this.up);
          this.add({ p: [0, 1, 2].map((i) => this.pos[i] + sd[i] * z * 1.2 + this.up[i] * 0.6) as V3, v: [0, 0, 0], c: [1, 1, 1], a: 0.7, s0: 0.07, s1: 0.02, type: 0, life: 0.55 });
        }
    }
  }

  private drawPlane(put: (m: Mesh, x: M4, o?: Partial<Draw>) => void, H: M4, t: number, dt: number): void {
    const x = this.fwd;
    const z = norm(cross(x, this.up));
    const y = cross(z, x);
    const k = 1.12;
    const P = mul(basis(x, y, z, this.pos), S(k));
    const hub = apply(H, [0, M.HUB_Y, 0.6]);
    put(this.m.boom, rod(hub, this.pos, 0.085));
    put(this.m.rope, rod(apply(H, [0, 3.62, 0]), [0, 1, 2].map((i) => lerp(hub[i], this.pos[i], 0.86) + (i === 1 ? 0.06 : 0)) as V3, 0.014));
    put(this.m.plane, P);
    this.propA += dt * 34;
    put(this.m.prop, chain(P, T(0.7, 0, 0), RX(this.propA)));
    const happy = t - this.laugh < 1.4 ? Math.sin(t * 26) * 0.35 : 0;
    put(this.m.tail, chain(P, T(-0.42, 0.3, 0), RY(Math.sin(t * 5) * 0.3 + happy), RZ(Math.sin(t * 3.3) * 0.12)));
    // Schal: Kette kleiner Stoffstücke, flattert im Fahrtwind
    let S0 = chain(P, T(-0.33, 0.55, 0), RZ(0.12));
    for (let i = 0; i < 7; i++) {
      const w = 0.12 + i * 0.05;
      S0 = chain(S0, RZ(Math.sin(t * 13 - i * 0.95) * w), RY(Math.sin(t * 9 - i * 0.8) * w * 0.8), T(-0.145, 0, 0));
      put(this.m.scarf, i > 4 ? mul(S0, S(1, 1, 1.12)) : S0, { tint: i % 2 ? [1, 1, 1] : [1, 0.42, 0.3] });
    }
  }

  // ---------------------------------------------------------------- Höfe

  private drawYards(put: (m: Mesh, x: M4, o?: Partial<Draw>) => void, f: Flight | null, now: number, t: number, dt: number): V3[] {
    const lamps: V3[] = [];
    for (let seat = 0; seat < 4; seat++) {
      const SM = M.stationMatrix(seat);
      if (f && f.kinds[seat] === "empty") {
        put(this.m.patch, SM);
        lamps.push([0, -50, 0]);
        continue;
      }
      const out = !!f && this.shown[seat] <= 0;
      const tint: V3 = out ? [0.5, 0.5, 0.58] : [1, 1, 1];
      lamps.push(out ? [0, -50, 0] : apply(SM, M.LAMP));
      put(this.stations[seat], SM, { tint });
      // Wippe als gedämpfte Feder
      const L = this.lev[seat];
      const n = 3;
      for (let i = 0; i < n; i++) {
        const h = dt / n;
        L.v += (-L.a * 190 - L.v * 11) * h;
        L.a = Math.min(1.05, L.a + L.v * h);
        if (L.a < -0.1) {
          L.a = -0.1;
          L.v = Math.abs(L.v) * 0.3;
        }
      }
      L.glow = Math.max(0, L.glow - dt * 4);
      put(this.levers[seat], chain(SM, T(...M.PIVOT), RX(L.a - 0.06)), { tint, flash: L.glow * 0.55 });
      if (f) for (let i = 0; i < f.eggs[seat]; i++) put(this.m.egg, chain(SM, T(...M.EGG_POS[i]), RZ(0.25 - i * 0.2), S(1 + 0.05 * Math.sin(t * 4 + i))));
      // Hühner
      const target = !!f && f.winner === null && f.seg.target === seat;
      const soon = target ? f.seg.T - now : 9999;
      const panic = soon < 850 ? clamp((850 - soon) / 400, 0, 1) : 0;
      const won = !!f && f.winner === seat;
      for (let k = 0; k < this.shown[seat]; k++) {
        const ph = seat * 1.7 + k * 2.3;
        const joy = won ? 1 : clamp(1.1 - (t - this.joy[seat]), 0, 1);
        const hop = Math.max(Math.abs(Math.sin(t * 13 + ph)) * 0.09 * panic, Math.abs(Math.sin(t * 9 + ph)) * 0.28 * joy);
        const local: V3 = [M.HEN_X[k], M.HEN_Y + 0.04 + hop, M.HEN_Z];
        const w = apply(SM, local);
        // schaut dem Flieger nach
        let d = Math.atan2(-(this.pos[2] - w[2]), this.pos[0] - w[0]) - this.henYaw[seat][k];
        d = ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
        this.henYaw[seat][k] += clamp(d, -1.5, 1.5) * (1 - Math.exp(-dt * 7));
        const peck = panic || joy ? 0 : Math.pow(Math.max(0, Math.sin(t * 0.9 + ph * 2)), 24) * 0.75;
        const br = 1 + 0.025 * Math.sin(t * 3 + ph);
        let s = 1.12;
        if (k === this.shown[seat] - 1) {
          const e = t - this.popIn[seat];
          if (e < 0.6) s *= clamp(e / 0.3, 0.01, 1) * (1 + 0.35 * Math.sin(Math.min(1, e / 0.6) * Math.PI));
        }
        const duck = panic * 0.13 * (0.5 + 0.5 * Math.sin(t * 21 + ph));
        const HM = chain(T(...w), RY(this.henYaw[seat][k]), RZ(-peck + 0.05 * Math.sin(t * 2.1 + ph)), S(s * (1 + duck * 0.5), s * br * (1 - duck), s * (1 + duck * 0.5)));
        put(this.hens[seat][k], HM);
        const flap = 0.12 + Math.max(panic, joy) * (0.65 + 0.6 * Math.sin(t * 34 + ph));
        for (const z of [-1, 1]) put(this.wings[k], chain(HM, T(-0.01, 0.35, z * 0.225), RX(-z * flap), S(1, 1, z)));
      }
      if (won && !this.calm && Math.random() < dt * 16) {
        const c = rgb(["#ff6b6b", "#ffd43b", "#51cf66", "#4dabf7", "#9775fa", "#ffa94d"][Math.floor(Math.random() * 6)]);
        this.add({ p: apply(SM, [(Math.random() - 0.5) * 2.4, 0.5, 5.6]), v: [(Math.random() - 0.5) * 3, 6 + Math.random() * 3, (Math.random() - 0.5) * 3], c, s0: 0.1, s1: 0.1, type: 3, life: 2.4, grav: 6, drag: 0.8, vr: (Math.random() - 0.5) * 14 });
      }
    }
    return lamps;
  }

  /** Stibitzte Hühner: purzeln hoch, spannen den Schirm auf und segeln von der Insel */
  private drawRunaways(put: (m: Mesh, x: M4, o?: Partial<Draw>) => void, dt: number): void {
    this.runaways = this.runaways.filter((r) => r.t < 9 && r.p[1] > -10);
    for (const r of this.runaways) {
      r.t += dt;
      const open = clamp((r.t - 0.95) / 0.25, 0, 1);
      if (open < 0.5) r.v[1] -= 9.5 * dt;
      else {
        const o = norm([r.p[0], 0, r.p[2]]);
        const k = 1 - Math.exp(-dt * 2.5);
        r.v = [lerp(r.v[0], o[0] * 0.75, k), lerp(r.v[1], -0.55, k), lerp(r.v[2], o[2] * 0.75, k)];
      }
      for (let i = 0; i < 3; i++) r.p[i] += r.v[i] * dt;
      const tum = 1 - open;
      const swing = Math.sin(r.t * 2.4) * 0.28 * open;
      const B = chain(T(...r.p), RZ(swing), RX(swing * 0.6));
      const h = chain(B, T(0, -0.35 * open, 0), RY(r.t * r.spin[1] * tum + r.seat), RZ(r.t * r.spin[0] * tum), RX(r.t * r.spin[2] * tum * 0.4), T(0, -0.35, 0), S(1.12));
      put(this.hens[r.seat][r.k], h);
      const flap = open ? 0.35 + 0.25 * Math.sin(r.t * 9) : 0.8 + 0.6 * Math.sin(r.t * 40);
      for (const z of [-1, 1]) put(this.wings[r.k], chain(h, T(-0.01, 0.35, z * 0.225), RX(-z * flap), S(1, 1, z)));
      if (open > 0) put(this.brollies[r.seat], chain(B, T(0, 0.92, 0), S(open * 1.15, 0.4 + open * 0.75, open * 1.15)));
    }
  }

  // ---------------------------------------------------------------- Partikel

  private extra: number[] = [];
  /** Nur für dieses Bild zeichnen */
  private once(p: V3, c: V3, size: number, type: number, a: number): void {
    this.extra.push(p[0], p[1], p[2], size, c[0], c[1], c[2], a, 0, type);
  }
  private particles(dt: number, lamps: V3[]): number {
    if (this.night) for (const l of lamps) if (l[1] > -10) this.once(l, [1, 0.55, 0.2], 0.95 + 0.05 * Math.sin(this.time * 7 + l[0]), 4, 0.75);
    this.parts = this.parts.filter((p) => (p.t += dt) < p.life);
    const F = this.view;
    const depth = (p: V3) => F[2] * p[0] + F[6] * p[1] + F[10] * p[2];
    this.parts.sort((a, b) => depth(a.p) - depth(b.p));
    let n = 0;
    const D = this.pData;
    for (const p of this.parts) {
      if (n >= P_MAX - 12) break;
      const dr = Math.exp(-p.drag * dt);
      p.v[1] -= p.grav * dt;
      for (let i = 0; i < 3; i++) {
        p.v[i] *= dr;
        p.p[i] += p.v[i] * dt;
      }
      p.rot += p.vr * dt;
      const k = p.t / p.life;
      if (p.type === 1) p.p[0] += Math.sin(p.t * 5 + p.vr) * dt * 0.5;
      const fade = p.type === 0 || p.type >= 4 ? (1 - k) * (p.type === 0 ? 1 - k * 0.4 : 1) : clamp((1 - k) * 4, 0, 1);
      const ease = p.type === 5 || p.type === 0 ? 1 - (1 - k) * (1 - k) : k;
      D.set([p.p[0], p.p[1], p.p[2], lerp(p.s0, p.s1, ease), p.c[0], p.c[1], p.c[2], p.a * fade, p.rot, p.type], n * P_STRIDE);
      n++;
    }
    const e = Math.min(this.extra.length / P_STRIDE, P_MAX - n);
    D.set(this.extra.slice(0, e * P_STRIDE), n * P_STRIDE);
    this.extra = [];
    return n + e;
  }

  destroy(): void {
    this.r.destroy();
  }
}
