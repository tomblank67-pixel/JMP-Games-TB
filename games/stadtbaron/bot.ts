/**
 * Stadtbaron – KI-Gegner (nur Server). Rein und deterministisch: gleiche Lage → gleicher Zug.
 *
 * Ein Aufruf liefert genau EINEN Zug für den Platz, der gerade handeln muss.
 * Der Server ruft das mit Pausen auf, damit man den Bots beim Spielen zusehen kann.
 *
 * Grundidee: Jeder Besitz hat einen „Positionswert“ (Kaufpreis + Bonus für komplette
 * Farbgruppen und mehrere Clubs). Kaufen, Bieten und Handeln vergleichen diese Werte.
 * `style` (0 = Sparfuchs … 1 = Zocker) verschiebt Reserven und Gebote.
 */
import { BUYABLE, CLUBS, GROUP_ORDER, GROUPS, POWERS, type GroupId } from "./board";
import {
  actor,
  buildError,
  buildSite,
  field,
  housesLeft,
  liquidValue,
  mortgageError,
  ownsGroup,
  rentFor,
  sellError,
  tradeable,
  unmortgageCost,
  type Prop,
  type State,
  type Trade,
  type TradeSide,
} from "./rules";
import type { Move } from "./server";

/** Schlüssel für schon versuchte Bot-Angebote (verhindert Wiederholungen) */
export function tradeKey(seat: number, to: number, getFields: number[], round: number): string {
  return `${seat}:${to}:${[...getFields].sort((a, b) => a - b).join("-")}:${round}`;
}

// ------------------------------------------------------------------ Bewertung

/** Positionswert eines Platzes bei gegebener Besitzverteilung (owner je Feld) */
function positionScore(seat: number, owners: number[], props: (Prop | null)[]): number {
  let v = 0;
  for (const i of BUYABLE) {
    if (owners[i] !== seat) continue;
    v += (field(i).price ?? 0) * (props[i]!.mortgaged ? 0.6 : 1);
  }
  for (const g of GROUP_ORDER) {
    const fs = GROUPS[g].fields;
    const n = fs.filter((f) => owners[f] === seat).length;
    const sum = fs.reduce((a, f) => a + (field(f).price ?? 0), 0);
    if (n === fs.length) v += sum * 1.6;
    else if (n === fs.length - 1 && fs.length === 3) v += sum * 0.15;
  }
  const clubs = CLUBS.filter((f) => owners[f] === seat).length;
  v += clubs * clubs * 30;
  if (POWERS.every((f) => owners[f] === seat)) v += 60;
  return v;
}

function owners(props: (Prop | null)[]): number[] {
  return props.map((p) => p?.owner ?? -1);
}

/** Wie viel Bargeld möchte der Bot in der Hinterhand haben? */
function reserve(s: State, seat: number): number {
  const me = s.seats[seat]!;
  let maxRent = 0;
  for (const i of BUYABLE) {
    const p = s.props[i]!;
    if (p.owner >= 0 && p.owner !== seat) maxRent = Math.max(maxRent, rentFor(s.props, i, 7));
  }
  const unowned = BUYABLE.filter((i) => s.props[i]!.owner < 0).length;
  const base = unowned > 14 ? 60 : 150;
  return Math.round((base + Math.min(maxRent, 1200) * 0.45) * (1.25 - me.style * 0.5));
}

/** Würde der Besitz von `f` eine Gruppe für `seat` vervollständigen? */
function completesFor(props: (Prop | null)[], seat: number, f: number): boolean {
  const g = field(f).group;
  if (!g) return false;
  return GROUPS[g].fields.every((x) => x === f || props[x]!.owner === seat);
}

/** Blockiert der Kauf eine fast komplette Gruppe eines Gegners? */
function blocksOther(s: State, seat: number, f: number): boolean {
  const g = field(f).group;
  if (!g) return false;
  return s.seats.some((o) => !o.out && o.id !== seat && completesFor(s.props, o.id, f));
}

function propertyWorth(s: State, seat: number, f: number): number {
  const price = field(f).price ?? 0;
  let w = price * (0.85 + s.seats[seat]!.style * 0.35);
  if (completesFor(s.props, seat, f)) w += price * 1.1;
  else if (blocksOther(s, seat, f)) w += price * 0.5;
  if (field(f).kind === "club") w += CLUBS.filter((c) => s.props[c]!.owner === seat).length * 25;
  return Math.round(w);
}

// ------------------------------------------------------------------ Teil-Entscheidungen

/** Geld beschaffen: erst Einzelstücke beleihen, dann Häuser verkaufen, dann den Rest beleihen. */
function raiseCash(s: State, seat: number): Move | null {
  const mine = BUYABLE.filter((i) => s.props[i]!.owner === seat);
  const inFullGroup = (i: number) => {
    const g = field(i).group;
    return g ? ownsGroup(s.props, seat, g) : false;
  };
  const byPrice = (a: number, b: number) => (field(a).price ?? 0) - (field(b).price ?? 0);
  const loose = mine.filter((i) => !inFullGroup(i) && !mortgageError(s.props, seat, i)).sort(byPrice);
  if (loose.length) return { type: "mortgage", field: loose[0]! };
  const sellable = mine.filter((i) => !sellError(s.props, seat, i)).sort(byPrice);
  if (sellable.length) return { type: "sell", field: sellable[0]! };
  const rest = mine.filter((i) => !mortgageError(s.props, seat, i)).sort(byPrice);
  if (rest.length) return { type: "mortgage", field: rest[0]! };
  return null;
}

/** Bauen oder Hypotheken auslösen, wenn genug Geld übrig ist. */
function manage(s: State, seat: number): Move | null {
  const me = s.seats[seat]!;
  const res = reserve(s, seat);
  // 1. Hypotheken in kompletten Gruppen auslösen (sonst kann man nicht bauen)
  const mortgaged = BUYABLE.filter((i) => s.props[i]!.owner === seat && s.props[i]!.mortgaged);
  const priority = mortgaged.sort((a, b) => Number(completesFor(s.props, seat, b)) - Number(completesFor(s.props, seat, a)));
  for (const i of priority) {
    const cost = unmortgageCost(i);
    const needed = completesFor(s.props, seat, i) ? res : res * 2;
    if (me.cash - cost >= needed) return { type: "unmortgage", field: i };
  }
  // 2. Bauen: Gruppen mit gutem Preis-Leistungs-Verhältnis zuerst, gleichmäßig
  const groupRank: GroupId[] = ["orange", "rot", "hellblau", "pink", "gelb", "gruen", "dunkelblau", "braun"];
  for (const g of groupRank) {
    if (!ownsGroup(s.props, seat, g)) continue;
    const fs = [...GROUPS[g].fields].sort((a, b) => s.props[a]!.houses - s.props[b]!.houses || b - a);
    for (const f of fs) {
      if (buildError(s.props, seat, f, buildSite(s, seat))) continue;
      const cost = field(f).house!;
      // bis 3 Häuser lohnt sich am meisten – danach nur mit dickem Polster
      const extra = s.props[f]!.houses >= 3 ? res * 0.6 : 0;
      if (me.cash - cost >= res + extra) return { type: "build", field: f };
    }
  }
  // 3. „Nur bauen, wo du stehst“: Ist die Bank leer, Häuser aus einer schwächeren Gruppe
  //    abreißen, damit es hier weitergeht (sonst Häuser-Patt: alles verteilt, nie ein Hotel)
  const site = buildSite(s, seat);
  if (site !== undefined && housesLeft(s.props) <= 0 && field(site).kind === "street") {
    const p = s.props[site]!;
    const g = field(site).group!;
    const blocked = buildError(s.props, seat, site, site) === "Die Bank hat keine Gebäude mehr";
    if (blocked && p.houses < 4 && me.cash - field(site).house! >= res) {
      for (const weaker of groupRank.slice(groupRank.indexOf(g) + 1).reverse()) {
        const f = GROUPS[weaker].fields.find((x) => !sellError(s.props, seat, x) && s.props[x]!.houses < 5);
        if (f !== undefined) return { type: "sell", field: f };
      }
    }
  }
  return null;
}

function auctionMove(s: State, seat: number): Move {
  const a = s.auction!;
  const me = s.seats[seat]!;
  const limit = Math.min(propertyWorth(s, seat, a.field), me.cash - Math.round(reserve(s, seat) * 0.5));
  const step = a.high < 100 ? 10 : a.high < 300 ? 20 : 50;
  const bid = Math.max(a.high + step, a.high === 0 ? Math.round((field(a.field).price ?? 0) * 0.4 / 10) * 10 : 0);
  if (bid <= limit && bid <= me.cash) return { type: "bid", amount: bid };
  return { type: "pass" };
}

/** Bewertet ein Angebot aus Sicht des Empfängers (Bot) */
export function acceptTrade(s: State, t: Trade): boolean {
  const before = owners(s.props);
  const after = [...before];
  for (const f of t.give.fields) after[f] = t.to;
  for (const f of t.get.fields) after[f] = t.from;
  const me = s.seats[t.to]!;
  const cashMe = t.give.cash - t.get.cash + (t.give.cards - t.get.cards) * 40;
  const dMe = positionScore(t.to, after, s.props) - positionScore(t.to, before, s.props) + cashMe;
  const dThem = positionScore(t.from, after, s.props) - positionScore(t.from, before, s.props) - cashMe;
  if (me.cash - t.get.cash + t.give.cash < 0) return false;
  // Der Bot will gewinnen – und dem Gegner keinen Riesenvorteil schenken
  const greed = 0.3 + (1 - me.style) * 0.2;
  return dMe > 15 && dMe >= Math.max(0, dThem) * greed;
}

/** Bot sucht sich einen sinnvollen Handel (fehlende Straße einer Gruppe) */
function proposeTrade(s: State, seat: number): Move | null {
  const me = s.seats[seat]!;
  if (s.tradeTries.some((k) => k.startsWith(`${seat}:`) && k.endsWith(`:${s.round}`))) return null;
  const res = reserve(s, seat);
  for (const g of GROUP_ORDER) {
    const fs = GROUPS[g].fields;
    const missing = fs.filter((f) => s.props[f]!.owner !== seat);
    if (missing.length !== 1) continue;
    const want = missing[0]!;
    const owner = s.props[want]!.owner;
    if (owner < 0 || s.seats[owner]!.out || !tradeable(s.props, want)) continue;
    if (s.tradeTries.includes(tradeKey(seat, owner, [want], s.round))) continue;
    // a) Tausch: Der Partner braucht eine Straße von mir für SEINE Gruppe
    const swap = BUYABLE.find(
      (f) => s.props[f]!.owner === seat && tradeable(s.props, f) && field(f).group !== g && completesFor(s.props, owner, f),
    );
    const give: TradeSide = { cash: 0, fields: [], cards: 0 };
    const get: TradeSide = { cash: 0, fields: [want], cards: 0 };
    if (swap !== undefined) {
      give.fields.push(swap);
      const diff = (field(want).price ?? 0) - (field(swap).price ?? 0);
      if (diff > 0) give.cash = Math.min(diff, Math.max(0, me.cash - res));
      else get.cash = Math.min(-diff, s.seats[owner]!.cash);
    } else {
      // b) Barangebot: Preis + ein guter Teil des Gruppen-Bonus
      const sum = fs.reduce((a, f) => a + (field(f).price ?? 0), 0);
      const top = (field(want).price ?? 0) * 1.3 + sum * (0.5 + me.style * 0.3);
      const offer = Math.floor(Math.min(top, me.cash - res * 0.6) / 10) * 10;
      if (offer < (field(want).price ?? 0) * 1.5) continue;
      give.cash = offer;
    }
    return { type: "propose", to: owner, give, get };
  }
  return null;
}

// ------------------------------------------------------------------ Hauptentscheidung

export function botMove(s: State, seat: number): Move {
  const a = actor(s);
  const me = s.seats[seat]!;
  if (!a || a.seat !== seat) return { type: "endTurn" };

  switch (a.kind) {
    case "debt":
      return raiseCash(s, seat) ?? { type: "bankrupt" };
    case "trade":
      return { type: "respond", accept: acceptTrade(s, s.trade!) };
    case "auction":
      return auctionMove(s, seat);
    case "buy": {
      const f = me.pos;
      const price = field(f).price!;
      const res = reserve(s, seat) * 0.5;
      const special = completesFor(s.props, seat, f) || blocksOther(s, seat, f);
      if (me.cash - price >= res || (special && me.cash >= price)) return { type: "buy" };
      // Für eine komplette Gruppe lohnt sich eine Hypothek
      if (special && liquidValue(me, s.props) - price > res) {
        const m = raiseCash(s, seat);
        if (m && m.type === "mortgage") return m;
      }
      return { type: "decline" };
    }
    case "turn": {
      if (s.stage === "roll") {
        if (me.inJail) {
          const unowned = BUYABLE.filter((i) => s.props[i]!.owner < 0).length;
          if (unowned > 6 && me.jailCards.length) return { type: "jailCard" };
          if (unowned > 10 && me.cash > 350) return { type: "jailPay" };
          if (me.jailTries >= 2 && me.jailCards.length) return { type: "jailCard" };
          return { type: "roll" };
        }
        return manage(s, seat) ?? { type: "roll" };
      }
      return manage(s, seat) ?? proposeTrade(s, seat) ?? { type: "endTurn" };
    }
  }
}
