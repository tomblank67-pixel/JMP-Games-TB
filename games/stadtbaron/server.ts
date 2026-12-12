/**
 * Stadtbaron – Server-Logik (Brettspiel um Straßen, Häuser und Hotels).
 *
 * Ablauf:  setup (Tisch: Bots, Pass-&-Play-Plätze, Figuren, Optionen)
 *       →  play  (würfeln, ziehen, kaufen/versteigern, Miete, Karten, bauen, handeln)
 *       →  over  (letzter Solventer – oder Reichster nach Rundenlimit – gewinnt)
 *
 * Ein Gerät (Raum-Spieler) kann mehrere Plätze steuern (Pass & Play). Bots ziehen über
 * das Zeitlimit des Raums (nextDeadline/onTimeout), mit kleinen Pausen für die Animation.
 * Fast alles ist öffentlich; geheim bleibt nur die Reihenfolge der Kartenstapel.
 */
import { defineGame, type GameContext } from "../types";
import {
  BOARD_SIZE,
  BUYABLE,
  CARDS,
  CLUBS,
  FIELDS,
  GO_MONEY,
  JAIL,
  JAIL_FINE,
  POWERS,
  TOKENS,
  type DeckId,
} from "./board";
import {
  actor,
  buildError,
  buildSite,
  euro,
  field,
  fieldsOf,
  hotelsLeft,
  housesLeft,
  managerSeat,
  mortgageError,
  mortgageValue,
  netWorth,
  rentFor,
  sellError,
  tradeable,
  unmortgageCost,
  type Auction,
  type GameEvent,
  type Options,
  type Prop,
  type Seat,
  type State,
  type Trade,
  type TradeSide,
} from "./rules";
import { botMove, tradeKey } from "./bot";

export type { State } from "./rules";

export const MAX_SEATS = 6;
export const MIN_SEATS = 2;
const AUCTION_MS = 20_000;
const TRADE_MS = 60_000;
const LOG_MAX = 40;
const BOT_NAMES = ["Robo-Rudi", "Bot Berta", "Kalkulator Kalle", "Zocker-Zoe", "Sparfuchs Susi", "Miet-Hai Manni"];

// ------------------------------------------------------------------ Züge

export type Move =
  // Tisch-Aufbau
  | { type: "addSeat"; bot: boolean }
  | { type: "removeSeat"; seat: number }
  | { type: "token"; seat: number; token: string }
  | { type: "rename"; seat: number; name: string }
  | { type: "options"; options: Partial<Options> }
  | { type: "begin" }
  // Zug
  | { type: "roll" }
  | { type: "buy" }
  | { type: "decline" }
  | { type: "bid"; amount: number }
  | { type: "pass" }
  | { type: "jailPay" }
  | { type: "jailCard" }
  | { type: "endTurn" }
  // Verwalten
  | { type: "build"; field: number }
  | { type: "sell"; field: number }
  | { type: "mortgage"; field: number }
  | { type: "unmortgage"; field: number }
  | { type: "bankrupt" }
  // Handel
  | { type: "propose"; to: number; give: TradeSide; get: TradeSide }
  | { type: "respond"; accept: boolean }
  | { type: "cancelTrade" }
  // Bot übernimmt / zurückholen
  | { type: "botify"; seat: number }
  | { type: "reclaim"; seat: number };

/** Was jeder Spieler sieht: alles außer der Kartenreihenfolge. */
export type View = Omit<State, "decks" | "botAt" | "tradeTries"> & {
  now: number;
  host: string | null;
  housesLeft: number;
  hotelsLeft: number;
};

const isInt = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

function parseSide(v: unknown): TradeSide | null {
  if (typeof v !== "object" || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!isInt(o.cash, 0, 1_000_000) || !isInt(o.cards, 0, 2) || !Array.isArray(o.fields)) return null;
  if (o.fields.length > 28 || !o.fields.every((f) => isInt(f, 0, 39))) return null;
  const fields = [...new Set(o.fields as number[])];
  return { cash: o.cash, cards: o.cards, fields };
}

/** Form prüfen – `raw` kommt ungeprüft aus dem Netz. */
function parseMove(raw: unknown): Move | null {
  if (typeof raw !== "object" || raw === null) return null;
  const m = raw as Record<string, unknown>;
  switch (m.type) {
    case "addSeat":
      return typeof m.bot === "boolean" ? { type: "addSeat", bot: m.bot } : null;
    case "removeSeat":
    case "botify":
    case "reclaim":
      return isInt(m.seat, 0, MAX_SEATS - 1) ? { type: m.type, seat: m.seat } : null;
    case "token":
      return isInt(m.seat, 0, MAX_SEATS - 1) && typeof m.token === "string" ? { type: "token", seat: m.seat, token: m.token } : null;
    case "rename":
      return isInt(m.seat, 0, MAX_SEATS - 1) && typeof m.name === "string" ? { type: "rename", seat: m.seat, name: m.name } : null;
    case "options": {
      if (typeof m.options !== "object" || m.options === null) return null;
      const o = m.options as Record<string, unknown>;
      const out: Partial<Options> = {};
      if ("auction" in o) {
        if (typeof o.auction !== "boolean") return null;
        out.auction = o.auction;
      }
      if ("jackpot" in o) {
        if (typeof o.jackpot !== "boolean") return null;
        out.jackpot = o.jackpot;
      }
      if ("maxRounds" in o) {
        if (!isInt(o.maxRounds, 0, 100)) return null;
        out.maxRounds = o.maxRounds;
      }
      if ("buildOnSite" in o) {
        if (typeof o.buildOnSite !== "boolean") return null;
        out.buildOnSite = o.buildOnSite;
      }
      if ("startCash" in o) {
        if (!isInt(o.startCash, 500, 5000)) return null;
        out.startCash = o.startCash;
      }
      return { type: "options", options: out };
    }
    case "begin":
    case "roll":
    case "buy":
    case "decline":
    case "pass":
    case "jailPay":
    case "jailCard":
    case "endTurn":
    case "bankrupt":
    case "cancelTrade":
      return { type: m.type };
    case "bid":
      return isInt(m.amount, 1, 1_000_000) ? { type: "bid", amount: m.amount } : null;
    case "build":
    case "sell":
    case "mortgage":
    case "unmortgage":
      return isInt(m.field, 0, 39) ? { type: m.type, field: m.field } : null;
    case "respond":
      return typeof m.accept === "boolean" ? { type: "respond", accept: m.accept } : null;
    case "propose": {
      const give = parseSide(m.give);
      const get = parseSide(m.get);
      return isInt(m.to, 0, MAX_SEATS - 1) && give && get ? { type: "propose", to: m.to, give, get } : null;
    }
    default:
      return null;
  }
}

// ------------------------------------------------------------------ Kleine Helfer

const active = (s: State) => s.seats.filter((p) => !p.out);
const say = (s: State, text: string) => {
  s.log.push(text);
  if (s.log.length > LOG_MAX) s.log.splice(0, s.log.length - LOG_MAX);
};
const ev = (s: State, e: GameEvent) => s.events.push(e);
const nm = (s: State, seat: number) => s.seats[seat]?.name ?? "?";
/** Wohin Steuern & Strafen gehen: Bank oder Frei-Parken-Topf */
const fineTo = (s: State) => (s.options.jackpot ? -2 : -1);

function shuffle(list: number[], ctx: GameContext): number[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(ctx.random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

function die(ctx: GameContext): number {
  return 1 + Math.floor(ctx.random() * 6);
}

function freeToken(s: State): string {
  return TOKENS.find((t) => !s.seats.some((p) => p.token === t.id))?.id ?? TOKENS[0]!.id;
}

function newSeat(s: State, kind: Seat["kind"], name: string, ctrl: string | null): Seat {
  return {
    id: s.seats.length,
    kind,
    name,
    token: freeToken(s),
    ctrl,
    home: ctrl,
    bot: kind === "bot",
    style: 0.5,
    cash: 0,
    pos: 0,
    inJail: false,
    jailTries: 0,
    jailCards: [],
    out: false,
    outOrder: 0,
  };
}

function cleanName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 16);
}

// ------------------------------------------------------------------ Geld

/** Geld vom Konto abziehen und dem Gläubiger geben (Platz, -1 Bank, -2 Topf). */
function transfer(s: State, from: number, amount: number, to: number): void {
  s.seats[from]!.cash -= amount;
  ev(s, { k: "money", seat: from, delta: -amount });
  if (to >= 0) {
    s.seats[to]!.cash += amount;
    ev(s, { k: "money", seat: to, delta: amount });
    ev(s, { k: "rent", from, to, amount });
  } else if (to === -2) {
    s.pot += amount;
  }
}

/** Zahlung verlangen. Reicht das Bargeld nicht, entsteht eine Schuld (blockiert, bis bezahlt). */
function charge(s: State, seat: number, amount: number, to: number, reason: string): void {
  if (amount <= 0 || s.seats[seat]!.out) return;
  if (s.seats[seat]!.cash >= amount) transfer(s, seat, amount, to);
  else {
    s.debts.push({ seat, amount, to, reason });
    say(s, `⚠️ ${nm(s, seat)} kann ${euro(amount)} nicht zahlen – Hypotheken, Häuser verkaufen … oder Pleite!`);
  }
}

function gain(s: State, seat: number, amount: number): void {
  s.seats[seat]!.cash += amount;
  ev(s, { k: "money", seat, delta: amount });
}

/** Offene Schulden automatisch begleichen, sobald genug Bargeld da ist. */
function settleDebts(s: State): void {
  while (s.debts.length) {
    const d = s.debts[0]!;
    const p = s.seats[d.seat]!;
    if (p.out) {
      s.debts.shift();
      continue;
    }
    if (p.cash < d.amount) return;
    s.debts.shift();
    const to = d.to >= 0 && s.seats[d.to]!.out ? -1 : d.to;
    transfer(s, d.seat, d.amount, to);
    say(s, `✅ ${p.name} begleicht ${euro(d.amount)} (${d.reason})`);
  }
}

// ------------------------------------------------------------------ Bewegung & Felder

function toJail(s: State, seat: number): void {
  const p = s.seats[seat]!;
  ev(s, { k: "move", seat, from: p.pos, to: JAIL, dir: 0 });
  p.pos = JAIL;
  p.inJail = true;
  p.jailTries = 0;
  if (seat === s.turn) s.again = false;
  ev(s, { k: "jail", seat });
  say(s, `🚔 ${p.name} muss in die Ausnüchterungszelle!`);
}

function passGo(s: State, seat: number): void {
  gain(s, seat, GO_MONEY);
  say(s, `💰 ${nm(s, seat)} kommt über LOS – Zahltag: ${euro(GO_MONEY)}`);
}

type LandMode = "club" | "power" | undefined;

function moveBy(s: State, seat: number, steps: number, ctx: GameContext): void {
  const p = s.seats[seat]!;
  const from = p.pos;
  const to = (((from + steps) % BOARD_SIZE) + BOARD_SIZE) % BOARD_SIZE;
  ev(s, { k: "move", seat, from, to, dir: steps >= 0 ? 1 : -1 });
  p.pos = to;
  if (steps > 0 && to < from) passGo(s, seat);
  land(s, seat, ctx);
}

function moveTo(s: State, seat: number, target: number, ctx: GameContext, noGo = false, mode?: LandMode): void {
  const p = s.seats[seat]!;
  const from = p.pos;
  ev(s, { k: "move", seat, from, to: target, dir: 1 });
  p.pos = target;
  if (target <= from && target !== from && !noGo) passGo(s, seat);
  else if (target === 0 && from !== 0 && !noGo) passGo(s, seat);
  land(s, seat, ctx, mode);
}

/** Was passiert auf dem Feld, auf dem `seat` gerade steht? */
function land(s: State, seat: number, ctx: GameContext, mode?: LandMode): void {
  const p = s.seats[seat]!;
  const f = field(p.pos);
  switch (f.kind) {
    case "street":
    case "club":
    case "power": {
      const prop = s.props[f.i]!;
      if (prop.owner < 0) {
        s.stage = "buy";
        say(s, `${p.name} landet auf ${f.name} – zu haben für ${euro(f.price!)}`);
        return;
      }
      if (prop.owner === seat) return say(s, `${p.name} ist zu Hause: ${f.name} 🏡`);
      if (prop.mortgaged) return say(s, `${f.name} ist beliehen – ${p.name} zahlt nichts`);
      let dice = s.dice ? s.dice[0] + s.dice[1] : 7;
      if (mode === "power") {
        const d: [number, number] = [die(ctx), die(ctx)];
        ev(s, { k: "dice", seat, d });
        dice = d[0] + d[1];
      }
      const rent = rentFor(s.props, f.i, dice, mode !== undefined);
      const what = f.kind === "club" ? "Mitgliedsbeitrag" : f.kind === "power" ? "Stromrechnung" : "Miete";
      say(s, `💸 ${p.name} zahlt ${euro(rent)} ${what} an ${nm(s, prop.owner)} (${f.name})`);
      charge(s, seat, rent, prop.owner, `${what} ${f.name}`);
      return;
    }
    case "tax":
      say(s, `🧾 ${p.name}: ${f.full}`);
      charge(s, seat, f.tax!, fineTo(s), f.name);
      return;
    case "ereignis":
    case "gemeinschaft":
      drawCard(s, seat, f.kind, ctx);
      return;
    case "gotojail":
      toJail(s, seat);
      return;
    case "parking":
      if (s.options.jackpot && s.pot > 0) {
        const amount = s.pot;
        s.pot = 0;
        gain(s, seat, amount);
        ev(s, { k: "pot", seat, amount });
        say(s, `🛶 ${p.name} chillt am Teich und räumt den Topf ab: ${euro(amount)}!`);
      } else say(s, `🛶 ${p.name} chillt am Teich.`);
      return;
    default:
      return;
  }
}

function drawCard(s: State, seat: number, deck: DeckId, ctx: GameContext): void {
  const pile = s.decks[deck];
  const idx = pile.shift();
  if (idx === undefined) return;
  const card = CARDS[deck][idx]!;
  if (card.fx.t !== "jailFree") pile.push(idx);
  const p = s.seats[seat]!;
  s.lastCard = { deck, text: card.text, seat, n: s.seq };
  ev(s, { k: "card", deck, text: card.text, seat });
  say(s, `${deck === "ereignis" ? "❓" : "📦"} ${p.name}: „${card.text}“`);
  const fx = card.fx;
  switch (fx.t) {
    case "money":
      if (fx.amount > 0) gain(s, seat, fx.amount);
      else charge(s, seat, -fx.amount, fineTo(s), "Kartenstrafe");
      return;
    case "moveTo":
      return moveTo(s, seat, fx.field, ctx, fx.noGo);
    case "moveRel":
      return moveBy(s, seat, fx.steps, ctx);
    case "jail":
      return toJail(s, seat);
    case "jailFree":
      p.jailCards.push(deck);
      return;
    case "repairs": {
      let sum = 0;
      for (const i of fieldsOf(s.props, seat)) {
        const h = s.props[i]!.houses;
        sum += h === 5 ? fx.hotel : h * fx.house;
      }
      if (sum > 0) charge(s, seat, sum, fineTo(s), "Renovierung");
      else say(s, `${p.name} hat nichts gebaut – Glück gehabt!`);
      return;
    }
    case "payEach":
      for (const o of active(s)) if (o.id !== seat) charge(s, seat, fx.amount, o.id, "Runde für alle");
      return;
    case "collectEach":
      for (const o of active(s)) if (o.id !== seat) charge(s, o.id, fx.amount, seat, "Geburtstag");
      return;
    case "nearestClub":
    case "nearestPower": {
      const list = fx.t === "nearestClub" ? CLUBS : POWERS;
      const target = list.find((i) => i > p.pos) ?? list[0]!;
      return moveTo(s, seat, target, ctx, false, fx.t === "nearestClub" ? "club" : "power");
    }
  }
}

/** Nach dem Landen: nochmal würfeln (Pasch) oder Zug beenden. */
function afterLanding(s: State): void {
  const p = s.seats[s.turn]!;
  s.stage = s.again && !p.inJail && !p.out ? "roll" : "done";
}

/** Nach einer Bewegung: Kaufentscheidung abwarten, sonst wie afterLanding. */
function settle(s: State): void {
  if (s.stage !== "buy") afterLanding(s);
}

function nextTurn(s: State): void {
  if (active(s).length <= 1) return finish(s);
  let i = s.turn;
  do i = (i + 1) % s.seats.length;
  while (s.seats[i]!.out);
  if (i <= s.turn) {
    s.round++;
    if (s.options.maxRounds > 0 && s.round > s.options.maxRounds) return finish(s);
  }
  s.turn = i;
  s.stage = "roll";
  s.dice = null;
  s.doubles = 0;
  s.again = false;
  ev(s, { k: "turn", seat: i });
}

function finish(s: State): void {
  const alive = active(s);
  let winner: Seat;
  if (alive.length === 1) {
    winner = alive[0]!;
    s.endMsg = `${winner.name} ist der Stadtbaron! Alle anderen sind pleite.`;
  } else {
    winner = [...alive].sort((a, b) => netWorth(b, s.props) - netWorth(a, s.props))[0]!;
    s.endMsg = `Rundenlimit erreicht – ${winner.name} ist mit ${euro(netWorth(winner, s.props))} Vermögen der Stadtbaron!`;
  }
  s.winner = winner.id;
  s.phase = "over";
  s.auction = null;
  s.trade = null;
  s.debts = [];
  s.botAt = null;
  say(s, `🏆 ${s.endMsg}`);
}

function goBankrupt(s: State, seat: number): void {
  const p = s.seats[seat]!;
  const mine = s.debts.filter((d) => d.seat === seat);
  const creditors = [...new Set(mine.map((d) => d.to))];
  const heir = creditors.length === 1 && creditors[0]! >= 0 && !s.seats[creditors[0]!]!.out ? creditors[0]! : -1;
  // Schulden dieses Platzes und Forderungen an ihn erledigen sich
  s.debts = s.debts.filter((d) => d.seat !== seat);
  for (const d of s.debts) if (d.to === seat) d.to = -1;

  for (const i of fieldsOf(s.props, seat)) {
    const prop = s.props[i]!;
    if (prop.houses > 0) {
      p.cash += Math.floor((prop.houses * field(i).house!) / 2);
      prop.houses = 0;
    }
    if (heir >= 0) prop.owner = heir;
    else {
      prop.owner = -1;
      prop.mortgaged = false;
    }
  }
  if (heir >= 0) {
    if (p.cash > 0) gain(s, heir, p.cash);
    s.seats[heir]!.jailCards.push(...p.jailCards);
  } else {
    for (const deck of p.jailCards) s.decks[deck].push(CARDS[deck].findIndex((c) => c.fx.t === "jailFree"));
  }
  p.jailCards = [];
  p.cash = 0;
  p.out = true;
  p.inJail = false;
  p.outOrder = ++s.outCount;
  ev(s, { k: "bankrupt", seat });
  say(s, `💥 ${p.name} ist pleite${heir >= 0 ? ` – alles geht an ${nm(s, heir)}` : " – alles geht an die Bank"}.`);

  if (s.trade && (s.trade.from === seat || s.trade.to === seat)) s.trade = null;
  if (s.auction) removeBidder(s, seat);
  if (active(s).length <= 1) return finish(s);
  if (s.turn === seat && !s.auction) nextTurn(s);
}

// ------------------------------------------------------------------ Auktion

function startAuction(s: State, fieldIdx: number, now: number): void {
  const n = s.seats.length;
  const bidders: number[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (s.turn + k) % n;
    if (!s.seats[i]!.out) bidders.push(i);
  }
  s.auction = { field: fieldIdx, high: 0, highSeat: -1, bidders, turn: 0, deadline: now + AUCTION_MS };
  ev(s, { k: "auction", field: fieldIdx });
  say(s, `🔨 Versteigerung: ${field(fieldIdx).name} (Wert ${euro(field(fieldIdx).price!)})`);
}

function removeBidder(s: State, seat: number): void {
  const a = s.auction!;
  const idx = a.bidders.indexOf(seat);
  if (idx < 0) return;
  a.bidders.splice(idx, 1);
  if (a.highSeat === seat) {
    a.highSeat = -1;
    a.high = 0;
  }
  if (idx < a.turn) a.turn--;
  if (a.turn >= a.bidders.length) a.turn = 0;
  checkAuctionEnd(s);
}

function checkAuctionEnd(s: State): void {
  const a = s.auction!;
  const done = a.bidders.length === 0 || (a.highSeat >= 0 && a.bidders[a.turn] === a.highSeat);
  if (!done) return;
  s.auction = null;
  if (a.highSeat >= 0 && !s.seats[a.highSeat]!.out) {
    const p = s.seats[a.highSeat]!;
    transfer(s, a.highSeat, a.high, -1);
    s.props[a.field]!.owner = a.highSeat;
    ev(s, { k: "buy", seat: a.highSeat, field: a.field });
    say(s, `🔨 Zuschlag! ${p.name} ersteigert ${field(a.field).name} für ${euro(a.high)}`);
  } else say(s, `🔨 Keiner wollte ${field(a.field).name} – bleibt bei der Bank.`);
  if (s.seats[s.turn]!.out) nextTurn(s);
  else afterLanding(s);
}

function advanceAuction(s: State, now: number): void {
  const a = s.auction!;
  a.turn = (a.turn + 1) % a.bidders.length;
  a.deadline = now + AUCTION_MS;
  checkAuctionEnd(s);
}

// ------------------------------------------------------------------ Handel

function tradeError(s: State, from: number, to: number, give: TradeSide, get: TradeSide): string | null {
  const a = s.seats[from];
  const b = s.seats[to];
  if (!a || !b || a.out || b.out || from === to) return "Ungültiger Handelspartner";
  if (give.cash > a.cash) return `${a.name} hat nicht so viel Geld`;
  if (get.cash > b.cash) return `${b.name} hat nicht so viel Geld`;
  if (give.cards > a.jailCards.length || get.cards > b.jailCards.length) return "So viele Zellen-Karten gibt es nicht";
  for (const f of give.fields) {
    if (s.props[f]?.owner !== from) return `${field(f).name} gehört nicht ${a.name}`;
    if (!tradeable(s.props, f)) return `${field(f).name}: erst die Häuser der Gruppe verkaufen`;
  }
  for (const f of get.fields) {
    if (s.props[f]?.owner !== to) return `${field(f).name} gehört nicht ${b.name}`;
    if (!tradeable(s.props, f)) return `${field(f).name}: erst die Häuser der Gruppe verkaufen`;
  }
  const empty = (t: TradeSide) => t.cash === 0 && t.cards === 0 && t.fields.length === 0;
  if (empty(give) && empty(get)) return "Das Angebot ist leer";
  return null;
}

function executeTrade(s: State, t: Trade): void {
  const a = s.seats[t.from]!;
  const b = s.seats[t.to]!;
  const net = t.give.cash - t.get.cash;
  if (net !== 0) {
    a.cash -= net;
    b.cash += net;
    ev(s, { k: "money", seat: t.from, delta: -net });
    ev(s, { k: "money", seat: t.to, delta: net });
  }
  for (const f of t.give.fields) s.props[f]!.owner = t.to;
  for (const f of t.get.fields) s.props[f]!.owner = t.from;
  for (let k = 0; k < t.give.cards; k++) b.jailCards.push(a.jailCards.pop()!);
  for (let k = 0; k < t.get.cards; k++) a.jailCards.push(b.jailCards.pop()!);
}

export function describeSide(t: TradeSide): string {
  const parts = t.fields.map((f) => field(f).name);
  if (t.cash) parts.push(euro(t.cash));
  if (t.cards) parts.push(`${t.cards}× Zellen-Karte`);
  return parts.length ? parts.join(", ") : "nichts";
}

// ------------------------------------------------------------------ Regeln je Platz

/** Darf Platz `seat` diesen Zug machen? (Rechte am Gerät sind schon geprüft) */
export function check(s: State, seat: number, m: Move): string | null {
  const p = s.seats[seat];
  if (!p) return "Unbekannter Platz";
  if (s.phase !== "play") return "Das Spiel läuft gerade nicht";
  if (p.out) return "Du bist schon pleite";
  const a = actor(s);
  const isActor = a?.seat === seat;
  switch (m.type) {
    case "roll":
      if (!isActor || a!.kind !== "turn" || s.stage !== "roll") return "Du kannst gerade nicht würfeln";
      return null;
    case "buy": {
      if (!isActor || a!.kind !== "buy") return "Gerade gibt es nichts zu kaufen";
      const price = field(p.pos).price!;
      return p.cash >= price ? null : `Dir fehlen ${euro(price - p.cash)} – beleihe etwas oder lass es versteigern`;
    }
    case "decline":
      return isActor && a!.kind === "buy" ? null : "Gerade gibt es nichts abzulehnen";
    case "bid": {
      if (!isActor || a!.kind !== "auction") return "Du bist nicht dran mit Bieten";
      const auc = s.auction!;
      if (m.amount <= auc.high) return `Du musst mehr als ${euro(auc.high)} bieten`;
      if (m.amount > p.cash) return "So viel Bargeld hast du nicht";
      return null;
    }
    case "pass":
      return isActor && a!.kind === "auction" ? null : "Du bist nicht dran mit Bieten";
    case "jailPay":
      if (!isActor || a!.kind !== "turn" || s.stage !== "roll" || !p.inJail) return "Gerade nicht möglich";
      return p.cash >= JAIL_FINE ? null : `Du brauchst ${euro(JAIL_FINE)} Kaution`;
    case "jailCard":
      if (!isActor || a!.kind !== "turn" || s.stage !== "roll" || !p.inJail) return "Gerade nicht möglich";
      return p.jailCards.length > 0 ? null : "Du hast keine Zellen-Karte";
    case "endTurn":
      return isActor && a!.kind === "turn" && s.stage === "done" ? null : "Du kannst den Zug jetzt nicht beenden";
    case "build":
    case "sell":
    case "mortgage":
    case "unmortgage": {
      if (managerSeat(s) !== seat) return "Verwalten geht nur, wenn du am Zug bist";
      const f = field(m.field);
      if (m.type === "build") {
        const err = buildError(s.props, seat, m.field, buildSite(s, seat));
        if (err) return err;
        return p.cash >= f.house! ? null : `Ein Haus kostet ${euro(f.house!)}`;
      }
      if (m.type === "sell") return sellError(s.props, seat, m.field);
      if (m.type === "mortgage") return mortgageError(s.props, seat, m.field);
      const prop = s.props[m.field];
      if (!prop || prop.owner !== seat || !prop.mortgaged) return "Das ist nicht beliehen";
      return p.cash >= unmortgageCost(m.field) ? null : `Auslösen kostet ${euro(unmortgageCost(m.field))}`;
    }
    case "bankrupt":
      return isActor && a!.kind === "debt" ? null : "Pleite erklären geht nur bei offenen Schulden";
    case "propose":
      if (managerSeat(s) !== seat || s.debts.length || s.stage === "buy") return "Handeln geht nur in deinem Zug";
      return tradeError(s, seat, m.to, m.give, m.get);
    case "respond":
      return isActor && a!.kind === "trade" ? null : "Es gibt kein Angebot an dich";
    case "cancelTrade":
      return s.trade?.from === seat ? null : "Du hast kein offenes Angebot";
    default:
      return "Unbekannter Zug";
  }
}

/** Zug ausführen (nach erfolgreicher Prüfung). */
export function exec(s: State, seat: number, m: Move, ctx: GameContext): void {
  const p = s.seats[seat]!;
  const now = ctx.now();
  switch (m.type) {
    case "roll": {
      const d: [number, number] = [die(ctx), die(ctx)];
      const total = d[0] + d[1];
      const dbl = d[0] === d[1];
      s.dice = d;
      ev(s, { k: "dice", seat, d });
      say(s, `🎲 ${p.name} würfelt ${d[0]} + ${d[1]}${dbl ? " – Pasch!" : ""}`);
      if (p.inJail) {
        s.again = false;
        if (dbl) {
          p.inJail = false;
          ev(s, { k: "free", seat });
          say(s, `🔓 Pasch! ${p.name} ist wieder frei.`);
        } else if (++p.jailTries >= 3) {
          p.inJail = false;
          ev(s, { k: "free", seat });
          say(s, `🔓 ${p.name} hat 3× kein Pasch – Kaution ${euro(JAIL_FINE)} und raus.`);
          charge(s, seat, JAIL_FINE, fineTo(s), "Kaution");
        } else {
          say(s, `🔒 Kein Pasch – ${p.name} bleibt in der Zelle (Versuch ${p.jailTries}/3).`);
          s.stage = "done";
          return;
        }
        s.stage = "done";
        moveBy(s, seat, total, ctx);
        return settle(s);
      }
      if (dbl && ++s.doubles >= 3) {
        say(s, `😵 Dreimal Pasch! ${p.name} war zu schnell unterwegs.`);
        toJail(s, seat);
        s.stage = "done";
        return;
      }
      s.again = dbl;
      s.stage = "done";
      moveBy(s, seat, total, ctx);
      return settle(s);
    }
    case "buy": {
      const f = field(p.pos);
      transfer(s, seat, f.price!, -1);
      s.props[f.i]!.owner = seat;
      ev(s, { k: "buy", seat, field: f.i });
      say(s, `🏠 ${p.name} kauft ${f.name} für ${euro(f.price!)}`);
      return afterLanding(s);
    }
    case "decline":
      if (s.options.auction) {
        s.stage = "done";
        return startAuction(s, p.pos, now);
      }
      say(s, `${p.name} lässt ${field(p.pos).name} liegen.`);
      return afterLanding(s);
    case "bid":
      s.auction!.high = m.amount;
      s.auction!.highSeat = seat;
      say(s, `🙋 ${p.name} bietet ${euro(m.amount)}`);
      return advanceAuction(s, now);
    case "pass":
      say(s, `🙅 ${p.name} steigt aus.`);
      s.auction!.deadline = now + AUCTION_MS;
      return removeBidder(s, seat);
    case "jailPay":
      p.inJail = false;
      transfer(s, seat, JAIL_FINE, fineTo(s));
      ev(s, { k: "free", seat });
      say(s, `🔓 ${p.name} zahlt ${euro(JAIL_FINE)} Kaution.`);
      return;
    case "jailCard": {
      const deck = p.jailCards.pop()!;
      s.decks[deck].push(CARDS[deck].findIndex((c) => c.fx.t === "jailFree"));
      p.inJail = false;
      ev(s, { k: "free", seat });
      say(s, `🔓 ${p.name} zeigt die Raus-aus-der-Zelle-Karte.`);
      return;
    }
    case "endTurn":
      return nextTurn(s);
    case "build": {
      const prop = s.props[m.field]!;
      const f = field(m.field);
      prop.houses++;
      transfer(s, seat, f.house!, -1);
      ev(s, { k: "build", field: m.field, houses: prop.houses, up: true });
      say(s, `🔨 ${p.name} baut ${prop.houses === 5 ? "ein Hotel" : `Haus ${prop.houses}`} auf ${f.name}`);
      return;
    }
    case "sell": {
      const prop = s.props[m.field]!;
      const f = field(m.field);
      prop.houses--;
      gain(s, seat, Math.floor(f.house! / 2));
      ev(s, { k: "build", field: m.field, houses: prop.houses, up: false });
      say(s, `🏚️ ${p.name} verkauft ein Gebäude auf ${f.name} (+${euro(Math.floor(f.house! / 2))})`);
      return;
    }
    case "mortgage":
      s.props[m.field]!.mortgaged = true;
      gain(s, seat, mortgageValue(m.field));
      ev(s, { k: "mortgage", field: m.field, on: true });
      say(s, `🏦 ${p.name} beleiht ${field(m.field).name} (+${euro(mortgageValue(m.field))})`);
      return;
    case "unmortgage":
      s.props[m.field]!.mortgaged = false;
      transfer(s, seat, unmortgageCost(m.field), -1);
      ev(s, { k: "mortgage", field: m.field, on: false });
      say(s, `🏦 ${p.name} löst ${field(m.field).name} aus (−${euro(unmortgageCost(m.field))})`);
      return;
    case "bankrupt":
      return goBankrupt(s, seat);
    case "propose":
      s.trade = { from: seat, to: m.to, give: m.give, get: m.get, deadline: now + TRADE_MS };
      say(s, `🤝 ${p.name} bietet ${nm(s, m.to)} einen Handel an: ${describeSide(m.give)} gegen ${describeSide(m.get)}`);
      return;
    case "respond": {
      const t = s.trade!;
      s.trade = null;
      if (m.accept && !tradeError(s, t.from, t.to, t.give, t.get)) {
        executeTrade(s, t);
        ev(s, { k: "trade", ok: true });
        say(s, `🤝 Deal! ${nm(s, t.from)} und ${nm(s, t.to)} sind sich einig.`);
      } else {
        ev(s, { k: "trade", ok: false });
        say(s, `🙅 ${nm(s, t.to)} lehnt den Handel ab.`);
      }
      return;
    }
    case "cancelTrade":
      s.trade = null;
      say(s, `${p.name} zieht das Angebot zurück.`);
      return;
    default:
      return;
  }
}

// ------------------------------------------------------------------ Tisch-Aufbau

function setupError(s: State, playerId: string, m: Move, ctx: GameContext): string | null {
  const isHost = ctx.hostId === playerId;
  const target = "seat" in m ? s.seats[m.seat] : undefined;
  switch (m.type) {
    case "addSeat":
      if (s.seats.length >= MAX_SEATS) return `Maximal ${MAX_SEATS} Plätze`;
      if (m.bot && !isHost) return "Nur der Host kann Bots hinzufügen";
      if (!m.bot && !s.seats.some((p) => p.ctrl === playerId)) return "Du sitzt nicht am Tisch";
      return null;
    case "removeSeat":
      if (!target || target.kind === "player") return "Diesen Platz kann man nicht entfernen";
      return isHost || target.ctrl === playerId ? null : "Das ist nicht dein Platz";
    case "token":
      if (!target) return "Unbekannter Platz";
      if (!(target.ctrl === playerId || (target.bot && isHost))) return "Das ist nicht deine Figur";
      if (!TOKENS.some((t) => t.id === m.token)) return "Unbekannte Figur";
      return s.seats.some((p) => p.token === m.token && p.id !== target.id) ? "Diese Figur ist schon vergeben" : null;
    case "rename":
      if (!target || target.kind === "player") return "Diesen Namen kann man hier nicht ändern";
      if (!(target.ctrl === playerId || (target.bot && isHost))) return "Das ist nicht dein Platz";
      return cleanName(m.name) ? null : "Name darf nicht leer sein";
    case "options":
      return isHost ? null : "Nur der Host stellt die Regeln ein";
    case "begin":
      if (!isHost) return "Nur der Host kann loslegen";
      return s.seats.length >= MIN_SEATS ? null : `Mindestens ${MIN_SEATS} Spieler – füge einen Bot oder Mitspieler hinzu`;
    default:
      return "Das Spiel hat noch nicht begonnen";
  }
}

function setupExec(s: State, playerId: string, m: Move, ctx: GameContext): void {
  switch (m.type) {
    case "addSeat":
      if (m.bot) {
        const used = new Set(s.seats.map((p) => p.name));
        const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${s.seats.length + 1}`;
        const seat = newSeat(s, "bot", name, null);
        seat.style = Math.round(ctx.random() * 100) / 100;
        s.seats.push(seat);
      } else {
        const owner = s.seats.find((p) => p.ctrl === playerId)!;
        const n = s.seats.filter((p) => p.ctrl === playerId).length + 1;
        s.seats.push(newSeat(s, "local", cleanName(`${owner.name} ${n}`) || `Gast ${n}`, playerId));
      }
      return;
    case "removeSeat":
      s.seats.splice(m.seat, 1);
      s.seats.forEach((p, i) => (p.id = i));
      return;
    case "token":
      s.seats[m.seat]!.token = m.token;
      return;
    case "rename":
      s.seats[m.seat]!.name = cleanName(m.name);
      return;
    case "options":
      Object.assign(s.options, m.options);
      return;
    case "begin": {
      s.phase = "play";
      for (const p of s.seats) {
        p.cash = s.options.startCash;
        p.pos = 0;
      }
      s.turn = Math.floor(ctx.random() * s.seats.length);
      s.round = 1;
      s.stage = "roll";
      ev(s, { k: "turn", seat: s.turn });
      say(s, `🎉 Los geht's! ${nm(s, s.turn)} beginnt. Jeder startet mit ${euro(s.options.startCash)}.`);
      return;
    }
    default:
      return;
  }
}

// ------------------------------------------------------------------ Rechte & Bots

/** Welcher Platz handelt für dieses Gerät bei diesem Zug? */
function seatFor(s: State, playerId: string, m: Move): number | null {
  let seat: number | null;
  if (m.type === "cancelTrade") seat = s.trade?.from ?? null;
  else if (m.type === "propose" || m.type === "build" || m.type === "sell" || m.type === "mortgage" || m.type === "unmortgage")
    seat = managerSeat(s);
  else seat = actor(s)?.seat ?? null;
  if (seat === null) return null;
  const p = s.seats[seat]!;
  return p.ctrl === playerId && !p.bot ? seat : null;
}

/** Bot-Pause: lang genug, dass die Animation der letzten Aktion zu sehen ist. */
function animMs(s: State): number {
  let ms = 700;
  for (const e of s.events) {
    if (e.k === "dice") ms += 900;
    if (e.k === "move" && e.dir !== 0) ms += Math.min(40, (e.dir * (e.to - e.from) + 40) % 40) * 230;
    if (e.k === "card") ms += 2200;
    if (e.k === "jail") ms += 700;
  }
  return Math.min(ms, 9000);
}

function schedule(s: State, ctx: GameContext): void {
  const a = actor(s);
  s.botAt = a && s.seats[a.seat]!.bot ? ctx.now() + animMs(s) : null;
}

function begin(s: State): void {
  s.seq++;
  s.events = [];
}

function botStep(s: State, ctx: GameContext): void {
  const a = actor(s);
  if (!a) return;
  const seat = a.seat;
  const first = botMove(s, seat);
  const fallbacks: Move[] = [
    first,
    { type: "endTurn" },
    { type: "roll" },
    { type: "decline" },
    { type: "pass" },
    { type: "respond", accept: false },
    { type: "bankrupt" },
  ];
  for (const m of fallbacks) {
    if (m.type === "propose") {
      s.tradeTries.push(tradeKey(seat, m.to, m.get.fields, s.round));
      if (s.tradeTries.length > 60) s.tradeTries.splice(0, s.tradeTries.length - 60);
    }
    if (check(s, seat, m) === null) {
      exec(s, seat, m, ctx);
      return;
    }
  }
}

// ------------------------------------------------------------------ Spiel

export default defineGame<State, Move, View>({
  meta: {
    id: "stadtbaron",
    name: "Stadtbaron",
    description: "Kaufen, bauen, abkassieren: das große Brettspiel um Sulbergturm & Co. – mit Bots und Pass & Play.",
    icon: "🎩",
    thumbnail: "/stadtbaron/thumb.svg",
    rules: [
      "Würfeln, ziehen, Straßen kaufen – wer auf deiner Straße landet, zahlt Miete.",
      "Alle Straßen einer Farbe? Dann Miete doppelt und du darfst gleichmäßig Häuser bis zum Hotel bauen.",
      "Optional: Bauen nur auf der Straße, auf der deine Figur gerade steht – das Spiel wird gemütlicher.",
      "Pasch = nochmal würfeln, 3× Pasch = Ausnüchterungszelle. Raus per Pasch, 50 € oder Karte.",
      "Knapp bei Kasse? Grundstücke beleihen, Häuser verkaufen oder handeln. Wer nicht zahlen kann, ist pleite.",
      "Allein oder zu zweit? Nach dem Start Bots 🤖 oder Pass-&-Play-Plätze 📱 dazunehmen.",
    ],
    minPlayers: 1,
    maxPlayers: MAX_SEATS,
  },

  setup(ctx) {
    const s: State = {
      phase: "setup",
      seats: [],
      props: FIELDS.map((f): Prop | null => (BUYABLE.includes(f.i) ? { owner: -1, houses: 0, mortgaged: false } : null)),
      options: { auction: true, jackpot: false, maxRounds: 0, startCash: 1500, buildOnSite: false },
      turn: 0,
      stage: "roll",
      dice: null,
      doubles: 0,
      again: false,
      round: 0,
      auction: null,
      trade: null,
      debts: [],
      pot: 0,
      decks: {
        ereignis: shuffle(CARDS.ereignis.map((_, i) => i), ctx),
        gemeinschaft: shuffle(CARDS.gemeinschaft.map((_, i) => i), ctx),
      },
      lastCard: null,
      log: [],
      seq: 0,
      events: [],
      botAt: null,
      outCount: 0,
      winner: null,
      endMsg: "",
      tradeTries: [],
    };
    for (const pl of ctx.players.slice(0, MAX_SEATS)) s.seats.push(newSeat(s, "player", pl.name, pl.id));
    // Wer allein startet, bekommt gleich einen Bot an den Tisch
    if (s.seats.length === 1) setupExec(s, "", { type: "addSeat", bot: true }, ctx);
    say(s, "Willkommen in der Stadt! Wählt eure Figuren – der Host legt los.");
    return s;
  },

  validateMove(s, playerId, raw, ctx) {
    const m = parseMove(raw);
    if (!m) return "Ungültiger Zug";
    if (s.phase === "over") return "Das Spiel ist vorbei";
    if (s.phase === "setup") return setupError(s, playerId, m, ctx);
    if (m.type === "botify" || m.type === "reclaim") {
      const t = s.seats[m.seat];
      if (!t || t.out) return "Unbekannter Platz";
      if (m.type === "botify") {
        if (t.bot) return "Spielt schon als Bot";
        return ctx.hostId === playerId || t.ctrl === playerId ? null : "Nur der Host kann einen Bot einsetzen";
      }
      if (!t.bot || t.kind === "bot") return "Das ist kein übernommener Platz";
      return t.home === playerId || ctx.hostId === playerId ? null : "Das ist nicht dein Platz";
    }
    const seat = seatFor(s, playerId, m);
    if (seat === null) {
      const a = actor(s);
      return a ? `${nm(s, a.seat)} ist gerade dran` : "Du bist nicht dran";
    }
    return check(s, seat, m);
  },

  applyMove(s, playerId, m, ctx) {
    begin(s);
    if (s.phase === "setup") setupExec(s, playerId, m, ctx);
    else if (m.type === "botify") {
      s.seats[m.seat]!.bot = true;
      say(s, `🤖 Ein Bot übernimmt für ${nm(s, m.seat)}.`);
    } else if (m.type === "reclaim") {
      const t = s.seats[m.seat]!;
      t.bot = false;
      t.ctrl = t.home;
      say(s, `🙋 ${t.name} spielt wieder selbst.`);
    } else {
      const seat = seatFor(s, playerId, m)!;
      exec(s, seat, m, ctx);
    }
    if (s.phase === "play") settleDebts(s);
    schedule(s, ctx);
    return s;
  },

  getView(s, _playerId, ctx) {
    const { decks: _d, botAt: _b, tradeTries: _t, ...pub } = s;
    return {
      ...pub,
      log: s.log.slice(-25),
      now: ctx.now(),
      host: ctx.hostId ?? null,
      housesLeft: housesLeft(s.props),
      hotelsLeft: hotelsLeft(s.props),
    };
  },

  getResult(s) {
    if (s.phase !== "over" || s.winner === null) return null;
    const w = s.seats[s.winner]!;
    return { winners: !w.bot && w.ctrl ? [w.ctrl] : [], message: `🎩 ${s.endMsg}` };
  },

  nextDeadline(s) {
    if (s.phase !== "play") return null;
    const times: number[] = [];
    if (s.botAt !== null) times.push(s.botAt);
    const a = actor(s);
    if (a && !s.seats[a.seat]!.bot) {
      if (a.kind === "auction") times.push(s.auction!.deadline);
      if (a.kind === "trade") times.push(s.trade!.deadline);
    }
    return times.length ? Math.min(...times) : null;
  },

  onTimeout(s, ctx) {
    if (s.phase !== "play") return s;
    begin(s);
    const now = ctx.now();
    const a = actor(s);
    if (a && !s.seats[a.seat]!.bot && a.kind === "trade" && now >= s.trade!.deadline) {
      say(s, `⌛ ${nm(s, a.seat)} hat nicht geantwortet – Angebot verfallen.`);
      s.trade = null;
    } else if (a && !s.seats[a.seat]!.bot && a.kind === "auction" && now >= s.auction!.deadline) {
      say(s, `⌛ ${nm(s, a.seat)} war zu langsam und steigt aus.`);
      removeBidder(s, a.seat);
    } else if (s.botAt !== null && now >= s.botAt) {
      botStep(s, ctx);
    }
    if (s.phase === "play") settleDebts(s);
    schedule(s, ctx);
    return s;
  },
});
