/**
 * „Fuchs im Anflug“ – kleiner WebGL2-Renderer (ohne Bibliothek).
 *  - Build: Baukasten für Modelle (Kugel, Drehkörper, abgerundeter Quader, …) mit Farbe pro Ecke
 *  - Renderer: Sonne mit weichem Schatten, Himmelslicht, Laternen, prozedurale Oberflächen,
 *    Himmel mit Wolkenmeer, Partikel als Billboards
 */

// ------------------------------------------------------------------ Mathe (4×4, spaltenweise)

export type M4 = Float32Array;
export type V3 = [number, number, number];

export const ident = (): M4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
export function mul(a: M4, b: M4): M4 {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}
export const T = (x: number, y: number, z: number): M4 => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]);
export const S = (x: number, y = x, z = x): M4 => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
export const RX = (a: number): M4 => {
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]);
};
export const RY = (a: number): M4 => {
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]);
};
export const RZ = (a: number): M4 => {
  const c = Math.cos(a), s = Math.sin(a);
  return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
};
export const chain = (...m: M4[]): M4 => m.reduce(mul);
export const apply = (m: M4, p: V3): V3 => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** Matrix aus Achsen: x, y, z und Ursprung */
export const basis = (x: V3, y: V3, z: V3, o: V3): M4 => new Float32Array([...x, 0, ...y, 0, ...z, 0, ...o, 1]);
export function perspective(fov: number, asp: number, n: number, f: number): M4 {
  const t = 1 / Math.tan(fov / 2);
  return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, (2 * f * n) / (n - f), 0]);
}
export function lookAt(eye: V3, at: V3, up: V3 = [0, 1, 0]): M4 {
  const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
  const d = (a: V3) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]);
}
function ortho(s: number, n: number, f: number): M4 {
  return new Float32Array([1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1]);
}
/** Stab von a nach b mit Dicke r (Modell: Zylinder Länge 1 entlang y) */
export function rod(a: V3, b: V3, r: number): M4 {
  const d = sub(b, a);
  const y = norm(d);
  const x = norm(cross(y, Math.abs(y[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  const z = cross(x, y);
  return basis([x[0] * r, x[1] * r, x[2] * r], d, [z[0] * r, z[1] * r, z[2] * r], a);
}
/** "#rrggbb" → linear RGB */
export function rgb(hex: string): V3 {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.pow(v / 255, 2.2)) as V3;
}
export const mix = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

// ------------------------------------------------------------------ Modell-Baukasten

/** Oberfläche: Glanz, Wind (Schwanken), Struktur (0 glatt, 1 Gras, 2 Holz, 3 Stein/Putz), Leuchten */
export interface Mat {
  gloss?: number;
  sway?: number;
  tex?: number;
  glow?: number;
}
const STRIDE = 13;

export class Build {
  v: number[] = [];
  i: number[] = [];
  private stack: M4[] = [ident()];
  private col: V3 = [1, 1, 1];
  private mat: Mat = {};

  color(c: string | V3, mat: Mat = {}): this {
    this.col = typeof c === "string" ? rgb(c) : c;
    this.mat = mat;
    return this;
  }
  at(m: M4, fn: (b: this) => void): this {
    this.stack.push(mul(this.stack[this.stack.length - 1], m));
    fn(this);
    this.stack.pop();
    return this;
  }
  private vert(p: V3, n: V3, c: V3 = this.col): number {
    const m = this.stack[this.stack.length - 1];
    const q = apply(m, p);
    // Normalen bei ungleichmäßiger Skalierung: Kofaktoren der Achsen
    const x: V3 = [m[0], m[1], m[2]], y: V3 = [m[4], m[5], m[6]], z: V3 = [m[8], m[9], m[10]];
    const a = cross(y, z), b = cross(z, x), d = cross(x, y);
    const nn = norm([a[0] * n[0] + b[0] * n[1] + d[0] * n[2], a[1] * n[0] + b[1] * n[1] + d[1] * n[2], a[2] * n[0] + b[2] * n[1] + d[2] * n[2]]);
    const t = this.mat;
    this.v.push(...q, ...nn, ...c, t.gloss ?? 0.15, t.sway ?? 0, t.tex ?? 0, t.glow ?? 0);
    return this.v.length / STRIDE - 1;
  }
  /** Drehkörper um y. Profil von unten nach oben [Radius, Höhe]; `hard` = Kanten scharf; `tint` je Profilpunkt */
  lathe(prof: [number, number][], seg = 20, hard = false, tint?: (k: number, a: number) => V3 | null, wobble?: (k: number, a: number) => number): this {
    const ring = (k: number, nr: number, ny: number) => {
      const ids: number[] = [];
      for (let s = 0; s <= seg; s++) {
        const a = ((s % seg) / seg) * Math.PI * 2;
        const r = prof[k][0] * (wobble ? wobble(k, a) : 1);
        ids.push(this.vert([Math.sin(a) * r, prof[k][1], Math.cos(a) * r], [Math.sin(a) * nr, ny, Math.cos(a) * nr], tint?.(k, a) ?? this.col));
      }
      return ids;
    };
    const seN = (k: number): [number, number] => {
      const dr = prof[k + 1][0] - prof[k][0], dy = prof[k + 1][1] - prof[k][1];
      const l = Math.hypot(dr, dy) || 1;
      return [dy / l, -dr / l];
    };
    const rings: number[][] = [];
    if (!hard)
      for (let k = 0; k < prof.length; k++) {
        const a = seN(Math.max(0, k - 1)), b = seN(Math.min(prof.length - 2, k));
        rings.push(ring(k, a[0] + b[0], a[1] + b[1]));
      }
    for (let k = 0; k < prof.length - 1; k++) {
      const n = seN(k);
      const lo = hard ? ring(k, n[0], n[1]) : rings[k];
      const hi = hard ? ring(k + 1, n[0], n[1]) : rings[k + 1];
      for (let s = 0; s < seg; s++) this.i.push(lo[s], lo[s + 1], hi[s], hi[s], lo[s + 1], hi[s + 1]);
    }
    return this;
  }
  ball(rx: number, ry = rx, rz = rx, seg = 16): this {
    const n = Math.max(6, Math.round(seg * 0.6));
    const prof: [number, number][] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI - Math.PI / 2;
      prof.push([Math.max(0.0001, Math.cos(a)), Math.sin(a)]);
    }
    return this.at(S(rx, ry, rz), (b) => b.lathe(prof, seg));
  }
  /** Zylinder/Kegel auf y=0 mit leicht gerundeter Kante */
  cyl(r0: number, r1: number, h: number, seg = 16, bev = 0.02): this {
    const b = Math.min(bev, h / 3, Math.max(r0, r1) / 3);
    return this.lathe([[0.0001, 0], [Math.max(0.0001, r0 - b), 0]], seg, true)
      .lathe([[Math.max(0.0001, r0 - b), 0], [r0, b], [r1, h - b], [Math.max(0.0001, r1 - b), h]], seg, true)
      .lathe([[Math.max(0.0001, r1 - b), h], [0.0001, h]], seg, true);
  }
  torus(R: number, r: number, seg = 24, tube = 8, arc = Math.PI * 2): this {
    const base = this.v.length / STRIDE;
    for (let s = 0; s <= seg; s++)
      for (let t = 0; t <= tube; t++) {
        const a = (s / seg) * arc, b = (t / tube) * Math.PI * 2;
        const n: V3 = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
        this.vert([Math.sin(a) * R + n[0] * r, n[1] * r, Math.cos(a) * R + n[2] * r], n);
      }
    for (let s = 0; s < seg; s++)
      for (let t = 0; t < tube; t++) {
        const k = base + s * (tube + 1) + t;
        this.i.push(k, k + tube + 1, k + 1, k + 1, k + tube + 1, k + tube + 2);
      }
    return this;
  }
  /** Quader mit runden Kanten, Mitte im Ursprung */
  box(w: number, h: number, d: number, r = 0.03): this {
    const H: V3 = [w / 2, h / 2, d / 2];
    r = Math.min(r, H[0], H[1], H[2]);
    const line = (x: number) => (r < 0.004 ? [-x, x] : r < 0.028 ? [-x, -x + r, x - r, x] : [-x, -x + r * 0.45, -x + r, x - r, x - r * 0.45, x]);
    for (let ax = 0; ax < 3; ax++)
      for (const sg of [-1, 1]) {
        const u = (ax + 1) % 3, w2 = (ax + 2) % 3;
        const us = line(H[u]), ws = line(H[w2]);
        const ids: number[][] = us.map((pu) =>
          ws.map((pw) => {
            const p: V3 = [0, 0, 0];
            p[ax] = sg * H[ax];
            p[u] = pu;
            p[w2] = pw;
            const n: V3 = [0, 0, 0];
            n[ax] = sg;
            if (r < 0.004) return this.vert(p, n);
            const c = p.map((x, k) => Math.max(-H[k] + r, Math.min(H[k] - r, x))) as V3;
            const nn = norm(sub(p, c));
            return this.vert([c[0] + nn[0] * r, c[1] + nn[1] * r, c[2] + nn[2] * r], nn);
          }),
        );
        for (let a = 0; a < us.length - 1; a++)
          for (let b = 0; b < ws.length - 1; b++) {
            const q = [ids[a][b], ids[a + 1][b], ids[a][b + 1], ids[a + 1][b + 1]];
            if (sg > 0) this.i.push(q[0], q[1], q[2], q[2], q[1], q[3]);
            else this.i.push(q[0], q[2], q[1], q[2], q[3], q[1]);
          }
      }
    return this;
  }
  /** Fläche aus Eckpunkten (gegen den Uhrzeigersinn), beidseitig sichtbar */
  poly(pts: V3[], n?: V3): this {
    const nn = n ?? norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    const ids = pts.map((p) => this.vert(p, nn));
    for (let k = 1; k < ids.length - 1; k++) this.i.push(ids[0], ids[k], ids[k + 1]);
    return this;
  }
  /** Grashalm/Blatt: Dreieck, nur die Spitze schwankt im Wind */
  blade(base: V3, tip: V3, w: V3, c0: V3, c1: V3, sway: number): this {
    const up: V3 = [0, 1, 0];
    this.mat = { gloss: 0.05 };
    const a = this.vert([base[0] - w[0], base[1], base[2] - w[2]], up, c0);
    const b = this.vert([base[0] + w[0], base[1], base[2] + w[2]], up, c0);
    this.mat = { gloss: 0.05, sway };
    this.i.push(a, b, this.vert(tip, up, c1));
    return this;
  }
  /** Prisma: Umriss in der xy-Ebene, Dicke entlang z (mittig) */
  prism(pts: [number, number][], d: number): this {
    const f = pts.map(([x, y]) => [x, y, d / 2] as V3);
    const b = pts.map(([x, y]) => [x, y, -d / 2] as V3);
    this.poly(f, [0, 0, 1]).poly([...b].reverse(), [0, 0, -1]);
    pts.forEach((_, k) => {
      const j = (k + 1) % pts.length;
      this.poly([f[k], b[k], b[j], f[j]]);
    });
    return this;
  }
}

export interface Mesh {
  vao: WebGLVertexArrayObject;
  count: number;
}

// ------------------------------------------------------------------ Shader

const NOISE = `
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
float vn(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z);}
`;
/** Gemeinsame Tonwertkurve (ACES-Näherung) + Gamma */
const TONE = `
vec3 tone(vec3 c){c*=uExpo;c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);return pow(clamp(c,0.,1.),vec3(1./2.2));}
`;
const SWAY = `
vec3 swayed(vec3 w,float s,float t){float a=sin(t*1.6+w.x*.9+w.z*.7)+.5*sin(t*3.7+w.x*2.3-w.z*1.9);
 w.x+=a*s*.06;w.z+=a*s*.035;return w;}
`;
const VS = `#version 300 es
layout(location=0)in vec3 aP;layout(location=1)in vec3 aN;layout(location=2)in vec3 aC;layout(location=3)in vec4 aM;
uniform mat4 uVP,uM,uLP;uniform float uT;
out vec3 vW,vN,vC,vL;out vec4 vM,vS;
${SWAY}
void main(){vec4 w=uM*vec4(aP,1.);w.xyz=swayed(w.xyz,aM.y,uT);vW=w.xyz;vL=aP;vC=aC;vM=aM;
 mat3 m=mat3(uM);vN=mat3(cross(m[1],m[2]),cross(m[2],m[0]),cross(m[0],m[1]))*aN;
 vS=uLP*vec4(w.xyz+normalize(vN)*.03,1.);gl_Position=uVP*w;}`;
const FS = `#version 300 es
precision highp float;precision highp sampler2DShadow;
in vec3 vW,vN,vC,vL;in vec4 vM,vS;out vec4 o;
uniform vec3 uEye,uSun,uSunC,uSkyC,uGndC,uFog,uTint;uniform float uExpo,uNight,uFlash,uT;
uniform vec3 uLamp[5];uniform sampler2DShadow uSh;
${NOISE}${TONE}
float shadow(){vec3 p=vS.xyz/vS.w*.5+.5;if(p.z>1.||any(lessThan(p.xy,vec2(0)))||any(greaterThan(p.xy,vec2(1))))return 1.;
 float s=0.,r=h31(vec3(gl_FragCoord.xy,1.))*6.283;vec2 px=1.7/vec2(textureSize(uSh,0));
 for(int i=0;i<8;i++){float a=r+float(i)*2.4,d=sqrt((float(i)+.5)/8.)*1.5;s+=texture(uSh,vec3(p.xy+vec2(cos(a),sin(a))*d*px,p.z-.0012));}
 return s/8.;}
void main(){
 vec3 N=normalize(vN),V=normalize(uEye-vW);if(dot(N,V)<0.&&!gl_FrontFacing)N=-N;
 vec3 c=vC*uTint;int tx=int(vM.z+.5);
 if(tx==1){float n=vn(vW*1.1)*.5+vn(vW*4.3)*.3+vn(vW*17.)*.2;c*=.72+.56*n;c=mix(c,c*vec3(1.3,1.12,.7),smoothstep(.5,.75,vn(vW*.55+9.))*.4);}
 else if(tx==2){float g=vn(vec3(vL.x*3.,vL.y*3.,vL.z*3.)*vec3(1.,1.,1.)+vn(vL*2.)*2.);float l=vn(vL*vec3(16.,16.,16.));c*=.8+.24*g+.16*l;}
 else if(tx==3){c*=.82+.2*vn(vW*3.)+.16*vn(vW*13.);}
 float ndl=dot(N,uSun);float sh=shadow();
 float dif=clamp((ndl+.18)/1.18,0.,1.)*mix(1.,sh,smoothstep(-.1,.12,ndl)*.96);
 vec3 amb=mix(uGndC,uSkyC,N.y*.5+.5);
 vec3 L=uSunC*dif+amb;
 for(int i=0;i<5;i++){vec3 d=uLamp[i]-vW;float r2=dot(d,d);L+=vec3(1.,.52,.18)*uNight*3.2*clamp(dot(N,d)/sqrt(r2)*.6+.4,0.,1.)/(1.+r2*1.5);}
 vec3 col=c*L;
 vec3 H=normalize(uSun+V);float g=vM.x;
 col+=uSunC*pow(max(dot(N,H),0.),mix(12.,110.,g))*g*sh*step(0.,ndl)*.55;
 float fr=pow(1.-max(dot(N,V),0.),3.5);
 col+=uSkyC*fr*(.12+.5*g)*(N.y*.4+.6);
 col+=c*vM.w*mix(.5,3.6,uNight);
 col=mix(col,vec3(1.),uFlash);
 float f=smoothstep(-1.,-12.,vW.y)*.85;col=mix(col,uFog,f);
 o=vec4(tone(col),1.);}`;
const VS_SH = `#version 300 es
layout(location=0)in vec3 aP;layout(location=3)in vec4 aM;uniform mat4 uVP,uM;uniform float uT;
${SWAY}
void main(){vec4 w=uM*vec4(aP,1.);w.xyz=swayed(w.xyz,aM.y,uT);gl_Position=uVP*w;}`;
const FS_SH = `#version 300 es
precision mediump float;void main(){}`;
const VS_SKY = `#version 300 es
uniform mat4 uInv;out vec3 vD;void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);
 vec4 a=uInv*vec4(p,-1.,1.),b=uInv*vec4(p,1.,1.);vD=b.xyz/b.w-a.xyz/a.w;gl_Position=vec4(p,1.,1.);}`;
const FS_SKY = `#version 300 es
precision highp float;in vec3 vD;out vec4 o;uniform vec3 uEye,uSun,uTop,uMid,uFog,uCloud,uSunC;uniform float uT,uNight,uExpo;
${NOISE}${TONE}
void main(){vec3 d=normalize(vD);float y=d.y;
 vec3 c=mix(uMid,uTop,smoothstep(0.,.55,y));float s=max(dot(d,uSun),0.);
 c+=uSunC*(pow(s,900.)*4.+pow(s,24.)*.12);
 if(uNight>.5&&y>0.){vec3 q=d*90.;vec3 i=floor(q);float r=h31(i);vec3 f=fract(q)-.5;c+=step(.975,r)*smoothstep(.32,.0,length(f))*(.6+.4*sin(uT*2.+r*400.))*1.4;}
 if(y<.02){float t=(uEye.y+15.)/max(-y,.004);vec3 p=uEye+d*min(t,220.);vec3 q=vec3(p.xz*.075,uT*.012);
  q.x+=uT*.02;float n=vn(q)*.5+vn(q*2.1+3.)*.27+vn(q*4.3+7.)*.15+vn(q*9.1)*.08;
  float k=smoothstep(.42,.72,n);vec3 lo=mix(uFog,uTop,.45);vec3 cl=mix(lo,uCloud,k);cl*=.9+.18*smoothstep(.45,.8,n);
  c=mix(c,cl,smoothstep(.02,-.12,y));}
 o=vec4(tone(c),1.);}`;
const VS_P = `#version 300 es
layout(location=0)in vec2 aQ;layout(location=1)in vec4 aPS;layout(location=2)in vec4 aC;layout(location=3)in vec2 aR;
uniform mat4 uVP;uniform vec3 uR,uU;out vec2 vQ;out vec4 vC;flat out float vT;
void main(){float c=cos(aR.x),s=sin(aR.x);vec2 q=mat2(c,s,-s,c)*aQ;vec3 w=aPS.xyz+(aR.y>5.5?vec3(aQ.x,0.,aQ.y):uR*q.x+uU*q.y)*aPS.w;
 vQ=aQ;vC=aC;vT=aR.y;gl_Position=uVP*vec4(w,1.);}`;
/** Formen: 0 Rauch, 1 Feder, 2 Stern, 3 Konfetti, 4 Leuchten, 5 Ring (Billboard), 6 Ring am Boden */
const FS_P = `#version 300 es
precision highp float;in vec2 vQ;in vec4 vC;flat in float vT;out vec4 o;uniform float uLight;
void main(){float r=length(vQ),a=0.;vec3 c=vC.rgb;int t=int(vT+.5);float add=0.;
 if(t==0){a=smoothstep(1.,.35,r);a*=a;c*=(.78+.3*vQ.y)*uLight;}
 else if(t==1){float w=.34*(1.-vQ.y*vQ.y)*(1.-.35*vQ.y);a=smoothstep(w,w-.08,abs(vQ.x-.12*vQ.y*vQ.y));c*=(.82+.18*step(.035,abs(vQ.x-.12*vQ.y*vQ.y)))*uLight;}
 else if(t==2){float an=atan(vQ.x,vQ.y),k=cos(floor(.5+an/1.2566)*1.2566-an)*r;a=smoothstep(.52,.44,k)*step(r,1.);c*=1.1-.3*r;}
 else if(t==3){a=step(abs(vQ.x),.75)*step(abs(vQ.y),.45);c*=uLight;}
 else if(t==4){a=exp(-r*r*5.)*smoothstep(1.,.6,r);add=1.;}
 else{float w=t==5?.12:.09;a=smoothstep(w,w*.35,abs(r-.86));}
 a*=vC.a;if(a<.004)discard;o=vec4(c*a,a*(1.-add));}`;

export interface Light {
  sun: V3;
  sunC: V3;
  skyC: V3;
  gndC: V3;
  top: V3;
  mid: V3;
  fog: V3;
  cloud: V3;
  night: number;
  expo: number;
  lamps: V3[];
}
export interface Draw {
  mesh: Mesh;
  m: M4;
  tint?: V3;
  flash?: number;
  /** false = wirft keinen Schatten */
  shadow?: boolean;
}

export const P_STRIDE = 10;
export const P_MAX = 700;
const SHADOW = 2048;

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private main: Prog;
  private sh: Prog;
  private sky: Prog;
  private part: Prog;
  private depth: WebGLTexture;
  private fbo: WebGLFramebuffer;
  private pVao: WebGLVertexArrayObject;
  private pBuf: WebGLBuffer;
  private empty: WebGLVertexArrayObject;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL2 fehlt");
    this.gl = gl;
    this.main = new Prog(gl, VS, FS);
    this.sh = new Prog(gl, VS_SH, FS_SH);
    this.sky = new Prog(gl, VS_SKY, FS_SKY);
    this.part = new Prog(gl, VS_P, FS_P);
    this.depth = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    this.fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // Partikel: ein Quadrat, viele Instanzen
    this.empty = gl.createVertexArray()!;
    this.pVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.pVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.pBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, P_MAX * P_STRIDE * 4, gl.DYNAMIC_DRAW);
    [[1, 4, 0], [2, 4, 16], [3, 2, 32]].forEach(([loc, size, off]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, P_STRIDE * 4, off);
      gl.vertexAttribDivisor(loc, 1);
    });
    gl.bindVertexArray(null);
  }

  mesh(b: Build): Mesh {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(b.v), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 4, 36]].forEach(([loc, size, off]) => {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, off);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(b.i), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, count: b.i.length };
  }

  render(view: M4, proj: M4, eye: V3, draws: Draw[], parts: Float32Array, pCount: number, L: Light, t: number): void {
    const gl = this.gl;
    const vp = mul(proj, view);
    const sun = L.sun;
    const lp = mul(ortho(9.6, 1, 45), lookAt([sun[0] * 22, sun[1] * 22, sun[2] * 22], [0, 0, 0]));
    // 1. Schattenkarte
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 3);
    this.sh.use();
    this.sh.m4("uVP", lp).f("uT", t);
    for (const d of draws) {
      if (d.shadow === false) continue;
      this.sh.m4("uM", d.m);
      gl.bindVertexArray(d.mesh.vao);
      gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    // 2. Szene
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
    this.main.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    this.main.m4("uVP", vp).m4("uLP", lp).f("uT", t).v3("uEye", eye).v3("uSun", sun).v3("uSunC", L.sunC).v3("uSkyC", L.skyC).v3("uGndC", L.gndC).v3("uFog", L.fog).f("uExpo", L.expo).f("uNight", L.night);
    gl.uniform3fv(this.main.loc("uLamp"), L.lamps.flat());
    for (const d of draws) {
      this.main.m4("uM", d.m).v3("uTint", d.tint ?? [1, 1, 1]).f("uFlash", d.flash ?? 0);
      gl.bindVertexArray(d.mesh.vao);
      gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
    }
    // 3. Himmel dahinter
    gl.depthFunc(gl.LEQUAL);
    this.sky.use();
    this.sky.m4("uInv", invert(vp)).v3("uEye", eye).v3("uSun", sun).v3("uTop", L.top).v3("uMid", L.mid).v3("uFog", L.fog).v3("uCloud", L.cloud).v3("uSunC", L.sunC).f("uT", t).f("uNight", L.night).f("uExpo", L.expo);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthFunc(gl.LESS);
    // 4. Partikel
    if (pCount) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      this.part.use();
      this.part.m4("uVP", vp).v3("uR", [view[0], view[4], view[8]]).v3("uU", [view[1], view[5], view[9]]).f("uLight", 1 - 0.5 * L.night);
      gl.bindVertexArray(this.pVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, parts, 0, pCount * P_STRIDE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, pCount);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  destroy(): void {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

class Prog {
  private p: WebGLProgram;
  private locs = new Map<string, WebGLUniformLocation | null>();
  constructor(private gl: WebGL2RenderingContext, vs: string, fs: string) {
    this.p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? "Shader");
      gl.attachShader(this.p, s);
    }
    gl.linkProgram(this.p);
    if (!gl.getProgramParameter(this.p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(this.p) ?? "Link");
  }
  use(): void {
    this.gl.useProgram(this.p);
  }
  loc(n: string): WebGLUniformLocation | null {
    if (!this.locs.has(n)) this.locs.set(n, this.gl.getUniformLocation(this.p, n));
    return this.locs.get(n)!;
  }
  m4(n: string, v: M4): this {
    this.gl.uniformMatrix4fv(this.loc(n), false, v);
    return this;
  }
  v3(n: string, v: V3): this {
    this.gl.uniform3f(this.loc(n), v[0], v[1], v[2]);
    return this;
  }
  f(n: string, v: number): this {
    this.gl.uniform1f(this.loc(n), v);
    return this;
  }
}

export function invert(m: M4): M4 {
  // Gauß-Jordan – läuft nur einmal pro Bild
  const a: number[][] = [0, 1, 2, 3].map((r) => [m[r], m[4 + r], m[8 + r], m[12 + r], ...[0, 1, 2, 3].map((c) => (c === r ? 1 : 0))]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    const d = a[c][c] || 1e-9;
    for (let k = 0; k < 8; k++) a[c][k] /= d;
    for (let r = 0; r < 4; r++) if (r !== c) {
      const f = a[r][c];
      for (let k = 0; k < 8; k++) a[r][k] -= f * a[c][k];
    }
  }
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r][4 + c];
  return o;
}
