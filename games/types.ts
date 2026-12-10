/**
 * SERVER-INTERFACE, das jedes Spiel implementieren muss.
 *
 * Diese Datei ist plattformneutral (kein DOM, keine Cloudflare-APIs):
 * Spiel-Logik ist reines TypeScript und läuft im Durable Object.
 *
 * Grundprinzip: Der komplette Spielzustand (S) liegt NUR auf dem Server.
 * Jeder Client bekommt ausschließlich das, was `getView` für ihn liefert.
 */

/** Ein Spieler im Raum, so wie die Spiel-Logik ihn sieht. */
export interface Player {
  /** Öffentliche ID im Raum (z. B. "p1"). Nicht geheim. */
  id: string;
  /** Anzeigename */
  name: string;
  /** Sitzplatz 0..n-1 in Beitrittsreihenfolge */
  seat: number;
}

/** Hilfsmittel, die das Framework an die Spiel-Logik übergibt. */
export interface GameContext {
  /** Alle Spieler der laufenden Partie (Reihenfolge = Sitzplatz). */
  players: Player[];
  /** Zufallszahl in [0, 1) – kryptografisch, nur auf dem Server. */
  random(): number;
  /** Aktueller Zeitstempel (ms). */
  now(): number;
  /** Öffentliche ID des Raum-Hosts (z. B. für „nur der Host darf starten“). */
  hostId?: string | null;
  /**
   * Was das Spiel beim „Nochmal spielen“ per `carryOver` aus der letzten Partie
   * mitgegeben hat (z. B. ein hochgeladenes Foto) – sonst null.
   */
  carry?: unknown;
}

/** Ergebnis einer beendeten Partie. */
export interface GameResult {
  /** IDs der Gewinner (leer = Unentschieden / niemand). */
  winners: string[];
  /** Optionaler Text, z. B. "Anna hat alle Schiffe versenkt!" */
  message?: string;
  /**
   * Optionale Überschrift statt des Standards („Spiel vorbei“ / „Unentschieden“),
   * z. B. „Verloren!“ in einem Koop-Spiel, das niemand gewonnen hat.
   * Gewinner sehen immer „🏆 Gewonnen!“.
   */
  title?: string;
}

/** Statische Infos über ein Spiel (erscheinen auf der Startseite). */
export interface GameMeta {
  /** Eindeutige ID = Ordnername unter /games/ (URL: /spiel/<id>/<CODE>). */
  id: string;
  /** Anzeigename */
  name: string;
  /** Ein Satz Beschreibung für die Kachel */
  description: string;
  /** Emoji als Kachel-Icon (Fallback, Raum-Titel) */
  icon: string;
  /** OPTIONAL: Vorschaubild für die Kachel (Pfad unter public/, z. B. "/quoridor/thumb.svg") */
  thumbnail?: string;
  /** OPTIONAL: Kurzregeln – erscheinen im Wartebereich unter „So geht's“ */
  rules?: string[];
  minPlayers: number;
  maxPlayers: number;
  /**
   * OPTIONAL: nicht auf der Startseite/in Gruppen anzeigen (z. B. die Vorlage).
   * Das Spiel bleibt per API/Raumcode spielbar – nützlich für Tests.
   */
  hidden?: boolean;
}

/**
 * Das Interface, das jedes Spiel implementiert.
 *
 * @typeParam S  vollständiger, geheimer Server-Zustand
 * @typeParam M  ein Zug, wie ihn der Client schickt
 * @typeParam V  die Sicht EINES Spielers (wird an seinen Client gesendet)
 */
export interface GameDefinition<S, M, V> {
  meta: GameMeta;

  /** Startzustand erzeugen, wenn der Host auf „Starten“ drückt. */
  setup(ctx: GameContext): S;

  /**
   * Zug prüfen. `move` kommt ungeprüft aus dem Netz (unknown!) –
   * Form UND Regeln prüfen. Rückgabe: Fehlermeldung oder `null`, wenn gültig.
   */
  validateMove(state: S, playerId: string, move: unknown, ctx: GameContext): string | null;

  /**
   * Zug ausführen. Wird nur aufgerufen, wenn `validateMove` null lieferte.
   * Darf `state` verändern; muss den neuen Zustand zurückgeben.
   */
  applyMove(state: S, playerId: string, move: M, ctx: GameContext): S;

  /**
   * Sicht pro Spieler: NUR das zurückgeben, was dieser Spieler sehen darf.
   * (Z. B. eigene Schiffe ja, gegnerische Schiffe nein.)
   */
  getView(state: S, playerId: string, ctx: GameContext): V;

  /** Spielende: `null` solange das Spiel läuft, sonst das Ergebnis. */
  getResult(state: S, ctx: GameContext): GameResult | null;

  /**
   * OPTIONAL – Zeitlimit (z. B. Zug-Timer).
   * Liefert den Zeitpunkt (ms, gleiche Skala wie `ctx.now()`), zu dem `onTimeout`
   * laufen soll, oder `null` für „kein Timer“. Der Raum fragt das nach jeder
   * Änderung ab und weckt sich per Alarm – auch wenn niemand mehr etwas schickt.
   */
  nextDeadline?(state: S, ctx: GameContext): number | null;

  /**
   * OPTIONAL – wird aufgerufen, wenn `nextDeadline` erreicht ist (z. B. Zug verfällt).
   * Muss den Zustand so ändern, dass `nextDeadline` danach später liegt oder null ist.
   */
  onTimeout?(state: S, ctx: GameContext): S;

  /**
   * OPTIONAL – Zug, den der Raum für einen Spieler ausführt, den der Host mitten in der
   * Partie entfernt (z. B. `{ type: "resign" }`). Ist er gültig, läuft das Spiel ohne ihn weiter.
   * Ohne kickMove bleibt sein Platz leer – oder der Host beendet beim Entfernen die Runde.
   */
  kickMove?: unknown;

  /**
   * OPTIONAL – Daten, die beim „Nochmal spielen“ in die nächste Partie wandern
   * (landen in `ctx.carry` von `setup`). Muss per structured clone speicherbar sein.
   */
  carryOver?(state: S): unknown;

  /**
   * OPTIONAL – große Dateien (z. B. ein hochgeladenes Foto) NICHT in jede View packen,
   * sondern per HTTP ausliefern: GET /api/rooms/<CODE>/asset/<key>.
   * Liefert eine `data:image/…;base64,…`-URL oder null. Der Schlüssel sollte einen
   * Hash enthalten (die Antwort wird lange gecacht). Nur Bilder werden ausgeliefert.
   */
  getAsset?(state: S, key: string): string | null;

  /**
   * OPTIONAL – Dinge, die dauerhaft im KONTO eines Spielers landen sollen (z. B. seltene Drops).
   * Der Raum ruft das nach jeder Änderung auf und speichert die Einträge für angemeldete
   * Spieler im Directory (`GET /api/me/items?game=<id>`); bei Gästen werden sie verworfen.
   * MUSS die gelieferten Einträge aus `state` entfernen (sonst werden sie doppelt gespeichert).
   * `data` wird als JSON gespeichert (max. 2 KB pro Eintrag).
   */
  takeSaves?(state: S): { playerId: string; data: unknown }[];
}

/** Hilfsfunktion für Typinferenz: `export default defineGame<S, M, V>({...})`. */
export function defineGame<S, M, V>(game: GameDefinition<S, M, V>): GameDefinition<S, M, V> {
  return game;
}

/** Typ, unter dem Spiele in der Registry abgelegt werden. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = GameDefinition<any, any, any>;
