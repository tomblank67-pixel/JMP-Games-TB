# CLAUDE.md – JMP Games

Multiplayer-Spiele-Website für den Handy-Browser. Diese Datei ist die verbindliche
Grundlage für alle Arbeiten an diesem Repo – insbesondere für das Hinzufügen neuer Spiele.
Sprache im Code-Kommentar und in der UI: **Deutsch**.

## Architektur in einem Satz

Ein einziger **Cloudflare Worker** liefert das statische Frontend (Workers Static Assets)
und die API aus; jeder Spielraum ist ein **Durable Object** (`GameRoom`, SQLite-backed),
das über **WebSockets (Hibernation API)** mit den Browsern spricht und den kompletten
Spielzustand allein auf dem Server hält.

```
Browser (Vanilla TS)                  Cloudflare Worker (src/index.ts)
 ├─ GET  /, /spiel/<id>/<CODE> ──────▶ Static Assets (public/, SPA-Fallback → index.html)
 ├─ GET  /api/games ─────────────────▶ Liste aus games/registry.ts
 ├─ POST /api/rooms {gameId} ────────▶ Code würfeln → GameRoom.create() (RPC)
 ├─ GET  /api/rooms/<CODE> ──────────▶ GameRoom.info() (RPC)
 └─ WS   /ws/<CODE>?token&name ──────▶ GameRoom.fetch() → acceptWebSocket()
                                         └─ Durable Object (ein Objekt pro Raumcode)
                                            ├─ Raumzustand + Spielzustand (Storage)
                                            └─ ruft die Spiel-Logik aus games/<id>/server.ts
```

### Wichtige Prinzipien

1. **Server ist die einzige Wahrheit.** Der Client schickt nur *Wünsche* (Züge). Der Server
   prüft (`validateMove`), führt aus (`applyMove`) und sendet jedem Spieler **nur seine Sicht**
   (`getView`). Niemals den vollen Zustand an Clients schicken.
2. **Snapshot statt Diff.** Nach jeder Änderung bekommt jeder Client eine komplette
   `RoomSnapshot`-Nachricht (siehe `shared/protocol.ts`). Das macht Reconnect trivial.
3. **Hibernation.** Das DO darf jederzeit schlafen. Deshalb: kein Zustand nur im Speicher,
   der nicht auch im Storage liegt; Socket-Infos hängen per `serializeAttachment` am Socket;
   Spieler-ID ist Tag des Sockets (`ctx.getWebSockets(playerId)`).
   Ping/Pong läuft über `setWebSocketAutoResponse` – weckt das DO nicht.
4. **Identität.** Jeder Browser hat ein geheimes `token` (localStorage, `client/storage.ts`).
   Der Server ordnet Token → öffentliche Spieler-ID (`p1`, `p2`, …). Nur die öffentliche ID
   wird an andere geschickt. Gleiches Token = gleicher Platz (Reconnect, Neuladen).
5. **Spiel-Logik ist rein.** `games/<id>/server.ts` nutzt keine Cloudflare- oder DOM-APIs,
   kein `Math.random()` (→ `ctx.random()`), kein `Date.now()` (→ `ctx.now()`).
   Der Zustand muss per structured clone speicherbar sein (plain Objects/Arrays/Zahlen/Strings,
   keine Klassen, keine `Map`/`Set` mit Methoden-Erwartung, keine Funktionen).

### Raum-Lebenszyklus

`lobby` → (Host drückt Start, genug Spieler) → `playing` → (`getResult` ≠ null) → `finished`
→ (Host: „Nochmal spielen“) → `lobby`

- Beitreten nur in `lobby` und solange `players < maxPlayers`. Danach nur Reconnect.
- Erster Spieler ist Host; verlässt er die Lobby, wird der nächste Host.
- Host kann in der Lobby Spieler entfernen (`kick`).
- Räume ohne Aktivität werden nach 6 h per Alarm gelöscht (`IDLE_TTL_MS` in `src/room.ts`).
- Raumcodes: 4 Zeichen aus `CODE_ALPHABET` (ohne 0/O/1/I/L).

### Reconnect (Client, `client/connection.ts`)

- Heartbeat alle 15 s, Timeout 10 s → Verbindung gilt als tot → Reconnect mit Backoff
  (0,3 s … max. 5 s). Bei `online`/Tab-wieder-sichtbar: sofort prüfen bzw. neu verbinden.
- Close-Codes 4000–4999 (`CloseCode` in `shared/protocol.ts`) sind endgültig → kein Reconnect.

## Ordnerstruktur

```
src/                    Worker (Server)
  index.ts              Einstieg: Routing für /api/* und /ws/*, Rest → Assets
  room.ts               Durable Object GameRoom (Räume, Spieler, WebSockets, Spielablauf)
  env.ts                Typen der Bindings (muss zu wrangler.jsonc passen)
shared/
  protocol.ts           Nachrichten-Typen Client↔Server, Close-Codes, Raumcode-Regeln
games/
  types.ts              ★ SERVER-INTERFACE GameDefinition (jedes Spiel implementiert es)
  client-types.ts       ★ CLIENT-INTERFACE GameUIFactory (jede Spiel-UI implementiert es)
  registry.ts           ★ ZENTRALE REGISTRIERUNG aller Spiele (einzige Stelle!)
  _vorlage/             Vorlage-Spiel „Wer klickt zuerst“ – zum Kopieren
    server.ts           Regeln, Zustand, Züge, Sicht pro Spieler, Spielende
    client.ts           UI im Browser
  <id>/                 weitere Spiele, gleicher Aufbau
client/                 Frontend (Vanilla TypeScript, wird mit esbuild gebündelt)
  main.ts               Router (/ und /spiel/<id>/<CODE>)
  views/home.ts         Startseite: Name, Code-Eingabe, Spiel-Kacheln
  views/room.ts         Raum: Name → Verbinden → Wartebereich → Spiel-UI → Ergebnis
  views/name-form.ts    Namensformular
  connection.ts         WebSocket mit Heartbeat + Reconnect
  game-loader.ts        lädt games/<id>/client.ts automatisch (esbuild Glob-Import)
  dom.ts                Helfer: h(), replace(), toast(), modal(), injectStyle()
  storage.ts            localStorage: Name + geheimes Token
  api.ts                fetch-Wrapper für /api
  tsconfig.json         TS-Config fürs Frontend (DOM-Typen)
public/                 statische Dateien (index.html, styles.css, favicon.svg)
  build/                ⚠ generiert von `npm run build:client` – nicht einchecken, nicht editieren
scripts/smoke-test.mjs  End-to-End-Test mit zwei simulierten Spielern
wrangler.jsonc          Worker-Konfiguration (Assets, DO-Binding, Migrationen, Build-Befehl)
tsconfig.json           TS-Config für den Worker (ohne DOM, ohne games/**/client.ts)
```

**Trennung Server/Client:** Der Worker importiert nur `games/registry.ts` → `games/*/server.ts`.
Das Frontend importiert nie die Registry; es holt die Spieleliste über `GET /api/games` und
lädt die UI per `import(\`../games/${id}/client.ts\`)`. Ein `client.ts` darf aus `./server`
**nur Typen** importieren (`import type`), damit keine Server-Logik ins Frontend wandert.

## Design-Regeln

- **Mobile-first.** Basis-Layout für ~360–430 px Breite; Inhalt max. 640 px (`--max-width`).
  Kein Hover-only-Verhalten. Alles Antippbare ≥ 48 px hoch (`--tap`), `touch-action: manipulation`.
- **Nur CSS-Variablen aus `public/styles.css`** verwenden (`--bg`, `--surface`, `--surface-2`,
  `--border`, `--text`, `--muted`, `--accent`, `--success`, `--danger`, `--warning`,
  `--space-1…6`, `--radius`, `--radius-lg`). Keine neuen Hex-Farben in Spielen.
- **Vorhandene Klassen nutzen:** `.card`, `.stack`, `.stack-lg`, `.btn`, `.btn-primary`,
  `.btn-ghost`, `.btn-lg`, `.input`, `.chip`, `.badge`, `.muted`, `.small`, `.h2`, `.label`, `.center`.
- **Spiel-spezifisches CSS** im `client.ts` per `injectStyle("<id>", css)`; alle Klassen mit
  Präfix `<id>-` (z. B. `.schiffe-grid`), damit nichts kollidiert.
- Dunkles Theme, System-Schrift, `font-size` von Eingabefeldern ≥ 16 px (kein iOS-Zoom).
- Safe-Areas beachten (`env(safe-area-inset-*)`), `100dvh` statt `100vh`.
- Spielfelder passen ohne horizontales Scrollen auf 360 px Breite (z. B. `min(100%, 90vw)`,
  `aspect-ratio`, CSS-Grid mit `fr`).
- Rückmeldungen per `api.toast()`; Fehler vom Server erscheinen automatisch als Toast.
- UI-Texte auf Deutsch, kurz, du-Form.
- Kein Framework, keine schweren Libraries. Neue npm-Abhängigkeiten nur nach Rückfrage.

## Das Spiel-Interface

### Server (`games/types.ts`)

```ts
export default defineGame<State, Move, View>({
  meta: { id, name, description, icon, minPlayers, maxPlayers },
  setup(ctx): State,                                   // Startzustand
  validateMove(state, playerId, move: unknown, ctx): string | null, // Fehlertext oder null
  applyMove(state, playerId, move: Move, ctx): State,  // nur nach erfolgreicher Prüfung
  getView(state, playerId, ctx): View,                 // NUR was dieser Spieler sehen darf
  getResult(state, ctx): GameResult | null,            // null = läuft noch
});
```

- `ctx.players`: Spieler der Partie (`{ id, name, seat }`), `ctx.random()`, `ctx.now()`.
- `validateMove` bekommt `unknown` – **immer Form prüfen** (`typeof`, Bereichsgrenzen,
  ganze Zahlen …) und dann Regeln (Wer ist dran? Feld frei?).
- `getResult` liefert `{ winners: string[], message?: string }`; leeres `winners` = Unentschieden.
- Exceptions in `validateMove` werden abgefangen und als „Ungültiger Zug“ gemeldet.

### Client (`games/client-types.ts`)

```ts
export default defineClient<View, Move>((root, api) => {
  // einmalig DOM aufbauen in root
  return {
    update({ view, you, players, phase, result }) { /* neu zeichnen */ },
    destroy() { /* Timer/Listener aufräumen (optional) */ },
  };
});
```

- `api.sendMove(move)` schickt einen Zug; `api.toast(text)` zeigt eine Meldung.
- `update` wird nach jeder Änderung mit dem kompletten neuen Stand aufgerufen (auch nach Reconnect).
- `phase` ist `"playing"` oder `"finished"`. Das Ergebnis-Panel und „Nochmal spielen“ rendert
  der Rahmen (`client/views/room.ts`) selbst – die Spiel-UI muss nur ihre Steuerung sperren.
- Lobby, Spielerliste, Raumcode/Teilen, Verbindungsstatus macht der Rahmen – nicht das Spiel.

## Schritt für Schritt: Neues Spiel hinzufügen

Beispiel: Spiel-ID `schiffe` („Schiffe versenken“).

1. **Ordner kopieren:** `cp -r games/_vorlage games/schiffe`
   (Ordnername = Spiel-ID: nur `a-z`, `0-9`, `-`, `_`; erscheint in der URL `/spiel/schiffe/X7K2`.)
2. **`games/schiffe/server.ts` anpassen:**
   - Typen `State` (voller geheimer Zustand), `Move` (Zug vom Client), `View` (Sicht eines Spielers).
   - `meta`: `id: "schiffe"` (= Ordnername!), Name, Beschreibung, Emoji, min/max Spieler.
   - `setup`, `validateMove`, `applyMove`, `getView`, `getResult` implementieren.
   - Geheimes (gegnerische Schiffe, Kartenhände, Nachziehstapel) **nie** in `View` packen.
     Für jede Info fragen: „Darf genau dieser Spieler das sehen?“
   - Bei Phasen innerhalb des Spiels (z. B. „Schiffe setzen“ → „Schießen“) die Phase in `State`
     führen und in `validateMove` prüfen.
3. **`games/schiffe/client.ts` anpassen:** UI mit `h()`/`replace()` aus `client/dom.ts` bauen,
   Klicks → `api.sendMove(...)`. Typen nur per `import type { Move, View } from "./server"`.
4. **Registrieren** in `games/registry.ts` (einzige Stelle):
   ```ts
   import schiffe from "./schiffe/server";
   export const GAMES: AnyGame[] = [vorlage, schiffe];
   ```
   Die Client-UI wird automatisch gefunden – dafür nichts registrieren.
5. **Prüfen:** `npm run typecheck`, dann `npm run dev` und mit zwei Browserfenstern
   (eins davon privat/inkognito, damit es ein anderes Token hat) durchspielen.
   Optional `scripts/smoke-test.mjs` als Muster für einen eigenen Logik-Test nehmen.
6. **Commit & Push auf `main`** → Cloudflare deployt automatisch.

### Checkliste für jedes Spiel

- [ ] `meta.id` = Ordnername, eindeutig
- [ ] `validateMove` prüft Form **und** Regeln, auch „Ist dieser Spieler dran?“
- [ ] `getView` gibt keine geheimen Infos anderer Spieler preis
- [ ] Zustand ist reines JSON-artiges Objekt, Zufall nur über `ctx.random()`
- [ ] UI funktioniert auf 360 px Breite, nur Design-Variablen, Klassen mit `<id>-`-Präfix
- [ ] UI sperrt Eingaben, wenn der Spieler nicht dran ist bzw. `phase === "finished"`
- [ ] `npm run typecheck` grün, mit zwei Clients getestet, inkl. Neuladen mitten im Spiel

## Befehle

| Befehl              | Zweck                                                           |
| ------------------- | --------------------------------------------------------------- |
| `npm run dev`       | Lokal starten (`wrangler dev`, baut das Frontend automatisch)   |
| `npm run build`     | Frontend bauen (`public/build/`)                                |
| `npm run typecheck` | TypeScript prüfen (Worker + Frontend getrennt)                  |
| `npm run check`     | Typecheck + Deploy-Probelauf ohne Upload                        |
| `npm run smoke`     | E2E-Test gegen laufenden Server (Standard `localhost:8787`)     |
| `npm run deploy`    | Manuell deployen (`wrangler deploy`)                            |

`wrangler.jsonc` → `build.command` sorgt dafür, dass `wrangler dev` und `wrangler deploy`
das Frontend vorher selbst bauen.

## Regeln für Änderungen am Grundgerüst

- `migrations` in `wrangler.jsonc` niemals ändern oder löschen – nur neue Einträge anhängen
  (z. B. bei neuen DO-Klassen: `{ "tag": "v2", "new_sqlite_classes": ["…"] }`).
- Änderungen am Protokoll (`shared/protocol.ts`) betreffen Worker und Frontend gleichzeitig.
- Ändert sich die Form des gespeicherten `RoomState`, an bestehende Räume denken
  (Default-Werte beim Laden setzen) – Räume leben bis zu 6 h.
- Durable Objects: kostenloser Plan nur mit SQLite-backed Klassen (`new_sqlite_classes`).
