// @ts-nocheck – Zeichen- und Ablauf-Code aus dem Prototyp (Farben auf dem Canvas = Bildinhalt)
/**
 * Der Kampf im Browser: Eingabe → Netz-Teil (60 Schritte/s) → Kamera, Effekte, Bild, Klang.
 * Bekommt fertige Elemente von client.ts und kennt weder Raum noch Server.
 */
import { BUEHNE } from "./client-buehne";
import { starteFeld } from "./client-feld";
import { FIGUR } from "./client-figur";
import { TON } from "./client-sound";
import { SIM } from "./logic";

/**
 * root: bildschirmfüllendes Element mit Kindern [data-w="…"] · netz: Netz (client-netz.ts) · me: eigene Figur
 * farben/haare/name: je Figur · startAt/uhr(): Startzeitpunkt und Serverzeit (ms)
 */
export function starteKampf(root, netz, o) {
  const $ = (n) => root.querySelector(`[data-w="${n}"]`), ME = o.me, STOP = 8, WUCHT = 1.8;
  const canvas = $("bild"), g = canvas.getContext("2d"), { L, R, U, D, A, J, B, H } = SIM, { clamp, lerp, COL } = FIGUR;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (matchMedia("(pointer: coarse)").matches) root.classList.add("touch");

  /* ---------- Eingabe ---------- */
  const keys = new Set(); let pad = 0;
  const onDown = (e) => {
    if (!aktiv || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "Escape") return void menue();
    if (menu || ende) return;
    if (/^(Arrow|Space|Shift|Key[WASDFGHJKLX])/.test(e.code)) { e.preventDefault(); keys.add(e.code); TON.unlock(); }
  };
  const onUp = (e) => keys.delete(e.code), loslassen = () => { keys.clear(); pad = 0; fingers.clear(); paint(); };
  addEventListener("keydown", onDown); addEventListener("keyup", onUp); addEventListener("blur", loslassen);
  const has = (...k) => k.some((c) => keys.has(c));
  const read = () => menu || ende ? 0 : pad | (has("KeyA", "ArrowLeft") && L) | (has("KeyD", "ArrowRight") && R) | (has("KeyW", "ArrowUp") && U) | (has("KeyS", "ArrowDown") && D) | (has("KeyF", "KeyJ", "KeyX") && A) | (has("KeyG", "KeyK", "Space") && J) | (has("KeyH", "KeyL", "ShiftLeft", "ShiftRight") && B);
  // Daumen: links ein Stick, der dort entsteht, wo man hinlangt; rechts drei Knöpfe
  const fingers = new Map(), padEl = $("pad"), stick = $("stick"), knob = $("knob");
  const hit = (e) => {
    const near = (el) => { const r = el.getBoundingClientRect(); return Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) / r.width; };
    return [[near($("bA")), A], [near($("bJ")), J], [near($("bB")), B]].sort((a, b) => a[0] - b[0])[0][1];
  };
  function paint() {
    pad = 0; let s = null;
    for (const f of fingers.values()) { if (f.k === "s") { s = f; pad |= f.bits; } else pad |= f.k; }
    $("bA").classList.toggle("on", !!(pad & A)); $("bJ").classList.toggle("on", !!(pad & J)); $("bB").classList.toggle("on", !!(pad & B));
    if (s) { stick.style.left = knob.style.left = s.x0 + "px"; stick.style.top = knob.style.top = s.y0 + "px"; knob.style.marginLeft = clamp(s.dx, -46, 46) + "px"; knob.style.marginTop = clamp(s.dy, -46, 46) + "px"; }
    else for (const el of [stick, knob]) el.removeAttribute("style");
  }
  function move(f, e) {
    const r = padEl.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    f.dx = x - f.x0; f.dy = y - f.y0;
    const ox = Math.abs(f.dx) - 50, oy = Math.abs(f.dy) - 50;    // Stick wandert mit → Richtungswechsel sofort
    if (ox > 0) { f.x0 += Math.sign(f.dx) * ox; f.dx = x - f.x0; }
    if (oy > 0) { f.y0 += Math.sign(f.dy) * oy; f.dy = y - f.y0; }
    const was = f.bits, tx = was & (L | R) ? 9 : 14, ty = was & (U | D) ? 17 : 24;
    f.bits = (f.dx > tx ? R : f.dx < -tx ? L : 0) | (f.dy > ty ? D : f.dy < -ty ? U : 0);
  }
  padEl.addEventListener("pointerdown", (e) => {
    e.preventDefault(); TON.unlock();
    const r = padEl.getBoundingClientRect(), x = e.clientX - r.left;
    try { padEl.setPointerCapture(e.pointerId); } catch { /* egal */ }
    if (x < r.width * 0.5) fingers.set(e.pointerId, { k: "s", x0: x, y0: e.clientY - r.top, dx: 0, dy: 0, bits: 0 });
    else fingers.set(e.pointerId, { k: hit(e) });
    paint();
  });
  padEl.addEventListener("pointermove", (e) => { const f = fingers.get(e.pointerId); if (!f) return; if (f.k === "s") move(f, e); else f.k = hit(e); paint(); });
  for (const t of ["pointerup", "pointercancel", "lostpointercapture"]) padEl.addEventListener(t, (e) => { if (fingers.delete(e.pointerId)) paint(); });
  for (const t of ["contextmenu", "gesturestart", "dblclick"]) root.addEventListener(t, (e) => e.preventDefault());
  root.addEventListener("touchmove", (e) => { if (!e.target.closest?.(".wurmfutter-blatt")) e.preventDefault(); }, { passive: false });

  /* ---------- Partie ---------- */
  const cam = { x: 640, w: 700, y: 0, want: 700, calm: 0, look: [0, 0], shake: 0, punch: 0, zoom: 0, px: 0, py: 0 };
  let foeGone = [0, 0, 0, 0], menu = false, ende = false, aktiv = true, rags = [], delay = 0, pops = [], stepPhase = [0, 0, 0, 0], gezeigt = [-1, -1, -1, -1], schub = [], stand = "", gefressen = false, startAt = o.startAt;
  let w = netz.P, prev = netz.prev; const N = w.f.length, MAP = SIM.MAPS[w.map], figs = w.f.map((_, i) => FIGUR.create(i, o.farben[i]));
  const haar = (i) => o.haare[i], frisur = () => figs.forEach((m, i) => { m.wish = haar(i); if (m.life >= 0 && m.wish !== "mix") m.hair = m.wish; });
  for (const m of figs) m.seed = o.seed % 97; frisur();
  if (N > 2) figs.forEach((m, i) => { if (i && w.team[i] === w.team[i - 1]) m.hose = "#2a2f55"; });      // Partner: gleiche Farbe, dunkle Hose
  root.classList.toggle("vier", N > 2); root.classList.toggle("team", N > 2 && w.team[0] === w.team[1]); root.classList.toggle("lauf", w.mode === "rennen");
  cam.x = N > 2 ? w.f[ME].x : (w.f[0].x + w.f[1].x) / 2; cam.w = cam.want = 600; cam.look = w.f.map(() => 0);
  BUEHNE.reset(w.map, w.extra); TON.laden(); TON.raum(MAP.id); const feldWeg = starteFeld($("feld"), MAP.id);

  // Anzeige oben: zu viert hat jede Figur ihr Feld, im Team zählt die Summe
  const team = N > 2 && w.team[0] === w.team[1], felder = team ? [0, 2] : w.f.map((_, i) => i), feld = (v) => (team ? w.team[v] : v);
  const boxen = felder.map((m) => { const b = document.createElement("b"), z = document.createElement("span"), n = document.createElement("small"); b.append(z, n); b.style.setProperty("--f", FIGUR.COL[o.farben[m]].base); b.classList.toggle("ich", team ? w.team[ME] === w.team[m] : m === ME); return { b, z, n, m }; });
  $("punkte").replaceChildren(...boxen.map((x) => x.b));
  const namen = () => { for (const x of boxen) x.n.textContent = team ? w.f.filter((f) => w.team[f.i] === w.team[x.m]).map((f) => o.name(f.i)).join(" + ") : o.name(x.m); }; namen();
  function score(v) {
    const s = boxen.map((x) => SIM.points(w, x.m)).join(); if (s !== stand) { stand = s; for (const x of boxen) x.z.textContent = SIM.points(w, x.m); }
    if (v >= 0) { const e = boxen[feld(v)].b; e.classList.remove("hit"); void e.offsetWidth; e.classList.add("hit"); }
  }
  // Rennen: fünf Räume als Leiste, dazu wer gerade Vorfahrt hat
  let weg = "";
  function strecke() {
    if (w.mode !== "rennen" || weg === w.room + ":" + w.prio) return; weg = w.room + ":" + w.prio;
    $("weg").replaceChildren(...[0, 1, 2, 3, 4].map((i) => { const e = document.createElement("i"); if (i === w.room) { e.className = "da"; if (w.prio >= 0) e.style.setProperty("--f", FIGUR.COL[o.farben[w.prio]].base); } return e; }));
    const l = $("lauftext"); l.textContent = w.prio < 0 ? "Wer trifft, darf laufen" : w.prio === ME ? (ME ? "◀ Lauf!" : "Lauf! ▶") : `${o.name(w.prio)} läuft – halt auf!`; l.classList.toggle("frei", w.prio >= 0); if (w.prio >= 0) l.style.setProperty("--f", FIGUR.COL[o.farben[w.prio]].base);
  }
  strecke(); score();
  function menue(v = !menu) { if (ende) return; menu = v; root.classList.toggle("menue", v); loslassen(); o.onMenu?.(v); $("weiter").onclick = () => menue(false); }

  // Zu viert zählt für Wackeln und Vibration nur, was im Bild ist oder einen selbst trifft
  let mein = true, nah = 1;
  const buzz = (p) => { if (aktiv && mein) try { navigator.vibrate?.(p); } catch { /* egal */ } };
  const sound = (n, x, laut) => { const d = x === undefined ? 0 : (x - cam.x) / (cam.w / 2), far = Math.max(0, Math.abs(d) - 1); if (w.f.length === 2 || far < 1.6) TON.play(n, clamp(d, -1.2, 1.2), (laut ?? 1) * (w.f.length === 2 ? 1 : 1 / (1 + far * 2.2))); };   // Ort im Bild -> links/rechts
  const say = (x, y, text, k = 1) => pops.push({ x, y, text, t: 0, k });
  let flash = 0, dim = 0, ghost = [], ghostC = COL[1], shown = new Set();

  const ort = (e) => e.x ?? w.f[e.v]?.x;
  function events(liste) {
    const shake0 = cam.shake, punch0 = cam.punch, zoom0 = cam.zoom, p0 = [cam.px, cam.py];
    for (const e of liste) {
      const ex = ort(e); mein = w.f.length === 2 || e.v === ME || e.by === ME; nah = mein || ex === undefined || Math.abs(ex - cam.x) < cam.w * 0.55;
      effekt(e);
      if (!mein) { cam.shake = Math.max(shake0, nah ? shake0 + (cam.shake - shake0) * 0.35 : 0); cam.punch = punch0; cam.zoom = zoom0; [cam.px, cam.py] = p0; }
    }
    mein = true;
  }
  function effekt(e) {
      if (e.k === "kill") {
        gezeigt[e.v] = w.f[e.v].st === "dead" ? w.f[e.v].life : w.f[e.v].life - 1; const col = figs[e.v].c0, m = figs[e.v], win = e.by >= 0 ? figs[e.by] : null, wet = e.how === "water";
        rags.push(FIGUR.ragdoll(m, { face: m.face < 0 ? -1 : 1, vx: e.vx || 0 }, e.how === "luster" ? "slam" : e.how === "feuer" ? "kick" : e.how, e.dir)); rags[rags.length - 1].wait = w.f.length > 2 && !wet ? w.stop : 0;
        score(e.by); strecke();
        if (wet) { buzz(30); if (MAP.id === "sch") { BUEHNE.burst(e.x, 40, 1, col, 26, 0.7); BUEHNE.burst(e.x, 40, -1, col, 26, 0.7); } return; }
        const lampe = e.how === "luster", slam = e.how === "slam" || lampe, crash = e.how === "crash", big = e.how === "kick" ? 0.8 : slam ? 1.2 : 1;
        BUEHNE.star(e.x, slam ? w.f[e.v].y - 10 : e.y, slam ? 120 : 74, STOP + (slam ? 6 : 2)); if (slam) { if (!lampe) BUEHNE.crater(e.x, w.f[e.v].y); BUEHNE.burst(e.x, w.f[e.v].y - 12, -1, col, 46, 1.2); say(e.x, w.f[e.v].y - 120, lampe ? "KRACH!" : "RUMMS!", 1.7); if (nah) flash = mein ? 1 : 0.4; }
        BUEHNE.burst(e.x, e.y, e.dir, col, 85 * big, 1); BUEHNE.burst(e.x, e.y, -e.dir, col, 16, 0.6);
        const wx = clamp(e.x + e.dir * 46, 20, MAP.w - 20); BUEHNE.wallSplat(wx, e.y - 8, 31 + Math.random() * 13, col, e.dir);
        BUEHNE.eyes(e.x, w.f[e.v].y - 78, crash ? -e.dir : e.dir);
        if (crash) { BUEHNE.impact(e.x + e.dir * 16, w.f[e.v].y - 34, e.dir, col); BUEHNE.burst(e.x, e.y, -e.dir, col, 50, 1.1); say(e.x - e.dir * 20, w.f[e.v].y - 112, "KLATSCH!", 1.4); }
        if (e.how === "feuer") { BUEHNE.lava(e.x); say(e.x, w.f[e.v].y - 116, "GEGRILLT!", 1.3); }
        if (e.how === "bohr") say(e.x, w.f[e.v].y - 116, "DURCHBOHRT!", 1.3);
        const rag = rags[rags.length - 1].m; if (rag.hair === "cap") { rag.hair = "glatze"; BUEHNE.capFly(e.x, w.f[e.v].y - 84, crash ? -e.dir : e.dir); }
        if (win) for (let i = 0; i < 6; i++) win.stains.push({ x: -8 + Math.random() * 18, y: 0.05 + Math.random(), r: 1.6 + Math.random() * 3.6, a: Math.random() * 3, c: col.splat });
        if (win) win.stains = win.stains.slice(-30);
        cam.shake = slam ? 24 : crash ? 18 : 11; cam.punch = cam.zoom = 1; cam.px = e.x; cam.py = e.y; sound("kill", e.x); if (MAP.id === "kol") { BUEHNE.cheer(1); sound("jubel", undefined, slam ? 1 : 0.75); } if (slam && !lampe) sound("slam", e.x); if (crash) sound("crash", e.x); if (e.how === "kick") sound("knock", e.x); buzz(slam ? [90, 30, 60, 30, 40] : [28, 40, 50]);
      } else if (e.k === "clash") { BUEHNE.sparks(e.x, e.y, 16); BUEHNE.star(e.x, e.y, 26, 5); cam.shake = Math.max(cam.shake, 4); sound("clash", e.x); buzz(14); }
      else if (e.k === "parry") { BUEHNE.sparks(e.x, e.y, 26); BUEHNE.star(e.x, e.y, 36, 6); cam.shake = Math.max(cam.shake, 6); sound("disarm", e.x); buzz(24); say(e.x, e.y - 52, "Entwaffnet!"); }
      else if (e.k === "knock") { BUEHNE.star(e.x, e.y, e.hard ? 58 : 40, 7); cam.shake = Math.max(cam.shake, e.hard ? 10 : 6); if (e.hard) cam.punch = Math.max(cam.punch, 0.45); sound("knock", e.x); buzz(e.hard ? 38 : 22); if (e.how === "welle") { BUEHNE.dust(e.x, e.y + 40, 12, true); say(e.x, e.y - 52, "Mitgerissen!"); } }
      else if (e.k === "block") { BUEHNE.sparks(e.x, e.y, 9); BUEHNE.star(e.x, e.y, 22, 4); cam.shake = Math.max(cam.shake, 3); sound("block", e.x); buzz(12); }
      else if (e.k === "break") { BUEHNE.sparks(e.x, e.y, 34); BUEHNE.star(e.x, e.y, 54, 8); cam.shake = Math.max(cam.shake, 9); sound("break", e.x); buzz([20, 20, 30]); say(e.x, e.y - 58, "Schild kaputt!"); }
      else if (e.k === "land") { const f = figs[e.v], p = clamp(e.p / 12, 0.2, 1); f.sq.vy -= 9 * p; f.sq.vx += 8 * p; BUEHNE.dust(e.x, e.y, 3 + p * 6, e.y === 0 && SIM.isWet(e.x, w.map)); BUEHNE.boing(3 + 4 * p, e.x, e.y); sound("land", e.x); }
      else if (e.k === "jump" || e.k === "spring") { figs[e.v].sq.vy += 5; figs[e.v].sq.vx -= 4; BUEHNE.dust(e.x, e.y, 4, e.y === 0 && SIM.isWet(e.x, w.map)); if (e.k === "spring") BUEHNE.boing(9, e.x, e.y); sound(e.k, e.x); }
      else if (e.k === "splash") { if (MAP.id === "all") BUEHNE.drift(e.x); else if (MAP.id === "drache") BUEHNE.lava(e.x); else if (MAP.id !== "sch") BUEHNE.water(e.x); say(e.x, -40, { bad: "Platsch!", all: "Und tschüss!", sch: "Aufgespießt!", drache: "Zisch!" }[MAP.id] || "Blubb!"); cam.shake = Math.max(cam.shake, 5); sound({ all: "drift", sch: "stachel", drache: "glut" }[MAP.id] || "splash", e.x); }
      else if (e.k === "spawn") { BUEHNE.dry(e.v, w.f.length > 2); sound("spawn", ort(e)); }
      else if (e.k === "catch") { BUEHNE.star(e.x, e.y, 46, 7); say(e.x, e.y - 70, "Geschnappt!"); cam.punch = Math.max(cam.punch, 0.5); sound("catch", e.x); buzz([20, 20, 60]); ghost = []; }
      else if (e.k === "kette") { BUEHNE.sparks(e.x, e.y, 16); BUEHNE.star(e.x, e.y, 24, 4); sound("kette", e.x); say(e.x, e.y - 40, "Achtung!"); buzz(18); }
      else if (e.k === "luster") { BUEHNE.star(e.x, -14, 60, 5); BUEHNE.sparks(e.x, -14, 26); BUEHNE.crater(e.x, 0); for (const d of [-52, -20, 20, 52]) BUEHNE.dust(e.x + d, -4, 5); cam.shake = Math.max(cam.shake, 16); sound("luster", e.x); buzz([50, 20, 40]); }
      else if (e.k === "wach") { sound("grollen"); cam.shake = Math.max(cam.shake, 5); say(w.f[ME].x, w.f[ME].y - 128, "Er wacht auf!", 1.15); buzz([20, 30, 20]); }
      else if (e.k === "glut") { sound("glut"); say(w.f[ME].x, w.f[ME].y - 128, ["Feuer unten!", "Feuer Mitte!", "Feuer oben!"][e.z], 1.4); buzz([40, 40, 40]); }
      else if (e.k === "feuer") { sound("bruell"); sound("feuer"); cam.shake = Math.max(cam.shake, 15); if (!calm) flash = Math.max(flash, 0.25); buzz([80, 30, 60]); }
      else if (e.k === "riss") { BUEHNE.fetzen(e.x, e.y, e.dir); cam.shake = Math.max(cam.shake, 4); sound("riss", e.x); buzz(14); }
      else if (e.k === "heil") sound("papier", e.x);
      else if (e.k === "blubb") sound("blubb", e.x);
      else if (e.k === "quelle") { sound("fontaene", e.x); if (Math.abs(w.f[ME].x - e.x) < 320) cam.shake = Math.max(cam.shake, 5); }
      else if (e.k === "glocke") { sound("glocke"); say(w.f[ME].x, w.f[ME].y - 128, "Welle! Hoch!", 1.25); buzz([30, 60, 30]); }
      else if (e.k === "woge") sound("woge");
      else if (e.k === "winde") sound("winde", e.x);
      else if (e.k === "wave") { BUEHNE.star(e.x, e.y, 34, 5); cam.shake = Math.max(cam.shake, 5); sound("wave", e.x); buzz(24); }
      else if (e.k === "fling") { BUEHNE.star(e.x, e.y, 48, 6); BUEHNE.dust(e.x, e.y + 45, 6); cam.shake = Math.max(cam.shake, 9); cam.punch = Math.max(cam.punch, 0.4); sound("fling", e.x); buzz([20, 15, 40]); }
      else if (e.k === "crash") { /* alles beim Treffer */ }
      else if (e.k === "dash") { BUEHNE.puff(e.x, e.y, e.dx, e.dy); BUEHNE.dust(e.x - e.dx * 14, e.y - e.dy * 14, 5); figs[e.v].sq.vy += e.dy ? 7 : -4; sound("dash", e.x); buzz(16); }
      else if (e.k === "slam") { /* alles beim Treffer */ }
      else if (e.k === "tired") { say(e.x, e.y - 50, "Schild müde!"); sound("tired", e.x); }
      else if (e.k === "raise") sound("raise", ort(e));
      else if (e.k === "room") { strecke(); sound("room"); }
      else if (e.k === "over") { root.classList.add("vorbei"); fingers.clear(); paint(); sound("win"); buzz([40, 60, 40, 60, 90]); }
      else if (e.k === "clink") { if (e.w === "pfeil") { BUEHNE.dust(e.x, e.y, 2); sound("stick", e.x); } else { BUEHNE.sparks(e.x, e.y, 5); sound("clink", e.x); } }
      else if (e.k === "pilz") {
        const mir = e.v === ME, gut = e.fx === "schild" || e.fx === "gnom"; BUEHNE.sporen(e.x, e.y, e.fx); BUEHNE.ring(e.x, e.y + 8, 150, 20); figs[e.v].sq.vy += 6; figs[e.v].sq.vx -= 5; cam.shake = Math.max(cam.shake, 4); sound("pilz", e.x); if (gut) sound("zauber", e.x);
        say(e.x, e.y - 104, { lahm: "Lahme Beine!", traege: "Müder Arm!", schild: "Dauer-Schild!", gnom: "GNOM!" }[e.fx], mir ? 1.35 : 1); buzz(gut ? [20, 30, 50] : 40);
      }
      else if (e.k === "pilzda") sound("pilzda", e.x, 0.8);
      else if (e.k === "fxende") { if (e.fx === "gnom") { BUEHNE.sporen(e.x, e.y + 14, "gnom", 24, 0.5); sound("pop", e.x); } }
      else if (e.k === "bohr") { sound("bohr", e.x); BUEHNE.dust(e.x, e.y + 20, 4); }
      else if (e.k === "bohrflug") { BUEHNE.dust(e.x, e.y + 20, 8); cam.shake = Math.max(cam.shake, 4); sound("bohrflug", e.x); buzz(18); }
      else if (e.k === "prall") { BUEHNE.sparks(e.x, e.y, 30); BUEHNE.star(e.x, e.y, 50, 7); cam.shake = Math.max(cam.shake, 10); sound("block", e.x); sound("knock", e.x); say(e.x, e.y - 74, "Abgeprallt!", 1.1); buzz([24, 20, 40]); }
      else sound(e.k, ort(e));
  }
  // Wessen Lasso-Wurf steht im Mittelpunkt? Zuerst der, an dem ich beteiligt bin
  const wirft = () => { const l = w.f.filter((f) => f.st === "swing" && f.sl); return l.length ? (l.find((f) => f.i === ME || f.sl.v === ME) || l[0]).i : -1; };
  const extraWelle = () => MAP.woge && w.extra !== false && SIM.woge(w.tick, MAP.w);
  function trails() {          // Fahrtwind bei Flugkick, Rolle und weitem Sprung
    for (const f of w.f) if (f.st === "kick" && f.t > 5 || f.st === "bohr" && f.t > SIM.BOHR.at || f.st === "flung" || f.dash || f.st === "roll" || !f.ground && f.st === "free" && Math.abs(f.vx) > 6.6) {
      const n = f.dash && !f.dax ? 0 : f.st === "kick" || f.st === "flung" || f.dash ? 2 : Math.random() < 0.35 ? 1 : 0;
      for (let i = 0; i < n; i++) BUEHNE.line(f.x - f.vx * 2.2, f.y - (f.st === "roll" ? Math.random() * 26 : 12 + Math.random() * 56), f.vx * (3 + Math.random() * 4));
    }
  }
  function tick() {
    const zuvor = w.f.map((f) => [f.x, f.y, f.life]), liste = netz.tick(read()); w = netz.P; prev = netz.prev;
    // Hat das Netz etwas korrigiert, rutscht die Figur weich an ihren neuen Platz
    w.f.forEach((f, i) => { const z = zuvor[i], p = prev[i], q = (schub[i] ||= { x: 0, y: 0 }); if (z[2] === p.life && f.life === p.life) { q.x += z[0] - p.x; q.y += z[1] - p.y; } else q.x = q.y = 0; if (Math.abs(q.x) + Math.abs(q.y) > 260) q.x = q.y = 0; q.x *= 0.82; q.y *= 0.82; if (f.life !== p.life) prev[i] = { x: f.x, y: f.y, life: f.life }; });
    events(liste); score(); strecke();
    if (w.mode === "rennen") { BUEHNE.doorTick(w); if (w.over) { BUEHNE.feed(w.f[w.over.win].x, w.over.t); if (w.over.t >= 42 && !gefressen) { gefressen = true; sound("happ"); cam.shake = 12; cam.punch = 0.7; buzz(60); } } }
    if (w.over) { if (w.over.t % 14 === 5 && w.over.t < 80) { const f = w.f[w.over.win]; BUEHNE.burst(f.x + (Math.random() - 0.5) * 200, f.y - 150, 1, figs[w.over.win].c0, 12, 0.6); } if (w.over.t >= (w.mode === "rennen" ? 95 : 70)) schluss(w.over.win); }
    const frozen = w.freeze > 0;
    BUEHNE.tick(frozen);
    if (!frozen) {
      trails(); for (const f of w.f) { if (f.st === "swirl" && f.t % 12 === 11) sound("swirl", f.x, 0.6 + Math.min(0.5, f.t / 90)); if (f.st === "bound") { const a = wirft(); if (a >= 0 && w.f[a].sl.v === f.i) ghost.push([f.x, f.y - 42]); BUEHNE.dust(f.x, f.y - 30, 1); } }
      rags = rags.filter((r) => {
        if (r.wait) { r.wait--; return true; }
        const still = FIGUR.ragStep(r, MAP, (x, y, v) => { if (y < 40 && r.how !== "water" && !BUEHNE.leicht) BUEHNE.floorSplat(x, y, Math.min(9, v), r.m.c); if (r.t < 90) { if (!r.said || r.t - r.said > 7) { if (!r.said && r.how !== "water") sound("splat", x); r.said = r.t; sound("flop", x, clamp(0.35 + v / 14, 0.4, 1.1)); } } }, BUEHNE.leicht);
        if (r.how !== "water" && r.t < 46 && r.t % 2) { const c = r.p[r.headOff ? "chest" : "hip"]; BUEHNE.burst(c.x, c.y - 8, r.dir, r.m.c, 1, 0.35); }
        if (still) { if (r.p.hip.y < 20 && !r.weg) FIGUR.ragDraw(BUEHNE.floor.g, r); return false; }
        return true;
      });
      w.f.forEach((f, i) => { if (f.st === "free" && f.ground && Math.abs(f.vx) > 1) { const q = Math.floor(figs[i].cyc * 2); if (q !== stepPhase[i]) { stepPhase[i] = q; sound("step", f.x, 0.7 + Math.min(0.5, Math.abs(f.vx) / 12)); if (Math.abs(f.vx) > 4) BUEHNE.dust(f.x, f.y, 1, f.y === 0 && SIM.isWet(f.x, w.map)); } } });
    }
    if (MAP.id === "sch") { const t = w.tick % 1500; if (t === 420) { if (!calm) BUEHNE.blitz(); } else if (t === 480) sound("donner"); else if (t === 1150) sound("wolf"); }      // Gewitter in der Ferne, Wölfe
    if (MAP.id === "geist") { const t = w.tick % 1380; if (t === 700) { if (!calm) BUEHNE.blitz(); } else if (t === 775) sound("donner", undefined, 0.8); if (w.tick % 640 === 90) sound("knarz"); const q = extraWelle(); if (q && !calm) cam.shake = Math.max(cam.shake, 2.4); }
    if (w.dr && w.dr.t > SIM.DRACHE.wach + SIM.DRACHE.glut && !calm) cam.shake = Math.max(cam.shake, 4);
    if (MAP.id === "drache" && !(w.dr && w.dr.t) && w.tick % 1100 === 500) sound("grollen", undefined, 0.35);
    if (MAP.id === "samurai" && w.tick % 2400 === 60) sound("gong", undefined, 0.8);
    if (MAP.id === "wald" && w.tick % 2700 === 1500) sound("wolf", undefined, 0.7);
    for (const p of pops) p.t++; pops = pops.filter((p) => p.t < 48);
  }

  /* ---------- Bild ---------- */
  let vw = 0, vh = 0, dpr = 1;
  const size = () => { const r = canvas.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1); vw = Math.max(1, r.width); vh = Math.max(1, r.height); canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr); };
  const ro = new ResizeObserver(size); ro.observe(canvas); size();

  /*
   * Kamera. Sie muss fair sein, deshalb gilt der Reihe nach:
   * 1. Die eigene Figur und die Stelle, wo sie landet, sind immer im Bild.
   * 2. Der Gegner kommt dazu, solange die Figuren groß genug bleiben. Sonst zeigt ein Pfeil auf ihn.
   * 3. Höhe richtet sich nach dem Boden unter den Füßen, nicht nach dem Sprungbogen. So bleibt das Bild ruhig.
   * 4. Schnell herauszoomen, langsam wieder heran.
   */
  function area(i, pos, dt) {
    const f = w.f[i], p = pos[i];
    if (f.st === "dead") { if (++foeGone[i] > 45 || !cam["b" + i]) return null; return cam["b" + i]; }
    foeGone[i] = 0;
    if (f.st === "swing" || f.st === "bound") { const c = pos[f.st === "swing" ? i : Math.max(0, w.f.findIndex((a) => a.st === "swing" && a.sl && a.sl.v === i))]; cam.look[i] = 0; return (cam["b" + i] = { x0: c.x - 215, x1: c.x + 215, top: c.y - 290, bot: c.y, px: c.x, py: c.y }); }
    const air = !f.ground, L = air ? SIM.land(w, i) : null, run = w.prio === i ? SIM.goalDir(i) * 150 : 0;
    const ahead = air ? L.x - p.x : f.st === "free" ? f.vx * 21 + run : run;
    cam.look[i] += (ahead - cam.look[i]) * Math.min(1, dt * (air ? 16 : 4));
    const floor = air ? L.y : f.base, x = p.x + cam.look[i], y = f.st === "spawn" ? floor : p.y;
    const hop = f.st !== "spawn" && floor - y < 135;                    // normaler Sprung: Kamera bleibt stehen
    return (cam["b" + i] = { x0: Math.min(p.x, x) - 72, x1: Math.max(p.x, x) + 72, top: (hop ? floor : y) - 128, bot: Math.max(floor, y), px: p.x, py: y });
  }
  function view(dt, pos) {
    const asp = vw / vh, touch = root.classList.contains("touch"), quer = touch && asp > 1, inL = quer ? 0.17 : 0, inR = quer ? 0.27 : 0, low = quer ? 0.25 : 0.2, duo = w.f.length === 2;
    const boxes = w.f.map((_, i) => area(i, pos, dt)), a = boxes[ME], edge = (k, fn) => fn(...list.map((q) => q[k]));
    const min = Math.max(360, 330 * asp), max = Math.max(min, asp > 1 ? Math.min(1180, 540 * asp) : duo ? 760 : 660);
    let list = boxes.filter(Boolean);
    if (!duo && a) {                         // zu viert: ich zuerst, dann die Nächsten, solange alle groß genug bleiben
      const was = shown, far = (i) => Math.abs(pos[i].x - pos[ME].x) + 1.4 * Math.abs(pos[i].y - pos[ME].y) - (was.has(i) ? 90 : 0);
      const u = { ...a }; list = [a]; shown = new Set();
      for (const i of w.f.map((_, i) => i).filter((i) => i !== ME).sort((p, q) => far(p) - far(q))) {
        const b = boxes[i]; if (!b) continue;
        const n = { x0: Math.min(u.x0, b.x0), x1: Math.max(u.x1, b.x1), top: Math.min(u.top, b.top), bot: Math.max(u.bot, b.bot) };
        if (Math.max(n.x1 - n.x0, (n.bot - n.top) / (1 - low) * asp) > max * (was.has(i) ? 1 : 0.88)) { if (i === w.f[ME].tg) continue; break; }
        Object.assign(u, n); list.push(b); shown.add(i);
      }
    } else if (!duo) list = cam["b" + ME] ? [cam["b" + ME]] : list;
    if (list.length) {
      const x0 = edge("x0", Math.min), x1 = edge("x1", Math.max), top = edge("top", Math.min), bot = edge("bot", Math.max);
      const want = clamp(Math.max(x1 - x0, (bot - top) / (1 - low) * asp), min, max);
      if (want > cam.want) { cam.want = want; cam.calm = 0; } else if (want < cam.want * 0.9) { cam.calm += dt; if (cam.calm > 0.55) cam.want = Math.max(want, cam.want - dt * 260); } else cam.calm = 0;
      cam.w += (cam.want - cam.w) * Math.min(1, dt * (cam.want > cam.w ? (w.f[ME].ground ? 6 : 11) : 2.2));
      const H0 = cam.w / asp, me = a || cam["b" + ME], neu = !duo && w.f[ME].st === "spawn";
      let tx = (x0 + x1) / 2, ty = bot;
      if (me) {                              // passt nicht alles? Dann geht die eigene Figur vor
        tx = clamp(tx, me.x1 - cam.w / 2, Math.max(me.x1 - cam.w / 2, me.x0 + cam.w / 2));
        ty = clamp(ty, me.bot, Math.max(me.bot, me.top + H0 * (1 - low)));
      }
      // Querformat: Daumen liegen auf dem Bild. Am Kartenrand schaut die Kamera weiter hinaus, damit dort nichts verdeckt ist.
      tx = clamp(tx + cam.w * inR * 0.12, cam.w * (0.5 - inL), Math.max(cam.w * (0.5 - inL), MAP.w - cam.w * (0.5 - inR)));
      const ex = tx - cam.x, ey = ty - cam.y, soft = (d, z) => Math.sign(d) * Math.max(0, Math.abs(d) - z);
      cam.x += soft(ex, 10) * Math.min(1, dt * (neu ? 11 : 5.5)); cam.y += soft(ey, 6) * Math.min(1, dt * (neu ? 11 : 5.5));
      if (me && !neu) {                              // Sicherheitsnetz: nie aus dem Bild laufen
        const lo = me.px - cam.w * (0.5 - inR * 0.8) + 40, hi = me.px + cam.w * (0.5 - inL * 0.8) - 40;
        cam.x = clamp(cam.x, lo, hi);
        const f = w.f[ME], LP = !f.ground && f.st !== "bound" && f.st !== "dead" && f.st !== "spawn" ? SIM.land(w, ME) : null, L = LP && LP.x;
        if (L !== null) { const over = Math.max(0, L + 40 - cam.x - cam.w / 2) - Math.max(0, cam.x - cam.w / 2 - L + 40); cam.x = clamp(cam.x + over * Math.min(1, dt * 14), lo, hi); cam.y += Math.max(0, Math.min(LP.y, 20) - cam.y - H0 * low * 0.7) * Math.min(1, dt * 14); }
        cam.y = clamp(cam.y, me.py - H0 * low * 0.55, me.py - 104 + H0 * (1 - low));
      }
    }
    cam.punch *= Math.exp(-dt * (w.freeze ? 1.5 : 7)); cam.zoom *= Math.exp(-dt * (w.freeze ? 1.5 : 7)); cam.shake *= Math.exp(-dt * 11);
    const force = calm ? 0 : WUCHT, z = 1 + cam.punch * 0.17 * force, W = cam.w / z, hgt = W / asp;
    let x = lerp(cam.x, cam.px, clamp(cam.zoom * 0.28 * force, 0, 0.45)), y = cam.y + hgt * low - hgt;
    x += (Math.random() - 0.5) * cam.shake * force; y += (Math.random() - 0.5) * cam.shake * force;
    return { x: clamp(x, W * (0.5 - inL), Math.max(W * (0.5 - inL), MAP.w - W * (0.5 - inR))), y, w: W, h: hgt };
  }
  /* Landemarke: hier kommst du runter. Rot = Loch! */
  function mark(i, t) {
    const f = w.f[i]; if (f.ground || f.st === "dead" || f.st === "bound" || f.st === "spawn") return;
    const L = SIM.land(w, i); if (Math.abs(L.x - f.x) < 20 && !L.pit) return;
    const c = L.pit ? "#ff3b30" : "#ffffff", s = 1 + Math.sin(t * 14) * 0.08;
    g.lineWidth = L.pit ? 5 : 3.4; g.globalAlpha = L.pit ? 1 : 0.85;
    for (const [col, d] of [["#17353d", 2.6], [c, 0]]) { g.strokeStyle = col; g.lineWidth = (L.pit ? 4.6 : 3.2) + d; g.beginPath(); g.ellipse(L.x, L.y + 1, 25 * s, 6.5 * s, 0, 0, 7); g.stroke(); }
    if (L.pit) { g.font = "34px 'Wurm Lilita', Impact, sans-serif"; g.textAlign = "center"; g.lineJoin = "round"; g.lineWidth = 7; g.strokeStyle = "#17353d"; g.strokeText("!", L.x, -14); g.fillStyle = c; g.fillText("!", L.x, -14); }
    g.globalAlpha = 1;
  }
  /* Zu viert: kleiner Pfeil über der eigenen Figur, nach dem Einstieg kurz mit „Du“ */
  function ich(p, t) {
    const f = w.f[ME]; if (f.st === "dead" || f.st === "bound" || w.over) return; if (f.life !== duLife) { duLife = f.life; duT = t; }
    const y = p.y - (f.sh < 99 || f.tired ? 128 : 112) - Math.abs(Math.sin(t * 3)) * 4, s = team ? 1.7 : 1;      // im Team größer, weil der Partner dieselbe Farbe hat
    g.lineJoin = "round"; g.beginPath(); g.moveTo(p.x - 9 * s, y + 2 - 11 * s); g.lineTo(p.x + 9 * s, y + 2 - 11 * s); g.lineTo(p.x, y + 2); g.closePath(); g.lineWidth = 6; g.strokeStyle = "#17353d"; g.stroke(); g.fillStyle = "#fff"; g.fill();
    if (t - duT < 2) { g.font = "24px 'Wurm Lilita', Impact, sans-serif"; g.textAlign = "center"; g.lineWidth = 6; g.strokeText("Du", p.x, y - 5 - 11 * s); g.fillText("Du", p.x, y - 5 - 11 * s); }
  }
  const versteckt = (i) => w.pa.length > 0 && SIM.hinter(w, w.f[i].x, w.f[i].y) >= 0;      // steht hinter heilem Papier
  let duLife = -1, duT = 0;
  /* Riesenwelle im Anmarsch: blinkendes Schild an der Seite, von der sie kommt, solange sie nicht im Bild ist */
  function wogeWarnung(v, tk) {
    const Z = SIM.WOGE, p = tk % Z.per, q = SIM.woge(tk, MAP.w), warn = p > Z.per - Z.warn; if (!warn && !q || w.over) return; const d = q ? q.d : Math.floor(tk / Z.per) % 2 ? -1 : 1, x = q ? q.x : d > 0 ? 0 : MAP.w; if (q && (x - v.x) * d > -v.w / 2) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.save(); g.translate(d > 0 ? 40 : vw - 40, vh * (vw > vh ? 0.42 : 0.5)); const k = 1 + Math.sin(clock * 13) * (calm ? 0 : 0.09); g.scale(k * d, k); g.lineJoin = g.lineCap = "round"; g.beginPath(); g.moveTo(-24, -25); g.lineTo(12, -25); g.lineTo(34, 0); g.lineTo(12, 25); g.lineTo(-24, 25); g.closePath(); g.strokeStyle = "#17353d"; g.lineWidth = 9; g.stroke(); g.fillStyle = (clock * 5 | 0) % 2 ? "#ffd23e" : "#fff"; g.fill();
    g.strokeStyle = "#0f7f8c"; g.lineWidth = 5; for (const y of [-9, 6]) { g.beginPath(); g.moveTo(-17, y + 5); g.quadraticCurveTo(-9, y - 8, -1, y + 4); g.quadraticCurveTo(7, y + 11, 15, y); g.stroke(); } g.restore();
  }
  /* Gegner nicht im Bild: Kopf am Rand mit Pfeil */
  function pointer(i, v, pos, belegt) {
    const f = w.f[i]; if (f.st === "dead" || f.st === "spawn" && w.f.length > 2 || w.over) return;
    const k = v.w / vw, x = (pos[i].x - v.x + v.w / 2) / k, y = (pos[i].y - 45 - v.y) / k; if (x > 6 && x < vw - 6 && y > 0 && y < vh + 20) return;
    const cx = clamp(x, 36, vw - 36); let cy = clamp(y, 96, vh * (vw > vh ? 0.62 : 0.8)); for (let n = 0; n < 3; n++) for (const [bx, by] of belegt) if (Math.abs(bx - cx) < 50 && Math.abs(by - cy) < 52) cy = by + (cy > by || by < 150 ? 54 : -54);
    belegt.push([cx, cy]); const a = Math.atan2(y - cy, x - cx); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.save(); g.translate(cx, cy); g.save(); g.rotate(a); g.fillStyle = "#17353d"; g.beginPath(); g.moveTo(33, 0); g.lineTo(18, -15); g.lineTo(18, 15); g.fill(); g.restore(); FIGUR.circ(g, 0, 0, 24, "#17353d"); FIGUR.circ(g, 0, 0, 21, "#fff"); g.restore(); FIGUR.face(g, figs[i].ci, cx, cy + 3, 1.05, figs[i].hair);
  }
  /* Das Seil in der Luft: beim Wurf zur Schlinge, beim Schleudern stramm zum Gefangenen */
  function seil(pos, t) {
    w.f.forEach((f, i) => {
      if (f.wpn !== "lasso" || (f.st !== "cast" && f.st !== "swing")) return;
      const m = figs[i], hx = pos[i].x + m.face * m.hF.x, hy = pos[i].y + m.hF.y;
      if (f.st === "cast") {
        const x = pos[i].x + f.face * f.tip, y = pos[i].y - 50 + f.nk * f.tip, d = Math.abs(x - hx), out = f.t <= SIM.ROPE.out, pts = [];
        for (let k = 0; k <= 14; k++) { const q = k / 14; pts.push([lerp(hx, x - f.face * 20, q), lerp(hy, y, q) + Math.sin(q * 9 - t * 30) * (out ? 7 : 12) * Math.sin(q * 3.14) + (out ? 0 : Math.sin(q * 3.14) * 24)]); }
        FIGUR.rope(g, pts, 3.4); FIGUR.loop(g, x, y, Math.min(24, 8 + d * 0.12), out ? 15 : 7, f.face * 0.12, 3.6);
      } else if (f.sl) {
        const p = pos[f.sl.v], x = p.x, y = p.y - 42, sag = f.t < 9 ? 5 : 0, mx = (hx + x) / 2, my = (hy + y) / 2 + sag + Math.sin(t * 60) * 1.5;
        FIGUR.rope(g, [[hx, hy], [mx, my], [x, y]], 4);
        if (f.t < 40) { g.strokeStyle = "#fff"; g.globalAlpha = 0.8; g.lineWidth = 2.6; for (let k = 0; k < 3; k++) { const a = t * 9 + k * 2.1; g.beginPath(); g.moveTo(x + Math.cos(a) * 46, y + Math.sin(a) * 46); g.lineTo(x + Math.cos(a) * 60, y + Math.sin(a) * 60); g.stroke(); } g.globalAlpha = 1; }
      }
    });
  }
  /* Schockwelle: gebogene Wand aus Luft, wird nach hinten breiter und blasser */
  function welle(pos) {
    w.f.forEach((f, i) => {
      if (f.st !== "blast") return; const S = SIM.STOSS, y = pos[i].y - 44, m = figs[i];
      if (f.t < S.at) { const q = f.t / S.at, x = pos[i].x + m.face * 12; g.strokeStyle = "#8ff6ff"; g.lineWidth = 2.6; g.lineCap = "round"; g.globalAlpha = q; for (let k = 0; k < 7; k++) { const a = k * 0.9 + 0.3, r = 40 * (1 - q) + 13; g.beginPath(); g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.lineTo(x + Math.cos(a) * (r + 9), y + Math.sin(a) * (r + 9)); g.stroke(); } g.globalAlpha = 1; return; }
      const t = f.t - S.at + clamp(acc * 60, 0, 1) * (w.freeze ? 0 : 1), tip = Math.min(f.tip, S.range), end = S.range / S.speed, fade = t < end ? 1 : Math.max(0, 1 - (t - end) / 5); if (fade <= 0) return;
      g.save(); g.translate(pos[i].x, y); g.scale(f.face, 1); g.rotate(Math.atan(f.nk)); g.lineCap = "round";
      for (let k = 3; k >= 0; k--) { const x = tip - k * 21; if (x < 24) continue; const h = 17 + x * 0.17, b = 9 + x * 0.09; g.globalAlpha = fade * (1 - k * 0.23); for (const [c, q] of k ? [["#8ff6ff", 5 - k]] : [["#17353d", 14], ["#59d8f0", 9], ["#fff", 3.4]]) { g.strokeStyle = c; g.lineWidth = q; g.beginPath(); g.moveTo(x - b, -h); g.quadraticCurveTo(x + b, 0, x - b, h); g.stroke(); } }
      g.globalAlpha = fade * 0.16; g.fillStyle = "#8ff6ff"; g.beginPath(); g.moveTo(30, -10); g.lineTo(tip - 8, -17 - tip * 0.17); g.lineTo(tip + 6, 0); g.lineTo(tip - 8, 17 + tip * 0.17); g.lineTo(30, 10); g.fill(); g.restore(); g.globalAlpha = 1;
    });
  }
  /* Schild: zwei Platten vor der Figur, eine pro Treffer. Außerhalb des Blocks ein kleiner Balken. */
  function shield(i, p, t) {
    const f = w.f[i]; if (f.st === "dead" || f.st === "spawn" || f.st === "win") return;
    if (f.fx === "schild" && f.st !== "block") { g.globalAlpha = 0.28 + 0.12 * Math.sin(t * 5); g.strokeStyle = "#8fe0ff"; g.lineWidth = 3; g.beginPath(); g.ellipse(p.x, p.y - 44, 32, 50, 0, 0, 7); g.stroke(); g.globalAlpha = 1; }
    if (f.st === "block") {
      const weak = f.sh <= SIM.SHIELD.hit, fresh = f.t < 7 ? 1 - f.t / 7 : 0, wob = f.sh < 22 ? Math.sin(t * 40) * 2 : 0;
      g.save(); g.translate(p.x + wob, p.y - 43); g.scale(f.face, 1); g.lineCap = "round";
      [[-0.92, -0.08], [0.08, 0.92]].forEach(([a0, a1], n) => { const on = !(weak && n === 0); for (const [c, q] of on ? [["#17353d", 12], [weak ? "#ffb13d" : "#5ec8ff", 8], ["rgba(255,255,255,.85)", 2.4]] : [["rgba(23,53,61,.35)", 4]]) { g.strokeStyle = c; g.lineWidth = q; g.beginPath(); g.arc(-8, 0, 46 + (q < 3 ? 2 : 0), a0, a1); g.stroke(); } });
      if (fresh) { g.globalAlpha = fresh; g.strokeStyle = "#fff"; g.lineWidth = 5; g.beginPath(); g.arc(-8, 0, 56, -0.95, 0.95); g.stroke(); } g.restore();
    }
    if ((f.sh < 99 || f.tired) && f.fx !== "gnom") { const x = p.x - 21, y = p.y - 112; g.fillStyle = "#17353d"; g.beginPath(); g.roundRect(x - 3, y - 3, 48, 12, 6); g.fill(); g.fillStyle = f.tired ? "#ff5a3a" : f.sh <= 50 ? "#ffb13d" : "#5ec8ff"; g.beginPath(); g.roundRect(x, y, Math.max(4, 42 * f.sh / 100), 6, 3); g.fill(); g.fillStyle = "#17353d"; g.fillRect(x + 20, y, 2, 6); }
    if ((f.st === "down" && f.t < 46 && f.ground) || f.st === "break") for (let k = 0; k < 3; k++) { const a = t * 6 + k * 2.09, x = p.x + (f.st === "down" ? -f.face * 34 : 0) + Math.cos(a) * 21, y = p.y - (f.st === "down" ? 34 : 98) + Math.sin(a) * 6; g.fillStyle = "#17353d"; g.beginPath(); for (let n = 0; n < 10; n++) { const q = n % 2 ? 4 : 9, b = a + n * 0.628; g.lineTo(x + Math.cos(b) * q, y + Math.sin(b) * q); } g.fill(); FIGUR.circ(g, x, y, 3.6, "#ffe14d"); }
  }
  /* Wirkung des Zauberpilzes: rundes Zeichen neben dem Kopf, der Ring läuft in 8 Sekunden ab */
  const FX = { lahm: "#b497f0", traege: "#e6a867", schild: "#5ec8ff", gnom: "#ff8be9" };
  function wirkung(i, p, t) {
    const f = w.f[i]; if (!f.fx || f.st === "dead" || w.over) return; const knapp = f.fxT < 120 && (t * 6 | 0) % 2, klein = f.fx === "gnom", x = 0, y = 0, c = FX[f.fx];
    g.save(); g.translate(p.x - 36, p.y - (klein ? 84 : 98)); g.scale(1.35, 1.35); FIGUR.circ(g, x, y, 14.5, "#17353d"); g.strokeStyle = knapp ? "#fff" : c; g.lineWidth = 4; g.lineCap = "butt"; g.beginPath(); g.arc(x, y, 11.6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f.fxT / SIM.PILZ.dauer); g.stroke(); g.save(); g.translate(x, y); g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = 2; g.lineCap = g.lineJoin = "round"; g.beginPath();
    if (f.fx === "lahm") { g.arc(1.4, -0.6, 3.6, 0.4, 6.2); g.moveTo(-6, 4.4); g.lineTo(5.4, 4.4); g.moveTo(-6, 4.4); g.lineTo(-5.6, 0.4); g.moveTo(-5.6, 0.4); g.lineTo(-7.2, -2); g.stroke(); FIGUR.circ(g, 1.4, -0.6, 1.2, "#fff"); }      // Schnecke
    else if (f.fx === "traege") { g.moveTo(-4.4, -6); g.lineTo(4.4, -6); g.lineTo(-4.4, 6); g.lineTo(4.4, 6); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(-3, 5.4); g.lineTo(3, 5.4); g.lineTo(0, 1.6); g.fill(); }      // Sanduhr
    else if (f.fx === "schild") { g.moveTo(0, -6.4); g.lineTo(5.4, -4.2); g.quadraticCurveTo(5.4, 3.4, 0, 6.8); g.quadraticCurveTo(-5.4, 3.4, -5.4, -4.2); g.closePath(); g.fill(); }
    else { g.rotate(0.7); g.moveTo(0, -7.4); g.lineTo(4.6, 4.8); g.lineTo(-4.6, 4.8); g.closePath(); g.fill(); g.strokeStyle = "#17353d"; g.lineWidth = 1.5; g.beginPath(); g.moveTo(-2.6, 0); g.lineTo(2.4, -1.8); g.moveTo(-4, 3.6); g.lineTo(3.6, 1.4); g.stroke(); }
    g.restore(); g.restore();
  }
  /* Name über den anderen: beim Start und kurz nach dem Einstieg */
  function namensschild(i, p) {
    const f = w.f[i]; if (i === ME || f.st === "dead" || w.over || !(vorlauf > 0 || f.st === "spawn" || f.safe)) return;
    g.font = "19px 'Wurm Lilita', Impact, sans-serif"; g.textAlign = "center"; g.lineJoin = "round"; g.lineWidth = 5; g.strokeStyle = "#17353d"; g.strokeText(o.name(i), p.x, p.y - 106); g.fillStyle = FIGUR.COL[o.farben[i]].light; g.fillText(o.name(i), p.x, p.y - 106);
  }
  let last = 0, acc = 0, clock = 0, vorlauf = 1, zahl = 0, raf = 0, hakt = 0;
  function countdown() {               // 3, 2, 1, Los!
    const rest = startAt - o.uhr(); vorlauf = netz.now > 0 ? 0 : Math.max(0, rest);
    const z = vorlauf > 0 ? Math.min(3, Math.ceil(rest / 1100)) : 0; if (z === zahl) return; if (zahl && !z) { sound("room"); say(w.f[ME].x, w.f[ME].y - 150, "Los!", 1.8); } else if (z) sound("raise"); zahl = z;
    const e = $("zahl"); e.textContent = z || ""; e.classList.remove("an"); if (z) { void e.offsetWidth; e.classList.add("an"); }
  }
  function frame(now) {
    if (!aktiv) return; raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000 || 0.016), paused = menu && !netz.online && !ende; last = now;
    countdown();
    if (!paused) { clock += dt; if (vorlauf <= 0) { acc += dt * netz.rate; for (let n = 0; acc >= 1 / 60; n++) { acc -= 1 / 60; if (n < 7) tick(); } } else acc = 0; }
    const steht = !netz.ready || netz.stalled; hakt = steht ? hakt + dt : 0; $("warten").hidden = hakt < 0.5;
    const q = paused || steht ? 1 : acc * 60;
    const pos = w.f.map((f, i) => ({ x: lerp(prev[i].x, f.x, w.freeze ? 1 : q) + (schub[i]?.x || 0), y: lerp(prev[i].y, f.y, w.freeze ? 1 : q) + (schub[i]?.y || 0) }));
    if (!paused) w.f.forEach((f, i) => { if (f.st !== "dead") FIGUR.animate(figs[i], f, w.f[f.tg], H, dt, pos[i].x, pos[i].y, clock, w.freeze > 0 || f.fz > 0); });
    const extraAn = w.extra !== false, v = view(paused ? 0 : dt, pos), s = canvas.width / v.w;
    g.setTransform(s, 0, 0, s, -(v.x - v.w / 2) * s, -v.y * s);
    BUEHNE.back(g, v, clock, w.tick, w.pilz, w); BUEHNE.deck(g, v, clock, extraAn ? w.tick : 0); BUEHNE.sides(g, v);
    const tk = w.tick + (w.freeze ? 0 : q); if (MAP.woge && extraAn) BUEHNE.woge(g, v, clock, tk); if (MAP.quell && extraAn) BUEHNE.quellen(g, v, clock, tk); if (w.dr) BUEHNE.feuer(g, v, clock, w.dr);
    // Lasso-Wurf: Umgebung wird dunkel, Wurfbahn leuchtet
    const sw = wirft(), ernst = sw >= 0 && (w.f.length === 2 || sw === ME || w.f[sw].sl.v === ME); dim += ((ernst ? 1 : 0) - dim) * Math.min(1, dt * (sw >= 0 ? 9 : 7));
    if (dim > 0.02) { g.fillStyle = `rgba(12,8,46,${0.62 * dim})`; g.fillRect(v.x - v.w / 2 - 20, v.y - 20, v.w + 40, v.h + 40); }
    BUEHNE.drawBits(g, true);
    if (sw < 0 && ghost.length) ghost.splice(0, w.freeze ? 1 : 4);
    if (ghost.length > 2) { if (sw >= 0) ghostC = figs[w.f[sw].sl.v].c0; const c = ghostC; g.lineCap = g.lineJoin = "round"; for (const [col, q] of [[c.splat, 54], ["#fff", 20]]) for (let n = Math.max(1, ghost.length - 22); n < ghost.length; n++) { const k = (n - ghost.length + 23) / 23; g.globalAlpha = 0.5 * k; g.strokeStyle = col; g.lineWidth = q * k; g.beginPath(); g.moveTo(...ghost[n - 1]); g.lineTo(...ghost[n]); g.stroke(); } g.globalAlpha = 1; }
    for (const [i, f] of w.f.entries()) if (f.st === "swirl") {      // Wurfbereich: am Boden, im Sprung auf Höhe der Figur und in Wurfrichtung geneigt
      const o = w.f[f.tg], ahead = (o.x - f.x) * f.face, hit = ahead > SIM.ROPE.near && ahead < SIM.ROPE.far && Math.abs(o.y - f.y - f.nk * ahead) < 40, a = SIM.ROPE.near, b = SIM.ROPE.far, y = 0;
      g.save(); g.translate(pos[i].x, pos[i].y); g.scale(f.face, 1); g.rotate(Math.atan(f.nk));
      g.globalAlpha = hit ? 0.95 : 0.55; g.fillStyle = "#17353d"; g.beginPath(); g.roundRect(Math.min(a, b) - 3, y - 4, Math.abs(b - a) + 6, 14, 7); g.fill(); g.fillStyle = hit ? (i !== ME ? "#ff5a3a" : "#6dff9a") : "#fff"; g.beginPath(); g.roundRect(Math.min(a, b), y - 1, Math.abs(b - a), 8, 4); g.fill(); g.globalAlpha = 1; g.restore();
    }
    for (const e of w.swords) {
      g.save(); g.translate(e.x, e.y); const rest = e.st === "rest";
      if (e.wpn === "pfeil") { if (rest) { if (e.t > 120) g.globalAlpha = (150 - e.t) / 30; FIGUR.arrow(g, 2 * e.dir, 1, e.dir > 0 ? 0.95 : 2.2); } else FIGUR.arrow(g, 14 * e.dir, 0, e.st === "drop" ? e.a : Math.atan2(e.vy, e.vx)); }
      else if (e.wpn === "stoss") { if (rest) { FIGUR.glove(g, -7, -8, -0.5, 0, true); FIGUR.glove(g, 9, -8, 0.3, 0); } else { g.rotate(e.a); FIGUR.glove(g, -6, 3, 0.4, 0, true); FIGUR.glove(g, 6, -3, -0.3, 0); } }
      else if (e.wpn === "bogen") { g.scale(e.dir, 1); FIGUR.bow(g, 0, rest ? -7 : 0, rest ? 1.45 : e.a * e.dir, 0, false); }
      else if (e.wpn === "lasso") { if (rest) for (const q of [0, 1, 2]) FIGUR.loop(g, q * 2 - 2, -3 - q * 3, 17 - q * 2, 5, 0, 2.2); else { g.rotate(e.a); FIGUR.coil(g, 0, -10); } }
      else if (rest) { g.translate(-16 * e.dir, -4); g.scale(e.dir, 1); FIGUR.sword(g, 0, 0, 0.04); }
      else { g.scale(e.dir, 1); g.rotate(e.a * e.dir); FIGUR.sword(g, -17, 0, 0); }
      g.restore();
    }
    for (const [i, f] of w.f.entries()) if (f.st !== "dead") {
      const below = [...MAP.plats.map((p) => SIM.platAt(p, w.tick)), ...MAP.solids].filter((p) => f.x > p.x0 && f.x < p.x1 && SIM.top(p, f.x) >= f.y - 1).map((p) => SIM.top(p, f.x));
      if (!below.length && MAP.pits.some(([a, b]) => f.x > a && f.x < b)) continue;
      const sy = Math.min(0, ...below); FIGUR.oval(g, pos[i].x, sy + 2.5, 24 * clamp(1 - (sy - f.y) / 190, 0.35, 1), 4.4, 0, "rgba(20,20,70,.3)");
    }
    for (const r of rags) FIGUR.ragDraw(g, r);
    [...w.f.keys()].filter((i) => i !== ME).reverse().concat(ME).forEach((i) => { if ((w.f[i].st !== "dead" || gezeigt[i] < w.f[i].life) && !(w.f[i].st === "win" && w.mode === "rennen" && w.over.t > 40)) { if (w.f[i].safe && (clock * 16 | 0) % 2) g.globalAlpha = 0.55; FIGUR.drawLive(g, figs[i]); g.globalAlpha = 1; } });
    if (w.pa.length) {      // Papierwände: dahinter nur Schatten
      const da = (q) => pos.some((p, i) => p.x > q.x0 - 70 && p.x < q.x1 + 70 && Math.abs(p.y - q.y) < 160 && w.f[i].st !== "dead") || rags.some((r) => r.p.hip.x > q.x0 - 60 && r.p.hip.x < q.x1 + 60), lebt = (i) => w.f[i].st !== "dead" || gezeigt[i] < w.f[i].life;
      BUEHNE.papier(g, v, clock, w, da, (h) => { for (const r of rags) FIGUR.ragDraw(h, r); w.f.forEach((_, i) => { if (lebt(i)) FIGUR.drawLive(h, figs[i]); }); }, (h) => { if (lebt(ME)) FIGUR.drawLive(h, figs[ME]); }, figs[ME].c0.base);
    }
    if (MAP.woge && extraAn) BUEHNE.woge(g, v, clock, tk, true); if (MAP.quell && extraAn) BUEHNE.quellen(g, v, clock, tk, true); if (w.dr) BUEHNE.feuer(g, v, clock, w.dr, true);
    seil(pos, clock); welle(pos);
    w.f.forEach((f, i) => { if (i === ME || !versteckt(i)) shield(i, pos[i], clock); wirkung(i, pos[i], clock); });
    mark(ME, clock); if (w.f.length > 2 || vorlauf > 0 || versteckt(ME)) ich(pos[ME], clock); w.f.forEach((_, i) => namensschild(i, pos[i]));
    if (w.mode === "rennen") BUEHNE.wormFront(g);
    BUEHNE.drawBits(g, false); BUEHNE.front(g, v, clock); if (w.extra) BUEHNE.ball(g); if (w.lu.length) BUEHNE.luster(g, w, clock);
    for (const p of pops) {
      const k = Math.min(1, p.t / 6), y = p.y - p.t * 0.45; g.globalAlpha = p.t > 36 ? (48 - p.t) / 12 : 1;
      g.font = `${28 * p.k * (0.6 + 0.4 * k)}px 'Wurm Lilita', Impact, sans-serif`; g.textAlign = "center"; g.lineJoin = "round"; g.lineWidth = 7; g.strokeStyle = "#17353d";
      const rand = Math.max(0, v.w / 2 - g.measureText(p.text).width / 2 - 10), x = Math.abs(p.x - v.x) < v.w / 2 ? clamp(p.x, v.x - rand, v.x + rand) : p.x;      // am Bildrand ganz lesbar
      g.strokeText(p.text, x, y); g.fillStyle = "#fff"; g.fillText(p.text, x, y); g.globalAlpha = 1;
    }
    if (flash > 0.02) { g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = `rgba(255,255,255,${flash * (calm ? 0.25 : 0.7)})`; g.fillRect(0, 0, canvas.width, canvas.height); flash *= Math.exp(-dt * 13); }
    if (MAP.woge && extraAn) wogeWarnung(v, tk);
    { const belegt = []; for (let i = 0; i < w.f.length; i++) if (i !== ME) pointer(i, v, pos, belegt); }
    { const f = w.f[ME], b = $("bB"); b.style.setProperty("--sh", Math.round(f.sh) + "%"); b.classList.toggle("muede", f.tired); b.classList.toggle("zu", f.fx === "gnom");
      const a = $("bA"), o = w.f[f.tg], fist = !f.sword || f.wpn !== "degen" && Math.abs(o.x - f.x) < 56 && Math.abs(o.y - f.y) < 34 && o.st !== "dead" && (f.wpn !== "stoss" || o.st === "down"), name = f.fx === "gnom" ? "Bohren" : fist ? "Faust" : { degen: "Stechen", bogen: "Schießen", lasso: "Lasso", stoss: "Stoß" }[f.wpn];
      a.style.setProperty("--cd", Math.round(100 * (1 - f.cd / f.cdM)) + "%"); a.classList.toggle("warte", f.cd > 0); if (a.textContent !== name) a.textContent = name;
      const j = $("bJ"), up = !f.ground && f.wpn === "stoss" && f.sword && !f.dj && f.st === "free", kick = !up && !f.ground && !f.coy && !f.kicked && !f.cd && f.airT > 5 && f.st === "free" && f.fx !== "gnom"; j.classList.toggle("dash", up || kick); const jn = up ? "Dash" : kick ? "Kick" : "Sprung"; if (j.textContent !== jn) j.textContent = jn; }
  }
  /** Siegerbild – vom Kampf selbst oder vom Server (Host hat beendet) */
  function schluss(win) { if (ende) return; ende = true; loslassen(); root.classList.remove("menue"); root.classList.add("ende"); o.onEnde(win); }
  const sichtbar = () => { if (document.hidden) { loslassen(); TON.luft(false); } else TON.luft(true); };
  document.addEventListener("visibilitychange", sichtbar);
  const tippen = () => TON.unlock(); root.addEventListener("pointerdown", tippen);
  $("menu").onclick = () => menue();
  $("ton").onclick = () => { TON.set(!TON.on); o.onTon?.(TON.on); $("ton").classList.toggle("aus", !TON.on); }; $("ton").classList.toggle("aus", !TON.on);
  TON.unlock(); TON.luft(true); raf = requestAnimationFrame(frame);
  return {
    schluss, namen, frisur,
    get sicher() { return netz.C; },
    /** nur für Tests und Vorschaubilder */
    get welt() { return w; }, get kamera() { return cam; },
    destroy() {
      aktiv = false; cancelAnimationFrame(raf); ro.disconnect(); feldWeg(); TON.aus(); BUEHNE.frei(); canvas.width = canvas.height = 0;
      removeEventListener("keydown", onDown); removeEventListener("keyup", onUp); removeEventListener("blur", loslassen); document.removeEventListener("visibilitychange", sichtbar);
    },
  };
}
