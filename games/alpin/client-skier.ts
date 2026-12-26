/**
 * „Alpine Rush“ – die Skifahrer-Figur: EIN Mesh mit 15 starren Knochen (= 1 Draw-Call).
 * Haltung entsteht aus wenigen Zahlen (Hocke, Lage, Sprung-Pose …); Beine und Arme werden per
 * Zwei-Gelenk-Rechnung an Bindung bzw. Stock gesetzt, damit die Ski immer sauber aufliegen.
 */
import {
  Bone,
  BoxGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  Group,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import { Builder, mat4 } from "./client-geo";
import { clamp } from "./track";

const B = { hips: 0, torso: 1, head: 2, uaL: 3, faL: 4, uaR: 5, faR: 6, thL: 7, shL: 8, thR: 9, shR: 10, skL: 11, skR: 12, poL: 13, poR: 14 };
const BONES = 15;
const THIGH = 0.46;
const SHIN = 0.47;
const UARM = 0.32;
const FARM = 0.31;
const SCALE = 1.16;

function skierGeo(jacket: string): BufferGeometry {
  const b = new Builder();
  const jac = new Color(jacket).getHex();
  const light = new Color(jacket).getHSL({ h: 0, s: 0, l: 0 }).l > 0.8;
  const stripe = light ? 0x1d7fe0 : 0xffffff;
  const pants = light ? 0x39425a : 0x262b38;
  const limb = (r0: number, len: number, color: number, bone: number, r1 = r0) => {
    b.add(new CylinderGeometry(r0, r1, len, 10, 1), color, mat4(0, -len / 2, 0), false, bone);
    b.add(new SphereGeometry(r0 * 1.02, 10, 7), color, mat4(), false, bone);
    b.add(new SphereGeometry(r1 * 1.02, 10, 7), color, mat4(0, -len, 0), false, bone);
  };
  // Hüfte
  b.add(new CapsuleGeometry(0.17, 0.12, 4, 12).rotateZ(Math.PI / 2), pants, mat4(0, 0, 0), false, B.hips);
  // Oberkörper (Ursprung = Hüfte, +y = Kopf)
  b.add(new CapsuleGeometry(0.2, 0.26, 5, 14), jac, mat4(0, 0.29, 0, 0, 0, 0, 1.08, 1, 0.84), false, B.torso);
  b.add(new CylinderGeometry(0.222, 0.222, 0.075, 14), stripe, mat4(0, 0.3, 0, 0, 0, 0, 1.0, 1, 0.8), false, B.torso);
  b.add(new CylinderGeometry(0.2, 0.19, 0.07, 14), 0x20242c, mat4(0, 0.06, 0, 0, 0, 0, 1.06, 1, 0.86), false, B.torso);
  b.add(new TorusGeometry(0.1, 0.045, 7, 12).rotateX(Math.PI / 2), stripe, mat4(0, 0.53, -0.01), false, B.torso);
  // Startnummer auf dem Rücken
  b.add(new BoxGeometry(0.25, 0.22, 0.03), 0xffffff, mat4(0, 0.31, 0.165), true, B.torso);
  b.add(new BoxGeometry(0.045, 0.14, 0.035), 0x20242c, mat4(0.0, 0.31, 0.168), true, B.torso);
  // Kopf: Helm + Skibrille
  b.add(new SphereGeometry(0.165, 16, 12), jac, mat4(0, 0.15, 0, 0, 0, 0, 0.98, 1.02, 1.08), false, B.head);
  b.add(new BoxGeometry(0.05, 0.05, 0.3), stripe, mat4(0, 0.31, 0.0), true, B.head);
  b.add(new SphereGeometry(0.125, 12, 9), 0xf0c39c, mat4(0, 0.09, -0.065), false, B.head);
  b.add(new CapsuleGeometry(0.056, 0.13, 4, 10).rotateZ(Math.PI / 2), 0x14171f, mat4(0, 0.155, -0.142), false, B.head);
  b.add(new CapsuleGeometry(0.043, 0.13, 4, 10).rotateZ(Math.PI / 2), 0xffa62b, mat4(0, 0.158, -0.166), false, B.head);
  b.add(new TorusGeometry(0.168, 0.016, 5, 18).rotateX(Math.PI / 2), 0x14171f, mat4(0, 0.155, 0.0, 0, 0, 0, 1, 1, 1.07), false, B.head);
  // Arme + Handschuhe
  for (const [u, f] of [[B.uaL, B.faL], [B.uaR, B.faR]] as const) {
    limb(0.082, UARM, jac, u, 0.07);
    limb(0.07, FARM, jac, f, 0.056);
    b.add(new CylinderGeometry(0.073, 0.073, 0.05, 10), stripe, mat4(0, -FARM * 0.62, 0), false, f);
    b.add(new SphereGeometry(0.08, 9, 7), 0x20242c, mat4(0, -FARM - 0.02, 0), false, f);
  }
  // Beine
  for (const [t, s] of [[B.thL, B.shL], [B.thR, B.shR]] as const) {
    limb(0.115, THIGH, pants, t, 0.092);
    limb(0.092, SHIN, pants, s, 0.082);
    b.add(new BoxGeometry(0.02, THIGH * 0.8, 0.05), stripe, mat4(t === B.thL ? -0.108 : 0.108, -THIGH / 2, 0), true, t);
  }
  // Ski + Schuh (Ursprung = Sohle, −z = vorn)
  for (const k of [B.skL, B.skR]) {
    b.add(new BoxGeometry(0.15, 0.26, 0.22), 0xe9edf4, mat4(0, 0.2, 0.03, 0.12), true, k);
    b.add(new BoxGeometry(0.15, 0.11, 0.36), 0xe9edf4, mat4(0, 0.1, -0.03), true, k);
    b.add(new BoxGeometry(0.155, 0.035, 0.12), jac, mat4(0, 0.23, 0.0, 0.12), true, k);
    b.add(new BoxGeometry(0.09, 0.035, 0.5), 0x20242c, mat4(0, 0.045, 0), true, k);
    b.add(new BoxGeometry(0.115, 0.024, 1.75), jac, mat4(0, 0.018, 0.05), true, k);
    b.add(new BoxGeometry(0.06, 0.026, 0.42), stripe, mat4(0, 0.02, -0.5), true, k);
    b.add(new BoxGeometry(0.06, 0.026, 0.3), stripe, mat4(0, 0.02, 0.5), true, k);
    b.add(new BoxGeometry(0.108, 0.022, 0.2), stripe, mat4(0, 0.045, -0.9, 0.34), true, k);
    b.add(new BoxGeometry(0.075, 0.02, 0.12), jac, mat4(0, 0.115, -1.03, 0.62), true, k);
  }
  // Stöcke (Ursprung = Hand, −y = Spitze)
  for (const k of [B.poL, B.poR]) {
    b.add(new CylinderGeometry(0.013, 0.01, 1.08, 6), 0xcfd6e2, mat4(0, -0.5, 0), false, k);
    b.add(new CylinderGeometry(0.022, 0.022, 0.16, 6), 0x20242c, mat4(0, 0.02, 0), false, k);
    b.add(new CylinderGeometry(0.055, 0.055, 0.012, 9), jac, mat4(0, -0.95, 0), false, k);
  }
  return b.build(true);
}

/** Haltung: alles in Metern bzw. Bogenmaß */
interface Pose {
  hipY: number;
  hipZ: number;
  pitch: number;
  /** Hände relativ zur Schulter: außen, hoch, vorn */
  hx: number;
  hy: number;
  hz: number;
  /** linke Hand, wenn abweichend */
  lx: number;
  ly: number;
  lz: number;
  /** Stöcke: Neigung nach hinten */
  pole: number;
  feet: number;
  footY: number;
  /** Ski-Stellung: + = Spitzen zueinander (Pflug) */
  toe: number;
  /** Schritt vor/zurück (Daffy) */
  split: number;
  skiPitch: number;
}
const P = (p: Partial<Pose>): Pose => {
  const q: Pose = { hipY: 0.88, hipZ: 0.05, pitch: 0.4, hx: 0.2, hy: -0.28, hz: 0.36, lx: NaN, ly: NaN, lz: NaN, pole: 0.9, feet: 0.16, footY: 0, toe: 0, split: 0, skiPitch: 0, ...p };
  if (Number.isNaN(q.lx)) q.lx = q.hx;
  if (Number.isNaN(q.ly)) q.ly = q.hy;
  if (Number.isNaN(q.lz)) q.lz = q.hz;
  return q;
};
const POSES = {
  ride: P({}),
  carve: P({ hipY: 0.72, pitch: 0.62, hx: 0.3, hy: -0.2, hz: 0.38, feet: 0.21, pole: 1.05 }),
  tuck: P({ hipY: 0.52, hipZ: 0.2, pitch: 1.22, hx: -0.1, hy: 0.16, hz: 0.42, pole: 1.62, feet: 0.17 }),
  brake: P({ hipY: 0.68, hipZ: 0.18, pitch: 0.3, hx: 0.36, hy: -0.22, hz: 0.3, feet: 0.36, toe: 0.36, pole: 0.7 }),
  cheer: P({ hipY: 0.92, hipZ: 0, pitch: 0.02, hx: 0.36, hy: 0.46, hz: 0.06, pole: 2.9, feet: 0.18 }),
};
/** Sprung-Posen: Spread Eagle · Grab · Daffy · Iron Cross · Superman-Streckung */
const AIR: Pose[] = [
  P({ hipY: 0.92, pitch: 0.25, hx: 0.56, hy: 0.2, hz: 0.05, feet: 0.52, pole: 1.4 }),
  P({ hipY: 0.5, hipZ: 0.12, pitch: 0.85, hx: 0.16, hy: -0.52, hz: 0.02, lx: 0.45, ly: 0.46, lz: 0.0, footY: 0.08, pole: 1.3, skiPitch: 0.3, feet: 0.13 }),
  P({ hipY: 0.88, pitch: 0.2, hx: 0.45, hy: 0.1, hz: 0.1, split: 0.62, feet: 0.13, pole: 1.2 }),
  P({ hipY: 0.66, hipZ: 0.05, pitch: 0.55, hx: 0.52, hy: 0.02, hz: 0.16, toe: 0.55, feet: 0.13, pole: 1.35, footY: 0.05 }),
];

const KEYS = Object.keys(POSES.ride) as (keyof Pose)[];
function mix(out: Pose, to: Pose, t: number): void {
  for (const k of KEYS) out[k] += (to[k] - out[k]) * t;
}

export interface SkierState {
  /** Geschwindigkeit m/s */
  v: number;
  /** Lenkung −1…1 (geglättet) */
  steer: number;
  tuck: boolean;
  brake: boolean;
  air: boolean;
  airT: number;
  jumpNo: number;
  /** Sturz: Restzeit (0 = keiner) */
  fall: number;
  cheer: boolean;
}

const DOWN = new Vector3(0, -1, 0);
const v1 = new Vector3();
const v2 = new Vector3();
const v3 = new Vector3();
const v4 = new Vector3();
const q1 = new Quaternion();
const m1 = new Matrix4();
const FWD = new Vector3();
const UP = new Vector3();
const RIGHT = new Vector3();

export class SkierFigure {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly bones: Bone[] = [];
  private readonly mesh: SkinnedMesh;
  private readonly pre: SkinnedMesh | null = null;
  private readonly pose: Pose = { ...POSES.ride };
  private readonly garbage: { dispose(): void }[] = [];
  private lean = 0;
  private roll = 0;
  private spin = 0;
  private normal = new Vector3(0, 1, 0);
  private bob = Math.random() * 6;
  private label: Sprite | null = null;
  readonly material: MeshLambertMaterial;

  constructor(jacket: string, ghost: { name: string } | null) {
    const geo = skierGeo(jacket);
    const inv: Matrix4[] = [];
    for (let i = 0; i < BONES; i++) {
      const b = new Bone();
      this.bones.push(b);
      this.body.add(b);
      inv.push(new Matrix4());
    }
    const skel = new Skeleton(this.bones, inv);
    this.material = new MeshLambertMaterial({ vertexColors: true });
    this.garbage.push(geo, skel, this.material);
    if (ghost) {
      // Halbtransparent, aber ohne durchscheinende Innenflächen: erst nur Tiefe, dann Farbe
      Object.assign(this.material, { transparent: true, opacity: 0.55, depthWrite: false });
      const depth = new MeshBasicMaterial({ colorWrite: false });
      this.garbage.push(depth);
      this.pre = new SkinnedMesh(geo, depth);
      this.pre.renderOrder = 3;
      this.pre.frustumCulled = false;
      this.body.add(this.pre);
      this.pre.bind(skel, new Matrix4());
    }
    this.mesh = new SkinnedMesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = !ghost;
    this.mesh.renderOrder = ghost ? 4 : 0;
    this.body.add(this.mesh);
    this.mesh.bind(skel, new Matrix4());
    this.body.scale.setScalar(SCALE);
    this.root.add(this.body);
    if (ghost) this.setLabel(ghost.name, jacket);
  }

  private setLabel(name: string, color: string): void {
    const cv = document.createElement("canvas");
    cv.width = 320;
    cv.height = 80;
    const c = cv.getContext("2d")!;
    c.font = "800 38px system-ui, sans-serif";
    const w = Math.min(300, c.measureText(name).width + 62);
    c.fillStyle = "rgba(12,18,34,.72)";
    c.beginPath();
    c.roundRect(160 - w / 2, 10, w, 56, 28);
    c.fill();
    c.fillStyle = color;
    c.beginPath();
    c.arc(160 - w / 2 + 27, 38, 11, 0, 7);
    c.fill();
    c.fillStyle = "#fff";
    c.textBaseline = "middle";
    c.fillText(name, 160 - w / 2 + 46, 40, w - 58);
    const t = new CanvasTexture(cv);
    t.colorSpace = SRGBColorSpace;
    const m = new SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false });
    this.garbage.push(t, m);
    this.label = new Sprite(m);
    this.label.position.y = 2.75;
    this.label.renderOrder = 8;
    this.root.add(this.label);
  }

  /**
   * pos: Kontaktpunkt am Boden, heading: 0 = talwärts (−z), + = rechts, normal: Hangneigung
   */
  update(dt: number, pos: Vector3, heading: number, normal: Vector3, s: SkierState, camDist = 10): void {
    this.bob += dt * (2 + s.v * 0.35);
    const ease = 1 - Math.exp(-dt * (s.air ? 9 : 12));
    const edge = clamp(s.steer, -1, 1);

    // ---- Haltung wählen
    const target = s.cheer ? POSES.cheer : s.air && s.airT > 0.08 ? AIR[s.jumpNo % AIR.length]! : s.brake ? POSES.brake : s.tuck ? POSES.tuck : Math.abs(edge) > 0.25 ? POSES.carve : POSES.ride;
    mix(this.pose, target, ease);
    const p = this.pose;

    // ---- Figur ausrichten: hoch = Hang (in der Luft langsam aufrichten)
    this.normal.lerp(normal, 1 - Math.exp(-dt * (s.air ? 2 : 14))).normalize();
    FWD.set(Math.sin(heading), 0, -Math.cos(heading));
    UP.copy(this.normal);
    RIGHT.crossVectors(FWD, UP).normalize();
    FWD.crossVectors(UP, RIGHT).normalize();
    m1.makeBasis(RIGHT, UP, v1.copy(FWD).negate());
    this.root.position.copy(pos);
    this.body.quaternion.setFromRotationMatrix(m1);

    // Drehung bei jedem 5. Sprung (360)
    if (s.air && s.jumpNo % 5 === 0 && s.airT > 0.12) this.spin = Math.min(Math.PI * 2, this.spin + dt * 7.5);
    else if (this.spin > 0 && this.spin < Math.PI * 2) this.spin = Math.min(Math.PI * 2, this.spin + dt * 14);
    else this.spin = 0;
    if (this.spin) this.body.quaternion.multiply(q1.setFromAxisAngle(v1.set(0, 1, 0), -this.spin));

    // Sturz: Purzelbaum
    if (s.fall > 0) {
      this.roll += dt * 9.5 * clamp(s.fall / 0.8, 0.15, 1);
      const a = this.roll;
      this.body.quaternion.multiply(q1.setFromAxisAngle(v1.set(1, 0.35, 0.2).normalize(), -a));
      this.body.position.y = 0.55 * Math.min(1, s.fall * 2.5);
    } else {
      this.roll = 0;
      this.body.position.y *= Math.exp(-dt * 12);
    }

    // ---- Kurvenlage: ganzer Körper legt sich hinein, Oberkörper bleibt aufrechter
    const want = -edge * clamp(s.v / 24, 0.12, 1) * (s.air ? 0.25 : s.tuck ? 0.55 : 0.8);
    this.lean += (want - this.lean) * (1 - Math.exp(-dt * 9));
    const L = this.lean;
    const sl = Math.sin(L);
    const cl = Math.cos(L);
    const shake = s.air ? 0 : Math.sin(this.bob * 3.1) * 0.008 * Math.min(1, s.v / 20);
    const hy = p.hipY + shake + (s.v < 1 && !s.air ? Math.sin(this.bob) * 0.012 : 0);
    // Hüfte wandert zur Kurveninnenseite
    const hips = v2.set(-sl * hy * 0.92, hy * (0.35 + 0.65 * cl), p.hipZ);
    this.set(B.hips, hips, q1.setFromAxisAngle(v1.set(0, 0, 1), L * 0.7));

    // ---- Beine
    for (const side of [-1, 1] as const) {
      const isL = side < 0;
      const inner = side * edge > 0 ? 1 : 0;
      const fx = side * p.feet - sl * 0.04;
      const fz = -side * p.split * 0.5 + side * edge * 0.09;
      const fy = p.footY + (s.air ? 0.0 : 0) + inner * Math.abs(sl) * 0.05;
      const ski = this.bones[isL ? B.skL : B.skR]!;
      ski.position.set(fx, fy, fz);
      ski.rotation.set(p.skiPitch + side * p.split * 1.15, side * p.toe, s.air ? L * 0.3 : L * 0.85, "YXZ");
      const ankle = v3.set(0, 0.2, 0.03).applyQuaternion(ski.quaternion).add(ski.position);
      const hip = v4.set(side * 0.105 * cl, side * 0.105 * sl * 0.7, 0).add(hips);
      this.limb(isL ? B.thL : B.thR, isL ? B.shL : B.shR, hip, ankle, THIGH, SHIN, v1.set(side * 0.18 - sl * 0.25, 0.05, -1));
    }

    // ---- Oberkörper + Kopf
    const torsoQ = new Quaternion().setFromAxisAngle(v1.set(0, 0, 1), L * 0.42).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), -p.pitch)).multiply(new Quaternion().setFromAxisAngle(v1.set(0, 1, 0), -edge * 0.28));
    this.set(B.torso, hips, torsoQ);
    const neck = v3.set(0, 0.52, -0.01).applyQuaternion(torsoQ).add(hips);
    const headQ = new Quaternion().setFromAxisAngle(v1.set(0, 0, 1), L * 0.2).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), -p.pitch * 0.12)).multiply(new Quaternion().setFromAxisAngle(v1.set(0, 1, 0), -edge * 0.45));
    this.set(B.head, neck, headQ);

    // ---- Arme + Stöcke
    for (const side of [-1, 1] as const) {
      const isL = side < 0;
      const flail = s.fall > 0 ? Math.sin(this.bob * 5 + side) * 0.3 : s.air ? Math.sin(this.bob * 1.7 + side) * 0.05 : Math.sin(this.bob * 1.3 + side * 1.4) * 0.018;
      const sh = v3.set(side * 0.225, 0.43, 0).applyQuaternion(torsoQ).add(hips);
      const drop = side * edge > 0 ? -0.1 : 0.08;
      // Zielpunkt der Hand: außen/hoch/vorn, unabhängig von der Rumpfneigung
      const hand = v4.set(side * (isL ? p.lx : p.hx), (isL ? p.ly : p.hy) + drop * Math.abs(edge) + flail, -(isL ? p.lz : p.hz)).add(sh);
      this.limb(isL ? B.uaL : B.uaR, isL ? B.faL : B.faR, sh, hand, UARM, FARM, v1.set(side * 0.9, -0.7, 0.35));
      const po = this.bones[isL ? B.poL : B.poR]!;
      po.position.copy(HAND);
      const push = s.v < 8 && s.v > 0.5 && !s.air && !s.brake ? Math.sin(this.bob * 2.4) * 0.35 : 0;
      po.quaternion.setFromAxisAngle(v1.set(1, 0, side * 0.12).normalize(), -(p.pole + push));
    }

    if (this.label) {
      const k = clamp(camDist / 11, 0.75, 3.4);
      this.label.scale.set(2.5 * k, 0.625 * k, 1);
      this.label.position.y = 2.45 + k * 0.32;
    }
  }

  /** Durchsichtigkeit (Mitspieler nah an der Kamera ausblenden) */
  setOpacity(o: number): void {
    this.material.opacity = o;
    if (this.pre) this.pre.visible = o > 0.05;
    this.mesh.visible = o > 0.03;
    if (this.label) this.label.material.opacity = Math.min(1, o * 1.9);
  }

  /** Flutlicht: Figur heller/dunkler */
  setLight(l: number): void {
    this.material.color.setScalar(l);
  }

  private set(i: number, p: Vector3, q: Quaternion): void {
    this.bones[i]!.position.copy(p);
    this.bones[i]!.quaternion.copy(q);
  }

  /** Zwei Glieder von a nach b beugen; pole = Richtung, in die Knie/Ellbogen zeigen */
  private limb(i0: number, i1: number, a: Vector3, b: Vector3, l0: number, l1: number, pole: Vector3): void {
    const dir = LB.subVectors(b, a);
    const max = (l0 + l1) * 0.995;
    let len = dir.length();
    if (len > max) len = max;
    dir.normalize();
    const cos = clamp((l0 * l0 + len * len - l1 * l1) / (2 * l0 * Math.max(0.05, len)), -1, 1);
    const sin = Math.sqrt(1 - cos * cos);
    LP.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    KNEE.copy(a).addScaledVector(dir, cos * l0).addScaledVector(LP, sin * l0);
    HAND.copy(a).addScaledVector(dir, len);
    const b0 = this.bones[i0]!;
    const b1 = this.bones[i1]!;
    b0.position.copy(a);
    b0.quaternion.setFromUnitVectors(DOWN, LB.subVectors(KNEE, a).normalize());
    b1.position.copy(KNEE);
    b1.quaternion.setFromUnitVectors(DOWN, LB.subVectors(HAND, KNEE).normalize());
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.garbage) g.dispose();
  }
}
const LB = new Vector3();
const LP = new Vector3();
const KNEE = new Vector3();
const HAND = new Vector3();
