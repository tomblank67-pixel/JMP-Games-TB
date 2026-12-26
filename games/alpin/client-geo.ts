/**
 * „Alpine Rush“ – Bausteine für die 3D-Szene: Formen mit Eckenfarben zusammensetzen
 * (ein Material, ein Draw-Call), Bäume, Felsen, Hütten, Masten …
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  IcosahedronGeometry,
  Matrix4,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import type { Theme } from "./client-theme";
import { rng } from "./track";

const v = new Vector3();

export function mat4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));
}

/** Sammelt eingefärbte Formen und macht daraus EINE Geometrie. */
export class Builder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private bone: number[] = [];

  /** color: feste Farbe oder Funktion (Mittelpunkt + Normale der Fläche → Farbe) */
  add(geo: BufferGeometry, color: number | ((p: Vector3, n: Vector3) => Color), m: Matrix4 = new Matrix4(), flat = true, bone = 0): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(m);
    if (flat) g.computeVertexNormals();
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    const fixed = typeof color === "number" ? new Color(color) : null;
    const c = new Vector3();
    const nn = new Vector3();
    for (let i = 0; i < p.count; i += 3) {
      let use = fixed;
      if (!use) {
        c.set(0, 0, 0);
        nn.set(0, 0, 0);
        for (let j = 0; j < 3; j++) {
          c.add(v.fromBufferAttribute(p, i + j));
          nn.add(v.fromBufferAttribute(n, i + j));
        }
        use = (color as (p: Vector3, n: Vector3) => Color)(c.multiplyScalar(1 / 3), nn.normalize());
      }
      for (let j = 0; j < 3; j++) {
        this.pos.push(p.getX(i + j), p.getY(i + j), p.getZ(i + j));
        this.nor.push(n.getX(i + j), n.getY(i + j), n.getZ(i + j));
        this.col.push(use.r, use.g, use.b);
        this.bone.push(bone);
      }
    }
    g.dispose();
    geo.dispose();
    return this;
  }

  tri(a: number[], b: number[], c: number[], color: Color): this {
    const e1 = new Vector3(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!);
    const e2 = new Vector3(c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!);
    const n = e1.cross(e2).normalize();
    for (const p of [a, b, c]) {
      this.pos.push(p[0]!, p[1]!, p[2]!);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(color.r, color.g, color.b);
      this.bone.push(0);
    }
    return this;
  }
  quad(a: number[], b: number[], c: number[], d: number[], color: Color): this {
    return this.tri(a, b, c, color).tri(a, c, d, color);
  }

  build(skinned = false): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(this.col), 3));
    if (skinned) {
      const n = this.bone.length;
      const idx = new Uint16Array(n * 4);
      const w = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        idx[i * 4] = this.bone[i]!;
        w[i * 4] = 1;
      }
      g.setAttribute("skinIndex", new BufferAttribute(idx, 4));
      g.setAttribute("skinWeight", new BufferAttribute(w, 4));
    }
    return g;
  }
}

// ------------------------------------------------------------------ Natur

/** Verschneite Tanne: gezackte Etagen, oben Schnee, unten Grün */
export function treeGeo(th: Theme, seed: number, slim: number): BufferGeometry {
  const R = rng(seed);
  const b = new Builder();
  const green = new Color(th.tree);
  const dark = new Color(th.treeDark);
  const snow = new Color(th.snow);
  const shade = new Color(th.snowDeep);
  b.add(new CylinderGeometry(0.13, 0.2, 1.3, 6, 1, true), 0x5a4033, mat4(0, 0.5, 0));
  const layers = 5;
  const sides = 8;
  for (let l = 0; l < layers; l++) {
    const t = l / (layers - 1);
    const y0 = 0.75 + l * 1.02;
    const r = (1.75 - t * 1.2) * slim;
    const hgt = 1.75 - t * 0.35;
    const turn = R() * 6;
    const rim: number[][] = [];
    const mid: number[][] = [];
    for (let i = 0; i < sides; i++) {
      const a = turn + (i / sides) * Math.PI * 2;
      const long = i % 2 ? 1 : 0.76;
      const rr = r * long * (0.92 + R() * 0.16);
      rim.push([Math.cos(a) * rr, y0 - (i % 2 ? 0.24 : 0.02) - R() * 0.08, Math.sin(a) * rr]);
      const m = r * 0.52 * (0.95 + R() * 0.1);
      mid.push([Math.cos(a) * m, y0 + hgt * 0.4, Math.sin(a) * m]);
    }
    const top = [0, y0 + hgt, 0];
    const under = [0, y0 + 0.28, 0];
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      // Schnee liegt oben auf den Ästen, am Rand schaut Grün hervor
      const s1 = R();
      const lower = s1 < 0.62 ? snow.clone().lerp(shade, 0.12 + R() * 0.3) : green.clone().lerp(dark, R() * 0.5);
      b.quad(rim[i]!, mid[i]!, mid[j]!, rim[j]!, lower);
      const u2 = R();
      b.tri(mid[i]!, top, mid[j]!, u2 < 0.42 ? snow.clone().lerp(shade, R() * 0.2) : green.clone().lerp(dark, R() * 0.35));
      b.tri(rim[j]!, under, rim[i]!, dark);
    }
  }
  return b.build();
}

/** Ferne Tanne: nur 15 Dreiecke */
export function treeFarGeo(th: Theme): BufferGeometry {
  const b = new Builder();
  const green = new Color(th.tree).lerp(new Color(th.treeDark), 0.35);
  const snow = new Color(th.snow).lerp(new Color(th.snowDeep), 0.2);
  const cone = (y: number, r: number, hgt: number, c: Color) => b.add(new ConeGeometry(r, hgt, 5, 1, true), () => c, mat4(0, y + hgt / 2, 0, 0, y));
  cone(0.5, 1.65, 2.3, green);
  cone(1.5, 1.3, 2.4, snow);
  cone(2.9, 1.0, 1.9, green);
  cone(3.8, 0.66, 2.6, snow);
  return b.build();
}

export function rockGeo(th: Theme, seed: number): BufferGeometry {
  const R = rng(seed);
  const g = new IcosahedronGeometry(1, 1);
  const p = g.getAttribute("position");
  const moved = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const key = `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`;
    let f = moved.get(key);
    if (f === undefined) moved.set(key, (f = 0.74 + R() * 0.5));
    p.setXYZ(i, v.x * f, v.y * f * 1.05, v.z * f);
  }
  const rock = new Color(th.rock);
  const snow = new Color(th.snow);
  const deep = new Color(th.snowDeep);
  return new Builder()
    .add(g, (_p, n) => (n.y > 0.5 ? snow.clone().lerp(deep, R() * 0.15) : rock.clone().multiplyScalar(0.72 + R() * 0.5)), mat4(0, 0.42, 0))
    .build();
}

export function snowmanGeo(th: Theme): BufferGeometry {
  const b = new Builder();
  const ball = (y: number, r: number) => b.add(new SphereGeometry(r, 12, 9), th.snow, mat4(0, y, 0), false);
  ball(0.42, 0.56);
  ball(1.12, 0.42);
  ball(1.68, 0.3);
  b.add(new ConeGeometry(0.055, 0.36, 6), 0xff7a1a, mat4(0, 1.68, 0.42, Math.PI / 2));
  for (const x of [-0.1, 0.1]) b.add(new SphereGeometry(0.04, 5, 4), 0x20242c, mat4(x, 1.78, 0.27));
  for (const y of [1.0, 1.2]) b.add(new SphereGeometry(0.045, 5, 4), 0x20242c, mat4(0, y, 0.41));
  b.add(new CylinderGeometry(0.32, 0.32, 0.04, 12), 0x23262e, mat4(0, 1.94, 0));
  b.add(new CylinderGeometry(0.2, 0.21, 0.32, 12), 0x23262e, mat4(0, 2.1, 0));
  b.add(new CylinderGeometry(0.215, 0.215, 0.08, 12), 0xe63946, mat4(0, 2.0, 0));
  b.add(new CylinderGeometry(0.33, 0.36, 0.13, 12), 0xe63946, mat4(0, 1.42, 0));
  for (const s of [-1, 1]) b.add(new CylinderGeometry(0.025, 0.03, 0.85, 5), 0x5a4033, mat4(s * 0.72, 1.3, 0, 0, 0, s * -1.05));
  return b.build();
}

// ------------------------------------------------------------------ Bauten

export function chaletGeo(th: Theme): BufferGeometry {
  const b = new Builder();
  const wood = 0x7a4a2c;
  const beam = 0x53321f;
  const glow = th.night ? 0xffd27a : 0xffe2a0;
  b.add(new BoxGeometry(7, 4, 6), 0x8f8a88, mat4(0, -1.2, 0));
  b.add(new BoxGeometry(7.4, 3.2, 6.4), wood, mat4(0, 2.3, 0));
  for (let i = 0; i < 4; i++) b.add(new BoxGeometry(7.55, 0.1, 6.55), beam, mat4(0, 1 + i * 0.8, 0));
  // Giebel + Dach mit dicker Schneedecke
  const gable = (z: number) => {
    const c = new Color(wood);
    if (z > 0) b.tri([-3.7, 3.9, z], [3.7, 3.9, z], [0, 6.4, z], c);
    else b.tri([3.7, 3.9, z], [-3.7, 3.9, z], [0, 6.4, z], c);
  };
  gable(3.2);
  gable(-3.2);
  for (const s of [-1, 1]) {
    b.add(new BoxGeometry(5.6, 0.22, 8.2), beam, mat4(s * 2.25, 5.02, 0, 0, 0, s * -0.6));
    b.add(new BoxGeometry(5.7, 0.5, 8.4), th.snow, mat4(s * 2.38, 5.3, 0, 0, 0, s * -0.6));
  }
  b.add(new BoxGeometry(0.8, 2, 0.8), 0x8f8a88, mat4(1.9, 6.2, -1.2));
  b.add(new BoxGeometry(1, 0.3, 1), th.snow, mat4(1.9, 7.3, -1.2));
  for (const z of [3.22, -3.22]) {
    for (const x of [-2.2, 0, 2.2]) {
      b.add(new BoxGeometry(1.15, 1.15, 0.08), 0xf4ead8, mat4(x, 2.5, z));
      b.add(new BoxGeometry(0.9, 0.9, 0.12), glow, mat4(x, 2.5, z));
      b.add(new BoxGeometry(0.07, 0.95, 0.15), 0xf4ead8, mat4(x, 2.5, z));
    }
    b.add(new BoxGeometry(0.8, 0.8, 0.12), glow, mat4(0, 4.7, z));
  }
  for (const x of [3.72, -3.72]) for (const z of [-1.6, 1.6]) b.add(new BoxGeometry(0.12, 0.95, 1.1), glow, mat4(x, 2.5, z));
  // Balkon
  b.add(new BoxGeometry(7.6, 0.14, 1.4), beam, mat4(0, 1.2, 3.9));
  b.add(new BoxGeometry(7.6, 0.1, 0.1), beam, mat4(0, 2.1, 4.55));
  for (let i = 0; i < 9; i++) b.add(new BoxGeometry(0.09, 0.9, 0.09), beam, mat4(-3.7 + i * 0.925, 1.65, 4.55));
  return b.build();
}

/** Holzzaun, ein Feld von 4 m entlang −z */
export function fenceGeo(th: Theme): BufferGeometry {
  const b = new Builder();
  const w = 0x8a5a36;
  b.add(new BoxGeometry(0.14, 1.7, 0.14), 0x6e4529, mat4(0, 0.45, 0));
  b.add(new BoxGeometry(0.2, 0.09, 0.2), th.snow, mat4(0, 1.33, 0));
  for (const y of [0.42, 0.98]) {
    b.add(new BoxGeometry(0.07, 0.17, 4.05), w, mat4(0.06, y, -2));
    b.add(new BoxGeometry(0.1, 0.06, 4.05), th.snow, mat4(0.06, y + 0.11, -2));
  }
  b.add(new BoxGeometry(0.06, 0.13, 4.15), w, mat4(0.03, 0.7, -2, 0.14));
  return b.build();
}

export function mastGeo(): BufferGeometry {
  const b = new Builder();
  b.add(new CylinderGeometry(0.11, 0.2, 9.6, 7), 0x6b7690, mat4(0, 4.4, 0));
  b.add(new CylinderGeometry(0.32, 0.34, 1.1, 8), 0xe63946, mat4(0, 0.6, 0));
  b.add(new BoxGeometry(2.1, 0.12, 0.2), 0x4c566e, mat4(0, 9.1, 0));
  for (const x of [-0.7, 0, 0.7]) b.add(new BoxGeometry(0.62, 0.46, 0.3), 0x39425a, mat4(x, 9.1, -0.16, -0.7));
  return b.build();
}
/** Leuchtflächen der Masten (unbeleuchtetes Material) */
export function lampGeo(): BufferGeometry {
  const b = new Builder();
  for (const x of [-0.7, 0, 0.7]) b.add(new BoxGeometry(0.54, 0.38, 0.06), 0xfff6dd, mat4(x, 9.02, -0.31, -0.7));
  return b.build();
}

export function pylonGeo(th: Theme): BufferGeometry {
  const b = new Builder();
  b.add(new CylinderGeometry(0.2, 0.34, 13, 8), 0x8e99ab, mat4(0, 4.5, 0));
  b.add(new BoxGeometry(5, 0.22, 0.3), 0x5d6b82, mat4(0, 11, 0));
  b.add(new BoxGeometry(5, 0.12, 0.34), th.snow, mat4(0, 11.17, 0));
  for (const x of [-2.2, 2.2]) b.add(new BoxGeometry(0.16, 0.22, 1.7), 0xffb703, mat4(x, 10.9, 0));
  return b.build();
}
/** Sessel mit zwei Leuten – hängt am Seil (Ursprung = Seil) */
export function chairGeo(): BufferGeometry {
  const b = new Builder();
  b.add(new CylinderGeometry(0.04, 0.04, 2.2, 5), 0x4c566e, mat4(0, -1.1, 0));
  b.add(new BoxGeometry(1.7, 0.08, 0.6), 0x2b2f3a, mat4(0, -2.4, 0));
  b.add(new BoxGeometry(1.7, 0.7, 0.07), 0x1d7fe0, mat4(0, -2.05, 0.3));
  const people = [0xffb703, 0xe63946];
  [-0.42, 0.42].forEach((x, i) => {
    b.add(new BoxGeometry(0.42, 0.55, 0.32), people[i]!, mat4(x, -2.05, 0.05));
    b.add(new SphereGeometry(0.17, 7, 6), i ? 0xf2f4f8 : 0x2a9d5c, mat4(x, -1.62, 0));
    b.add(new BoxGeometry(0.36, 0.55, 0.18), 0x2b2f3a, mat4(x, -2.65, -0.3));
    b.add(new BoxGeometry(0.1, 0.04, 1.3), 0xff5fa2, mat4(x, -2.95, -0.35));
  });
  return b.build();
}

/** Zuschauer im Ziel – Jackenfarbe über instanceColor (weiß = Jacke) */
export function fanGeo(): BufferGeometry {
  const b = new Builder();
  b.add(new CylinderGeometry(0.2, 0.26, 0.7, 7), 0xffffff, mat4(0, 0.95, 0));
  b.add(new CylinderGeometry(0.17, 0.17, 0.65, 6), 0x39425a, mat4(0, 0.32, 0));
  b.add(new SphereGeometry(0.17, 8, 6), 0xf0c39c, mat4(0, 1.46, 0));
  b.add(new SphereGeometry(0.18, 8, 4, 0, 7, 0, 1.5), 0xffffff, mat4(0, 1.5, 0));
  b.add(new SphereGeometry(0.06, 6, 4), 0xf2f4f8, mat4(0, 1.71, 0));
  for (const s of [-1, 1]) b.add(new CylinderGeometry(0.06, 0.07, 0.6, 5), 0xffffff, mat4(s * 0.32, 1.45, 0, 0, 0, s * -0.35));
  return b.build();
}
