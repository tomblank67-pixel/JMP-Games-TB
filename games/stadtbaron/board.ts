/**
 * Stadtbaron – Brett, Preise und Karten (reine Daten, von Server UND Client genutzt).
 *
 * 40 Felder im Uhrzeigersinn, Feld 0 = LOS (Ecke unten rechts).
 * Nichts hier ist geheim: Die Reihenfolge der Kartenstapel mischt allein der Server.
 */

export type GroupId = "braun" | "hellblau" | "pink" | "orange" | "rot" | "gelb" | "gruen" | "dunkelblau";

export type FieldKind = "go" | "street" | "club" | "power" | "tax" | "ereignis" | "gemeinschaft" | "jail" | "parking" | "gotojail";

export interface Field {
  /** Feldnummer 0–39 */
  i: number;
  kind: FieldKind;
  /** Kurzer Name fürs Brett */
  name: string;
  /** Langer Name (Besitzrechtskarte, Protokoll) */
  full: string;
  icon: string;
  group?: GroupId;
  price?: number;
  /** Straßen: Miete unbebaut, 1–4 Häuser, Hotel */
  rent?: [number, number, number, number, number, number];
  /** Baukosten pro Haus/Hotel */
  house?: number;
  /** Steuerfelder: Betrag */
  tax?: number;
}

export interface GroupInfo {
  id: GroupId;
  name: string;
  /** CSS-Farbe – nur aus Design-Variablen gemischt (Tag/Nacht passen sich an) */
  color: string;
  fields: number[];
}

export const GROUPS: Record<GroupId, GroupInfo> = {
  braun: { id: "braun", name: "Braun", color: "color-mix(in srgb, var(--fun-2) 55%, var(--text))", fields: [1, 3] },
  hellblau: { id: "hellblau", name: "Hellblau", color: "var(--fun-5)", fields: [6, 8, 9] },
  pink: { id: "pink", name: "Pink", color: "color-mix(in srgb, var(--fun-1) 55%, var(--fun-6))", fields: [11, 13, 14] },
  orange: { id: "orange", name: "Orange", color: "var(--fun-2)", fields: [16, 18, 19] },
  rot: { id: "rot", name: "Rot", color: "var(--fun-1)", fields: [21, 23, 24] },
  gelb: { id: "gelb", name: "Gelb", color: "var(--fun-3)", fields: [26, 27, 29] },
  gruen: { id: "gruen", name: "Grün", color: "color-mix(in srgb, var(--fun-4) 78%, var(--text))", fields: [31, 32, 34] },
  dunkelblau: { id: "dunkelblau", name: "Dunkelblau", color: "var(--accent)", fields: [37, 39] },
};

export const GROUP_ORDER: GroupId[] = ["braun", "hellblau", "pink", "orange", "rot", "gelb", "gruen", "dunkelblau"];

const street = (
  i: number,
  name: string,
  icon: string,
  group: GroupId,
  price: number,
  house: number,
  rent: [number, number, number, number, number, number],
): Field => ({ i, kind: "street", name, full: name, icon, group, price, house, rent });

const club = (i: number, name: string, icon: string): Field => ({ i, kind: "club", name, full: name, icon, price: 200 });
const power = (i: number, name: string, icon: string): Field => ({ i, kind: "power", name, full: name, icon, price: 150 });
const ereignis = (i: number): Field => ({ i, kind: "ereignis", name: "Ereignis", full: "Ereignisfeld", icon: "❓" });
const gemein = (i: number): Field => ({ i, kind: "gemeinschaft", name: "Gemeinschaft", full: "Gemeinschaftsfeld", icon: "📦" });

export const FIELDS: Field[] = [
  { i: 0, kind: "go", name: "LOS", full: "LOS – Zahltag! (200 € kassieren)", icon: "💰" },
  street(1, "Pennerbank", "🪑", "braun", 60, 50, [2, 10, 30, 90, 160, 250]),
  gemein(2),
  street(3, "Große Busse", "🚌", "braun", 60, 50, [4, 20, 60, 180, 320, 450]),
  { i: 4, kind: "tax", name: "Einkommensteuer", full: "Einkommensteuer (Rundfunkbeitrag & Finanzamt – 200 €)", icon: "🧾", tax: 200 },
  club(5, "Social Club Süd", "🍸"),
  street(6, "Lns Gelände", "🏟️", "hellblau", 100, 50, [6, 30, 90, 270, 400, 550]),
  ereignis(7),
  street(8, "Obertorteich", "🦆", "hellblau", 100, 50, [6, 30, 90, 270, 400, 550]),
  street(9, "Mathis Park", "🌳", "hellblau", 120, 50, [8, 40, 100, 300, 450, 600]),
  { i: 10, kind: "jail", name: "Zelle", full: "Gefängnis / Nur zu Besuch (Ausnüchterungszelle)", icon: "🚔" },
  street(11, "Kälim Eckbank", "🪑", "pink", 140, 100, [10, 50, 150, 450, 625, 750]),
  power(12, "Atomkraftwerk", "☢️"),
  street(13, "Rewe Park", "🛒", "pink", 140, 100, [10, 50, 150, 450, 625, 750]),
  street(14, "Alter Bahnhof", "🚂", "pink", 160, 100, [12, 60, 180, 500, 700, 900]),
  club(15, "Social Club West", "🍹"),
  street(16, "Swan Eckbank", "🦢", "orange", 180, 100, [14, 70, 200, 550, 750, 950]),
  gemein(17),
  street(18, "Zob Turm", "🏢", "orange", 180, 100, [14, 70, 200, 550, 750, 950]),
  street(19, "ALS", "🏫", "orange", 200, 100, [16, 80, 220, 600, 800, 1000]),
  { i: 20, kind: "parking", name: "Frei Parken", full: "Frei Parken (Chillen am Teich)", icon: "🛶" },
  street(21, "Wall", "🧱", "rot", 220, 150, [18, 90, 250, 700, 875, 1050]),
  ereignis(22),
  street(23, "Talwiese", "🌾", "rot", 220, 150, [18, 90, 250, 700, 875, 1050]),
  street(24, "Schützen", "🎯", "rot", 240, 150, [20, 100, 300, 750, 925, 1100]),
  club(25, "Social Club Nord", "🍻"),
  street(26, "SpaceStar", "🚀", "gelb", 260, 150, [22, 110, 330, 800, 975, 1150]),
  street(27, "Gewölbekeller", "🍷", "gelb", 260, 150, [22, 110, 330, 800, 975, 1150]),
  power(28, "Gaskraftwerk", "🔥"),
  street(29, "Euzenberg", "⛰️", "gelb", 280, 150, [24, 120, 360, 850, 1025, 1200]),
  { i: 30, kind: "gotojail", name: "Ab in die Zelle!", full: "Gehe ins Gefängnis (Ab in die Ausnüchterungszelle!)", icon: "👮" },
  street(31, "Kassel", "🏙️", "gruen", 300, 200, [26, 130, 390, 900, 1100, 1275]),
  street(32, "ZentraleB", "🏛️", "gruen", 300, 200, [26, 130, 390, 900, 1100, 1275]),
  gemein(33),
  street(34, "JR", "🎸", "gruen", 320, 200, [28, 150, 450, 1000, 1200, 1400]),
  club(35, "Social Club Ost", "🥂"),
  ereignis(36),
  street(37, "Sulbergturm", "🗼", "dunkelblau", 350, 200, [35, 175, 500, 1100, 1300, 1500]),
  { i: 38, kind: "tax", name: "Zusatzsteuer", full: "Zusatzsteuer (Luxus-Steuer – 100 €)", icon: "💎", tax: 100 },
  street(39, "Marktstrasse", "🛍️", "dunkelblau", 400, 200, [50, 200, 600, 1400, 1700, 2000]),
];

export const BOARD_SIZE = 40;
export const JAIL = 10;
export const GO_MONEY = 200;
export const JAIL_FINE = 50;
/** Abgabe der Social Clubs je nach Anzahl im Besitz */
export const CLUB_RENT = [0, 25, 50, 100, 200];
/** Kraftwerke: Würfelaugen × Faktor (1 bzw. 2 im Besitz) */
export const POWER_FACTOR = [0, 4, 10];
/** Bank-Vorrat an Gebäuden */
export const HOUSE_SUPPLY = 32;
export const HOTEL_SUPPLY = 12;

/** Alle kaufbaren Felder */
export const BUYABLE = FIELDS.filter((f) => f.price !== undefined).map((f) => f.i);
export const CLUBS = [5, 15, 25, 35];
export const POWERS = [12, 28];

// ------------------------------------------------------------------ Karten

export type CardEffect =
  | { t: "money"; amount: number } // + erhalten, − zahlen (Bank)
  | { t: "moveTo"; field: number; noGo?: boolean }
  | { t: "moveRel"; steps: number }
  | { t: "jail" }
  | { t: "jailFree" }
  | { t: "repairs"; house: number; hotel: number }
  | { t: "payEach"; amount: number }
  | { t: "collectEach"; amount: number }
  | { t: "nearestClub" }
  | { t: "nearestPower" };

export interface Card {
  text: string;
  fx: CardEffect;
}

export type DeckId = "ereignis" | "gemeinschaft";

export const DECK_NAMES: Record<DeckId, string> = { ereignis: "Ereignis", gemeinschaft: "Gemeinschaft" };

export const CARDS: Record<DeckId, Card[]> = {
  ereignis: [
    { text: "VIP-Einladung im Sulbergturm – rücke vor bis zum Sulbergturm.", fx: { t: "moveTo", field: 37 } },
    { text: "Shopping-Rausch! Rücke vor bis zur Marktstrasse.", fx: { t: "moveTo", field: 39 } },
    { text: "Freibier am Wall! Rücke vor bis zum Wall. Kommst du über LOS, kassiere 200 €.", fx: { t: "moveTo", field: 21 } },
    { text: "Stromausfall im Atomkraftwerk – zurück zu LOS. Im Dunkeln zahlt dir keiner was: keine 200 €.", fx: { t: "moveTo", field: 0, noGo: true } },
    { text: "Rücke vor bis LOS. Zahltag! Kassiere 200 €.", fx: { t: "moveTo", field: 0 } },
    { text: "Letzten Partybus verpasst! Lauf zum nächsten Social Club. Gehört er jemandem, zahlst du den doppelten Mitgliedsbeitrag.", fx: { t: "nearestClub" } },
    { text: "Taxi zum nächsten Kraftwerk! Gehört es jemandem, würfle und zahle das Zehnfache der Augen.", fx: { t: "nearestPower" } },
    { text: "Falsch abgebogen am Obertorteich – gehe 3 Felder zurück.", fx: { t: "moveRel", steps: -3 } },
    { text: "Beim Schwarzfahren in den Großen Bussen erwischt – ab in die Ausnüchterungszelle!", fx: { t: "jail" } },
    { text: "Raus-aus-der-Zelle-Karte: Der Wärter schuldet dir noch einen Gefallen. Behalte sie, bis du sie brauchst.", fx: { t: "jailFree" } },
    { text: "Deine Bude am Euzenberg braucht ein neues Dach: Zahle 25 € pro Haus und 100 € pro Hotel.", fx: { t: "repairs", house: 25, hotel: 100 } },
    { text: "Rubbellos-Glück am Kiosk beim Zob Turm – erhalte 150 €.", fx: { t: "money", amount: 150 } },
    { text: "Du wurdest auf der Pennerbank beim Schlafen erwischt – zahle 50 € Bußgeld.", fx: { t: "money", amount: -50 } },
    { text: "Zum Präsidenten des Kegelclubs gewählt! Gib eine Runde aus: Zahle jedem Spieler 50 €.", fx: { t: "payEach", amount: 50 } },
    { text: "Deine SpaceStar-Aktien gehen durch die Decke – erhalte 50 €.", fx: { t: "money", amount: 50 } },
    { text: "Mit dem Traktor auf der Talwiese geblitzt – zahle 15 €.", fx: { t: "money", amount: -15 } },
  ],
  gemeinschaft: [
    { text: "Pfandflaschen im Rewe Park gesammelt – erhalte 100 €.", fx: { t: "money", amount: 100 } },
    { text: "Rücke vor bis LOS. Zahltag! Kassiere 200 €.", fx: { t: "moveTo", field: 0 } },
    { text: "Der Automat am Alten Bahnhof spinnt – zu deinen Gunsten! Erhalte 200 €.", fx: { t: "money", amount: 200 } },
    { text: "Muskelkater nach dem Schützenfest: Arztrechnung über 50 €.", fx: { t: "money", amount: -50 } },
    { text: "Döner-Flatrate weiterverkauft – erhalte 50 €.", fx: { t: "money", amount: 50 } },
    { text: "Raus-aus-der-Zelle-Karte: Dein Kumpel bürgt für dich. Behalte sie, bis du sie brauchst.", fx: { t: "jailFree" } },
    { text: "Nach dem Gewölbekeller etwas zu laut gesungen – ab in die Ausnüchterungszelle!", fx: { t: "jail" } },
    { text: "Es ist dein Geburtstag! Jeder Spieler schenkt dir 10 €.", fx: { t: "collectEach", amount: 10 } },
    { text: "Das Finanzamt hat sich verrechnet – Steuerrückzahlung: 20 €.", fx: { t: "money", amount: 20 } },
    { text: "Fußballturnier auf der Talwiese, Knie kaputt – Krankenhausrechnung: 100 €.", fx: { t: "money", amount: -100 } },
    { text: "Tanzkurs im ALS gebucht – zahle 50 €.", fx: { t: "money", amount: -50 } },
    { text: "Du hast Touristen den Weg nach Kassel erklärt – Trinkgeld: 25 €.", fx: { t: "money", amount: 25 } },
    { text: "Straßenausbau am Mathis Park: Zahle 40 € pro Haus und 115 € pro Hotel.", fx: { t: "repairs", house: 40, hotel: 115 } },
    { text: "Zweiter Platz beim Entenrennen am Obertorteich – erhalte 10 €.", fx: { t: "money", amount: 10 } },
    { text: "Erbschaft von Tante Erna aus der Marktstrasse – erhalte 100 €.", fx: { t: "money", amount: 100 } },
    { text: "Flohmarkt auf dem Lns Gelände: Dein alter Kram bringt 45 €.", fx: { t: "money", amount: 45 } },
  ],
};

// ------------------------------------------------------------------ Figuren

export interface TokenInfo {
  id: string;
  icon: string;
  name: string;
}

export const TOKENS: TokenInfo[] = [
  { id: "wagen", icon: "🛒", name: "Einkaufswagen" },
  { id: "doener", icon: "🥙", name: "Döner" },
  { id: "krone", icon: "👑", name: "Krone" },
  { id: "traktor", icon: "🚜", name: "Traktor" },
  { id: "bier", icon: "🍺", name: "Bierkrug" },
  { id: "turm", icon: "🗼", name: "Turm" },
  { id: "ente", icon: "🦆", name: "Ente" },
  { id: "rakete", icon: "🚀", name: "Rakete" },
];

/** Spielerfarben (Design-Variablen) nach Sitzplatz */
export const SEAT_COLORS = ["var(--fun-1)", "var(--fun-5)", "var(--fun-4)", "var(--fun-6)", "var(--fun-2)", "var(--fun-3)"];
