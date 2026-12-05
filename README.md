# JMP Games 🎲

Multiplayer-Spiele für den Handy-Browser – ohne App. Spiel erstellen, Link teilen, losspielen.

- **Ein Cloudflare Worker** liefert Frontend (Workers Static Assets) und API aus
- **Durable Objects** (SQLite-backed, laufen im kostenlosen Plan) – ein Objekt pro Raum
- **WebSockets mit Hibernation API**, automatischer Reconnect
- Spielzustand nur auf dem Server, jeder sieht nur, was er sehen darf
- TypeScript, Vanilla HTML/CSS/JS im Frontend

Architektur, Design-Regeln und die Anleitung **„Neues Spiel hinzufügen“** stehen in
[CLAUDE.md](./CLAUDE.md).

## Lokal starten

Voraussetzung: Node.js ≥ 20.

```bash
npm install
npm run dev
```

Dann <http://localhost:8787> öffnen. `wrangler dev` baut das Frontend automatisch und
baut bei Änderungen in `client/`, `games/` und `shared/` neu.

**Mit zwei Spielern testen:** ein normales und ein privates/Inkognito-Fenster öffnen
(jedes Fenster braucht ein eigenes Spieler-Token im localStorage). Im ersten Fenster
„Wer klickt zuerst“ antippen, Link kopieren, im zweiten öffnen.

**Mit dem Handy im gleichen WLAN testen:**

```bash
npx wrangler dev --ip 0.0.0.0
```

und `http://<IP-deines-Rechners>:8787` auf dem Handy öffnen. (`navigator.share` und
Zwischenablage funktionieren im Browser nur über HTTPS oder localhost – der Link wird dann
zum Kopieren angezeigt.)

**Automatischer Test** (während `npm run dev` läuft, in einem zweiten Terminal):

```bash
npm run smoke
# oder gegen die Live-Seite:
npm run smoke -- https://jmp-games.<dein-account>.workers.dev
```

Weitere Befehle: `npm run typecheck`, `npm run check` (Typecheck + Deploy-Probelauf).

## Deployen

### Automatisch über GitHub (empfohlen)

Einmalig einrichten – danach deployt jeder Push auf `main` automatisch:

1. Bei [dash.cloudflare.com](https://dash.cloudflare.com) anmelden (kostenloser Account reicht).
2. **Workers & Pages** → **Create** → **Import a repository** (bzw. „Connect to Git“).
3. GitHub verbinden und die Cloudflare-App für das Repo `JMP-Games-TB` freigeben.
4. Repository auswählen und konfigurieren:
   | Feld                    | Wert                                         |
   | ----------------------- | -------------------------------------------- |
   | Project / Worker name   | `jmp-games` (muss `name` in `wrangler.jsonc` entsprechen) |
   | Production branch       | `main`                                       |
   | Build command           | *(leer lassen)* oder `npm run build`         |
   | Deploy command          | `npm run deploy` (oder Standard `npx wrangler deploy`) |
   | Root directory          | `/`                                          |
5. **Deploy** klicken. Abhängigkeiten werden automatisch per `npm ci` installiert,
   `wrangler deploy` baut das Frontend selbst (`build.command` in `wrangler.jsonc`),
   legt das Durable Object samt Migration an und veröffentlicht alles.
6. Die Seite läuft unter `https://jmp-games.<dein-account>.workers.dev`.

Bereits einen Worker angelegt? Dann unter **Workers & Pages → jmp-games → Settings → Build →
Git repository → Connect** das Repo verbinden und die Werte wie oben setzen.

Build-Logs: **Workers & Pages → jmp-games → Deployments**. Pull-Requests/andere Branches
bekommen auf Wunsch eigene Vorschau-Versionen (Settings → Build → Branch control).

### Manuell von deinem Rechner

```bash
npx wrangler login
npm run deploy
```

### Eigene Domain (optional)

Workers & Pages → jmp-games → Settings → **Domains & Routes** → Custom Domain hinzufügen.

## Projektstruktur (Kurzfassung)

```
src/        Worker: Routing (index.ts) + Durable Object GameRoom (room.ts)
games/      Spiele: Interface (types.ts, client-types.ts), registry.ts, je Spiel ein Ordner
client/     Frontend (TypeScript): Router, Startseite, Raum, WebSocket-Verbindung
shared/     Protokoll zwischen Browser und Server
public/     index.html, styles.css (+ generiertes build/)
```

## Kosten

Alles ist auf den kostenlosen Workers-Plan ausgelegt: SQLite-backed Durable Objects,
WebSocket Hibernation (schlafende Räume kosten keine Rechenzeit), Ping/Pong per
Auto-Response ohne das Objekt zu wecken, inaktive Räume werden nach 6 h gelöscht.
