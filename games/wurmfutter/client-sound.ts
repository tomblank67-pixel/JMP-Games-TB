// @ts-nocheck – Klang-Code aus dem Prototyp
/*
 * Klang. Alles liegt in einer Datei (klang.mp3): gemischt aus freien Aufnahmen (CC0) von
 * Kenney, OpenGameArt, Freesound, Ben Burnes und dem SFX Kit von Wyzowl.
 * Vorn sitzt ein kurzer Knack als Marke. So stimmt der Anfang jedes Ausschnitts, egal wie viel
 * Stille der Browser beim Entpacken davorsetzt.
 */
export const TON = (() => {
  // Ausschnitte: Name -> [[Start ab Marke, Länge], ...] in Sekunden
  const K = {
    swish:[[0.25399,0.26],[0.58399,0.26],[0.91399,0.26],[1.24399,0.1326],[1.4466,0.26]],
    clash:[[1.7766,0.3298],[2.17639,0.2928],[2.53921,0.3294],[2.93864,0.3042],[3.31281,0.3118]],
    disarm:[[3.6946,0.471],[4.23556,0.456]],
    clink:[[4.76156,0.2048],[5.03637,0.3135],[5.41986,0.2808]],
    throw:[[5.77066,0.3904],[6.23104,0.3868]],
    kill:[[6.68787,0.4378],[7.19567,0.4676],[7.73329,0.4696],[8.27286,0.4792]],
    splat:[[8.82204,0.3],[9.19204,0.3],[9.56204,0.3],[9.93204,0.3]],
    knock:[[10.30204,0.42],[10.79204,0.3199],[11.18197,0.42],[11.67197,0.374]],
    fly:[[12.11599,0.5],[12.68599,0.5]],
    jump:[[13.25599,0.2452],[13.57118,0.26],[13.90118,0.26]],
    land:[[14.23118,0.27],[14.57118,0.2699],[14.91111,0.27],[15.25111,0.2507]],
    flop:[[15.57186,0.2273],[15.86914,0.2476],[16.18673,0.26],[16.51673,0.26]],
    roll:[[16.84673,0.45],[17.36673,0.45]],
    dash:[[17.88673,0.42],[18.37673,0.42]],
    step_bad:[[18.86673,0.14],[19.07673,0.14],[19.28673,0.1367],[19.4934,0.1385],[19.70188,0.14]],
    step_bau:[[19.91188,0.15],[20.13188,0.15],[20.35188,0.15],[20.57188,0.15],[20.79188,0.15]],
    step_rennen:[[21.01188,0.15],[21.23188,0.15],[21.45188,0.15],[21.67188,0.15],[21.89188,0.15]],
    block:[[22.11188,0.3531],[22.53494,0.3555],[22.96043,0.36],[23.39043,0.3598]],
    break:[[23.8202,0.5072],[24.39741,0.4936]],
    raise:[[24.96104,0.1892],[25.2202,0.1884]],
    tired:[[25.47857,0.55]],
    shoot:[[26.09857,0.2911],[26.45968,0.2917],[26.82143,0.2902]],
    draw:[[27.18161,0.24],[27.49161,0.24]],
    stick:[[27.80161,0.1899],[28.06147,0.1893]],
    swirl:[[28.32079,0.26],[28.65079,0.26],[28.98079,0.26]],
    cast:[[29.31079,0.48],[29.86079,0.48]],
    catch:[[30.41079,0.641]],
    slam:[[31.12175,1.005]],
    crash:[[32.19678,0.5754],[32.84222,0.5579]],
    blast:[[33.47016,0.1913],[33.73145,0.1915]],
    wave:[[33.99297,0.5834],[34.64633,0.5834],[35.29977,0.5836]],
    fling:[[35.95333,0.491],[36.51435,0.4894]],
    splash:[[37.07376,1.1073],[38.25109,1.1073]],
    spring:[[39.42839,0.75],[40.24839,0.75]],
    pickup:[[41.06839,0.3537],[41.49204,0.311]],
    pop:[[41.87304,0.2],[42.14304,0.2],[42.41304,0.2]],
    spawn:[[42.68304,0.6]],
    room:[[43.35304,0.9961]],
    win:[[44.41914,3.3628]],
    happ:[[47.8519,2.5972]],
    step_all:[[50.51907,0.15],[50.73907,0.15],[50.95907,0.15],[51.17907,0.15],[51.39907,0.15]],
    drift:[[51.61907,0.9091],[52.59819,1.037]],
    step_kol:[[53.70519,0.15],[53.92519,0.15],[54.14519,0.1417],[54.35692,0.15],[54.57692,0.15]],
    jubel:[[54.79692,1.6619],[56.52884,1.6604],[58.25921,1.6737]],
    step_sch:[[60.00288,0.15],[60.22288,0.15],[60.44288,0.15],[60.66288,0.15],[60.88288,0.15]],
    kette:[[61.10288,0.6693],[61.84215,0.567]],
    luster:[[62.47916,1.1617]],
    winde:[[63.71091,1.0642]],
    stachel:[[64.8451,0.3777],[65.29279,0.3539]],
    wolf:[[65.71671,3.5567]],
    donner:[[69.34342,4.0]],
    luft_bad:[[73.5134,8.0]],
    luft_bau:[[81.7834,8.0]],
    luft_rennen:[[90.0534,8.0]],
    luft_all:[[98.3234,8.0]],
    luft_kol:[[106.5934,8.0]],
    luft_sch:[[114.8634,8.0]],
    step_geist:[[123.0334,0.1699],[123.27329,0.17],[123.51329,0.17],[123.75329,0.17],[123.99329,0.17]],
    glocke:[[124.23329,2.4987]],
    woge:[[126.80202,3.4375]],
    knarz:[[130.30948,1.3],[131.67948,1.3]],
    grollen:[[133.04948,3.0],[136.11948,3.0]],
    bruell:[[139.18948,3.4]],
    feuer:[[142.65948,2.4]],
    glut:[[145.12948,1.7661]],
    riss:[[146.96553,0.4519],[147.48739,0.4967]],
    papier:[[148.05406,0.5],[148.62406,0.5]],
    gong:[[149.19406,1.3314]],
    blubb:[[150.59542,1.2776],[151.94299,1.2312]],
    fontaene:[[153.2442,2.5609]],
    luft_geist:[[155.97506,8.0]],
    luft_drache:[[164.24506,8.0]],
    luft_samurai:[[172.51506,8.0]],
    luft_gold:[[180.78506,8.0]]
  };
  // Hexenwald: vorhandene Aufnahmen, neu verwendet
  Object.assign(K, { step_wald: K.step_kol, luft_wald: K.luft_sch, pilz: K.spring, zauber: K.drift, pilzda: K.pickup, bohr: K.winde, bohrflug: K.fling });
  // Neue Karten: Schritte auf Stein und Holz sind dieselben
  Object.assign(K, { step_drache: K.step_sch, step_samurai: K.step_geist, step_gold: K.step_sch });
  // Tonhöhe schwankt leicht, damit sich nichts zweimal gleich anhört
  const JIT = { step: 0.1, flop: 0.1, splat: 0.14, swish: 0.07, room: 0, win: 0, happ: 0, slam: 0.03, raise: 0.08, roll: 0.08, dash: 0.06 };
  const PAUSE = { step: 0.05, flop: 0.07, splat: 0.09, swirl: 0.1, jubel: 1.2, drift: 0.3, clink: 0.06 };   // Mindestabstand gleicher Klänge
  const HALL = { swish: 0.5, step: 0.6, raise: 0.5, draw: 0.3, win: 0.35, happ: 0.5, jubel: 0.35, wolf: 1.6, donner: 0.8, woge: 0.5, glocke: 0.8 };
  // Räume: Nachhall in Sekunden, Anteil, Helligkeit und wie laut die Luft im Hintergrund ist
  const RAUM = { bad: { t: 1.5, mix: 0.3, hz: 5200, luft: 0.1 }, bau: { t: 0.45, mix: 0.13, hz: 3400, luft: 0.11 }, rennen: { t: 0.8, mix: 0.18, hz: 3000, luft: 0.08 },
    all: { t: 0.5, mix: 0.16, hz: 1900, luft: 0.13 }, kol: { t: 0.9, mix: 0.14, hz: 3600, luft: 0.1 }, sch: { t: 2.6, mix: 0.34, hz: 3000, luft: 0.12 }, wald: { t: 1.7, mix: 0.24, hz: 2400, luft: 0.14 },
    geist: { t: 0.7, mix: 0.13, hz: 2600, luft: 0.16 }, drache: { t: 2.4, mix: 0.3, hz: 2200, luft: 0.15 }, samurai: { t: 0.8, mix: 0.14, hz: 3400, luft: 0.12 }, gold: { t: 1.9, mix: 0.27, hz: 2100, luft: 0.16 } };
  let ac = null, buf = null, null0 = 0, on = true, raum = "bad", M = null, bg = null, bgWill = false;
  const letzte = {}, zuletzt = {};

  // erst laden, wenn wirklich gespielt wird
  let lauf = null;
  const laden = () => (lauf ||= (async () => {
    for (let i = 0; i < 3; i++) try {
      const r = await fetch("/wurmfutter/klang.mp3"); if (!r.ok) throw 0;
      const daten = await r.arrayBuffer(), OC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      const b = await new Promise((ok, no) => { const p = new OC(1, 1, 44100).decodeAudioData(daten, ok, no); p?.catch?.(no); });
      const d = b.getChannelData(0); let m = 0; while (m < b.sampleRate && Math.abs(d[m]) < 0.45) m++;
      if (m >= b.sampleRate) throw 0;
      null0 = m / b.sampleRate; buf = b; luft(bgWill); return true;
    } catch { await new Promise((r) => setTimeout(r, 700 * (i + 1))); }
    lauf = null; return false;
  })());

  function hall(c, R) {          // Nachhall des Raums: abklingendes Rauschen, links und rechts verschieden
    const n = Math.round(R.t * c.sampleRate), b = c.createBuffer(2, n, c.sampleRate);
    for (let k = 0; k < 2; k++) { const d = b.getChannelData(k); let y = 0; for (let i = 0; i < n; i++) { const q = i / n, a = 0.75 - 0.55 * q; y += a * ((Math.random() * 2 - 1) - y); d[i] = y * Math.pow(1 - q, 3) * (i < 0.012 * c.sampleRate ? 0.15 : 1); } }
    return b;
  }
  function pult(c, ziel) {       // Mischpult: trocken + Hall -> Kompressor -> Ausgang
    const ein = c.createGain(), send = c.createGain(), con = c.createConvolver(), lp = c.createBiquadFilter(), hp = c.createBiquadFilter(), wet = c.createGain(), k = c.createDynamicsCompressor(), aus = c.createGain(), luft = c.createGain();
    lp.type = "lowpass"; hp.type = "highpass"; hp.frequency.value = 220;
    k.threshold.value = -6; k.ratio.value = 9; k.knee.value = 5; k.attack.value = 0.003; k.release.value = 0.16; aus.gain.value = 0.9;
    ein.connect(k); send.connect(hp); hp.connect(lp); lp.connect(con); con.connect(wet); wet.connect(k); k.connect(aus); luft.connect(aus); aus.connect(ziel);
    const m = { c, ein, send, luft, raum(id) { const R = RAUM[id]; con.buffer = hall(c, R); lp.frequency.value = R.hz; wet.gain.value = R.mix; luft.gain.value = R.luft; } };
    m.raum(raum); return m;
  }
  function stimme(m, n, x, wann, laut = 1) {
    const v = K[n] || K[n + "_" + raum]; if (!v || !buf) return;
    let i = Math.floor(Math.random() * v.length); if (v.length > 1 && i === letzte[n]) i = (i + 1) % v.length; letzte[n] = i;
    const c = m.c, s = c.createBufferSource(), g = c.createGain(), j = JIT[n] ?? 0.045; let e = g;
    s.buffer = buf; s.playbackRate.value = 1 + (Math.random() * 2 - 1) * j; g.gain.value = laut * (0.92 + Math.random() * 0.16); s.connect(g);
    if (x && c.createStereoPanner) { e = c.createStereoPanner(); e.pan.value = Math.max(-0.6, Math.min(0.6, x * 0.6)); g.connect(e); }
    e.connect(m.ein); const h = c.createGain(); h.gain.value = HALL[n] ?? 1; e.connect(h); h.connect(m.send);
    s.start(wann, null0 + v[i][0], v[i][1] + 0.01);
    if (n === "kill" || n === "slam") { const a = m.luft.gain, L = RAUM[raum].luft; a.cancelScheduledValues(wann); a.setValueAtTime(L * 0.15, wann); a.linearRampToValueAtTime(L, wann + 1.4); }   // kurz hält alles den Atem an
  }
  function unlock() {
    if (!on) return;
    try {
      if (!ac) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ac = new AC({ latencyHint: "interactive" }); M = pult(ac, ac.destination); }
      if (ac.state !== "running") ac.resume().then(() => luft(bgWill)).catch(() => {}); else if (bgWill && !bg) luft(true);
    } catch { ac = null; }
  }
  function luft(an) {            // leiser Raumklang als Schleife
    bgWill = an; if (bg && (!an || bg.id !== raum || !on)) { const s = bg.s; bg.g.gain.setTargetAtTime(0, ac.currentTime, 0.12); s.stop(ac.currentTime + 0.7); bg = null; }
    if (!an || !on || bg || !ac || !buf || ac.state !== "running") return;
    const v = K["luft_" + raum][0], s = ac.createBufferSource(), g = ac.createGain();
    s.buffer = buf; s.loop = true; s.loopStart = null0 + v[0]; s.loopEnd = null0 + v[0] + v[1]; g.gain.value = 0; g.gain.setTargetAtTime(1, ac.currentTime, 0.5);
    s.connect(g); g.connect(M.luft); s.start(0, s.loopStart); bg = { s, g, id: raum };
  }
  return {
    // x: Ort im Bild von -1 (links) bis 1 (rechts)
    play(n, x = 0, laut = 1) {
      try {
        if (!on || !ac || !buf || ac.state !== "running") return !on; const t = ac.currentTime;
        if (t - (zuletzt[n] ?? -1) < (PAUSE[n] ?? 0.02)) return true; zuletzt[n] = t; stimme(M, n, x, 0, laut); return true;
      } catch { /* Ton ist nie wichtig genug zum Abstürzen */ }
    },
    raum(id) { if (!RAUM[id] || id === raum) return; raum = id; if (M) M.raum(id); if (bg) luft(true); },
    luft: (an) => { try { luft(an); } catch { /* egal */ } },
    unlock, set(v) { on = v; if (v) unlock(); luft(bgWill); }, get on() { return on; }, laden,
    // Raum verlassen: Lautsprecher freigeben
    aus() { try { luft(false); ac?.close(); } catch { /* egal */ } ac = null; M = null; bg = null; },
  };
})();
