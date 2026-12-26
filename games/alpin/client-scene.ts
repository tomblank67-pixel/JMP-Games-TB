/**
 * „Alpine Rush“ – die Winterlandschaft (Three.js).
 *
 * Alles Unbewegte entsteht einmal beim Laden aus track.ts und wird in Abschnitte (CHUNK m)
 * zerlegt; pro Bild werden nur die Abschnitte vor der Kamera gezeichnet. Wiederholtes
 * (Bäume, Felsen, Zäune, Tore …) ist instanziert → rund 60–90 Draw-Calls pro Bild.
 * dispose() gibt restlos alles wieder frei.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  InstancedMesh,
  LinearFilter,
  LinearMipmapLinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Points,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type Material,
  type Object3D,
  type PerspectiveCamera,
  type Texture,
} from "three";
import {
  Builder,
  chairGeo,
  chaletGeo,
  fanGeo,
  fenceGeo,
  lampGeo,
  mastGeo,
  mat4,
  pylonGeo,
  rockGeo,
  snowmanGeo,
  treeFarGeo,
  treeGeo,
} from "./client-geo";
import { THEMES, type Theme } from "./client-theme";
import { JACKETS } from "./rules";
import { D_MIN, clamp, noise2, rng, smooth, type Patch, type Track } from "./track";

const CHUNK = 100;
/** So weit wird gezeichnet (dahinter ist alles im Dunst) */
const VIEW = 620;
const TREE_NEAR = 130;

export type GateState = "open" | "hit" | "miss";

export interface World {
  scene: Scene;
  theme: Theme;
  sun: DirectionalLight;
  /** Zeit, Kamera, Fahrer (für Schatten + Stirnlampe) */
  update(time: number, cam: PerspectiveCamera, focus: Vector3, dir: Vector3, d: number): void;
  setGate(i: number, s: GateState): void;
  setNext(i: number): void;
  hideSnowman(i: number): void;
  setShadows(on: boolean, size: number): void;
  resetRun(): void;
  /** Helligkeit durch Flutlicht an dieser Stelle (0…1) */
  lightAt(x: number, d: number): number;
  dispose(): void;
}

/** GLSL: Licht der Stirnlampe – gilt für alle Weltmaterialien */
const LAMP_GLSL = `
uniform vec3 uLamp; uniform vec3 uLampDir; uniform float uLampOn;
varying vec3 vW;
float lampAt(){
  vec3 l = vW - uLamp; float ld = length(l);
  return uLampOn * smoothstep(.70,.985,dot(l/ld,uLampDir)) * exp(-ld*.032);
}`;
const VW_GLSL = `
vec4 wpos = vec4(transformed,1.);
#ifdef USE_INSTANCING
wpos = instanceMatrix * wpos;
#endif
vW = (modelMatrix * wpos).xyz;`;

export function buildWorld(track: Track): World {
  const th = THEMES[track.id];
  const scene = new Scene();
  const fogColor = new Color(th.fog);
  scene.background = fogColor;
  scene.fog = new FogExp2(th.fog, th.fogDensity);

  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(o: T): T => {
    disposables.push(o);
    return o;
  };

  const uniforms = {
    uTime: { value: 0 },
    uLamp: { value: new Vector3() },
    uLampDir: { value: new Vector3(0, 0, -1) },
    uLampOn: { value: th.night ? 1 : 0 },
    uNoise: { value: keep(noiseTexture()) as Texture },
    uFakeFrom: { value: 0 },
  };

  // ---------------------------------------------------------------- Licht
  const sunDir = new Vector3(...th.sun).normalize();
  const sun = new DirectionalLight(th.sunColor, th.sunPower);
  sun.castShadow = true;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 260;
  const S = 62;
  Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.35;
  sun.shadow.radius = 3;
  sun.shadow.intensity = th.night ? 0.75 : 0.85;
  scene.add(sun, sun.target);
  scene.add(new HemisphereLight(th.hemiSky, th.hemiGround, th.hemiPower));

  // ---------------------------------------------------------------- Flutlicht als Tabelle
  const lightAt = (x: number, d: number): number => {
    if (!track.masts.length) return 0;
    let sum = 0;
    for (const m of track.masts) {
      const dd = d - m.d - 5;
      if (dd > 34 || dd < -34) continue;
      const dx = x - (m.x - m.side * 9);
      sum += Math.exp(-(dx * dx) / 190 - (dd * dd) / 150);
    }
    return Math.min(1, sum);
  };

  // ---------------------------------------------------------------- Abschnitte (Sichtbarkeit)
  interface Piece {
    obj: Object3D;
    from: number;
    to: number;
    min: number;
    max: number;
  }
  const pieces: Piece[] = [];
  /** obj zeigen, wenn der Abschnitt [from,to] zwischen min und max Meter vor der Kamera liegt */
  const piece = (obj: Object3D, from: number, to: number, min = -30, max = VIEW) => {
    obj.matrixAutoUpdate = false;
    obj.updateMatrix();
    scene.add(obj);
    pieces.push({ obj, from, to, min, max });
  };

  // ---------------------------------------------------------------- Materialien
  const lamp = (m: Material, extra?: (s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, unknown> }) => void) => {
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec3 vW;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n/*move*/")
        .replace("#include <project_vertex>", `${VW_GLSL}\n#include <project_vertex>`);
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform float uTime;\n${LAMP_GLSL}`)
        .replace("#include <opaque_fragment>", "outgoingLight += diffuseColor.rgb * lampAt() * vec3(1.1,1.02,.85);\n/*light*/\n#include <opaque_fragment>");
      extra?.(s as never);
    };
    return m;
  };
  const solid = keep(lamp(new MeshLambertMaterial({ vertexColors: true })));
  const glowMat = keep(new MeshBasicMaterial({ vertexColors: true }));

  // ---------------------------------------------------------------- Schnee
  const snowMat = keep(
    lamp(new MeshLambertMaterial({ vertexColors: true }), (s) => {
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute vec4 aSnow;\nvarying vec4 vSnow;")
        .replace("/*move*/", "vSnow = aSnow;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D uNoise;\nvarying vec4 vSnow;")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          // Bahnen der Pistenraupe: ganz leicht unterschiedlich hell, an den Nähten ein feiner Grat
          float far = length(vViewPosition);
          float lane = vSnow.x / 4.6;
          float seam = 1. - smoothstep(.0, .05, abs(fract(lane) - .5) * .5);
          float tone = mod(floor(lane + .5), 2.);
          diffuseColor.rgb *= 1. - vSnow.y * (tone * .035 + seam * .06);
          vec4 nz = texture2D(uNoise, vW.xz * .045);
          vec4 nf = texture2D(uNoise, vW.xz * .37);
          diffuseColor.rgb *= .97 + .05 * nz.r;`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          {
            float near = 1. - smoothstep(9., 42., far);
            vec3 wx = (viewMatrix * vec4(1.,0.,0.,0.)).xyz;
            vec3 wz = (viewMatrix * vec4(0.,0.,1.,0.)).xyz;
            float soft = mix(.34, .12, vSnow.y);
            vec2 b = (nz.gb - .5) * soft + (nf.rg - .5) * soft * .8 * near;
            // Rillen („Cord“) längs der Fahrtrichtung
            // verschwindet, sobald eine Rille schmaler als ein paar Pixel wird (sonst flimmert es)
            float cw = fwidth(vSnow.x) * 5.;
            float cord = cos(vSnow.x * 34.) * .17 * vSnow.y * (1. - smoothstep(.02, .16, cw));
            normal = normalize(normal + wx * (b.x + cord) + wz * b.y);
          }`,
        )
        .replace(
          "/*light*/",
          `// Flutlicht (vorberechnet) + Glitzern im Gegenlicht
          outgoingLight += diffuseColor.rgb * vSnow.z * vec3(1.05,.98,.84);
          {
            vec3 vd = normalize(vViewPosition);
            vec2 g = vW.xz * 1.9;
            float s1 = texture2D(uNoise, g).b;
            float s2 = texture2D(uNoise, g * 1.31 + vd.xy * .9 + .37).a;
            float sp = smoothstep(.62, .86, s1 * s2) * (1. - smoothstep(5., 34., far));
            outgoingLight += sp * (.25 + .75 * dot(outgoingLight, vec3(.3,.6,.1))) * 1.1;
          }`,
        );
    }),
  );

  const backdrop = new Group();
  buildTerrain();
  buildBackdrop();
  const sky = buildSky();

  // ---------------------------------------------------------------- Instanzen in Abschnitten
  interface Inst {
    d: number;
    m: Matrix4;
    c?: Color;
  }
  function instanced(geo: BufferGeometry, mat: Material, list: Inst[], o: { cast?: boolean; receive?: boolean; min?: number; max?: number; order?: number } = {}): InstancedMesh[] {
    keep(geo);
    const groups = new Map<number, Inst[]>();
    for (const i of list) {
      const c = Math.floor(i.d / CHUNK);
      groups.get(c)?.push(i) ?? groups.set(c, [i]);
    }
    const out: InstancedMesh[] = [];
    for (const [c, items] of groups) {
      const im = keep(new InstancedMesh(geo, mat, items.length));
      items.forEach((it, k) => {
        im.setMatrixAt(k, it.m);
        if (it.c) im.setColorAt(k, it.c);
      });
      im.castShadow = !!o.cast;
      im.receiveShadow = !!o.receive;
      im.renderOrder = o.order ?? 0;
      im.computeBoundingSphere();
      piece(im, c * CHUNK, (c + 1) * CHUNK, o.min, o.max);
      out.push(im);
    }
    return out;
  }
  const at = (x: number, d: number, dy = 0): [number, number, number] => [x, track.ground(x, d) + dy, -d];

  // ---------------------------------------------------------------- Wald, Felsen, Schneemänner
  const chalets = placeChalets();
  {
    const geos = [treeGeo(th, 11, 1), treeGeo(th, 23, 0.78)];
    const near: Inst[][] = [[], []];
    const far: Inst[] = [];
    const rocks: Inst[][] = [[], []];
    const shades: Inst[] = [];
    const lit = new Color();
    const tilt = Math.atan2(sunDir.x, sunDir.z);
    const longness = clamp(0.7 / Math.max(0.2, sunDir.y), 1, 2.6);
    track.obstacles.forEach((o, i) => {
      if (o.kind === "mast" || o.kind === "snowman") return;
      if (chalets.some((c) => Math.abs(c.d - o.d) < 9 && Math.abs(c.x - o.x) < 9)) return;
      const [x, y, z] = at(o.x, o.d);
      const l = 1 + lightAt(o.x, o.d) * 1.1;
      const shadeOf = 0.86 + 0.22 * Math.abs(Math.sin(i * 12.9));
      lit.setScalar(shadeOf * l);
      if (o.kind === "tree") {
        const m = mat4(x, y - 0.15, z, 0.05 * Math.sin(i), o.rot, 0.05 * Math.cos(i * 2), o.scale, o.scale * (0.95 + 0.25 * Math.abs(Math.sin(i * 3.3))), o.scale);
        near[i % 2]!.push({ d: o.d, m, c: lit.clone() });
        far.push({ d: o.d, m, c: lit.clone() });
        const off = Math.abs(o.x - track.cx(o.d)) - track.half(o.d);
        if (off < 60) shades.push(shadow(o.x, o.d, o.scale * 1.7, longness, tilt));
      } else {
        rocks[i % 2]!.push({ d: o.d, m: mat4(x, y - 0.25 * o.scale, z, 0, o.rot, 0, o.scale * 1.05, o.scale, o.scale * 1.05), c: lit.clone() });
        shades.push(shadow(o.x, o.d, o.scale * 1.1, longness * 0.6, tilt));
      }
    });
    geos.forEach((g, i) => instanced(g, solid, near[i]!, { cast: true, receive: true, max: TREE_NEAR }));
    instanced(treeFarGeo(th), solid, far, { min: TREE_NEAR });
    instanced(rockGeo(th, 5), solid, rocks[0]!, { cast: true, receive: true });
    instanced(rockGeo(th, 9), solid, rocks[1]!, { cast: true, receive: true });

    // Gemalte Schatten für die Ferne (nah übernimmt die Schattenkarte)
    const shadeMat = keep(
      new ShaderMaterial({
        uniforms: { ...uniforms, uC: { value: new Color(th.night ? 0x0a1c3a : 0x3c5f9c) }, uA: { value: th.night ? 0.35 : 0.42 }, uDen: { value: th.fogDensity } },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        vertexShader: `varying vec2 vUv; varying float vD; void main(){ vUv=uv*2.-1.; vec4 p=viewMatrix*instanceMatrix*vec4(position,1.); vD=length(p.xyz); gl_Position=projectionMatrix*p; }`,
        fragmentShader: `uniform vec3 uC; uniform float uA; uniform float uFakeFrom; uniform float uDen; varying vec2 vUv; varying float vD;
          void main(){ float a=1.-smoothstep(.25,1.,length(vUv)); a*=uA*smoothstep(uFakeFrom*.8,uFakeFrom+1.,vD)*exp(-pow(vD*uDen,2.)); if(a<.01) discard; gl_FragColor=vec4(uC,a);
          #include <colorspace_fragment>
          }`,
      }),
    );
    instanced(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2), shadeMat, shades, { max: 330, order: 1 });
  }
  function shadow(x: number, d: number, r: number, len: number, yaw: number): Inst {
    const e = 1.2;
    // Fläche liegt am Hang an: Achsen aus dem Gefälle
    const ax = new Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const az = new Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const cx = x - az.x * r * (len - 0.6);
    const cd = d + az.z * r * (len - 0.6);
    const g = (vx: number, vz: number) => track.ground(cx + vx * e, cd - vz * e) - track.ground(cx - vx * e, cd + vz * e);
    ax.y = g(ax.x, ax.z) / (2 * e);
    az.y = g(az.x, az.z) / (2 * e);
    const up = new Vector3().crossVectors(az, ax).normalize();
    const m = new Matrix4().makeBasis(ax.multiplyScalar(r), up, az.multiplyScalar(r * len));
    m.setPosition(cx, track.ground(cx, cd) + 0.1, -cd);
    return { d, m };
  }

  const snowmanAt = new Map<number, { mesh: InstancedMesh; k: number; m: Matrix4 }>();
  {
    const list = track.obstacles.map((o, i) => ({ o, i })).filter((e) => e.o.kind === "snowman");
    if (list.length) {
      const g = keep(snowmanGeo(th));
      for (const { o, i } of list) {
        const im = keep(new InstancedMesh(g, solid, 1));
        const m = mat4(...at(o.x, o.d, -0.08), 0, (o.rot % 1.2) - 0.6 + Math.PI, 0, o.scale);
        // Blick bergauf zum Fahrer
        m.multiply(new Matrix4().makeRotationY(Math.PI));
        im.setMatrixAt(0, m);
        im.castShadow = true;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        piece(im, o.d, o.d, -10, 420);
        snowmanAt.set(i, { mesh: im, k: 0, m });
      }
    }
  }

  // ---------------------------------------------------------------- Hütten
  function placeChalets(): { x: number; d: number; ry: number }[] {
    const R = rng(77);
    const out: { x: number; d: number; ry: number }[] = [];
    if (track.id === "gletscher") return out;
    const side = track.liftSide === 1 ? -1 : 1;
    for (let d = 60; d < track.length + 40; d += 330 + R() * 120) {
      const x = track.toX(side * (track.half(d) + 23 + R() * 6), d);
      out.push({ x, d, ry: -side * (0.9 + R() * 0.5) });
    }
    const d = track.length + 34;
    out.push({ x: track.toX(side * 34, d), d, ry: -side * 1.2 });
    return out;
  }
  if (chalets.length) {
    // Fenster (warmgelbe Eckenfarbe) leuchten von selbst – nachts gemütlich hell
    const cozy = keep(
      lamp(new MeshLambertMaterial({ vertexColors: true }), (s) => {
        s.fragmentShader = s.fragmentShader.replace("/*light*/", `outgoingLight += vColor.rgb * step(.9, vColor.r / max(1., vColor.r)) * step(vColor.b / vColor.r, .45) * step(.5, vColor.g / vColor.r) * ${th.night ? "1.1" : ".35"};`);
      }),
    );
    instanced(
      chaletGeo(th),
      cozy,
      chalets.map((c) => {
        // auf den tiefsten Punkt setzen, der Steinsockel gleicht den Hang aus
        const y = Math.min(track.ground(c.x - 3, c.d - 3), track.ground(c.x + 3, c.d + 3), track.ground(c.x + 3, c.d - 3), track.ground(c.x - 3, c.d + 3));
        return { d: c.d, m: mat4(c.x, y + 0.5, -c.d, 0, c.ry, 0), c: new Color().setScalar(th.night ? 1.5 : 1) };
      }),
      { cast: true, receive: true, max: 500 },
    );
  }

  // ---------------------------------------------------------------- Zäune + Randstangen
  {
    const list: Inst[] = [];
    for (const f of track.fences) {
      for (let d = f.d0; d < f.d1; d += 4) {
        const p = (q: number) => at(track.toX(f.side * (track.half(q) + 1.3), q), q);
        const a = p(d);
        const b = p(d + 4);
        const yaw = Math.atan2(a[0] - b[0], a[2] - b[2]);
        const len = Math.hypot(a[0] - b[0], a[2] - b[2]);
        const pitch = Math.atan2(b[1] - a[1], len);
        list.push({ d, m: new Matrix4().makeTranslation(...a).multiply(mat4(0, 0, 0, 0, yaw, 0)).multiply(mat4(0, 0, 0, pitch, 0, 0, f.side, 1, len / 4 / Math.cos(pitch))), c: new Color().setScalar(1 + lightAt(a[0], d)) });
      }
    }
    // gespiegelte Zäune drehen die Dreiecke um → beidseitig zeichnen
    const wood = keep(lamp(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })));
    if (list.length) instanced(fenceGeo(th), wood, list, { cast: true, max: 420 });
    const poles: Inst[] = [];
    for (let d = 14; d < track.length + 40; d += 20) {
      for (const s of [-1, 1] as const) {
        if (track.fenceAt(d, s)) continue;
        const x = track.toX(s * (track.half(d) + 0.6), d);
        poles.push({ d, m: mat4(...at(x, d), 0, 0, s * -0.06), c: new Color().setScalar(1 + lightAt(x, d) * 0.8) });
      }
    }
    const b = new Builder();
    b.add(new CylinderGeometry(0.05, 0.05, 1.9, 6), 0xff7a1a, mat4(0, 0.8, 0));
    b.add(new CylinderGeometry(0.056, 0.056, 0.28, 6), 0x20242c, mat4(0, 1.3, 0));
    b.add(new SphereGeometry(0.075, 6, 5), th.snow, mat4(0, 1.78, 0));
    instanced(b.build(), solid, poles, { cast: true, max: 380 });
  }

  // ---------------------------------------------------------------- Schanzen
  if (track.ramps.length) {
    const b = new Builder();
    const snow = new Color(th.snow);
    const wall = new Color(th.snowDeep);
    const mark = new Color(0xe63946);
    const mark2 = new Color(0x1d7fe0);
    for (const r of track.ramps) {
      const N = 10;
      const W = 8;
      const P = (i: number, j: number): number[] => {
        const d = r.d0 + ((r.d1 - r.d0) * i) / N;
        const x = r.x + ((j / W) * 2 - 1) * r.hw;
        return [x, track.ground(x, d) + r.h * (i / N) ** 1.55 + 0.03, -d];
      };
      const low = (p: number[]): number[] => [p[0]!, track.ground(p[0]!, -p[2]!) - 0.3, p[2]!];
      const l = 1 + lightAt(r.x, r.d1) * 0.9;
      for (let i = 0; i < N; i++) {
        for (let j = 0; j < W; j++) {
          // Pfeile nach vorn + rote Kante
          const chev = (i + Math.abs(j - (W - 1) / 2) * 0.9) % 4 < 1.1 && i > 1 && i < 8;
          const c = i === N - 1 ? mark : j === 0 || j === W - 1 ? mark2 : chev ? mark2.clone().lerp(snow, 0.35) : snow;
          b.quad(P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), c.clone().multiplyScalar(l));
        }
        const a0 = P(i, 0);
        const a1 = P(i + 1, 0);
        b.quad(low(a0), a0, a1, low(a1), wall);
        const b0 = P(i, W);
        const b1 = P(i + 1, W);
        b.quad(b0, low(b0), low(b1), b1, wall);
      }
      for (let j = 0; j < W; j++) {
        const a = P(N, j);
        const c = P(N, j + 1);
        b.quad(a, c, low(c), low(a), wall);
      }
    }
    const m = new Mesh(keep(b.build()), solid);
    m.castShadow = true;
    m.receiveShadow = true;
    m.frustumCulled = false;
    scene.add(m);
    // Fähnchen an den Schanzen
    const flags: Inst[] = [];
    for (const r of track.ramps)
      for (const s of [-1, 1]) {
        const x = r.x + s * (r.hw + 0.35);
        flags.push({ d: r.d1, m: mat4(...at(x, r.d1 - 0.5), 0, 0, 0, 1, 1.5, 1), c: new Color(0xffb703) });
      }
    addFlags(flags);
  }

  // ---------------------------------------------------------------- Tore
  const GATE_COL = [new Color(0xe6263a), new Color(0x1767e0)];
  const gateMeshes: { mesh: InstancedMesh; per: number; dim: number }[] = [];
  {
    const n = track.gates.length;
    const unlit = th.night;
    const mk = (g: BufferGeometry, m: Material, per: number, order = 0, cast = false, dim = 1) => {
      const im = keep(new InstancedMesh(keep(g), keep(m), n * per));
      im.frustumCulled = false;
      im.castShadow = cast;
      im.renderOrder = order;
      scene.add(im);
      gateMeshes.push({ mesh: im, per, dim });
      return im;
    };
    const pole = new CylinderGeometry(0.045, 0.055, 2.5, 7).translate(0, 0.95, 0);
    const poles = mk(pole, unlit ? new MeshBasicMaterial() : lamp(new MeshLambertMaterial()), 4, 0, true);
    const cloth = new PlaneGeometry(1.3, 1.05, 8, 2).translate(0, 1.5, 0);
    const clothMat = unlit ? new MeshBasicMaterial({ side: DoubleSide }) : new MeshLambertMaterial({ side: DoubleSide });
    const clothes = mk(cloth, lamp(clothMat, flutter), 2, 0, true);
    // eingefärbte Linie im Schnee zwischen den Stangen
    const lineMat = new MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const SEG = 10;
    const lines = mk(new PlaneGeometry(1, 0.3).rotateX(-Math.PI / 2), lineMat, SEG, 1);
    const glows = unlit
      ? mk(new PlaneGeometry(7, 7).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: keep(discTexture()), transparent: true, blending: AdditiveBlending, depthWrite: false, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 2, 2)
      : null;
    track.gates.forEach((g, i) => {
      [-1, 1].forEach((s, k) => {
        const xi = g.x + s * g.hw;
        const xo = xi + s * 1.3;
        poles.setMatrixAt(i * 4 + k * 2, mat4(...at(xi, g.d)));
        poles.setMatrixAt(i * 4 + k * 2 + 1, mat4(...at(xo, g.d)));
        const y = (track.ground(xi, g.d) + track.ground(xo, g.d)) / 2;
        const tilt = Math.atan2(track.ground(xo, g.d) - track.ground(xi, g.d), xo - xi);
        clothes.setMatrixAt(i * 2 + k, mat4((xi + xo) / 2, y, -g.d, 0, 0, tilt));
        const e = 1;
        const pitch = Math.atan2(track.ground(xi, g.d - e) - track.ground(xi, g.d + e), 2 * e);
        glows?.setMatrixAt(i * 2 + k, mat4(...at(xi, g.d, 0.25), pitch, 0, tilt));
      });
      for (let j = 0; j < SEG; j++) {
        const w = (2 * g.hw) / SEG;
        const x = g.x - g.hw + (j + 0.5) * w;
        const tilt = Math.atan2(track.ground(x + w / 2, g.d) - track.ground(x - w / 2, g.d), w);
        const pitch = Math.atan2(track.ground(x, g.d - 0.4) - track.ground(x, g.d + 0.4), 0.8);
        lines.setMatrixAt(i * SEG + j, mat4(...at(x, g.d, 0.05), pitch, 0, tilt, w * 1.02, 1, 1));
      }
      paintGate(i, GATE_COL[g.color]!);
    });
  }
  function paintGate(i: number, c: Color): void {
    for (const { mesh, per } of gateMeshes) {
      for (let k = 0; k < per; k++) mesh.setColorAt(i * per + k, c);
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  // Schwebender Pfeil über dem nächsten Tor
  const arrow = new Mesh(
    keep(new Builder().add(new ConeGeometry(0.55, 0.9, 4), 0xffffff, mat4(0, 0, 0, Math.PI, 0.785, 0, 1.5, 1.5, 0.8)).build()),
    keep(new MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.92, fog: false })),
  );
  scene.add(arrow);
  let nextGate = 0;

  // ---------------------------------------------------------------- Eis + Boost
  if (track.ice.length) {
    const m = keep(
      new ShaderMaterial({
        uniforms: { ...uniforms, uSky: { value: new Color(th.skyMid) }, uIce: { value: new Color(th.night ? 0x3f78b8 : 0x8fd0ee) }, uFog: { value: fogColor }, uDen: { value: th.fogDensity }, uSun: { value: sunDir }, uSunC: { value: new Color(th.sunColor) }, uGlow: { value: th.night ? 0.5 : 1 } },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        vertexShader: DECAL_VERT,
        fragmentShader: `uniform sampler2D uNoise; uniform vec3 uSky,uIce,uFog,uSun,uSunC; uniform float uDen,uGlow; varying vec2 vUv; varying vec3 vP; varying vec3 vN;
          void main(){
            vec2 q=vUv; float r=length(q)+ (texture2D(uNoise,vP.xz*.03).r-.5)*.75; float a=1.-smoothstep(.62,.92,r);
            if(a<.01) discard;
            vec3 v=normalize(cameraPosition-vP); vec3 n=normalize(vN+vec3(texture2D(uNoise,vP.xz*.05).gb-.5,0.).xzy*.12);
            float f=pow(1.-max(dot(v,n),0.),3.);
            float crack=smoothstep(.47,.5,texture2D(uNoise,vP.xz*.021).a)*(1.-smoothstep(.5,.53,texture2D(uNoise,vP.xz*.021).a));
            vec3 c=mix(uIce,uSky,.25+.6*f)*uGlow+crack*.2*uGlow*uGlow;
            c+=uSunC*pow(max(dot(reflect(-v,n),uSun),0.),60.)*1.3;
            float fogF=1.-exp(-pow(length(cameraPosition-vP)*uDen,2.));
            gl_FragColor=vec4(mix(c,uFog,fogF),a*.86);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    decals(track.ice, m, 8);
  }
  if (track.boosts.length) {
    const m = keep(
      new ShaderMaterial({
        uniforms: { ...uniforms, uFog: { value: fogColor }, uDen: { value: th.fogDensity }, uK: { value: th.night ? 1.25 : 1 } },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
        vertexShader: DECAL_VERT,
        fragmentShader: `uniform float uTime,uDen,uK; uniform vec3 uFog; varying vec2 vUv; varying vec3 vP; varying vec3 vN;
          void main(){
            float y=vUv.y*2.4+abs(vUv.x)*1.1-uTime*2.2; float s=fract(y);
            float ch=smoothstep(.0,.08,s)*(1.-smoothstep(.42,.5,s));
            float edge=(1.-smoothstep(.86,1.,abs(vUv.x)))*(1.-smoothstep(.8,1.,abs(vUv.y)));
            vec3 c=mix(vec3(1.,.42,.05),vec3(1.,.85,.2),ch)*uK;
            float fogF=1.-exp(-pow(length(cameraPosition-vP)*uDen,2.));
            gl_FragColor=vec4(mix(c,uFog,fogF),edge*(.45+.5*ch));
            #include <colorspace_fragment>
          }`,
      }),
    );
    decals(track.boosts, m, 4);
  }
  // Blaue Farblinie auf den Wellenkämmen (wie im echten Skirennen)
  if (track.rollers.length) {
    const m = keep(new MeshBasicMaterial({ color: 0x1d6fe0, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    decals(
      track.rollers.map((r) => ({ d: r.d - 1, x: track.cx(r.d), hw: (track.half(r.d) - 1) * track.k(r.d), hl: 0.22 })),
      m,
      1,
      18,
    );
  }
  /** Flächen, die sich dem Schnee anschmiegen – alle zusammen EIN Mesh */
  function decals(list: Patch[], mat: Material, rows: number, cols = 6): void {
    const pos: number[] = [];
    const uv: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    for (const p of list) {
      const base = pos.length / 3;
      for (let i = 0; i <= rows; i++)
        for (let j = 0; j <= cols; j++) {
          const u = (j / cols) * 2 - 1;
          const w = (i / rows) * 2 - 1;
          const d = p.d + w * p.hl;
          // der Pistenkurve folgen
          const x = p.x + u * p.hw + (track.cx(d) - track.cx(p.d));
          pos.push(x, track.ground(x, d) + 0.05, -d);
          uv.push(u, w);
          const e = 1;
          const n = new Vector3(track.ground(x - e, d) - track.ground(x + e, d), 2 * e, track.ground(x, d + e) - track.ground(x, d - e)).normalize();
          nor.push(n.x, n.y, n.z);
        }
      for (let i = 0; i < rows; i++)
        for (let j = 0; j < cols; j++) {
          const a = base + i * (cols + 1) + j;
          idx.push(a, a + 1, a + cols + 2, a, a + cols + 2, a + cols + 1);
        }
    }
    const g = keep(new BufferGeometry());
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(nor), 3));
    g.setIndex(idx);
    const m = new Mesh(g, mat);
    m.frustumCulled = false;
    m.renderOrder = 1;
    scene.add(m);
  }

  // ---------------------------------------------------------------- Flutlicht-Masten
  if (track.masts.length) {
    const list: Inst[] = track.masts.map((m) => ({ d: m.d, m: mat4(...at(m.x, m.d), 0, m.side * (Math.PI / 2 + 0.35), 0) }));
    instanced(mastGeo(), solid, list, { cast: true, max: 480 });
    instanced(lampGeo(), glowMat, list, {});
    // Lichtkegel + Schein
    const coneMat = keep(
      new ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        vertexShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY=uv.y; vec4 p=viewMatrix*instanceMatrix*vec4(position,1.); vN=normalize(mat3(viewMatrix)*mat3(instanceMatrix)*normal); vV=normalize(-p.xyz); gl_Position=projectionMatrix*p; }`,
        fragmentShader: `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f=pow(abs(dot(vN,vV)),1.6); gl_FragColor=vec4(vec3(1.,.93,.74)*f*vY*vY*.17,1.); }`,
      }),
    );
    const cone = new CylinderGeometry(0.5, 6.2, 12.5, 14, 1, true).translate(0, -6.25, 0);
    instanced(
      cone,
      coneMat,
      track.masts.map((m) => {
        const [x, y, z] = at(m.x, m.d);
        return { d: m.d, m: mat4(x - m.side * 0.3, y + 9.1, z, 0, 0.35 * m.side, m.side * -0.72) };
      }),
      { max: 300, order: 6 },
    );
  }

  // ---------------------------------------------------------------- Sessellift
  let chairs: InstancedMesh | null = null;
  const lift: { x: number; y: number; d: number }[] = [];
  if (track.liftSide) {
    for (let d = -40; d < track.length + 90; d += 62) {
      const x = track.toX(track.liftSide * (track.half(d) + 15), d);
      lift.push({ x, y: track.ground(x, d), d });
    }
    instanced(pylonGeo(th), solid, lift.map((p) => ({ d: p.d, m: mat4(p.x, p.y, -p.d) })), { cast: true, max: 480 });
    const b = new Builder();
    for (let i = 0; i + 1 < lift.length; i++) {
      const p = lift[i]!;
      const q = lift[i + 1]!;
      for (const s of [-2.2, 2.2]) {
        const a = new Vector3(p.x + s, p.y + 11, -p.d);
        const c = new Vector3(q.x + s, q.y + 11, -q.d);
        const len = a.distanceTo(c);
        const m = new Matrix4().lookAt(a, c, new Vector3(0, 1, 0)).setPosition(a.add(c).multiplyScalar(0.5));
        b.add(new CylinderGeometry(0.035, 0.035, len, 4, 1, true).rotateX(Math.PI / 2), 0x39425a, m);
      }
    }
    const cable = new Mesh(keep(b.build()), solid);
    cable.frustumCulled = false;
    scene.add(cable);
    chairs = keep(new InstancedMesh(keep(chairGeo()), solid, 48));
    chairs.frustumCulled = false;
    chairs.castShadow = true;
    scene.add(chairs);
  }
  const cm = new Matrix4();
  function moveChairs(time: number, d: number): void {
    if (!chairs) return;
    let k = 0;
    const span = 62;
    for (const dir of [1, -1]) {
      const shift = (((time * 2.6 * dir) % 36) + 36) % 36;
      for (let q = Math.floor((d - 20) / 36) * 36 + shift; q < d + 420 && k < 48; q += 36) {
        const f = (q + 40) / span;
        const i = Math.floor(f);
        const a = lift[i];
        const b = lift[i + 1];
        if (!a || !b) continue;
        const t = f - i;
        cm.makeTranslation(a.x + (b.x - a.x) * t + dir * 2.2, a.y + (b.y - a.y) * t + 11, -q);
        if (dir < 0) cm.multiply(TURN);
        chairs.setMatrixAt(k++, cm);
      }
    }
    chairs.count = k;
    chairs.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- Start + Ziel
  buildStart();
  buildFinish();

  function banner(text: string, bg: string, fg: string, w: number, hgt: number): MeshBasicMaterial {
    const cv = document.createElement("canvas");
    cv.width = 1024;
    cv.height = Math.round((1024 * hgt) / w);
    const c = cv.getContext("2d")!;
    c.fillStyle = bg;
    c.fillRect(0, 0, cv.width, cv.height);
    c.fillStyle = "rgba(255,255,255,.16)";
    for (let i = -2; i < 24; i += 2) {
      c.beginPath();
      c.moveTo(i * 60, 0);
      c.lineTo(i * 60 + 50, 0);
      c.lineTo(i * 60 + 10, cv.height);
      c.lineTo(i * 60 - 40, cv.height);
      c.fill();
    }
    c.fillStyle = fg;
    c.font = `900 italic ${Math.round(cv.height * 0.66)}px system-ui, sans-serif`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, cv.width / 2, cv.height * 0.54, cv.width * 0.94);
    const tx = keep(new CanvasTexture(cv));
    tx.colorSpace = SRGBColorSpace;
    tx.anisotropy = 4;
    return keep(new MeshBasicMaterial({ map: tx, side: DoubleSide, color: th.night ? 0xffffff : 0xf0f0f0 }));
  }

  function buildStart(): void {
    const d = 7;
    const cx = track.cx(d);
    const y = track.ground(cx, d);
    const g = new Group();
    g.position.set(cx, y, -d);
    const b = new Builder();
    for (const s of [-1, 1]) {
      b.add(new CylinderGeometry(0.28, 0.34, 7.4, 10), 0x1d7fe0, mat4(s * 15, 2.6, 0));
      b.add(new CylinderGeometry(0.36, 0.36, 0.5, 10), 0xffffff, mat4(s * 15, 4.4, 0));
      b.add(new CylinderGeometry(0.36, 0.36, 0.5, 10), 0xffffff, mat4(s * 15, 2.4, 0));
    }
    b.add(new CylinderGeometry(0.16, 0.16, 30.4, 8), 0x1d7fe0, mat4(0, 6.25, 0, 0, 0, Math.PI / 2));
    b.add(new CylinderGeometry(0.16, 0.16, 30.4, 8), 0x1d7fe0, mat4(0, 4.35, 0, 0, 0, Math.PI / 2));
    const frame = new Mesh(keep(b.build()), solid);
    frame.castShadow = true;
    const sign = new Mesh(keep(new PlaneGeometry(16, 1.7)), banner("ALPINE RUSH", "#1257b8", "#ffffff", 16, 1.7));
    sign.position.set(0, 5.3, 0.2);
    g.add(frame, sign);
    piece(g, d, d, -12, 300);
    g.traverse((o) => o !== g && (o.updateMatrix(), (o.matrixAutoUpdate = false)));
  }

  function buildFinish(): void {
    const d = track.length;
    const cx = track.cx(d);
    const y = track.ground(cx, d);
    const g = new Group();
    g.position.set(cx, y, -d);
    // Aufblasbarer Bogen
    const b = new Builder();
    const RX = 15.5;
    const red = new Color(0xe6263a);
    const white = new Color(0xffffff);
    b.add(new TorusGeometry(RX, 1.05, 12, 40, Math.PI), (p) => (Math.floor((Math.atan2(p.y, p.x) / Math.PI) * 14) % 2 ? white : red), mat4(0, -1.2, 0, 0, 0, 0, 1, 0.66, 1), false);
    const arch = new Mesh(keep(b.build()), solid);
    arch.castShadow = true;
    const sign = new Mesh(keep(new PlaneGeometry(13, 2.7)), banner("ZIEL", "#e6263a", "#ffffff", 13, 2.7));
    sign.position.set(0, 6.4, 1.15);
    g.add(arch, sign);
    piece(g, d, d, -40, VIEW);
    g.traverse((o) => o !== g && (o.updateMatrix(), (o.matrixAutoUpdate = false)));

    // Schachbrett-Linie
    const cv = document.createElement("canvas");
    cv.width = 64;
    cv.height = 4;
    const c = cv.getContext("2d")!;
    for (let i = 0; i < 64; i++) for (let j = 0; j < 4; j++) {
      c.fillStyle = (i + j) % 2 ? "#14171f" : "#ffffff";
      c.fillRect(i, j, 1, 1);
    }
    const tx = keep(new CanvasTexture(cv));
    tx.colorSpace = SRGBColorSpace;
    tx.magFilter = 1003; // hart
    tx.repeat.set(0.5, 0.5);
    tx.offset.set(0.5, 0.5);
    decals([{ d, x: cx, hw: 15, hl: 1.1 }], keep(new MeshBasicMaterial({ map: tx, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })), 2, 16);

    // Fahnen + jubelnde Zuschauer hinter der Bande
    const R = rng(5);
    const flags: Inst[] = [];
    const fans: Inst[] = [];
    const wall = new Builder();
    for (const s of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const q = d - 18 + i * 11;
        flags.push({ d: q, m: mat4(...at(track.toX(s * 20.5, q), q), 0, 0, 0, 1.5, 2.4, 1.5), c: new Color(JACKETS[(i * 3 + (s > 0 ? 1 : 0)) % 8]!) });
      }
      for (let i = 0; i < 46; i++) {
        const q = d - 16 + R() * 62;
        const x = track.toX(s * (21.5 + R() * 4), q);
        fans.push({ d: q, m: mat4(...at(x, q), 0, (s * -Math.PI) / 2 + (R() - 0.5), 0, 0.95 + R() * 0.25), c: new Color(JACKETS[Math.floor(R() * JACKETS.length)]!) });
      }
      for (let i = 0; i < 16; i++) {
        const q = d - 18 + i * 4.2;
        const p = at(track.toX(s * 19.4, q), q);
        wall.add(new CylinderGeometry(0.02, 0.02, 0.01, 3), 0xffffff, mat4(...p));
        const n = at(track.toX(s * 19.4, q + 4.2), q + 4.2);
        const col = new Color(i % 2 ? 0x1d7fe0 : 0xffffff);
        const up = (a: number[], h: number) => [a[0]!, a[1]! + h, a[2]!];
        wall.quad(up(p, -0.3), up(n, -0.3), up(n, 1), up(p, 1), col);
        wall.quad(up(n, -0.3), up(p, -0.3), up(p, 1), up(n, 1), col);
      }
    }
    const bande = new Mesh(keep(wall.build()), solid);
    bande.receiveShadow = true;
    piece(bande, d - 20, d + 50, -30, 400);
    addFlags(flags);
    const hop = keep(
      lamp(new MeshLambertMaterial({ vertexColors: true }), (s) => {
        s.vertexShader = s.vertexShader.replace("/*move*/", "transformed.y += abs(sin(uTime*5.5 + instanceMatrix[3][0]*3.7 + instanceMatrix[3][2]))*.28;");
      }),
    );
    instanced(fanGeo(), hop, fans, { max: 260, cast: true });
  }

  /** Fähnchen am Mast, flattern im Shader (instanceColor = Stoff) */
  function addFlags(list: Inst[]): void {
    const pole = new CylinderGeometry(0.03, 0.035, 2.3, 5).translate(0, 1.05, 0);
    instanced(pole, keep(new MeshLambertMaterial({ color: 0xdfe5ee })), list.map((l) => ({ d: l.d, m: l.m })), { max: 380 });
    const cloth = new PlaneGeometry(0.95, 0.6, 8, 2).translate(0.5, 1.85, 0);
    const m = keep(lamp(new MeshLambertMaterial({ side: DoubleSide }), flutterFlag));
    instanced(cloth, m, list, { max: 380 });
  }

  // ---------------------------------------------------------------- Gelände
  function buildTerrain(): void {
    const us: { u: number; o: number }[] = [];
    const out = [250, 195, 150, 114, 86, 64, 48, 36, 26, 18, 12, 8, 5.4, 3.6, 2.6, 1.7, 0.8];
    for (const o of out) us.push({ u: -1, o: -o });
    const IN = 16;
    for (let i = 0; i <= IN; i++) us.push({ u: (i / IN) * 2 - 1, o: 0 });
    for (const o of [...out].reverse()) us.push({ u: 1, o });
    const C = us.length;
    const STEP = 2;
    const rows = Math.floor((track.dMax - D_MIN) / STEP) + 1;
    const P = new Float32Array(rows * C * 3);
    const NOR = new Float32Array(rows * C * 3);
    const COL = new Float32Array(rows * C * 3);
    const SN = new Float32Array(rows * C * 4);
    for (let r = 0; r < rows; r++) {
      const d = D_MIN + r * STEP;
      const w = track.half(d);
      const cx = track.cx(d);
      const k = track.k(d);
      for (let c = 0; c < C; c++) {
        const e = us[c]!;
        const n = e.u * w + e.o;
        const x = cx + n * k;
        const i = (r * C + c) * 3;
        P[i] = x;
        P[i + 1] = track.ground(x, d);
        P[i + 2] = -d;
        const q = (r * C + c) * 4;
        SN[q] = n;
        SN[q + 1] = 1 - smooth((Math.abs(n) - w + 0.6) / 1.2);
        SN[q + 2] = Math.abs(n) < 60 ? lightAt(x, d) * 0.95 : 0;
      }
    }
    // Normalen aus den Nachbarn
    const a = new Vector3();
    const b = new Vector3();
    const snow = new Color(th.snow);
    const deep = new Color(th.snowDeep);
    const rock = new Color(th.rock);
    const col = new Color();
    for (let r = 0; r < rows; r++) {
      const r0 = Math.max(0, r - 1) * C;
      const r1 = Math.min(rows - 1, r + 1) * C;
      for (let c = 0; c < C; c++) {
        const i = (r * C + c) * 3;
        const l = (r * C + Math.max(0, c - 1)) * 3;
        const m = (r * C + Math.min(C - 1, c + 1)) * 3;
        a.set(P[m]! - P[l]!, P[m + 1]! - P[l + 1]!, P[m + 2]! - P[l + 2]!);
        const u = (r0 + c) * 3;
        const o = (r1 + c) * 3;
        b.set(P[o]! - P[u]!, P[o + 1]! - P[u + 1]!, P[o + 2]! - P[u + 2]!);
        a.cross(b).normalize();
        NOR[i] = a.x;
        NOR[i + 1] = a.y;
        NOR[i + 2] = a.z;
        const x = P[i]!;
        const d = -P[i + 2]!;
        const e = us[c]!;
        const off = Math.abs(e.o);
        // Mulden (Pistenrand) bläulicher, Kuppen heller
        const wallFoot = off > 0 && off < 1.2 ? 0.5 : off === 0 && Math.abs(e.u) > 0.99 ? 0.42 : 0;
        const tone = clamp(0.16 + 0.3 * noise2(x / 31, d / 31, 91) + wallFoot + (off > 0 ? 0.1 : 0), 0, 0.85);
        col.copy(snow).lerp(deep, tone);
        if (off > 14) {
          const steep = smooth((0.86 - a.y) / 0.14) * smooth((off - 14) / 30);
          const spot = noise2(x / 13, d / 9, 55) * 0.5 + 0.5;
          col.lerp(rock, clamp(steep * (0.35 + spot), 0, 0.95));
        }
        COL[i] = col.r;
        COL[i + 1] = col.g;
        COL[i + 2] = col.b;
      }
    }
    const perChunk = CHUNK / STEP;
    const idx: number[] = [];
    for (let r = 0; r < perChunk; r++)
      for (let c = 0; c + 1 < C; c++) {
        const p = r * C + c;
        idx.push(p, p + 1, p + C + 1, p, p + C + 1, p + C);
      }
    for (let r0 = 0; r0 < rows - 1; r0 += perChunk) {
      const n = Math.min(perChunk, rows - 1 - r0);
      const g = keep(new BufferGeometry());
      const cut = (src: Float32Array, size: number) => new BufferAttribute(src.slice(r0 * C * size, (r0 + n + 1) * C * size), size);
      g.setAttribute("position", cut(P, 3));
      g.setAttribute("normal", cut(NOR, 3));
      g.setAttribute("color", cut(COL, 3));
      g.setAttribute("aSnow", cut(SN, 4));
      g.setIndex(n === perChunk ? idx : idx.slice(0, n * (C - 1) * 6));
      const m = new Mesh(g, snowMat);
      m.receiveShadow = true;
      const d0 = D_MIN + r0 * STEP;
      piece(m, d0, d0 + n * STEP, -30, VIEW);
    }
  }

  // ---------------------------------------------------------------- Berge am Horizont
  function buildBackdrop(): void {
    const ring = (radius: number, depth: number, hgt: number, base: number, seed: number, haze: number) => {
      const A = 168;
      const RR = 10;
      const pos: number[] = [];
      const idx: number[] = [];
      for (let i = 0; i <= RR; i++)
        for (let j = 0; j <= A; j++) {
          const an = (j / A) * Math.PI * 2;
          const jj = j % A;
          const t = i / RR;
          const rad = radius + depth * t;
          const px = Math.cos((jj / A) * Math.PI * 2) * 9;
          const pz = Math.sin((jj / A) * Math.PI * 2) * 9;
          // Kamm-Rauschen: spitze Grate
          const r1 = 1 - Math.abs(noise2(px * 0.55 + seed, pz * 0.55 + t * 0.9, seed));
          const r2 = 1 - Math.abs(noise2(px * 1.7 + seed, pz * 1.7 + t * 2.6, seed + 1));
          const r3 = noise2(px * 4 + seed, pz * 4 + t * 5, seed + 2);
          const env = Math.sin(Math.PI * clamp(t * 0.95 + 0.05, 0, 1)) ** 0.8;
          const y = base + hgt * env * (0.32 + 0.6 * r1 * r1 + 0.3 * r2 * r1 + 0.07 * r3);
          const wob = 1 + 0.05 * noise2(px * 3, pz * 3 + t * 9, seed + 3);
          pos.push(Math.cos(an) * rad * wob, y, Math.sin(an) * rad * wob);
        }
      for (let i = 0; i < RR; i++)
        for (let j = 0; j < A; j++) {
          const p = i * (A + 1) + j;
          idx.push(p, p + 1, p + A + 1, p + 1, p + A + 2, p + A + 1);
        }
      const raw = new BufferGeometry();
      raw.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
      raw.setIndex(idx);
      raw.computeVertexNormals();
      const rock = new Color(th.rock).multiplyScalar(0.8);
      const snow = new Color(th.snow);
      const deep = new Color(th.snowDeep);
      const g = keep(
        new Builder()
          .add(raw, (p, n) => {
            const hrel = (p.y - base) / hgt;
            const cover = n.y * 1.35 + hrel * 0.45 + 0.2 * noise2(p.x / 30, p.z / 30, 8);
            return cover > 0.98 ? snow.clone().lerp(deep, 0.15) : cover > 0.86 ? deep : rock;
          })
          .build(),
      );
      const m = keep(new MeshLambertMaterial({ vertexColors: true, fog: false, depthWrite: true }));
      m.onBeforeCompile = (s) => {
        s.uniforms.uFogC = { value: fogColor };
        s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vH;").replace("#include <begin_vertex>", `#include <begin_vertex>\nvH = (position.y - (${base.toFixed(1)})) / ${hgt.toFixed(1)};`);
        s.fragmentShader = s.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying float vH; uniform vec3 uFogC;")
          .replace("#include <opaque_fragment>", `outgoingLight = mix(outgoingLight, uFogC, clamp(1. - smoothstep(.12, .85, vH) * ${(1 - haze).toFixed(2)}, 0., 1.));\n#include <opaque_fragment>`);
      };
      const mesh = new Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = -5;
      backdrop.add(mesh);
    };
    ring(1050, 420, 520, -230, 31, th.night ? 0.42 : 0.36);
    ring(800, 240, 270, -210, 57, th.night ? 0.3 : 0.24);
    scene.add(backdrop);
  }

  // ---------------------------------------------------------------- Himmel
  function buildSky(): Mesh {
    const c = (n: number) => ({ value: new Color(n) });
    const m = keep(
      new ShaderMaterial({
        uniforms: { ...uniforms, uTop: c(th.skyTop), uMid: c(th.skyMid), uHor: c(th.horizon), uFogC: { value: fogColor }, uSun: { value: sunDir }, uSunC: c(th.sunColor), uClouds: { value: th.clouds }, uCloudC: c(th.cloudColor) },
        side: BackSide,
        depthWrite: false,
        depthTest: false,
        fog: false,
        defines: th.night ? { NIGHT: "" } : {},
        vertexShader: `varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position*10.,1.); }`,
        fragmentShader: `
          uniform sampler2D uNoise; uniform float uTime,uClouds; uniform vec3 uTop,uMid,uHor,uFogC,uSun,uSunC,uCloudC; varying vec3 vDir;
          float fbm(vec2 p){ return texture2D(uNoise,p).r*.5+texture2D(uNoise,p*2.1+.3).g*.27+texture2D(uNoise,p*4.3+.7).b*.15+texture2D(uNoise,p*9.1).a*.08; }
          void main(){
            vec3 d=normalize(vDir); float h=d.y;
            vec3 c=mix(uHor,uMid,smoothstep(.02,.24,h)); c=mix(c,uTop,smoothstep(.16,.75,h)); c=mix(uFogC,c,smoothstep(-.03,.1,h));
            float s=max(dot(d,uSun),0.);
            #ifdef NIGHT
              // Mond
              float disc=smoothstep(.99925,.9995,s); float mt=.82+.3*texture2D(uNoise,d.xy*3.).r;
              c+=uSunC*(pow(s,350.)*.35+pow(s,30.)*.09); c=mix(c,vec3(.95,.97,1.)*mt,disc);
              // Polarlicht: drei Vorhänge mit senkrechten Strahlen
              vec3 au=vec3(0.);
              if(h>.02){
                vec2 p=d.xz/(h+.32);
                for(int i=0;i<3;i++){
                  float fi=float(i);
                  float w=(texture2D(uNoise,vec2(p.x*.055+fi*.31+uTime*.0035,fi*.37)).r-.5)*2.6+sin(p.x*1.15+uTime*.11+fi*2.1)*.32;
                  float y=p.y+1.05+fi*.62+w;
                  float ray=.45+.55*texture2D(uNoise,vec2(p.x*.42+w*.1+uTime*.006,fi*.21)).g;
                  ray*=.55+.6*texture2D(uNoise,vec2(p.x*.09-uTime*.007,.6+fi*.1)).b;
                  float curtain=smoothstep(-.02,.06,y)*exp(-max(y,0.)*(2.1+fi*.6));
                  vec3 k=mix(vec3(.12,1.,.5),vec3(.5,.2,1.),smoothstep(.0,.95,y));
                  if(i==2) k=mix(vec3(.1,.85,.85),vec3(.9,.2,.65),smoothstep(0.,.8,y));
                  au+=k*curtain*ray*(1.-fi*.18);
                }
                au*=smoothstep(.02,.16,h);
              }
              c+=au*1.15;
            #else
              c+=uSunC*(pow(s,900.)*3.+pow(s,60.)*.42+pow(s,7.)*.2);
              if(h>.015){
                vec2 p=d.xz/(h+.14);
                p=vec2(p.x*.013,p.y*.024); float f=fbm(p+uTime*.0004); float f2=fbm(p+uTime*.0004+uSun.xz*.006);
                float a=smoothstep(1.-uClouds,1.-uClouds+.2,f+.12)*smoothstep(.015,.14,h);
                float lit=clamp(.72+(f-f2)*3.2,0.,1.15);
                vec3 cc=mix(uMid*.72+.16,uCloudC,lit)+uSunC*pow(s,9.)*.35;
                c=mix(c,cc,a*.88);
              }
            #endif
            gl_FragColor=vec4(c,1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    );
    const mesh = new Mesh(keep(new SphereGeometry(1, 40, 24)), m);
    mesh.frustumCulled = false;
    mesh.renderOrder = -10;
    scene.add(mesh);
    if (th.night) {
      const R = rng(99);
      const n = 900;
      const p = new Float32Array(n * 3);
      const z = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const y = R() * 0.98 + 0.02;
        const a = R() * 6.283;
        const r = Math.sqrt(1 - y * y);
        p.set([Math.cos(a) * r, y, Math.sin(a) * r], i * 3);
        z[i] = R();
      }
      const g = keep(new BufferGeometry());
      g.setAttribute("position", new BufferAttribute(p, 3));
      g.setAttribute("aR", new BufferAttribute(z, 1));
      const sm = keep(
        new ShaderMaterial({
          uniforms,
          transparent: true,
          depthWrite: false,
          depthTest: false,
          blending: AdditiveBlending,
          vertexShader: `attribute float aR; uniform float uTime; varying float vA; void main(){ vA=(.35+.65*aR)*(.7+.3*sin(uTime*(1.+aR*2.)+aR*60.))*smoothstep(.03,.2,position.y); gl_PointSize=1.5+3.*aR*aR*aR; gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position*10.,1.); }`,
          fragmentShader: `varying float vA; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(vec3(.85,.92,1.)*vA*(1.-r*r),1.); }`,
        }),
      );
      const pts = new Points(g, sm);
      pts.frustumCulled = false;
      pts.renderOrder = -9;
      scene.add(pts);
    }
    return mesh;
  }
  void sky;

  // ---------------------------------------------------------------- Laufend
  const right = new Vector3();
  const up = new Vector3();
  const center = new Vector3();

  const world: World = {
    scene,
    theme: th,
    sun,
    update(time, cam, focus, dir, d) {
      uniforms.uTime.value = time % 3600;
      const camD = -cam.position.z;
      for (const p of pieces) {
        const near = p.from - camD;
        const far = p.to - camD;
        p.obj.visible = far > p.min && near < p.max && !(p.min > 0 && near < p.min);
        // Nah-/Fernwald: Abschnitt wechselt als Ganzes
      }
      backdrop.position.set(cam.position.x, cam.position.y, cam.position.z);
      // Schattenkarte folgt dem Fahrer, auf Texel gerastet (kein Flimmern)
      center.copy(focus).addScaledVector(dir, 30);
      const texel = (2 * S) / sun.shadow.mapSize.x;
      right.set(0, 1, 0).cross(sunDir).normalize();
      up.copy(sunDir).cross(right).normalize();
      const rx = center.dot(right);
      const uy = center.dot(up);
      center.addScaledVector(right, Math.round(rx / texel) * texel - rx).addScaledVector(up, Math.round(uy / texel) * texel - uy);
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(sunDir, 130);
      sun.target.updateMatrixWorld();
      uniforms.uLamp.value.copy(focus).add(LAMP_OFF);
      uniforms.uLampDir.value.copy(dir).setY(dir.y - 0.1).normalize();
      moveChairs(time, d);
      const g = track.gates[nextGate];
      arrow.visible = !!g && g.d - d < 170;
      if (g) {
        arrow.position.set(g.x, track.ground(g.x, g.d) + 4 + Math.sin(time * 4) * 0.22, -g.d);
        arrow.rotation.y = time * 1.6;
      }
    },
    setGate(i, s) {
      const g = track.gates[i];
      if (g) paintGate(i, s === "hit" ? HIT : s === "miss" ? MISS : GATE_COL[g.color]!);
    },
    setNext(i) {
      nextGate = i;
    },
    hideSnowman(i) {
      const s = snowmanAt.get(i);
      if (!s) return;
      s.mesh.setMatrixAt(s.k, new Matrix4().makeScale(0, 0, 0));
      s.mesh.instanceMatrix.needsUpdate = true;
    },
    setShadows(on, size) {
      sun.castShadow = on;
      uniforms.uFakeFrom.value = on ? 78 : 0;
      if (sun.shadow.mapSize.x !== size) {
        sun.shadow.mapSize.set(size, size);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
    },
    resetRun() {
      track.gates.forEach((_g, i) => world.setGate(i, "open"));
      nextGate = 0;
      for (const s of snowmanAt.values()) {
        s.mesh.setMatrixAt(s.k, s.m);
        s.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    lightAt,
    dispose() {
      sun.shadow.map?.dispose();
      sun.dispose();
      for (const o of disposables) o.dispose();
      scene.clear();
    },
  };
  return world;
}

const TURN = new Matrix4().makeRotationY(Math.PI);
const LAMP_OFF = new Vector3(0, 1.7, 0);
const HIT = new Color(0x2ee66b);
const MISS = new Color(0x7d8696);

const DECAL_VERT = `varying vec2 vUv; varying vec3 vP; varying vec3 vN; void main(){ vUv=uv; vP=position; vN=normal; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }`;

type Shader = { vertexShader: string; fragmentShader: string };
/** Stoff lässt Licht durch – auch gegen die Sonne kräftige Farben */
const TRANSLUCENT = "outgoingLight = max(outgoingLight, diffuseColor.rgb * .72);";
/** Torstoff: an beiden Stangen fest, bauscht sich in der Mitte */
const flutter = (s: Shader): void => {
  s.fragmentShader = s.fragmentShader.replace("/*light*/", TRANSLUCENT);
  s.vertexShader = s.vertexShader.replace(
    "/*move*/",
    "transformed.z += (sin(uTime*7. + position.x*5. + instanceMatrix[3][2]*1.3)*.10 + .06) * (1.-pow(abs(position.x)/.65,2.)) + sin(uTime*11.+position.y*6.+instanceMatrix[3][0])*.025;",
  );
};
/** Fahne: am Mast fest, flattert nach außen immer stärker */
const flutterFlag = (s: Shader): void => {
  s.fragmentShader = s.fragmentShader.replace("/*light*/", TRANSLUCENT);
  s.vertexShader = s.vertexShader.replace("/*move*/", "transformed.z += sin(uTime*9. - position.x*7. + instanceMatrix[3][2])*.16*position.x; transformed.y += sin(uTime*6.-position.x*4.)*.05*position.x;");
};

/** Kachelbares Zufallsrauschen (4 Kanäle) – Grundlage für Schnee, Wolken, Eis, Polarlicht */
function noiseTexture(): DataTexture {
  const N = 128;
  const R = rng(1234);
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < data.length; i++) data[i] = Math.floor(R() * 256);
  const t = new DataTexture(data, N, N);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** weicher runder Lichtfleck */
export function discTexture(): CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const c = cv.getContext("2d")!;
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
  return new CanvasTexture(cv);
}
