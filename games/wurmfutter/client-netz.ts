/**
 * „StöffStöff“ – Netz-Teil: Alle Browser rechnen denselben Kampf (Rollback).
 *
 * Jeder Browser hält zwei Welten:
 *   sicher (`C`, Schritt `tc`) – nur mit endgültigen Tasten gerechnet, überall exakt gleich
 *   jetzt  (`P`, Schritt `now`) – sofort weitergerechnet; fehlende Tasten der anderen werden
 *                                 geraten („hält, was zuletzt gedrückt war“)
 * Kommt eine Taste an, die anders war als geraten, wird `jetzt` ab `sicher` neu gerechnet.
 * So reagiert die eigene Figur sofort, egal wie langsam das Netz ist.
 *
 * Der Taktgeber (`leader`) bestimmt die endgültigen Tasten: Er wartet höchstens LATE Schritte
 * auf jemanden, danach gilt das Geratene. Niemand hängt also, nur weil ein anderer hängt.
 * Er steuert auch die Bots und springt für Leute ein, die weg sind. Fällt er selbst aus,
 * übernimmt ein anderer Browser (Zug `lead`, neue `epoch`) mit seiner sicheren Welt.
 *
 * Kein DOM, keine Uhr – wird in tests/wurmfutter.test.ts mit künstlicher Verzögerung geprüft.
 */

/** Was von der Kampf-Welt hier gebraucht wird (Rest siehe logic.ts) */
export interface World {
  ev: GameEv[];
  f: { x: number; y: number; life: number }[];
  over: unknown;
}
export interface GameEv {
  k: string;
  v?: number;
  x?: number;
}

export interface NetOptions {
  /** eigene Figur */
  me: number;
  step(w: World, inputs: number[]): void;
  /** Bot für eine Figur (nur beim Taktgeber gerufen) */
  bot(slot: number): (w: World) => number;
  /** Nachricht verschicken: an alle oder nur an die Figur `to` */
  send(msg: object, to?: number): void;
  /** Taktgeber werden bzw. abgeben */
  claim(epoch: number): void;
}

/** Eigene Tasten gelten 2 Schritte (33 ms) später – so lange haben sie Zeit, bei den anderen anzukommen */
const DELAY = 2;
/** Bots drücken im Voraus, damit niemand ihre Tasten raten muss */
const BOT_DELAY = 5;
/** So lange wartet der Taktgeber auf Tasten (200 ms) */
const LATE = 12;
/** Weiter rechnet niemand ohne Bestätigung voraus (750 ms) */
const MAX_AHEAD = 45;
/** Mindestens so oft wird gesendet (15×/s), bei Tastenwechsel sofort */
const HEART = 4;
/** So lange stumm → ein Bot übernimmt (1,5 s) */
const AWAY = 90;
/** Taktgeber so lange stumm → ein anderer übernimmt (2,5 s) */
const SILENT = 150;
const HASH_EVERY = 120;
const CHUNK = 1500;
/** Tasten sind 7 Bit, übertragen als zwei Hex-Ziffern */
const hex = (n: number) => (n & 127).toString(16).padStart(2, "0");

/** Diese Ereignisse hängen vom Gegner ab: erst zeigen, wenn sie feststehen (sonst stirbt jemand „aus Versehen“) */
const WAIT = new Set(["kill", "knock", "clash", "parry", "block", "break", "catch", "fling", "crash", "slam", "over", "room", "pilz", "prall", "wach", "riss"]);

export const clone = <T>(v: T): T => {
  if (v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map(clone) as T;
  const o: Record<string, unknown> = {};
  for (const k in v) o[k] = clone(v[k]);
  return o as T;
};

function hashOf(w: World): number {
  const s = JSON.stringify(w);
  let a = 2166136261;
  for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 16777619);
  return a >>> 0;
}

const int = (v: unknown, min = 0, max = 1e9): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export class Netz {
  C: World;
  P: World;
  tc = 0;
  now = 0;
  epoch = 1;
  leader: number;
  /** false = Welt fehlt noch (Seite neu geladen) und wird bei den anderen geholt */
  ready: boolean;
  /** Positionen einen Schritt vor `jetzt` (für weiche Bewegung zwischen den Schritten) */
  prev: { x: number; y: number; life: number }[] = [];
  /** Statistik für Tests */
  stats = { resims: 0, steps: 0, desync: 0, states: 0 };

  private readonly n: number;
  /** Figur wird von einem anderen Menschen gesteuert (und ist verbunden) */
  private human: boolean[];
  private raw: Map<number, number>[];
  private known: number[];
  private last: number[];
  private fin = new Map<number, number[]>();
  private used = new Map<number, number[]>();
  private events = new Map<number, GameEv[]>();
  private shown: { k: string; v: number; x: number; t: number }[] = [];
  private bots: (((w: World) => number) | null)[];
  private heard: number[];
  private adv: number[];
  private out: string[] = [];
  private outFrom = 1;
  private sentTo = 0;
  private botSent: number[];
  private lastSend = -99;
  private lastKey = 0;
  private dirty = false;
  private asked = -999;
  private clock = 0;
  private claimed = -999;
  private hashes = new Map<number, number>();
  private leadHash = new Map<number, number>();
  private cut = 0;
  private parts: { id: number; d: string[]; have: number } | null = null;
  private stateId = 0;
  private theirAdv = 0;

  constructor(
    world: World,
    private readonly o: NetOptions,
    leader: number,
    human: boolean[],
    ready = true,
  ) {
    this.C = world;
    this.P = clone(world);
    this.n = world.f.length;
    this.leader = leader;
    this.human = [...human];
    this.ready = ready;
    const fill = <T>(v: T) => Array.from({ length: this.n }, () => v);
    this.raw = Array.from({ length: this.n }, () => new Map());
    this.known = fill(0);
    this.last = fill(0);
    this.bots = fill<((w: World) => number) | null>(null);
    this.heard = fill(0);
    this.adv = fill(0);
    this.botSent = fill(0);
    this.keepPrev();
  }

  get leading(): boolean {
    return this.leader === this.o.me;
  }
  /** Spielt gerade noch ein anderer Mensch mit? Sonst wird nichts gesendet. */
  get online(): boolean {
    return this.human.some((h, i) => h && i !== this.o.me);
  }
  /** Schritte seit dem letzten Lebenszeichen des Taktgebers */
  get silent(): number {
    if (this.leading) return 0;
    return this.human[this.leader] ? this.clock - this.heard[this.leader] : SILENT * 2; // laut Server gar nicht mehr verbunden
  }
  /** Bild steht, weil zu lange keine Bestätigung kam */
  get stalled(): boolean {
    return !this.leading && this.now - this.tc >= MAX_AHEAD;
  }
  /** Tempo, mit dem die Uhr laufen soll, damit alle im selben Schritt sind */
  get rate(): number {
    if (this.leading || !this.online) return 1;
    const off = (this.adv[this.leader] - this.theirAdv) / 2;
    return Math.abs(off) < 0.75 ? 1 : 1 - Math.max(-0.08, Math.min(0.08, off * 0.02));
  }

  /** Wer ist (noch) ein Mensch und verbunden? */
  setHumans(human: boolean[]): void {
    human.forEach((h, i) => {
      if (h && !this.human[i]) this.heard[i] = this.clock;
    });
    this.human = [...human];
  }

  /** Neuer Taktgeber laut Server */
  setLeader(leader: number, epoch: number): void {
    if (epoch === this.epoch && leader === this.leader) return;
    this.epoch = epoch;
    this.leader = leader;
    this.heard = this.heard.map(() => this.clock);
    this.parts = null;
    this.out = [];
    this.outFrom = this.tc + 1;
    this.leadHash.clear();
    this.theirAdv = this.adv[leader];
    if (this.leading && this.ready) {
      this.fin.clear();
      this.sendState();
    }
    // Die anderen bekommen gleich die Welt des neuen Taktgebers; kommt sie nicht, fragt tick() nach.
  }

  /** Niemand hat die Welt mehr (alle neu geladen): mit dieser hier weitermachen */
  adoptFresh(world: World): void {
    this.setWorld(world, 0, 0);
    this.ready = true;
    if (this.leading && this.online) this.sendState();
  }

  /** Partie ist auf dem Server vorbei: allein zu Ende rechnen (Siegesfeier) */
  detach(): void {
    this.human = this.human.map(() => false);
    this.leader = this.o.me;
    this.out = [];
  }

  // ---------------------------------------------------------------- ein Schritt

  /** Einen Schritt weiter. Liefert die Ereignisse, die jetzt gezeigt werden sollen. */
  tick(key: number): GameEv[] {
    this.clock++;
    if (!this.ready) {
      this.ask();
      return [];
    }
    const me = this.o.me;
    const next = this.now + 1;
    const wait = this.stalled;
    if (!wait) this.put(me, next + (this.online ? DELAY : 0), key & 127);
    if (this.leading) {
      if (!wait) this.runBots(next);
      this.confirm();
    } else {
      this.advance();
      if (this.silent > SILENT + me * 25 && this.clock - this.claimed > 90) {
        this.claimed = this.clock;
        this.o.claim(this.epoch);
      }
    }
    if (this.dirty) this.redo();
    if (!wait && this.now < next) {
      this.keepPrev();
      this.simulate(next);
      this.now = next;
    }
    if (this.online) this.flush(key & 127);
    this.prune();
    return this.collect();
  }

  private keepPrev(): void {
    this.prev = this.P.f.map((f) => ({ x: f.x, y: f.y, life: f.life }));
  }

  private predict(slot: number, t: number): number {
    return this.raw[slot].get(t) ?? this.last[slot];
  }

  /** Taste einer Figur ab Schritt `t` eintragen; Lücken davor gelten als „weiter gehalten“ */
  private put(slot: number, t: number, key: number): void {
    for (let i = Math.max(this.known[slot] + 1, this.tc + 1, t - 120); i < t; i++) this.set(slot, i, this.last[slot]);
    this.set(slot, t, key);
    if (t >= this.known[slot]) {
      this.known[slot] = t;
      this.last[slot] = key;
    }
  }
  private set(slot: number, t: number, key: number): void {
    if (t <= this.tc) return;
    this.raw[slot].set(t, key);
    const u = this.used.get(t);
    if (u && t <= this.now && u[slot] !== key) this.dirty = true;
  }

  private simulate(t: number): void {
    const inputs = this.fin.get(t) ?? Array.from({ length: this.n }, (_, i) => this.predict(i, t));
    this.used.set(t, inputs);
    this.o.step(this.P, inputs);
    this.events.set(t, this.P.ev);
    this.stats.steps++;
  }

  /** `jetzt` ab `sicher` neu rechnen */
  private redo(): void {
    this.dirty = false;
    this.stats.resims++;
    this.P = clone(this.C);
    if (this.now < this.tc) this.now = this.tc;
    this.keepPrev();
    for (let t = this.tc + 1; t <= this.now; t++) {
      if (t === this.now) this.keepPrev();
      this.simulate(t);
    }
  }

  /** Einen Schritt endgültig machen */
  private settle(t: number, inputs: number[]): void {
    const u = this.used.get(t);
    if (!u || u.some((v, i) => v !== inputs[i])) this.dirty = true;
    this.o.step(this.C, inputs);
    this.tc = t;
    if (t > this.now) this.events.set(t, this.C.ev);
    if (t % HASH_EVERY === 0) {
      this.hashes.set(t, hashOf(this.C));
      this.compare(t);
    }
  }

  /** Taktgeber: Tasten festlegen, sobald alle da sind oder die Wartezeit um ist */
  private confirm(): void {
    while (this.tc < this.now) {
      const t = this.tc + 1;
      const all = this.human.every((h, i) => !h || i === this.o.me || this.away(i) || this.known[i] >= t);
      if (!all && t > this.now - LATE) break;
      const inputs = Array.from({ length: this.n }, (_, i) => this.predict(i, t));
      this.out.push(inputs.map(hex).join(""));
      this.settle(t, inputs);
    }
  }

  /** Mitspieler: bestätigte Schritte nachrechnen */
  private advance(): void {
    for (let inputs = this.fin.get(this.tc + 1); inputs; inputs = this.fin.get(this.tc + 1)) this.settle(this.tc + 1, inputs);
  }

  private away(i: number): boolean {
    return this.clock - this.heard[i] > AWAY;
  }

  private runBots(next: number): void {
    for (let i = 0; i < this.n; i++) {
      if (i === this.o.me || (this.human[i] && !this.away(i))) {
        this.bots[i] = null;
        continue;
      }
      const b = (this.bots[i] ??= this.o.bot(i));
      this.put(i, next + (this.online ? BOT_DELAY : 0), b(this.P) & 127);
    }
  }

  // ---------------------------------------------------------------- Ereignisse

  /** Bis zu diesem Schritt kennen wir alle Tasten */
  private sure(): number {
    let s = this.now;
    for (let i = 0; i < this.n; i++) if (i !== this.o.me) s = Math.min(s, this.known[i]);
    return Math.max(s, this.tc, this.now - 6);
  }

  private collect(): GameEv[] {
    const list: GameEv[] = [];
    const sure = this.sure();
    for (let t = Math.max(this.cut + 1, this.now - 30); t <= this.now; t++) {
      for (const e of this.events.get(t) ?? []) {
        if (t > sure && WAIT.has(e.k)) continue;
        const v = e.v ?? -1;
        const x = e.x ?? 0;
        // Nach dem Neurechnen kommt dasselbe Ereignis oft leicht verschoben noch einmal → nur einmal zeigen
        if (this.shown.some((s) => s.k === e.k && s.v === v && Math.abs(s.t - t) <= (this.online ? 10 : 0) && Math.abs(s.x - x) < 90)) continue;
        this.shown.push({ k: e.k, v, x, t });
        list.push(e);
      }
    }
    return list;
  }

  private prune(): void {
    if (this.now % 30) return;
    const old = this.tc - 5;
    for (const m of [this.fin, this.used, ...this.raw] as Map<number, unknown>[]) for (const t of m.keys()) if (t < old) m.delete(t);
    for (const t of this.events.keys()) if (t < this.now - 60) this.events.delete(t);
    for (const m of [this.hashes, this.leadHash]) for (const t of m.keys()) if (t < this.tc - 900) m.delete(t);
    this.shown = this.shown.filter((s) => s.t > this.now - 60);
  }

  // ---------------------------------------------------------------- senden

  private run(slot: number, from: number, to: number): [number, number, string] {
    let s = "";
    for (let t = from; t <= to; t++) s += hex(this.predict(slot, t));
    return [slot, from, s];
  }

  private flush(key: number): void {
    const quick = key !== this.lastKey;
    if (!quick && this.clock - this.lastSend < HEART) return;
    this.lastKey = key;
    this.lastSend = this.clock;
    const me = this.o.me;
    const to = this.known[me];
    const from = Math.max(this.sentTo + 1, to - 60);
    const i: [number, number, string][] = to >= from ? [this.run(me, from, to)] : [];
    this.sentTo = to;
    const msg: Record<string, unknown> = { t: "i", e: this.epoch, n: this.now, i };
    if (this.leading) {
      for (let s = 0; s < this.n; s++) {
        if (!this.bots[s]) {
          this.botSent[s] = this.known[s];
          continue;
        }
        const a = Math.max(this.botSent[s] + 1, this.known[s] - 60, this.tc + 1);
        if (this.known[s] >= a) i.push(this.run(s, a, this.known[s]));
        this.botSent[s] = this.known[s];
      }
      if (this.out.length) {
        msg.c = this.outFrom;
        msg.f = this.out.join("");
        this.outFrom += this.out.length;
        this.out = [];
      }
      msg.a = this.adv.map((v) => Math.round(v * 10) / 10);
      const h = Math.floor(this.tc / HASH_EVERY) * HASH_EVERY;
      const hash = this.hashes.get(h);
      if (hash !== undefined) msg.h = [h, hash];
    } else msg.a = this.adv[this.leader];
    this.o.send(msg);
  }

  /** Komplette sichere Welt verschicken, in Stücken (Relay-Nachrichten sind auf 4 KB begrenzt) */
  private sendState(to?: number): void {
    // Anführungszeichen tauschen: In der verschachtelten Nachricht würde sonst jedes doppelt zählen
    const text = JSON.stringify(this.C).replaceAll('"', "'");
    const id = ++this.stateId;
    const m = Math.ceil(text.length / CHUNK);
    // Alles, was schon bestätigt, aber noch nicht verschickt ist, steckt in der Welt mit drin.
    // Für die anderen muss es trotzdem raus – deshalb erst die offenen Schritte senden.
    if (this.leading && this.out.length) {
      this.o.send({ t: "i", e: this.epoch, n: this.now, i: [], c: this.outFrom, f: this.out.join(""), a: this.adv });
      this.outFrom += this.out.length;
      this.out = [];
    }
    for (let p = 0; p < m; p++) this.o.send({ t: "s", e: this.epoch, id, p, m, k: this.tc, n: this.now, d: text.slice(p * CHUNK, (p + 1) * CHUNK) }, to);
  }

  /** Welt anfordern (höchstens 2×/s) */
  private ask(): void {
    if (this.clock - this.asked < 30) return;
    this.asked = this.clock;
    this.o.send({ t: "q", e: this.epoch }, this.leading ? undefined : this.leader);
  }

  // ---------------------------------------------------------------- empfangen (alles ungeprüft!)

  receive(from: number, data: unknown): void {
    if (!data || typeof data !== "object" || from === this.o.me || !int(from, 0, this.n - 1)) return;
    const m = data as Record<string, unknown>;
    if (m.e !== this.epoch) return;
    this.heard[from] = this.clock;
    if (m.t === "q") {
      if (this.ready) this.sendState(from);
      return;
    }
    if (!int(m.n)) return;
    if (m.t === "s") return this.receiveState(from, m);
    if (m.t !== "i" || !this.ready) return;

    // Uhren abgleichen: Wie weit bin ich dem anderen voraus?
    const adv = this.now - m.n;
    this.adv[from] = Math.abs(adv - this.adv[from]) > 20 ? adv : this.adv[from] * 0.9 + adv * 0.1;

    if (Array.isArray(m.i)) {
      for (const r of m.i as unknown[]) {
        if (!Array.isArray(r) || !int(r[0], 0, this.n - 1) || !int(r[1], 1) || typeof r[2] !== "string") continue;
        const slot = r[0];
        if (slot !== from && (from !== this.leader || slot === this.o.me)) continue;
        if (r[1] > this.now + 200 || r[2].length > 400) continue;
        for (let k = 0; k * 2 + 1 < r[2].length; k++) this.put(slot, r[1] + k, (parseInt(r[2].slice(k * 2, k * 2 + 2), 16) || 0) & 127);
      }
    }
    if (from !== this.leader) return;

    if (Array.isArray(m.a) && typeof m.a[this.o.me] === "number") this.theirAdv = m.a[this.o.me] as number;
    if (int(m.c, 1) && typeof m.f === "string") {
      const w = this.n * 2;
      let newest = this.tc;
      for (const t of this.fin.keys()) newest = Math.max(newest, t);
      if (m.c > newest + 1) return this.ask(); // Lücke (Verbindung war weg) → Welt neu holen
      for (let k = 0; (k + 1) * w <= m.f.length; k++) {
        const t = m.c + k;
        if (t <= this.tc) continue;
        const inputs = Array.from({ length: this.n }, (_, i) => (parseInt((m.f as string).slice(k * w + i * 2, k * w + i * 2 + 2), 16) || 0) & 127);
        this.fin.set(t, inputs);
        const u = this.used.get(t);
        if (u && u.some((v, i) => v !== inputs[i])) this.dirty = true;
      }
    }
    if (Array.isArray(m.h) && int(m.h[0]) && typeof m.h[1] === "number") {
      this.leadHash.set(m.h[0], m.h[1]);
      this.compare(m.h[0]);
    }
    // Weit auseinander (Handy war kurz eingefroren) → springen statt schleichen
    const off = (this.adv[from] - this.theirAdv) / 2;
    if (off < -25 && this.now < this.tc + MAX_AHEAD) {
      for (let k = Math.min(-Math.round(off), MAX_AHEAD); k > 0; k--) {
        const t = this.now + 1;
        this.put(this.o.me, t + DELAY, this.last[this.o.me]);
        this.simulate(t);
        this.now = t;
      }
      this.adv[from] -= off;
    }
  }

  /** Rechnen wir noch dasselbe? Sonst Welt neu holen. */
  private compare(t: number): void {
    if (this.leading) return;
    const a = this.hashes.get(t);
    const b = this.leadHash.get(t);
    if (a === undefined || b === undefined || a === b) return;
    this.stats.desync++;
    this.ask();
  }

  private receiveState(from: number, m: Record<string, unknown>): void {
    // Vom Taktgeber – oder, wenn ich selbst Taktgeber bin und meine Welt verloren habe, von irgendwem
    if (this.leading ? this.ready : from !== this.leader) return;
    if (!int(m.id) || !int(m.m, 1, 40) || !int(m.p, 0, m.m - 1) || !int(m.k) || typeof m.d !== "string") return;
    if (!this.parts || this.parts.id !== m.id * 10 + from) this.parts = { id: m.id * 10 + from, d: [], have: 0 };
    if (this.parts.d[m.p] === undefined) this.parts.have++;
    this.parts.d[m.p] = m.d;
    if (this.parts.have < m.m) return;
    let w: World;
    try {
      w = JSON.parse(this.parts.d.join("").replaceAll("'", '"')) as World;
      if (!Array.isArray(w.f) || w.f.length !== this.n) return;
    } catch {
      return;
    } finally {
      this.parts = null;
    }
    this.stats.states++;
    this.setWorld(w, m.k, Math.min(m.n as number, m.k + MAX_AHEAD));
    if (this.leading) {
      this.ready = true;
      this.sendState();
    }
    this.ready = true;
  }

  private setWorld(w: World, tc: number, now: number): void {
    this.C = w;
    this.tc = tc;
    this.now = Math.max(now, tc);
    this.fin.clear();
    this.used.clear();
    this.events.clear();
    this.hashes.clear();
    this.leadHash.clear();
    this.raw.forEach((r) => r.clear());
    this.known = this.known.map(() => tc);
    this.last = this.last.map(() => 0);
    this.botSent = this.botSent.map(() => tc);
    this.adv = this.adv.map(() => 0);
    this.theirAdv = 0;
    this.sentTo = this.now;
    this.out = [];
    this.outFrom = tc + 1;
    this.shown = [];
    this.redo();
    this.cut = this.now; // was vorher passiert ist, wird nicht mehr abgespielt
  }
}
