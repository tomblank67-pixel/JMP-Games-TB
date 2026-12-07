/**
 * Wortspione – Server-Logik (Wort-Assoziationsspiel, Team Rot gegen Team Blau).
 *
 * 25 Wortkarten liegen offen aus. Jedes Team hat eine Spionchefin/einen Spionchef,
 * der/die die geheime Schlüsselkarte kennt (welches Wort zu welchem Team gehört,
 * wo Passanten und die Bombe liegen) und mit EINEM Wort plus Zahl Hinweise gibt.
 * Die Agenten des Teams tippen Karten an. Wer zuerst alle eigenen Karten findet,
 * gewinnt – wer die Bombe erwischt, verliert sofort.
 *
 * Ablauf (Phase im Zustand):
 *   "teams" → Teams und Rollen wählen, Host drückt „Los geht's“
 *   "clue"  → Chef des Teams am Zug gibt einen Hinweis
 *   "guess" → Agenten raten (Zahl + 1 Versuche, 0/∞ = unbegrenzt), oder beenden
 *   "over"  → Ergebnis
 *
 * Spielform (aus der Spielerzahl beim Start):
 *   ab 4 Spielern "versus" – Team Rot gegen Team Blau.
 *   mit 2–3 Spielern "koop" – alle als Team Rot gegen einen Computer-Gegner (Blau):
 *   Nach jedem Zug des Teams deckt der Computer eine zufällige eigene Karte auf.
 *   Ihr müsst eure 9 Karten finden, bevor er seine 8 aufgedeckt hat.
 *
 * Geheimhaltung: Die Farbe verdeckter Karten sehen nur die beiden Chefs
 * (erst am Ende alle). Markierungen („Tipps“) sieht nur das eigene Team.
 * Während der Teamwahl werden noch gar keine Karten verschickt.
 */
import { defineGame, type GameContext } from "../types";
import { WORDS } from "./words";
import {
  COMPUTER,
  KOOP_MAX_PLAYERS,
  KOOP_TEAM,
  RULES,
  TEAMS,
  TEAM_NAME,
  clueError,
  isTeam,
  otherTeam,
  type CardColor,
  type Mode,
  type Role,
  type Team,
} from "./rules";

export type { CardColor, Mode, Role, Team };

export type Phase = "teams" | "clue" | "guess" | "over";

export interface Member {
  team: Team;
  role: Role;
}

interface Card {
  word: string;
  color: CardColor;
  revealed: boolean;
  /** Spieler-IDs, die die Karte markiert haben */
  marks: string[];
}

export interface Guess {
  index: number;
  word: string;
  color: CardColor;
  by: string;
}

export interface ClueEntry {
  team: Team;
  by: string;
  word: string;
  /** null = unbegrenzt (∞) */
  number: number | null;
  guesses: Guess[];
}

export interface LastReveal {
  /** Laufende Nummer – damit die UI neue Aufdeckungen erkennt */
  seq: number;
  index: number;
  color: CardColor;
  by: string;
}

/** Geheimer, vollständiger Zustand – verlässt nie den Server. */
export interface State {
  phase: Phase;
  /** Fehlt bei alten Räumen → "versus" */
  mode?: Mode;
  members: Record<string, Member>;
  cards: Card[];
  startTeam: Team;
  turn: Team;
  /** Hinweis-Verlauf; im „guess“ ist der letzte Eintrag der aktuelle */
  log: ClueEntry[];
  winner: Team | null;
  reason: "cards" | "bombe" | null;
  lastReveal: LastReveal | null;
  seq: number;
  /** Zuletzt benutzte Wörter (wandern per carryOver in die nächste Partie) */
  usedWords: string[];
}

export type Move =
  | { type: "join"; team: Team; role: Role }
  | { type: "shuffle" }
  | { type: "begin" }
  | { type: "clue"; word: string; number: number | null }
  | { type: "mark"; index: number }
  | { type: "reveal"; index: number }
  | { type: "pass" }
  | { type: "takeover" };

export interface CardView {
  word: string;
  /** Aufgedeckt, Chef-Sicht oder Spielende: die Farbe – sonst null */
  color: CardColor | null;
  revealed: boolean;
  /** Markierungen des EIGENEN Teams (Spieler-IDs) */
  marks: string[];
}

export interface ClueView {
  team: Team;
  by: string;
  word: string;
  number: number | null;
  guesses: { word: string; color: CardColor; by: string }[];
}

/** Was EIN Spieler zu sehen bekommt. */
export interface View {
  phase: Phase;
  mode: Mode;
  me: Member | null;
  members: Record<string, Member>;
  /** Darf ich in der Teamwahl „Los geht's“ drücken? */
  canBegin: boolean;
  /** Was noch fehlt, bevor es losgehen kann (leer = bereit) */
  missing: string;
  cards: CardView[];
  startTeam: Team;
  turn: Team;
  remaining: Record<Team, number>;
  /** Aktueller Hinweis (nur in „guess“) */
  clue: ClueView | null;
  /** Restliche Versuche im aktuellen Zug (null = unbegrenzt) */
  guessesLeft: number | null;
  log: ClueView[];
  lastReveal: LastReveal | null;
  winner: Team | null;
  reason: "cards" | "bombe" | null;
}

/** Was per carryOver in die nächste Partie wandert. */
interface Carry {
  members: Record<string, Member>;
  usedWords: string[];
}

// ------------------------------------------------------------------ Hilfen

function isIntIn(v: unknown, max: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < max;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function teamIds(state: State, team: Team, ctx: GameContext): string[] {
  return ctx.players.map((p) => p.id).filter((id) => state.members[id]?.team === team);
}

function isKoop(state: State): boolean {
  return state.mode === "koop";
}

/** Leerer Text = jedes (menschliche) Team hat genau einen Chef und mindestens einen Agenten. */
function missingFor(state: State, ctx: GameContext): string {
  for (const team of isKoop(state) ? [KOOP_TEAM] : TEAMS) {
    const ids = teamIds(state, team, ctx);
    const chefs = ids.filter((id) => state.members[id].role === "chef").length;
    const label = isKoop(state) ? "Ihr braucht" : `${TEAM_NAME[team]} braucht`;
    if (chefs !== 1) return `${label} einen Spionchef`;
    if (ids.length < 2) return `${label} mindestens einen Agenten`;
  }
  return "";
}

function mayBegin(playerId: string, ctx: GameContext): boolean {
  const hostPlays = ctx.players.some((p) => p.id === ctx.hostId);
  return hostPlays ? ctx.hostId === playerId : ctx.players[0]?.id === playerId;
}

function remaining(state: State): Record<Team, number> {
  const r: Record<Team, number> = { rot: 0, blau: 0 };
  for (const c of state.cards) if (!c.revealed && isTeam(c.color)) r[c.color]++;
  return r;
}

function currentClue(state: State): ClueEntry | null {
  return state.phase === "guess" ? (state.log[state.log.length - 1] ?? null) : null;
}

function guessesLeft(clue: ClueEntry | null): number | null {
  if (!clue || clue.number === null || clue.number === 0) return null;
  return Math.max(0, clue.number + 1 - clue.guesses.length);
}

function endTurn(state: State, ctx: GameContext): void {
  state.phase = "clue";
  if (isKoop(state)) {
    state.turn = KOOP_TEAM;
    computerTurn(state, ctx);
  } else {
    state.turn = otherTeam(state.turn);
  }
}

/** Koop: Der Computer-Gegner deckt eine zufällige eigene Karte auf. */
function computerTurn(state: State, ctx: GameContext): void {
  const team = otherTeam(KOOP_TEAM);
  const open = state.cards.flatMap((c, i) => (!c.revealed && c.color === team ? [i] : []));
  if (!open.length) return;
  const index = open[Math.floor(ctx.random() * open.length)];
  const card = state.cards[index];
  card.revealed = true;
  card.marks = [];
  state.log.push({
    team,
    by: COMPUTER,
    word: "",
    number: null,
    guesses: [{ index, word: card.word, color: card.color, by: COMPUTER }],
  });
  state.lastReveal = { seq: ++state.seq, index, color: card.color, by: COMPUTER };
  if (remaining(state)[team] === 0) {
    state.phase = "over";
    state.winner = team;
    state.reason = "cards";
  }
}

/** Koop: alle in einem Team, Chef = `chefId` oder zufällig. */
function koopTeams(ctx: GameContext, chefId?: string): Record<string, Member> {
  const ids = ctx.players.map((p) => p.id);
  const chef = chefId && ids.includes(chefId) ? chefId : ids[Math.floor(ctx.random() * ids.length)];
  const members: Record<string, Member> = {};
  for (const id of ids) members[id] = { team: KOOP_TEAM, role: id === chef ? "chef" : "agent" };
  return members;
}

/** Teams zufällig und ausgeglichen mischen, je Team ein zufälliger Chef. */
function randomTeams(ctx: GameContext, mode: Mode): Record<string, Member> {
  if (mode === "koop") return koopTeams(ctx);
  const ids = shuffle(
    ctx.players.map((p) => p.id),
    ctx.random,
  );
  const first: Team = ctx.random() < 0.5 ? "rot" : "blau";
  const members: Record<string, Member> = {};
  ids.forEach((id, i) => {
    const team = i % 2 === 0 ? first : otherTeam(first);
    members[id] = { team, role: i < 2 ? "chef" : "agent" };
  });
  return members;
}

/**
 * Teams für eine neue Partie: aus der letzten Partie übernehmen (Chef-Rolle rückt
 * im Team eins weiter), Neue ins kleinere Team, große Ungleichgewichte ausgleichen.
 */
function teamsFromCarry(carry: Carry | null, ctx: GameContext, mode: Mode): Record<string, Member> {
  if (!carry) return randomTeams(ctx, mode);
  const order = ctx.players.map((p) => p.id);
  if (mode === "koop") {
    // Chef-Rolle rückt eins weiter (in Sitzreihenfolge)
    const prev = order.findIndex((id) => carry.members[id]?.role === "chef");
    return koopTeams(ctx, prev >= 0 ? order[(prev + 1) % order.length] : undefined);
  }
  const team: Record<string, Team> = {};
  for (const id of order) {
    const prev = carry.members[id];
    if (prev && isTeam(prev.team)) team[id] = prev.team;
  }
  const count = (t: Team) => order.filter((id) => team[id] === t).length;
  for (const id of order) {
    if (team[id]) continue;
    team[id] = count("rot") <= count("blau") ? "rot" : "blau";
  }
  while (Math.abs(count("rot") - count("blau")) > 1) {
    const big: Team = count("rot") > count("blau") ? "rot" : "blau";
    const mover = [...order].reverse().find((id) => team[id] === big)!;
    team[mover] = otherTeam(big);
  }
  const members: Record<string, Member> = {};
  for (const t of TEAMS) {
    const ids = order.filter((id) => team[id] === t);
    const prevChef = ids.findIndex((id) => carry.members[id]?.role === "chef" && carry.members[id]?.team === t);
    const chefIdx = ids.length ? (prevChef + 1) % ids.length : 0;
    ids.forEach((id, i) => (members[id] = { team: t, role: i === chefIdx ? "chef" : "agent" }));
  }
  return members;
}

function parseCarry(raw: unknown): Carry | null {
  if (typeof raw !== "object" || raw === null) return null;
  const c = raw as Partial<Carry>;
  if (typeof c.members !== "object" || c.members === null || !Array.isArray(c.usedWords)) return null;
  return { members: c.members, usedWords: c.usedWords.filter((w): w is string => typeof w === "string") };
}

/** 25 Wörter ziehen – möglichst keine aus den letzten Partien. */
function dealCards(startTeam: Team, used: string[], random: () => number): Card[] {
  const usedSet = new Set(used);
  let pool = WORDS.filter((w) => !usedSet.has(w));
  const total = RULES.size * RULES.size;
  if (pool.length < total) pool = [...WORDS];
  const words = shuffle(pool, random).slice(0, total);
  const colors: CardColor[] = [
    ...Array<CardColor>(RULES.startCards).fill(startTeam),
    ...Array<CardColor>(RULES.startCards - 1).fill(otherTeam(startTeam)),
    ...Array<CardColor>(RULES.neutral).fill("neutral"),
    ...Array<CardColor>(RULES.bombs).fill("bombe"),
  ];
  const mixed = shuffle(colors, random);
  return words.map((word, i) => ({ word, color: mixed[i], revealed: false, marks: [] }));
}

function clueView(c: ClueEntry): ClueView {
  return {
    team: c.team,
    by: c.by,
    word: c.word,
    number: c.number,
    guesses: c.guesses.map((g) => ({ word: g.word, color: g.color, by: g.by })),
  };
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "wortspione",
    name: "Wortspione",
    description: "25 Wörter, ein Hinweis: Findet eure Agenten und meidet die Bombe! Ab 4 Team gegen Team, zu zweit/dritt im Koop.",
    icon: "🕵️",
    thumbnail: "/wortspione/thumb.svg",
    minPlayers: 2,
    maxPlayers: 12,
  },

  setup(ctx) {
    const carry = parseCarry(ctx.carry);
    const mode: Mode = ctx.players.length <= KOOP_MAX_PLAYERS ? "koop" : "versus";
    const startTeam: Team = mode === "koop" ? KOOP_TEAM : ctx.random() < 0.5 ? "rot" : "blau";
    const cards = dealCards(startTeam, carry?.usedWords ?? [], ctx.random);
    return {
      phase: "teams",
      mode,
      members: teamsFromCarry(carry, ctx, mode),
      cards,
      startTeam,
      turn: startTeam,
      log: [],
      winner: null,
      reason: null,
      lastReveal: null,
      seq: 0,
      usedWords: [...cards.map((c) => c.word), ...(carry?.usedWords ?? [])].slice(0, RULES.rememberWords),
    };
  },

  validateMove(state, playerId, move, ctx) {
    if (typeof move !== "object" || move === null) return "Unbekannter Zug";
    const m = move as Record<string, unknown>;
    const me = state.members[playerId];
    if (!me) return "Du spielst nicht mit";
    if (state.phase === "over") return "Die Partie ist vorbei";

    switch (m.type) {
      case "join":
        if (!isTeam(m.team)) return "Unbekanntes Team";
        if (m.role !== "chef" && m.role !== "agent") return "Unbekannte Rolle";
        if (state.phase !== "teams") return "Die Teams stehen schon";
        if (isKoop(state) && m.team !== KOOP_TEAM) return "Im Koop-Modus spielt ihr alle zusammen";
        return null;
      case "shuffle":
        if (state.phase !== "teams") return "Die Teams stehen schon";
        if (!mayBegin(playerId, ctx)) return "Nur der Host kann mischen";
        return null;
      case "begin":
        if (state.phase !== "teams") return "Das Spiel läuft schon";
        if (!mayBegin(playerId, ctx)) return "Nur der Host kann starten";
        return missingFor(state, ctx) || null;
      case "clue": {
        if (typeof m.word !== "string") return "Ungültiger Hinweis";
        if (m.number !== null && !(isIntIn(m.number, RULES.maxNumber + 1))) return "Ungültige Zahl";
        if (state.phase !== "clue") return "Gerade wird kein Hinweis erwartet";
        if (me.team !== state.turn) return "Ihr seid nicht dran";
        if (me.role !== "chef") return "Nur der Spionchef gibt Hinweise";
        return clueError(
          m.word,
          state.cards.filter((c) => !c.revealed).map((c) => c.word),
        );
      }
      case "mark":
        if (!isIntIn(m.index, state.cards.length)) return "Ungültige Karte";
        if (state.phase !== "clue" && state.phase !== "guess") return "Das Spiel hat noch nicht begonnen";
        if (me.role !== "agent") return "Nur Agenten markieren Karten";
        if (state.cards[m.index].revealed) return "Die Karte ist schon aufgedeckt";
        return null;
      case "reveal":
        if (!isIntIn(m.index, state.cards.length)) return "Ungültige Karte";
        if (state.phase !== "guess") return "Wartet auf den Hinweis";
        if (me.team !== state.turn) return "Ihr seid nicht dran";
        if (me.role !== "agent") return "Der Spionchef darf nicht raten";
        if (state.cards[m.index].revealed) return "Die Karte ist schon aufgedeckt";
        return null;
      case "pass": {
        if (state.phase !== "guess") return "Gerade wird nicht geraten";
        if (me.team !== state.turn || me.role !== "agent") return "Ihr seid nicht dran";
        const clue = currentClue(state);
        if (!clue || clue.guesses.length === 0) return "Ratet mindestens ein Wort";
        return null;
      }
      case "takeover":
        if (state.phase !== "clue" && state.phase !== "guess") return "Das Spiel läuft nicht";
        if (me.role === "chef") return "Du bist schon Spionchef";
        return null;
      default:
        return "Unbekannter Zug";
    }
  },

  applyMove(state, playerId, move, ctx) {
    const me = state.members[playerId];
    switch (move.type) {
      case "join": {
        if (move.role === "chef") {
          // Bisheriger Chef des Zielteams wird Agent
          for (const id of Object.keys(state.members)) {
            const other = state.members[id];
            if (id !== playerId && other.team === move.team && other.role === "chef") other.role = "agent";
          }
        }
        state.members[playerId] = { team: move.team, role: move.role };
        break;
      }
      case "shuffle":
        state.members = randomTeams(ctx, isKoop(state) ? "koop" : "versus");
        break;
      case "begin":
        state.phase = "clue";
        state.turn = state.startTeam;
        break;
      case "clue":
        state.log.push({ team: me.team, by: playerId, word: move.word.trim(), number: move.number, guesses: [] });
        state.phase = "guess";
        break;
      case "mark": {
        const card = state.cards[move.index];
        card.marks = card.marks.includes(playerId)
          ? card.marks.filter((id) => id !== playerId)
          : [...card.marks, playerId];
        break;
      }
      case "reveal": {
        const card = state.cards[move.index];
        const clue = currentClue(state)!;
        card.revealed = true;
        card.marks = [];
        clue.guesses.push({ index: move.index, word: card.word, color: card.color, by: playerId });
        state.lastReveal = { seq: ++state.seq, index: move.index, color: card.color, by: playerId };

        if (card.color === "bombe") {
          state.phase = "over";
          state.winner = otherTeam(me.team);
          state.reason = "bombe";
          break;
        }
        const left = remaining(state);
        const done = TEAMS.find((t) => left[t] === 0);
        if (done) {
          state.phase = "over";
          state.winner = done;
          state.reason = "cards";
          break;
        }
        if (card.color !== me.team || guessesLeft(clue) === 0) endTurn(state, ctx);
        break;
      }
      case "pass":
        endTurn(state, ctx);
        break;
      case "takeover":
        for (const id of Object.keys(state.members)) {
          const other = state.members[id];
          if (other.team === me.team && other.role === "chef") other.role = "agent";
        }
        me.role = "chef";
        break;
    }
    return state;
  },

  getView(state, playerId, ctx) {
    const me = state.members[playerId] ?? null;
    const over = state.phase === "over";
    const seeKey = over || me?.role === "chef";
    const cards: CardView[] =
      state.phase === "teams"
        ? []
        : state.cards.map((c) => ({
            word: c.word,
            // ★ Geheimhaltung: Farbe verdeckter Karten nur für Chefs (oder am Ende)
            color: c.revealed || seeKey ? c.color : null,
            revealed: c.revealed,
            // ★ Markierungen nur vom eigenen Team
            marks: me ? c.marks.filter((id) => state.members[id]?.team === me.team) : [],
          }));
    const clue = currentClue(state);
    const members: Record<string, Member> = {};
    for (const [id, m] of Object.entries(state.members)) members[id] = { ...m };
    return {
      phase: state.phase,
      mode: state.mode ?? "versus",
      me: me ? { ...me } : null,
      members,
      canBegin: state.phase === "teams" && mayBegin(playerId, ctx),
      missing: state.phase === "teams" ? missingFor(state, ctx) : "",
      cards,
      startTeam: state.startTeam,
      turn: state.turn,
      remaining: state.phase === "teams" ? { rot: 0, blau: 0 } : remaining(state),
      clue: clue ? clueView(clue) : null,
      guessesLeft: guessesLeft(clue),
      log: state.log.map(clueView),
      lastReveal: state.lastReveal ? { ...state.lastReveal } : null,
      winner: state.winner,
      reason: state.reason,
    };
  },

  getResult(state, ctx) {
    if (state.phase !== "over" || !state.winner) return null;
    if (isKoop(state)) {
      const left = remaining(state);
      if (state.winner === KOOP_TEAM) {
        const n = left[otherTeam(KOOP_TEAM)];
        return {
          winners: ctx.players.map((p) => p.id),
          message: `Alle Agenten gefunden! Dem Gegner fehlten noch ${n} Karte${n === 1 ? "" : "n"}.`,
        };
      }
      const mine = left[KOOP_TEAM];
      return {
        winners: [],
        title: "Verloren!",
        message:
          state.reason === "bombe"
            ? "💣 Ihr habt die Bombe erwischt!"
            : `🤖 Der Gegner war schneller – euch fehlten noch ${mine} Karte${mine === 1 ? "" : "n"}.`,
      };
    }
    const winners = ctx.players.map((p) => p.id).filter((id) => state.members[id]?.team === state.winner);
    const loser = otherTeam(state.winner);
    const message =
      state.reason === "bombe"
        ? `💣 ${TEAM_NAME[loser]} hat die Bombe erwischt – ${TEAM_NAME[state.winner]} gewinnt!`
        : `${TEAM_NAME[state.winner]} hat alle Agenten gefunden!`;
    return { winners, message };
  },

  carryOver(state): Carry {
    return { members: state.members, usedWords: state.usedWords };
  },
});
