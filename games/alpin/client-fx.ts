/**
 * „Alpine Rush“ – Effekte: Schneefontänen, Skispuren, Schneefall, Windlinien.
 * Schneefall und Windlinien rechnet komplett die Grafikkarte (je 1 Draw-Call, keine CPU-Arbeit).
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Mesh,
  Points,
  ShaderMaterial,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from "three";
import type { Theme } from "./client-theme";
import type { Track } from "./track";

export interface Fx {
  /** Schneestaub: Ort, Richtung, Stärke 0…1 */
  spray(p: Vector3, vel: Vector3, power: number): void;
  /** Wolke aus Schnee (Landung, Sturz, Schneemann) */
  burst(p: Vector3, count: number, speed: number, vel?: Vector3): void;
  confetti(p: Vector3): void;
  update(dt: number, time: number, cam: PerspectiveCamera, camVel: Vector3, wind: number, pxScale: number): void;
  setAmount(k: number): void;
  clear(): void;
  dispose(): void;
}

export function createFx(scene: Scene, th: Theme): Fx {
  const MAX = 520;
  const pos = new Float32Array(MAX * 3);
  const dat = new Float32Array(MAX * 4); // Größe, Deckkraft, Farbton, —
  const vel = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX);
  const total = new Float32Array(MAX);
  const size = new Float32Array(MAX);
  const kind = new Uint8Array(MAX);
  let head = 0;
  let amount = 1;
  let alive = 0;

  const geo = new BufferGeometry();
  const aPos = new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage);
  const aDat = new BufferAttribute(dat, 4).setUsage(DynamicDrawUsage);
  geo.setAttribute("position", aPos);
  geo.setAttribute("aDat", aDat);
  const snow = new Color(th.snow).lerp(new Color(th.snowDeep), th.night ? 0.35 : 0.12);
  const uScale = { value: 400 };
  const mat = new ShaderMaterial({
    uniforms: { uScale, uC: { value: snow } },
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute vec4 aDat; uniform float uScale; varying float vA; varying float vH;
      void main(){ vA=aDat.y; vH=aDat.z; vec4 p=viewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(aDat.x*uScale/max(.5,-p.z),220.); }`,
    fragmentShader: `uniform vec3 uC; varying float vA; varying float vH;
      vec3 hue(float h){ return clamp(abs(fract(h+vec3(0.,.67,.33))*6.-3.)-1.,0.,1.); }
      void main(){ vec2 q=gl_PointCoord-.5; float r=length(q)*2.;
        float a=vH>0.? step(abs(q.x)+abs(q.y)*.6,.42) : pow(max(0.,1.-r),1.35);
        if(a*vA<.01) discard;
        vec3 c=vH>0.? mix(hue(vH),vec3(1.),.12) : uC*(.93+.12*(.5-q.y));
        gl_FragColor=vec4(c,a*vA);
        #include <colorspace_fragment>
      }`,
  });
  const pts = new Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  scene.add(pts);

  const emit = (x: number, y: number, z: number, vx: number, vy: number, vz: number, l: number, s: number, k = 0) => {
    const i = head;
    head = (head + 1) % MAX;
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    vel[i * 3] = vx;
    vel[i * 3 + 1] = vy;
    vel[i * 3 + 2] = vz;
    life[i] = total[i] = l;
    size[i] = s;
    kind[i] = k;
    dat[i * 4 + 2] = k ? Math.random() * 0.99 + 0.005 : 0;
  };
  const r = () => Math.random() - 0.5;

  // ---------------------------------------------------------------- Schneefall (Kiste um die Kamera, im Shader umgebrochen)
  const FLAKES = Math.round(500 + 700 * th.snowfall);
  const fGeo = new BufferGeometry();
  {
    const p = new Float32Array(FLAKES * 3);
    for (let i = 0; i < p.length; i++) p[i] = Math.random();
    fGeo.setAttribute("position", new BufferAttribute(p, 3));
  }
  const fMat = new ShaderMaterial({
    uniforms: { uT: { value: 0 }, uCam: { value: new Vector3() }, uScale, uC: { value: new Color(th.night ? 0xcfe0ff : 0xffffff) } },
    transparent: true,
    depthWrite: false,
    vertexShader: `uniform float uT; uniform vec3 uCam; uniform float uScale; varying float vA;
      void main(){
        vec3 box=vec3(44.,26.,44.);
        vec3 p=position*box; float s=position.x*7.+position.z*13.;
        p+=vec3(uT*1.4+sin(uT*.9+s)*.8, -uT*(1.5+position.y*1.2), uT*.5+cos(uT*.7+s)*.8);
        p=mod(p-uCam+box*.5,box)-box*.5+uCam;
        vec4 v=viewMatrix*vec4(p,1.); gl_Position=projectionMatrix*v; float d=-v.z;
        gl_PointSize=clamp((.045+.05*fract(s))*uScale/max(d,.5),1.,26.);
        vA=smoothstep(.6,2.5,d)*(1.-smoothstep(14.,22.,length(p-uCam)))*.9; }`,
    fragmentShader: `uniform vec3 uC; varying float vA; void main(){ float r=length(gl_PointCoord-.5)*2.; float a=(1.-smoothstep(.3,1.,r))*vA; if(a<.02) discard; gl_FragColor=vec4(uC,a); }`,
  });
  const flakes = new Points(fGeo, fMat);
  flakes.frustumCulled = false;
  flakes.renderOrder = 6;
  scene.add(flakes);

  // ---------------------------------------------------------------- Windlinien (Röhre um die Kamera)
  const LINES = 46;
  const wGeo = new BufferGeometry();
  {
    const p = new Float32Array(LINES * 4 * 3);
    const e = new Float32Array(LINES * 4 * 2);
    const idx: number[] = [];
    for (let i = 0; i < LINES; i++) {
      const a = Math.random() * 6.283;
      const rad = 0.75 + Math.random() * 0.6;
      const off = Math.random();
      for (let k = 0; k < 4; k++) {
        p.set([a, rad, off], (i * 4 + k) * 3);
        e.set([k % 2 ? 1 : -1, k < 2 ? 0 : 1], (i * 4 + k) * 2);
      }
      const b = i * 4;
      idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
    wGeo.setAttribute("position", new BufferAttribute(p, 3));
    wGeo.setAttribute("aE", new BufferAttribute(e, 2));
    wGeo.setIndex(idx);
  }
  const wMat = new ShaderMaterial({
    uniforms: { uT: { value: 0 }, uK: { value: 0 }, uAspect: { value: 1 } },
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    vertexShader: `attribute vec2 aE; uniform float uT,uK,uAspect; varying float vA;
      void main(){
        // direkt in Bildschirmkoordinaten: Striche laufen vom Fluchtpunkt nach außen
        float t=fract(position.z+uT*(1.1+position.z*.8)); float r=mix(.5,1.75,t*t)*position.y+.12; float len=.1+.32*t;
        vec2 dir=vec2(cos(position.x),sin(position.x)); vec2 n=vec2(-dir.y,dir.x);
        vec2 p=dir*(r+aE.y*len)+n*aE.x*(.0016+.0032*t);
        vA=uK*sin(t*3.14159)*(1.-aE.y*.75)*smoothstep(.55,1.,r);
        gl_Position=vec4(p*vec2(1.,min(1.,uAspect)*1.2)+vec2(0.,.12),0.,1.); }`,
    fragmentShader: `varying float vA; void main(){ gl_FragColor=vec4(vec3(vA*.55),1.); }`,
  });
  const lines = new Mesh(wGeo, wMat);
  lines.frustumCulled = false;
  lines.renderOrder = 9;
  scene.add(lines);
  let windK = 0;

  return {
    spray(p, v, power) {
      const n = Math.max(1, Math.round(power * 6 * amount));
      for (let i = 0; i < n; i++) {
        const q = 0.5 + Math.random();
        emit(p.x + r() * 0.35, p.y + 0.05 + Math.random() * 0.12, p.z + r() * 0.5, v.x * q + r() * 1.6, v.y * q + Math.random() * 1.6, v.z * q + r() * 1.6, 0.35 + Math.random() * 0.45, 0.16 + Math.random() * 0.34 * (0.5 + power));
      }
    },
    burst(p, count, speed, v) {
      const n = Math.round(count * amount);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283;
        const s = speed * (0.3 + Math.random() * 0.8);
        emit(p.x + r() * 0.6, p.y + 0.1 + Math.random() * 0.4, p.z + r() * 0.6, Math.cos(a) * s + (v?.x ?? 0), Math.random() * speed * 0.8 + (v?.y ?? 0), Math.sin(a) * s + (v?.z ?? 0), 0.5 + Math.random() * 0.6, 0.3 + Math.random() * 0.5);
      }
    },
    confetti(p) {
      for (let i = 0; i < 180; i++) emit(p.x + r() * 22, p.y + 4 + Math.random() * 7, p.z + r() * 10, r() * 5, Math.random() * 5, r() * 5, 2.4 + Math.random() * 1.8, 0.16 + Math.random() * 0.12, 1);
    },
    update(dt, time, cam, _camVel, wind, pxScale) {
      uScale.value = pxScale;
      alive = 0;
      const drag = Math.exp(-dt * 1.7);
      for (let i = 0; i < MAX; i++) {
        if (life[i]! <= 0) {
          dat[i * 4 + 1] = 0;
          continue;
        }
        alive++;
        life[i]! -= dt;
        const t = Math.max(0, life[i]! / total[i]!);
        const j = i * 3;
        const conf = kind[i] === 1;
        vel[j + 1]! -= (conf ? 2.4 : 6.5) * dt;
        vel[j]! *= drag;
        vel[j + 2]! *= drag;
        if (conf) vel[j + 1] = Math.max(vel[j + 1]!, -2.2);
        pos[j]! += vel[j]! * dt;
        pos[j + 1]! += vel[j + 1]! * dt;
        pos[j + 2]! += vel[j + 2]! * dt;
        dat[i * 4] = conf ? size[i]! : size[i]! * (1 + (1 - t) * 1.7);
        dat[i * 4 + 1] = conf ? Math.min(1, t * 3) : Math.min(1, t * 1.5) * 0.62;
      }
      pts.visible = alive > 0;
      if (alive) {
        aPos.needsUpdate = true;
        aDat.needsUpdate = true;
      }
      fMat.uniforms.uT!.value = time % 1000;
      (fMat.uniforms.uCam!.value as Vector3).copy(cam.position);
      windK += (wind - windK) * Math.min(1, dt * 5);
      lines.visible = windK > 0.02;
      wMat.uniforms.uK!.value = windK;
      wMat.uniforms.uT!.value = (time * 1.6) % 1000;
      wMat.uniforms.uAspect!.value = cam.aspect;
    },
    setAmount(k) {
      amount = k;
      fGeo.setDrawRange(0, Math.round(FLAKES * k));
    },
    clear() {
      life.fill(0);
    },
    dispose() {
      for (const o of [pts, flakes, lines]) o.removeFromParent();
      for (const o of [geo, mat, fGeo, fMat, wGeo, wMat]) o.dispose();
    },
  };
}

// ------------------------------------------------------------------ Skispuren

/** Zwei Rillen im Schnee hinter einem Fahrer (Ringpuffer, 1 Draw-Call) */
export class Trail {
  private readonly n: number;
  private readonly pos: Float32Array;
  private readonly alpha: Float32Array;
  private readonly aPos: BufferAttribute;
  private readonly aAlpha: BufferAttribute;
  private readonly geo = new BufferGeometry();
  private readonly mat: ShaderMaterial;
  private readonly mesh: Mesh;
  private i = 0;
  private last = new Vector3(1e9, 0, 0);

  constructor(scene: Scene, private readonly track: Track, th: Theme, n: number) {
    this.n = n;
    // pro Punkt: 2 Ski × (links, rechts)
    this.pos = new Float32Array(n * 4 * 3);
    this.alpha = new Float32Array(n * 4);
    const idx = new Uint16Array(n * 12);
    for (let i = 0; i < n; i++) {
      const a = i * 4;
      const b = ((i + 1) % n) * 4;
      idx.set([a, a + 1, b, b, a + 1, b + 1, a + 2, a + 3, b + 2, b + 2, a + 3, b + 3], i * 12);
    }
    this.aPos = new BufferAttribute(this.pos, 3).setUsage(DynamicDrawUsage);
    this.aAlpha = new BufferAttribute(this.alpha, 1).setUsage(DynamicDrawUsage);
    this.geo.setAttribute("position", this.aPos);
    this.geo.setAttribute("aA", this.aAlpha);
    this.geo.setIndex(new BufferAttribute(idx, 1));
    this.mat = new ShaderMaterial({
      uniforms: { uC: { value: new Color(th.night ? 0x1d3a6b : 0x5b86bd) }, uDen: { value: th.fogDensity } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      vertexShader: `attribute float aA; varying float vA; uniform float uDen; void main(){ vec4 p=viewMatrix*vec4(position,1.); vA=aA*exp(-length(p.xyz)*uDen*2.); gl_Position=projectionMatrix*p; }`,
      fragmentShader: `uniform vec3 uC; varying float vA; void main(){ if(vA<.01) discard; gl_FragColor=vec4(uC,vA);
        #include <colorspace_fragment>
      }`,
    });
    this.mesh = new Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    scene.add(this.mesh);
  }

  /** on = Ski haben Schneekontakt; edge = wie stark gekantet wird (breitere, dunklere Spur) */
  push(x: number, d: number, heading: number, on: boolean, edge: number): void {
    const dx = x - this.last.x;
    const dd = d - this.last.z;
    if (dx * dx + dd * dd < 0.36) return;
    const jump = dx * dx + dd * dd > 100;
    this.last.set(x, 0, d);
    const i = this.i;
    this.i = (i + 1) % this.n;
    const rx = Math.cos(heading);
    const rd = -Math.sin(heading);
    const w = 0.045 + 0.075 * edge;
    const gap = 0.2 + 0.06 * edge;
    let k = i * 12;
    for (const s of [-gap, gap])
      for (const e of [-w, w]) {
        const px = x + rx * (s + e);
        const pd = d + rd * (s + e);
        this.pos[k++] = px;
        this.pos[k++] = this.track.height(px, pd) + 0.025;
        this.pos[k++] = -pd;
      }
    const a = on && !jump ? 0.24 + 0.3 * edge : 0;
    this.alpha.fill(a, i * 4, i * 4 + 4);
    // Naht im Ring: zwei unsichtbare Punkte – einer am neuesten, einer am ältesten Ende
    const o1 = this.i;
    this.pos.copyWithin(o1 * 12, i * 12, i * 12 + 12);
    this.alpha.fill(0, o1 * 4, o1 * 4 + 4);
    const o2 = ((o1 + 1) % this.n) * 4;
    this.alpha.fill(0, o2, o2 + 4);
    this.aPos.needsUpdate = true;
    this.aAlpha.needsUpdate = true;
  }
  clear(): void {
    this.alpha.fill(0);
    this.aAlpha.needsUpdate = true;
    this.last.set(1e9, 0, 0);
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
