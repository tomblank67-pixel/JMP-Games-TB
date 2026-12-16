/**
 * Logik-Tests für „Unter aller Sau“ (games/sau/server.ts + rules.ts) und die Kiste-Regeln.
 *
 *   npm test
 */
import sau, { type Move, type State, type View } from "../games/sau/server";
import { CAPTIONS, PACK_CARDS, REACTIONS } from "../games/sau/cards";
import { CAPTION_EXTRA, HAND_SIZE, PACK_IDS, fillSentence, readPool, readSettings, textQuestion } from "../games/sau/rules";
import { blanksOf, cardError, cleanCardText, isMemeRef, memeImageError, memeUrl } from "../shared/kiste";
import type { GameContext } from "../games/types";

const tests: { name: string; fn: () => void }[] = [];
const test = (name: string, fn: () => void) => tests.push({ name, fn });

function assert(cond: unknown, msg = "Bedingung nicht erfüllt"): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(actual: T, expected: T, msg = "") {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg} erwartet ${e}, bekommen ${a}`);
}

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeMatch(playerCount = 4, opts: { seed?: number; carry?: unknown } = {}) {
  let clock = 1_000_000;
  const ctx: GameContext = {
    players: Array.from({ length: playerCount }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler${i + 1}`, seat: i })),
    random: seeded(opts.seed ?? 1),
    now: () => clock,
    hostId: "p1",
    carry: opts.carry ?? null,
  };
  let state: State = structuredClone(sau.setup(ctx));
  const m = {
    ctx,
    get state() {
      return state;
    },
    advance(ms: number) {
      clock += ms;
      const d = sau.nextDeadline!(state, ctx);
      if (d !== null && clock >= d) state = structuredClone(sau.onTimeout!(state, ctx));
    },
    move(pid: string, move: unknown): string | null {
      const err = sau.validateMove(state, pid, move, ctx);
      if (err) return err;
      state = structuredClone(sau.applyMove(state, pid, move as Move, ctx));
      return null;
    },
    ok(pid: string, move: unknown) {
      const err = m.move(pid, move);
      if (err) throw new Error(`Zug ${JSON.stringify(move)} von ${pid} abgelehnt: ${err}`);
    },
    view(pid: string): View {
      return sau.getView(state, pid, ctx);
    },
    /** Alle (außer Richter) legen die ersten passenden Karten */
    playAll() {
      for (const p of ctx.players) {
        if (state.phase !== "pick" || p.id === state.judge || state.subs[p.id]) continue;
        const v = m.view(p.id);
        const n = v.question && "blanks" in v.question ? Math.max(1, v.question.blanks) : 1;
        const usable = v.hand.filter((c) => !("meme" in c) || (n === 1 && v.question && !("meme" in v.question)));
        const ids = usable.slice(0, n).map((c) => c.id);
        const texts = usable.slice(0, n).map((c) => ("joker" in c ? "Joker-Text" : null));
        m.ok(p.id, { type: "play", ids, texts });
      }
    },
    revealAll() {
      while (state.phase === "reveal") m.ok("p1", { type: "next" });
    },
  };
  return m;
}

const POOL = {
  uploads: ["k:abcdefgh1234", "k:zyxwvuts9876"],
  imgflip: ["i:1bij.jpg", "i:30b1gx.png"],
  qs: ["Eigene Frage mit ___ drin", "Eigene Frage ohne Lücke?"],
  as: ["eigene Antwort eins", "eigene Antwort zwei"],
};

// ------------------------------------------------------------------ Katalog & Kiste

test("Katalog: jedes Paket hat Karten, Fragen haben höchstens 2 Lücken", () => {
  for (const id of PACK_IDS) {
    assert(PACK_CARDS[id].q.length >= 20, `${id}: zu wenig Fragen`);
    assert(PACK_CARDS[id].a.length >= 50, `${id}: zu wenig Antworten`);
    for (const q of PACK_CARDS[id].q) assert(blanksOf(q) <= 2 && cardError("q", cleanCardText(q)) === null, q);
    for (const a of PACK_CARDS[id].a) assert(cardError("a", cleanCardText(a)) === null && a.length <= 140, a);
  }
});

test("Kiste: Meme-Verweise und URLs", () => {
  assert(isMemeRef("k:abcdefgh1234"));
  assert(isMemeRef("i:1bij.jpg"));
  assert(!isMemeRef("i:../x.jpg"));
  assert(!isMemeRef("k:ab"));
  assert(!isMemeRef("http://evil"));
  eq(memeUrl("i:1bij.jpg"), "https://i.imgflip.com/1bij.jpg");
  eq(memeUrl("k:abcdefgh1234"), "/api/kiste/meme/abcdefgh1234");
});

test("Kiste: Bildprüfung", () => {
  assert(memeImageError("data:image/png;base64,AAAA") !== null);
  assert(memeImageError("data:text/html;base64,PGh0bWw+") !== null);
  const png = "data:image/png;base64,iVBORw0KGgo" + "A".repeat(61);
  eq(memeImageError(png), null);
  assert(memeImageError("data:image/jpeg;base64," + "iVBORw0KGgo" + "A".repeat(61)) !== null, "Typ passt nicht");
});

test("Kiste: Karten-Prüfung", () => {
  eq(cleanCardText("  Hallo\n  ______ Welt  "), "Hallo ___ Welt");
  assert(cardError("a", "Antwort mit ___") !== null);
  assert(cardError("q", "a ___ b ___ c ___") !== null);
  eq(cardError("q", "Was ___?"), null);
  assert(cardError("x", "Text") !== null);
});

test("Satz füllen", () => {
  eq(fillSentence(textQuestion("Ich trinke, um ___ zu vergessen."), [{ text: "Gefühle." }]), "Ich trinke, um Gefühle zu vergessen.");
  eq(fillSentence(textQuestion("Was ist schlimmer?"), [{ text: "Montag" }]), "Was ist schlimmer? Montag");
  eq(fillSentence(textQuestion("Erst ___, dann ___."), [{ text: "A" }, { text: "B" }]), "Erst A, dann B.");
});

test("Pool-Prüfung lehnt Unsinn ab", () => {
  assert(typeof readPool(POOL) !== "string");
  assert(typeof readPool({ ...POOL, uploads: ["i:1bij.jpg"] }) === "string", "Imgflip als Upload");
  assert(typeof readPool({ ...POOL, imgflip: ["https://evil/x.jpg"] }) === "string");
  assert(typeof readPool({ ...POOL, as: ["___"] }) === "string");
  assert(typeof readPool({ ...POOL, qs: "x" }) === "string");
});

test("Einstellungen robust einlesen", () => {
  const s = readSettings({ mode: "judge", target: 99, packs: ["basis", "quatsch"], memeHand: 3 });
  eq(s.mode, "judge");
  eq(s.target, 7);
  eq(s.packs.length, PACK_IDS.length);
  eq(s.memeHand, 3);
});

// ------------------------------------------------------------------ Ablauf

test("Nur der Host stellt ein und startet; Pool wird übernommen", () => {
  const m = makeMatch(4);
  assert(m.move("p2", { type: "start" }) !== null);
  assert(m.move("p2", { type: "settings", patch: { target: 5 } }) !== null);
  m.ok("p1", { type: "settings", patch: { target: 3 } });
  m.ok("p1", { type: "pool", pool: POOL });
  eq(m.view("p3").poolInfo, { uploads: 2, imgflip: 2, qs: 2, as: 2 });
  m.ok("p1", { type: "start" });
  eq(m.state.phase, "pick");
  for (const p of m.ctx.players) eq(m.view(p.id).hand.length, HAND_SIZE, "Handgröße");
});

test("Abstimmungsmodus: komplette Partie bis zum Sieg", () => {
  const m = makeMatch(4, { seed: 7 });
  m.ok("p1", { type: "settings", patch: { target: 3, memeRounds: 0 } });
  m.ok("p1", { type: "start" });
  let rounds = 0;
  while (m.state.phase !== "done" && rounds < 50) {
    rounds++;
    eq(m.state.phase, "pick");
    m.playAll();
    eq(m.state.phase, "reveal");
    // anonym: in der View steht nicht, wer was gelegt hat
    assert(!JSON.stringify(m.view("p2").shown).includes('"by"'));
    m.revealAll();
    eq(m.state.phase, "vote");
    // eigene Antwort nicht wählbar
    const own = m.state.order.indexOf("p2");
    assert(m.move("p2", { type: "vote", index: own }) !== null, "für sich selbst");
    // alle stimmen für die Antwort von p3 (p3 selbst für p1)
    const i3 = m.state.order.indexOf("p3");
    const i1 = m.state.order.indexOf("p1");
    for (const p of m.ctx.players) m.ok(p.id, { type: "vote", index: p.id === "p3" ? i1 : i3 });
    eq(m.state.phase, "result");
    eq(m.state.winners, ["p3"]);
    const v = m.view("p4");
    assert(v.reveal && v.reveal.length === 4, "Auflösung zeigt alle");
    m.ok("p1", { type: "next" });
  }
  eq(m.state.scores.p3, 3);
  const r = sau.getResult(m.state, m.ctx);
  eq(r?.winners, ["p3"]);
  eq(m.state.history.length, 3);
});

test("Gleichstand: alle Besten bekommen den Punkt", () => {
  const m = makeMatch(4);
  m.ok("p1", { type: "settings", patch: { memeRounds: 0 } });
  m.ok("p1", { type: "start" });
  m.playAll();
  m.revealAll();
  const idx = (id: string) => m.state.order.indexOf(id);
  m.ok("p1", { type: "vote", index: idx("p2") });
  m.ok("p2", { type: "vote", index: idx("p1") });
  m.ok("p3", { type: "vote", index: idx("p2") });
  m.ok("p4", { type: "vote", index: idx("p1") });
  eq([...m.state.winners].sort(), ["p1", "p2"]);
  eq(m.state.scores, { p1: 1, p2: 1, p3: 0, p4: 0 });
});

test("Richter-Modus: Richter legt nicht, wählt allein, wechselt reihum", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "settings", patch: { mode: "judge", memeRounds: 0 } });
  m.ok("p1", { type: "start" });
  eq(m.state.judge, "p1");
  eq(m.view("p2").pickers, ["p2", "p3"]);
  assert(m.move("p1", { type: "play", ids: [m.state.hands.p1[0].id] }) !== null, "Richter legt nicht");
  m.playAll();
  eq(m.state.phase, "reveal");
  while (m.state.phase === "reveal") m.ok("p1", { type: "next" });
  assert(m.move("p2", { type: "vote", index: 0 }) !== null, "nur der Richter");
  m.ok("p1", { type: "vote", index: 0 });
  eq(m.state.phase, "result");
  eq(m.state.winners.length, 1);
  m.ok("p1", { type: "next" });
  eq(m.state.judge, "p2");
});

test("Hände bleiben geheim", () => {
  const m = makeMatch(4);
  m.ok("p1", { type: "start" });
  const v = m.view("p2");
  const json = JSON.stringify(v);
  for (const c of m.state.hands.p3) {
    if ("text" in c && !m.state.hands.p2.some((d) => "text" in d && d.text === c.text)) {
      assert(!json.includes(JSON.stringify(c.text)), "fremde Handkarte sichtbar");
    }
  }
  assert(!("qDeck" in v) && !("aDeck" in v));
});

test("Memes: nur auf Text-Fragen mit einer Lücke, Meme-Runden nur mit Text", () => {
  const m = makeMatch(3, { seed: 3 });
  m.ok("p1", { type: "pool", pool: POOL });
  m.ok("p1", { type: "settings", patch: { memeRounds: 3, memeHand: 2 } });
  m.ok("p1", { type: "start" });
  const hand = m.state.hands.p2;
  eq(hand.filter((c) => "meme" in c).length, 2, "Meme-Karten auf der Hand");
  // Frage gezielt auf Meme stellen
  m.state.question = { meme: "i:1bij.jpg" };
  const meme = hand.find((c) => "meme" in c)!;
  assert(m.move("p2", { type: "play", ids: [meme.id] }) !== null, "Meme auf Meme");
  m.state.question = textQuestion("Erst ___, dann ___.");
  assert(m.move("p2", { type: "play", ids: [meme.id, hand.find((c) => "text" in c)!.id] }) !== null, "Meme bei 2 Lücken");
  m.state.question = textQuestion("Was ist schlimmer als ___?");
  eq(m.move("p2", { type: "play", ids: [meme.id] }), null);
});

test("Joker braucht Text, wird gesäubert übernommen", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "settings", patch: { memeRounds: 0 } });
  m.ok("p1", { type: "start" });
  m.state.question = textQuestion("Was ist schlimmer als ___?");
  m.state.hands.p2[0] = { id: 999, joker: true };
  assert(m.move("p2", { type: "play", ids: [999], texts: [""] }) !== null);
  m.ok("p2", { type: "play", ids: [999], texts: ["  mein\nJoker  "] });
  eq(m.state.subs.p2, [{ text: "mein Joker", joker: true }]);
});

test("Tauschen kostet einen Punkt, nur einmal", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "start" });
  assert(m.move("p2", { type: "swap" }) !== null, "ohne Punkte");
  m.state.scores.p2 = 2;
  const before = m.state.hands.p2.map((c) => c.id);
  m.ok("p2", { type: "swap" });
  eq(m.state.scores.p2, 1);
  assert(m.state.hands.p2.every((c) => !before.includes(c.id)), "neue Hand");
  assert(m.move("p2", { type: "swap" }) !== null, "zweimal");
});

test("Bedenkzeit: Wer nicht legt, fällt raus; Abstimmung endet per Zeit", () => {
  const m = makeMatch(4);
  m.ok("p1", { type: "settings", patch: { pickTime: 45, memeRounds: 0 } });
  m.ok("p1", { type: "start" });
  const n = (id: string) => m.state.hands[id].filter((c) => "text" in c).slice(0, m.state.question && "blanks" in m.state.question ? Math.max(1, m.state.question.blanks) : 1).map((c) => c.id);
  m.ok("p1", { type: "play", ids: n("p1") });
  m.ok("p2", { type: "play", ids: n("p2") });
  m.advance(46_000);
  eq(m.state.phase, "reveal");
  eq(m.state.order.length, 2);
  m.revealAll();
  eq(m.state.phase, "vote");
  m.ok("p3", { type: "vote", index: 0 });
  m.advance(61_000);
  eq(m.state.phase, "result");
  eq(m.state.winners, [m.state.order[0]]);
});

test("Niemand legt → Runde ohne Sieger, nur eine Antwort → gewinnt automatisch", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "settings", patch: { memeRounds: 0 } });
  m.ok("p1", { type: "start" });
  m.ok("p1", { type: "force" });
  eq(m.state.phase, "result");
  eq(m.state.winners, []);
  m.ok("p1", { type: "next" });
  m.state.question = textQuestion("Was ist schlimmer als ___?");
  m.ok("p2", { type: "play", ids: [m.state.hands.p2.find((c) => "text" in c)!.id] });
  m.ok("p1", { type: "force" });
  m.revealAll();
  eq(m.state.phase, "result");
  eq(m.state.winners, ["p2"]);
});

test("Insider-Karten bekommen echte Namen", () => {
  const m = makeMatch(3, { seed: 11 });
  m.ok("p1", { type: "settings", patch: { packs: ["insider", "basis"], memeRounds: 0 } });
  m.ok("p1", { type: "start" });
  for (let r = 0; r < 10; r++) {
    const all = JSON.stringify([m.state.question, m.state.hands]);
    assert(!all.includes("{name}"), "Platzhalter übrig");
    m.playAll();
    m.revealAll();
    m.ok("p1", { type: "force" });
    m.state.final = false;
    m.ok("p1", { type: "next" });
  }
});

test("Zu wenig Karten → Start abgelehnt", () => {
  const m = makeMatch(16);
  m.ok("p1", { type: "settings", patch: { packs: ["insider"] } });
  assert(m.move("p1", { type: "start" }) !== null);
});

test("Nochmal: Einstellungen und Pool bleiben", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "pool", pool: POOL });
  m.ok("p1", { type: "settings", patch: { mode: "judge" } });
  const carry = sau.carryOver!(m.state);
  const m2 = makeMatch(3, { carry });
  eq(m2.state.settings.mode, "judge");
  eq(m2.state.pool.uploads.length, 2);
  eq(m2.state.phase, "prep");
});

test("Viele Runden mit Memes und Jokern laufen stabil (Stapel mischen neu)", () => {
  const m = makeMatch(6, { seed: 5 });
  m.ok("p1", { type: "pool", pool: POOL });
  m.ok("p1", { type: "settings", patch: { packs: ["ekelig"], target: 15, memeRounds: 2 } });
  m.ok("p1", { type: "start" });
  for (let r = 0; r < 60 && m.state.phase !== "done"; r++) {
    m.playAll();
    m.revealAll();
    if (m.state.phase === "vote") m.ok("p1", { type: "force" });
    eq(m.state.phase, "result");
    for (const p of m.ctx.players) assert(m.state.hands[p.id].length >= HAND_SIZE - 2);
    m.ok("p1", { type: "next" });
  }
});

test("Meme-Runde: Bildunterschriften kommen dazu und verschwinden danach", () => {
  const m = makeMatch(3, { seed: 21 });
  m.ok("p1", { type: "pool", pool: POOL });
  m.ok("p1", { type: "settings", patch: { memeRounds: 3, memeHand: 0 } });
  m.ok("p1", { type: "start" });
  let sawMeme = false;
  for (let r = 0; r < 15; r++) {
    const caps = (id: string) => m.state.hands[id].filter((c) => "cap" in c && c.cap).length;
    if (m.state.question && "meme" in m.state.question) {
      sawMeme = true;
      eq(caps("p2"), CAPTION_EXTRA, "Bildunterschriften");
      eq(m.state.hands.p2.length, HAND_SIZE + CAPTION_EXTRA);
      const cap = m.state.hands.p2.find((c) => "cap" in c && c.cap)!;
      m.ok("p2", { type: "play", ids: [cap.id] });
    } else {
      eq(caps("p2"), 0, "keine Bildunterschriften in Text-Runden");
    }
    m.playAll();
    m.revealAll();
    if (m.state.phase === "vote") m.ok("p1", { type: "force" });
    m.state.final = false;
    m.ok("p1", { type: "next" });
  }
  assert(sawMeme, "keine Meme-Runde erlebt");
});

test("Freitext nur in Meme-Runden und nur wenn erlaubt", () => {
  const m = makeMatch(3);
  m.ok("p1", { type: "pool", pool: POOL });
  m.ok("p1", { type: "start" });
  m.state.question = textQuestion("Was ist schlimmer als ___?");
  assert(m.move("p2", { type: "play", ids: [], free: "Hallo" }) !== null, "Text-Runde");
  m.state.question = { meme: "i:1bij.jpg" };
  assert(m.move("p2", { type: "play", ids: [], free: "   " }) !== null, "leer");
  assert(m.move("p2", { type: "play", ids: [m.state.hands.p2[0].id], free: "x" }) !== null, "beides");
  m.state.settings.memeFree = false;
  assert(m.move("p2", { type: "play", ids: [], free: "Hallo" }) !== null, "ausgeschaltet");
  m.state.settings.memeFree = true;
  m.ok("p2", { type: "play", ids: [], free: "  Ich,\n wenn  " });
  eq(m.state.subs.p2, [{ text: "Ich, wenn", joker: true }]);
});

test("Reaktionsfragen kommen mit Meme-Karten, ohne Insider keine Namen-Platzhalter", () => {
  const m = makeMatch(3, { seed: 4 });
  m.ok("p1", { type: "pool", pool: POOL });
  m.ok("p1", { type: "settings", patch: { memeRounds: 0, memeHand: 2, packs: ["basis"] } });
  m.ok("p1", { type: "start" });
  let reactions = 0;
  for (let r = 0; r < 30; r++) {
    const q = m.state.question!;
    assert("text" in q, "Text-Frage");
    if (REACTIONS.some((x) => x === q.text)) {
      reactions++;
      eq(q.blanks, 0);
      const meme = m.state.hands.p2.find((c) => "meme" in c)!;
      m.ok("p2", { type: "play", ids: [meme.id] });
    }
    m.playAll();
    m.revealAll();
    if (m.state.phase === "vote") m.ok("p1", { type: "force" });
    m.state.final = false;
    m.ok("p1", { type: "next" });
  }
  assert(reactions > 0, "keine Reaktionsfrage");
});

test("Bildunterschriften und Reaktionen sind sauber", () => {
  assert(CAPTIONS.length >= 150 && REACTIONS.length >= 30);
  for (const c of CAPTIONS) assert(cardError("a", cleanCardText(c)) === null && c.length <= 140, c);
  for (const r of REACTIONS) assert(blanksOf(r) === 0, r);
});

// ------------------------------------------------------------------ Lauf

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`✓ ${t.name}`);
  } catch (e) {
    failed++;
    console.error(`✗ ${t.name}\n   ${(e as Error).message}`);
  }
}
console.log(`\nsau: ${tests.length - failed}/${tests.length} Tests bestanden`);
if (failed) process.exit(1);
