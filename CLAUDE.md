# CLAUDE.md – MT Games

Multiplayer-Spiele-Website für den Handy-Browser. Diese Datei ist die verbindliche
Grundlage für alle Arbeiten an diesem Repo – insbesondere für das Hinzufügen neuer Spiele.
Sprache im Code-Kommentar und in der UI: **Deutsch**.
Anzeigename der App: **MT Games**. (Technische Namen bleiben: Worker `jmp-games`,
Repo `JMP-Games-TB`, localStorage-Schlüssel `jmp.*` – nicht umbenennen, sonst bricht
der Cloudflare-Deploy bzw. Spieler verlieren Name/Token.)

## Architektur in einem Satz

Ein einziger **Cloudflare Worker** liefert das statische Frontend (Workers Static Assets)
und die API aus; jeder Spielraum ist ein **Durable Object** (`GameRoom`, SQLite-backed),
das über **WebSockets (Hibernation API)** mit den Browsern spricht und den kompletten
Spielzustand allein auf dem Server hält. Konten, Freunde, Gruppen und Online-Status liegen
in EINEM weiteren Durable Object (`Directory`, SQLite-Tabellen), das eingeloggten Browsern
über einen zweiten WebSocket (`/ws/hub`) Änderungen und Einladungen live schickt.

```
Browser (Vanilla TS)                  Cloudflare Worker (src/index.ts)
 ├─ GET  /, /spiel/…, /gruppe/… ─────▶ Static Assets (public/, SPA-Fallback → index.html)
 ├─ GET  /api/games ─────────────────▶ Liste aus games/registry.ts
 ├─ POST /api/rooms {gameId,token} ──▶ Code würfeln → GameRoom.create() (RPC)
 ├─ GET  /api/rooms/<CODE> ──────────▶ GameRoom.info() (RPC)
 ├─ WS   /ws/<CODE>?token&name ──────▶ GameRoom.fetch() → acceptWebSocket()
 │                                       └─ Durable Object (ein Objekt pro Raumcode)
 │                                          ├─ Raumzustand + Spielzustand (Storage)
 │                                          └─ ruft die Spiel-Logik aus games/<id>/server.ts
 ├─ /api/auth/*, /api/me, /api/friends/*,
 │  /api/groups*, /api/invite ────────▶ Directory.fetch() (ein Objekt: "global")
 └─ WS   /ws/hub (Login-Cookie) ─────▶ Directory: Online-Status, HubState-Push, Einladungen
                                          └─ legt für Gruppenspiele selbst Räume an (src/rooms.ts)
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

### Konten, Freunde, Gruppen (`src/directory.ts`, `shared/account.ts`)

- **Konten sind optional.** Spielen per Link/QR-Code/Raumcode geht weiter als Gast.
  Freunde, Online-Status, Einladungen und Gruppen gibt es nur mit Konto.
- **Login:** Benutzername (klein, eindeutig) + Passwort. Passwort-Hash: PBKDF2-SHA256 mit
  Salt; Iterationen stehen im Hash (`pbkdf2$<iter>$<salt>$<hash>`) und sind wegen der
  CPU-Grenze des kostenlosen Plans moderat (`PBKDF2_ITERATIONS`). Kein E-Mail; Zurücksetzen über einen Freund (s. u.).
  Fehlversuche werden pro Benutzername gebremst (10 Versuche / 15 min).
- **Session:** Cookie `sid` (HttpOnly, Secure, SameSite=Lax, 30 Tage, gleitend verlängert);
  in der DB liegt nur der SHA-256-Hash des Tokens.
- **CSRF / WebSocket-Hijacking:** Schreibende Anfragen und `/ws/hub` werden abgelehnt,
  wenn ein `Origin`-Header da ist, der nicht zur eigenen Seite passt.
- **Hub-Push:** Nach jeder Änderung bekommt jeder betroffene Online-Nutzer seinen kompletten
  `HubState` (Freunde mit online/offline, Anfragen, Gruppen mit Mitgliedern + aktuellem
  Spiel). Dazu Ereignisse `invite` und `groupGame` (→ Popup bzw. Auto-Beitritt).
  Online = mindestens ein offener Hub-WebSocket (Tag = User-ID).
- **Spielt gerade … / Mitspielen? (Host nimmt an):** `GameRoom` meldet bei jeder Änderung (nur wenn sich etwas
  ändert, `presenceKey`) per `Directory.roomPresence(code, gameId, joinable, userIds)` die verbundenen Konten →
  Tabelle `playing` (Schema v9). `Contact.playing` (Spiel, `joinable` = lobby & nicht voll; NIE der Raumcode) nur,
  wenn online. Freunde-/Gruppenliste (`personRow`) zeigt „🎲 spielt X“ + „Mitspielen?“ → `POST /api/friends/join
  {userId}` → `GameRoom.joinRequest` → `RoomState.joinRequests` (Snapshot `joinRequests` nur für den Host,
  schwebende Karte `.join-requests-card` oben über allem, mehrere untereinander). Host: ClientMessage `joinAnswer {id, accept}` → `Directory.joinAnswer` → Hub-Nachricht
  `joinAnswer` (angenommen = Browser springt in den Raum, sonst Toast). Abgelehnte (`declined`) dürfen in diesem
  Raum nicht erneut fragen; beim Spielstart werden offene Anfragen mit „hat schon angefangen“ beantwortet.
- **Online-Zahl (alle Besucher):** Der Hub läuft für JEDEN Browser, auch Gäste (dann nur
  Nachricht `guest` + `online`, keine Konto-Daten). Alle Hub-Sockets tragen den Tag `hub`;
  gezählt werden Konten bzw. bei Gästen die Besucher-ID (`?v=`, localStorage `jmp.visitor`,
  nicht geheim) → mehrere Tabs = 1. Bei Änderung bekommen alle `{type:"online",count}`;
  angezeigt als „2 👤“ neben dem Logo (`client/views/topbar.ts`, `onOnlineCount()`).
- **Wer darf wen sehen/einladen:** nur Freunde und Mitglieder gemeinsamer Gruppen.
  Gruppenmitglieder hinzufügen darf jedes Mitglied – aber nur eigene Freunde.
  Entfernen darf nur der Ersteller; verlässt er die Gruppe, übernimmt das älteste Mitglied.
  Löschen darf nur der Ersteller (`POST /api/groups/<id>/delete {confirm:"SCHADE"}`): Gruppen-Siege wandern
  nach '' (Profil bleibt gleich), Mitglieder bekommen Hub-Ereignis `groupDeleted` (Toast).
- **Gruppenspiel:** `POST /api/groups/<id>/play` legt einen Raum mit `groupId` an,
  merkt ihn als `currentGame` der Gruppe und pusht `groupGame` an alle Mitglieder.
  Wer gerade auf `/gruppe/<id>` ist, wird automatisch in den Raum geholt; alle anderen
  bekommen ein Popup. Nach dem Spiel führt „Zurück zur Gruppe“ wieder hin.
- **Host-Reservierung:** Beim Erstellen eines Raums schickt der Browser sein Raum-Token
  mit (`token`). Wer mit diesem Token beitritt, wird Host – auch wenn andere (z. B. per
  Gruppen-Push) schneller im Raum waren.
- **Beliebtheit:** Beim Start einer Partie ruft `GameRoom` `Directory.recordPlay(gameId)`
  (Tabelle `game_plays`, Schema v2); `GET /api/games/popular` liefert `{ id: anzahl }`
  (60 s gecacht) für die Sortierung „🔥 Beliebt“.
- **Profilbilder:** 16 Tiere (`AVATARS` in shared/account.ts, Dateien `public/avatars/<id>.webp`,
  192 px, rund freigestellt). Spalte `users.avatar` (Schema v3, v4 = Reparatur: jedes Konto
  ohne gültiges Tier bekommt ein zufälliges; neue Konten bei der Registrierung). Client zeigt bei
  fehlendem Wert ein festes Tier aus der ID (`avatarOf`) – nie ein kaputtes Bild. Auswahl unter
  /konto = eine endlos wischbare Reihe (Liste 5× kopiert, Start mittig beim aktuellen Tier). Ändern per `POST /api/me {avatar}`. Angezeigt im Hub
  (Freunde, Gruppen, Konto, Kopfzeile, Einladungs-Popup) und im **Wartebereich** (Spielerliste nur
  in Phase lobby, „Freunde einladen“) via `client/views/avatar.ts` – **nie im Spiel selbst**
  (Raum-Kopfzeile: `topbar({ inGame: true })`; `ctx.players` hat kein Avatar, room.ts setzt für die
  Spiel-UI `avatar: null`). Der Browser meldet sein Tier per `?avatar=` beim Raum-Beitritt (nur Deko,
  nur auf Gültigkeit geprüft) → `PublicPlayer.avatar`; Gäste = null → graues Standardbild (`playerAvatar`).
  Live: wechselt jemand sein Tier, schickt sein Raum-Tab `{type:"avatar"}` (ClientMessage) → Snapshot an alle.
- **Passwort vergessen (Freund bestätigt, kein E-Mail):** `POST /api/auth/reset/start {username,password}`
  (ohne Login) speichert das NEUE Passwort als Hash in `password_resets` (Schema v5, eine Anfrage pro Konto,
  30 min, `RESET_*` in shared/account.ts) und liefert `{id, secret, code}`; der Browser zeigt den 6-stelligen Code
  und merkt sich die Anfrage (localStorage `jmp.reset`). Alle Freunde bekommen Hub-Ereignis `resetRequest`
  (Popup) + `HubState.resetRequests` (Karte unter /freunde, zählt im Badge mit `pendingCount`), der Kontoinhaber
  `resetWarning` + `myReset` („Das war ich nicht“ → `POST /api/me/reset-cancel`). Ein Freund tippt den Code ein
  (`/api/friends/reset/confirm`, max. 5 Fehlversuche, `…/decline` lehnt ab) → Passwort gilt, alle Sitzungen enden.
  Der wartende Browser fragt `POST /api/auth/reset/status {id,secret}` alle 3 s und wird bei `done` angemeldet.
  Vertrauensmodell: Freunde sind vertrauenswürdig – der Code beweist nur, dass der Betroffene selbst fragt.
- **Siege & Ranglisten:** Der Raum merkt sich pro Platz das Konto (`StoredPlayer.userId` aus dem `sid`-Cookie
  beim Beitritt über `Directory.accountForSession`, nie im Snapshot). Endet eine Partie mit mindestens
  `STATS_MIN_PLAYERS` (2) Plätzen, meldet `GameRoom` `Directory.recordResult(gameId, groupId, [{userId, won}])`
  → Tabelle `game_stats` (user, game, group_id; '' = ohne Gruppe). `HubState.stats` = Profil (/konto: Siege,
  Partien, pro Spiel); `GroupInfo.ranking` = pro Mitglied Siege/Partien in der Gruppe + insgesamt
  (Rangliste auf /gruppe/<id>, umschaltbar „Gruppe“/„Gesamt“). Bots/Pass & Play zählen nicht als eigene Plätze.
- **Offline-Seite:** `public/sw.js` (Service Worker, registriert in client/main.ts) speichert NUR `/offline`
  (= public/offline.html, alles inline) und zeigt sie, wenn ein Seitenaufruf am Netz scheitert. Die App selbst
  wird bewusst nicht zwischengespeichert (keine alten Dateien nach Updates). Nach Änderungen an offline.html
  `CACHE` in sw.js hochzählen.
- **Spiel-Sammlungen im Konto:** Ein Spiel kann per `takeSaves` Dinge dauerhaft ins Konto legen
  (Tabelle `game_items`, Schema v6, max. 300 pro Konto und Spiel, je ≤ 2 KB JSON). Der Raum nutzt dafür dieselbe
  `StoredPlayer.userId` wie bei den Siegen und ruft `Directory.saveGameItems` (im Hintergrund). Lesen/Löschen: `GET /api/me/items?game=<id>`,
  `POST /api/me/items/delete {id}`. Gäste: Einträge werden verworfen. Beispiel: Inventar in `games/kisten`.
  Kistenrausch-Münzen: Tabelle `daily_wallets` (Schema v7: Tageszähler pro Konto + Spiel; v8: Spalte `bank`).
  Alpine Rush: Tabelle `best_times` (Bestzeit pro Konto und Piste, Schema v15).
  Querbeet: Tabelle `daily_scores` (Tagesbestwerte, Schema v11); `garages` (v11, früher Münzen) ist seit v12 leer und ungenutzt.
- **Konto löschen:** `POST /api/me/delete {confirm:"SCHADE"}` (Wort statt Passwort, `DELETE_CONFIRM_WORD`) → löscht Nutzer, Sessions, Freunde,
  Anfragen, Siege, Passwort-Anfragen, Spiel-Sammlungen, Tageskisten-Zähler, Querbeet-Tagesbestwerte, Alpine-Rush-Bestzeiten, Mitgliedschaften (leere Gruppen weg, sonst übernimmt das älteste Mitglied),
  schließt die Hubs des Kontos und benachrichtigt die Kontakte.
- **Meme-Kiste:** EINE gemeinsame Sammlung (Tabellen `kiste_memes`, `kiste_cards`, Schema v10) für
  „Unter aller Sau“ – geöffnet wird sie NUR im Spiel (Knopf 📦, `games/sau/client-kiste.ts`; keine eigene Seite, kein
  Link beim Konto). `GET /api/kiste` (Liste ohne Bilddaten) und `GET /api/kiste/meme/<id>` (Bild, immutable
  gecacht) für alle; `POST /api/kiste/meme|card|delete` nur mit Konto – löschen darf jedes Konto.
  Bilder ≤ `MEME_MAX_CHARS` (geht per HTTP, nicht durch den WebSocket). Konto löschen → Beiträge bleiben
  als „Gelöschtes Konto“. `GET /api/kiste/imgflip` (src/index.ts) holt die Imgflip-Vorlagenliste (6 h gemerkt).
- **Markennamen:** Spiele nach bekannten Vorbildern bekommen eigene Namen (z. B. „Ärger-Dich“,
  „Wandläufer“) – Spielprinzipien sind frei, Markennamen nicht.
- **Schema-Änderungen:** in `Directory.migrate()` einen neuen Block `if (version < N)`
  anhängen; bestehende Blöcke nie ändern.
- Ein einziges Directory-Objekt reicht für einen Freundeskreis-Maßstab locker. Sollte es je
  eng werden: Presence/Hub pro Nutzer auslagern – das HTTP-Interface bleibt gleich.

### Raum-Lebenszyklus

`lobby` → (Host drückt Start, genug Spieler) → `playing` → (`getResult` ≠ null) → `finished`
→ (Host: „Nochmal spielen“) → `lobby`

- Beitreten nur in `lobby` und solange `players < maxPlayers`. Danach nur Reconnect.
- Host ist, wer den Raum erstellt hat (Token-Reservierung), sonst der erste Spieler;
  verlässt der Host die Lobby, wird der nächste Host.
- Räume aus einer Gruppe tragen `groupId` (im Snapshot) → Button „Zurück zur Gruppe“.
- Host kann jederzeit Spieler entfernen (`kick`). Mitten in der Partie: hat das Spiel `kickMove`
  (z. B. `{type:"resign"}` bei Schach/Schiffe/Wandläufer), wird der Zug für den Entfernten ausgeführt und es
  geht weiter (`RoomSnapshot.kickContinues`); sonst wählt der Host „Runde beenden & neu starten“
  (`kick` mit `endRound`) oder „Platz bleibt leer“. Der Entfernte bleibt in `matchPlayers` (Zustand bleibt
  stimmig), fliegt aber aus `players`. Notausgang für den Host: `endRound` („Runde abbrechen“ → Wartebereich).
- Räume ohne Aktivität werden nach 6 h per Alarm gelöscht (`IDLE_TTL_MS` in `src/room.ts`).
  Derselbe Alarm treibt das optionale Spiel-Zeitlimit (`nextDeadline`/`onTimeout`) an.
- Raumcodes: 4 Zeichen aus `CODE_ALPHABET` (ohne 0/O/1/I/L).

### Reconnect (Client, `client/socket.ts` – für Raum UND Hub)

- Heartbeat alle 20 s (alle Sockets im selben Takt, entfällt nach frischem Datenempfang, im Hintergrund
  nur jedes 3. Mal – Akku), Timeout 10 s → Verbindung gilt als tot → Reconnect mit Backoff
  (0,3 s … max. 5 s; ohne Netz/im Hintergrund nach 3 Versuchen alle 30 s). Bei `online`/Tab-wieder-sichtbar: sofort prüfen bzw. neu verbinden.
- Close-Codes 4000–4999 (`CloseCode` in `shared/protocol.ts`) sind endgültig → kein Reconnect.

## Ordnerstruktur

```
src/                    Worker (Server)
  index.ts              Einstieg: Routing für /api/* und /ws/*, Rest → Assets
  room.ts               Durable Object GameRoom (Räume, Spieler, WebSockets, Spielablauf)
  directory.ts          Durable Object Directory (Konten, Sessions, Freunde, Gruppen, Hub)
  rooms.ts              Raum anlegen (Code würfeln) – von index.ts und directory.ts genutzt
  env.ts                Typen der Bindings (muss zu wrangler.jsonc passen)
shared/
  protocol.ts           Nachrichten-Typen Client↔Server (Räume), Close-Codes, Raumcode-Regeln
  account.ts            Typen + Regeln für Konten/Freunde/Gruppen (HubState, HubMessage)
  kiste.ts              Meme-Kiste: Typen, Limits, Bild-/Karten-Prüfung, MemeRef ↔ URL (Worker, Spiel, Frontend)
games/
  types.ts              ★ SERVER-INTERFACE GameDefinition (jedes Spiel implementiert es)
  client-types.ts       ★ CLIENT-INTERFACE GameUIFactory (jede Spiel-UI implementiert es)
  registry.ts           ★ ZENTRALE REGISTRIERUNG aller Spiele (einzige Stelle!)
  _vorlage/             Vorlage-Spiel „Wer klickt zuerst“ – zum Kopieren; `meta.hidden: true` →
                        nicht in der Spieleliste (nur noch für smoke-test.mjs spielbar)
    server.ts           Regeln, Zustand, Züge, Sicht pro Spieler, Spielende
    client.ts           UI im Browser
  krater/               „Kraterkrawall“: Panzer-Artillerie (Canvas, Zug-Timer, Animation)
                        Vorbereitung im Spiel (Phase "prep": Modus/Teams, Übung, Karte, Zugzeit,
                        Bots, Aussehen; per carryOver gemerkt); Startset klein, Rest aus Kisten
    logic.ts            reine Physik (Karten, Waffen, Flugbahnen, Fahren an Wänden, Bot-Zielsuche)
                        – Server UND Client
    rules.ts            Tabellen: Hüte, Fähnchen, Farben, Bot-Stufen, Zugzeiten
    bot.ts              Computer-Gegner (nur Server, über nextDeadline/onTimeout)
    client-render.ts    Canvas: Kamera, Landschaft, Panzer (+Hut/Fahne), Kisten, Effekte,
                        Schuss-Animation mit Zeitlupe bei K.O.
    client-sound.ts     Soundeffekte (Web Audio, abschaltbar)
                        Fahren: Client fährt lokal vorweg (flüssig) und schickt laufend die
                        Ziel-x; der Server prüft Weglänge gegen Treibstoff
  <id>/                 weitere Spiele, gleicher Aufbau
                        (optional: rules.ts = reine, von Server UND UI genutzte Regel-Helfer;
                         client-*.ts = weitere Browser-Dateien, z. B. client-sound.ts)
  schiffe/              „Schiffe versenken“ (1 gegen 1, weitere Spieler schauen zu)
  tom/                  „Schlag den Tom“ (Whac-A-Mole, alle gleichzeitig, eigenes Foto)
                        rules.ts = Ablauf/Punkte/Bild-Prüfung, Standardbild: public/tom/tom.svg
  pong/                 „Vier-Eck-Pong“ (Echtzeit, 2–4 Seiten, Bots, mehrere an einem Gerät)
                        rules.ts = Seiten/Sitze/Einstellungen, logic.ts = Ball-Physik + Bots,
                        client-render.ts = Canvas, client-sound.ts = Töne
  quoridor/             „Wandläufer“ (Quoridor-Prinzip, Name wegen Marke geändert; 2–4 Spieler, SVG-Wiese mit Holzwänden, Brett je Spieler gedreht)
                        rules.ts = Sprungregeln, Wand-Geometrie, Pfad-Prüfung (BFS) – Server UND Client;
                        Kachelbild: public/quoridor/thumb.svg
  madn/                 „Ärger-Dich“ (MÄDN-Prinzip, Name wegen Marke geändert; 2–6 Plätze, Bots 🤖, Pass & Play 📱, Mystery-Chaos)
                        board.ts = Geometrie 4er-Kreuz/6er-Stern, rules.ts = Zugregeln + Bot + Fx,
                        client-render.ts = SVG-Brett (2.5D), Vorbereitung (Modus/Bots) im Spiel
                        selbst (Phase "prep"); Bots ziehen per nextDeadline/onTimeout
  stadtbaron/           „Stadtbaron“: Brettspiel um Straßen/Häuser/Hotels (40 Felder, 2–6 Plätze)
                        board.ts = Felder, Preise, Karten, Figuren · rules.ts = Zustand + Regel-Helfer
                        bot.ts = KI (nur Server) · client-board.ts = Brett, Szene, Figuren, Würfel
                        client-panels.ts = Tisch, Aktionen, Dashboard, Karten, Handel
                        Tisch-Aufbau im Spiel: Bots + Pass & Play (ein Gerät steuert mehrere Plätze), Optionen u. a.
                        „Nur bauen, wo du stehst“ (`buildOnSite`, `buildSite()` in rules.ts);
                        Bots ziehen über nextDeadline/onTimeout; Kachelbild: public/stadtbaron/thumb.svg
  wortspione/           „Wortspione“ (Wort-Assoziation, Team Rot gegen Blau, je ein Spionchef;
                        mit 2–3 Spielern Koop-Modus gegen einen Computer-Gegner)
                        words.ts = Wörterpool (>1000 Wörter, einfach erweiterbar),
                        rules.ts = Hinweis-Prüfung; Teamwahl läuft im Spiel (Phase "teams")
  imposter/             „Imposter“ (Partyspiel, 3–20, jeder sieht seine Rolle auf dem eigenen Handy)
                        words.ts = Kategorien/Fragen, rules.ts = Einstellungen + Helfer;
                        Einstellungen im Spiel (Phase "setup"); Kachelbild: public/imposter/thumb.svg
  schach/               „Schach“: Modus-Wahl im Spiel (online 1:1 / ein Handy / gegen Bot)
    engine.ts           reine Regeln (Zuggenerierung, Matt/Patt/Remis, Notation) – Server UND Client
    bot.ts              Bot (Alpha-Beta, 3 Stufen) – rechnet im Browser des Menschen, Server prüft
    client-board.ts     Brett: Tippen/Ziehen (Figur schwebt über dem Finger), Animationen, Effekte
    client-pieces.ts    eigene SVG-Figuren; Brett-Themen = CSS-Variablen in client.ts;
                        Kachelbild: public/schach/thumb.svg
  letzte-karte/         „Letzte Karte“ (Ablegespiel: Farbe/Zahl bedienen, Aktionskarten, 2–10 Spieler)
                        Vor dem Start (Phase prep) wählt der Host Zusatzkarten, Strafen-Stapeln
                        und Bedenkzeit; rules.ts = Kartenstapel, Legbarkeit, Texte der Zusatzkarten
  kuizzler/             „Kuizzler“ (Quiz: 10 Wissens- & Schätzfragen, alle gleichzeitig; mehrere Spieler
                        pro Handy möglich → Handy weiterreichen; Balken-Auswertung Frage für Frage)
                        Vorbereitung im Spiel (Phase "prep": Mitspieler am Handy, Kategorien, Zeit);
                        rules.ts = Typen/Kategorien/Punkte (auch im Browser), client-mascot.ts = Maskottchen,
                        Kachelbild: public/kuizzler/thumb.svg
    questions/          Fragenkatalog (>1.100 Fragen) MIT Lösungen – NUR server.ts importiert ihn!
  strich/               „Strich-Imposter“ (3–10, reihum je ein Strich als SVG, Abstimmung, Imposter rät)
                        words.ts = Begriffe nach Kategorien, rules.ts = Strich-Prüfung/Vereinfachung,
                        tolerantes Raten, Zeitlimits, Punkte; Kachelbild: public/strich/thumb.svg
  tomtelefono/          „TomTelefono“ (Stille Post mit Malen, 3–12): Modi Klassik / Chaos (35 s, Start-Ideen
                        vorgegeben) / Daumenkino (Trickfilm mit Zwiebelschicht); Phase "prep" = Host-Einstellungen
                        rules.ts = Rotation (Album a → Platz (a+Schritt)%n), Zeiten, Malfarben, Bild-Prüfung,
                        Bild-Budget (alle Zeichnungen zusammen < 2-MB-Storage-Wert → Größe pro Bild);
                        words.ts = Start-Ideen; client-canvas.ts = Zeichenfläche (glatte Kurven, Fülleimer,
                        Undo/Redo, WebP-Kompression); client-show.ts = Gruppenchat-Auflösung, Daumenkino-Player,
                        Reaktionen (per Relay), Album als PNG speichern; Bilder nur per getAsset, nie in der View;
                        Malfarben sind bewusst feste Hex-Werte (Bildinhalt, kein UI); Kachelbild: public/tomtelefono/thumb.svg
  waswolf/              „Waswolf“ (Werwolf-Partyspiel, 5–14, Partyspiel für Treffen: Karten + Nacht in der App, Tag live im Raum)
                        Phase "prep": Moderation (App / Spielleiter = Host ohne Karte), Wölfe, Seherin/Hexe/
                        Jäger/Amor, Abstimmung live (Host trägt ein) oder digital; rules.ts = Stapel, Sieg, Texte;
                        Nacht: Amor → Wölfe (einig) → Seherin → Hexe; tote Rollen laufen mit Schein-Dauer weiter
                        (verrät sonst den Tod), Zeitlimits per nextDeadline; client-cards.ts = Tarot-Karten (SVG,
                        3D-Flip, nur gedrückt sichtbar), client-sound.ts = dezente Klänge (Standard: nur Host);
                        dunkle Mondschein-Palette = color-mix aus --fun-* mit black/white; Kachelbild: public/waswolf/thumb.svg
  stadtland/            „Stadt, Land, Fluss“ (2–12, Collegeblock-Optik): Phase "prep" = Kategorien-Manager (Sets
                        Klassik/Party/Gaming, eigene Kategorien; Mitspieler schlagen vor 💡, Host schaltet frei) +
                        Runden/Zeit/Stopp-Modus/Endspurt/ohne Q-X-Y; Ablauf spin → write → collect → review → board → done.
                        Antworten schickt der Browser gedrosselt; „collect“ = kurze Nachfrist für die letzten Eingaben.
                        Auswertung Kategorie für Kategorie: Punkte rechnet rules.ts (20/10/5/0, Duplikate ohne Artikel/
                        Umlaute), Mehrheit der anderen streicht, ⭐ → „beste Antworten“ auf dem Podest;
                        client-sound.ts = Rascheln/Stempel/Ticken/Buzzer (Web Audio, abschaltbar); Kachelbild: public/stadtland/thumb.svg
  kisten/               „Kistenrausch“ (Kisten-Öffnen-Simulator, 1–8): Phase "prep" (Host: Modus, Runden, Kiste,
                        Budget, Tempo) → einer von drei Modi → "done":
                        "taeglich" = Tageskisten: 200 🪙 pro Konto und Tag (daily.ts, Tag = Mitternacht Berlin) + Sparkonto
                        aus Schnellverkäufen (verfällt nicht; ausgegeben wird zuerst das Tagesbudget). Geöffnet wird NICHT im
                        Raum, sondern übers Konto: `GET /api/me/kisten`, `POST /api/me/kisten/open {case}` (Directory würfelt
                        mit crypto, JEDES Item → game_items, max. INVENTORY_MAX 500), `…/sell {ids}` (90 %, Wert immer neu aus
                        dem Katalog), `…/wheel {ids}` = 🎡 Glücksrad (wheel.ts: Chancen wachsen mit dem Einsatz, Erwartung
                        < Verkaufswert, Gewinne aus der Drachen-Kiste); Tabelle `daily_wallets` (Schema v7, `bank` ab v8);
                        der Raum ist nur der Tisch, Drops der anderen kommen per Relay (nur Anzeige);
                        "duell" = jeder tippt pro Runde selbst „Öffnen“ (Move `pull`, nach AUTO_PULL_MS automatisch),
                        Sieger (höchster Gesamtwert, ab 2 Spielern) bekommt ALLE Waffen der Partie (`prizes` → takeSaves
                        → Inventar; über der Obergrenze wird automatisch verkauft); "frei" = Spielgeld, nichts gespeichert
                        Bühne (client.ts): feste Höhe, Ebenen Kiste/Walze/Gewinn werden nur überblendet (kein Springen);
                        client-inventory.ts = 🎒 Inventar (Auswahl, Verkaufen, Glücksrad), client-ui.ts = gemeinsame Bausteine
                        items.ts = Katalog (11 Kisten, 19 Modelle, 26 Muster, Skins, Seltenheiten, Zustand, Werte, rollDrop) – Server UND Client;
                        Skin-IDs (`<kiste>.<modell>.<name>`) liegen in Inventaren → nie umbenennen/löschen, nur ergänzen;
                        ◆ Trumpf (Seltenheit 5, TRUMPS): 3 Waffen, je max. TRUMP_LIMIT (3) auf dem Server, Chance
                        TRUMP_CHANCE (1 : 50.000) NUR bei Tageskisten (Directory würfelt, Tabelle `trump_items` = vergebene
                        Nummern, Schema v13; frei wird eine Nummer nur durch Konto-Löschen); unverkäuflich, nicht ins
                        Glücksrad, nicht wegwerfbar; Kontakte bekommen Hub-Ereignis `trump` (Toast nach der Walze);
                        📖 Sammelalbum (album.ts = Regeln, client-album.ts = Ansicht): jeder Skin, der je ins Inventar kam
                        (Tageskiste, Glücksrad, Duell-Gewinn; Verkaufen nimmt ihn nicht raus) → Tabelle `kisten_album`
                        (Schema v14, füllt sich beim Update aus bestehenden Inventaren). Kiste komplett = alle 14 Skins
                        Standard…Legendär → einmal 150 × Kistenpreis aufs Sparkonto, alle Kisten → +5.000 🪙
                        (`POST /api/me/kisten/album/claim {reward}`, Tabelle `kisten_album_rewards`); ★ Mythisch/◆ Trumpf =
                        Bonus-Seiten ohne Pflicht. `DailyInfo.album` = Kurzfassung, `GET /api/me/kisten/album` = alle Skin-IDs,
                        Öffnen/Glücksrad liefern `fresh` → „📖 NEU im Album“ unterm Gewinn;
                        Duell/Frei ziehen nie Trumpf. Schema v13 hat außerdem einmalig 1.000 🪙 an Konto „jk420“ gebucht, v16 ebenso an „Raucher37115“;
                        ⏩ Überspringen = der große Knopf selbst (wird während der Walze zu „Überspringen“);
                        client-art.ts = Waffen-Silhouetten + prozedurale Muster als SVG (Blob-URLs, gecacht; Skin-Farben
                        sind Bildinhalt → feste Hex-Werte); client-trump-art.ts = lebende SMIL-Effekte der 3 Trumpfwaffen (aus bei
                        „weniger Bewegung“); client-trump.ts = Vollbild-Auftritt beim Trumpf-Fund (Herzschlag → Blitz → Lichtsäule,
                        auch für alle anderen am Tisch per Relay/Feed) + rotierender Regenbogenrahmen in Walze/Inventar; client-reel.ts = Walze (rAF, Ease-out, Tick-Sound);
                        client-sound.ts = Klänge + Vibration; Inventar lesen = /api/me/items?game=kisten;
                        Werte laufender Walzen werden im Client ausgeblendet (kein Spoiler); Kachelbild: public/kisten/thumb.svg
  sau/                  „Unter aller Sau“ (Lückensätze + Memes, 3–16, ab 18; Abstimmung (Standard) oder Richter)
                        Phase "prep": Host-Einstellungen + Pool laden; Phasen pick → reveal → vote → result → done
                        cards.ts = Kartenkatalog nach Paketen (Basis, Versaut, Schwarz, Ekelig, Deutsch, Insider mit {name}),
                        dazu CAPTIONS (Bildunterschriften: in Meme-Runden bekommt jeder CAPTION_EXTRA davon nur für die
                        Runde, Flag `cap`) und REACTIONS (Fragen ohne Lücke, auf die ein Meme passt; Anteil REACTION_SHARE,
                        wenn Meme-Karten auf der Hand sind); Freitext in Meme-Runden (Setting memeFree, Move play mit `free`),
                        rules.ts = Einstellungen, Pool-Prüfung, Satz füllen; client-meme.ts = Karten/Meme-Darstellung
                        (Schwarz/Weiß bzw. Meme-Schrift = Bildinhalt → Farbwörter black/white), client-voice.ts = Vorlesen
                        (speechSynthesis, pro Gerät `jmp.sau.voice`, Standard nur Host); Kachelbild: public/sau/thumb.svg
                        Memes stehen im Zustand nur als Verweis („MemeRef“, shared/kiste.ts): "k:<id>" = Kiste,
                        "i:<datei>" = Imgflip (Browser lädt von i.imgflip.com). Der Host-Browser holt Kiste + Imgflip-Liste
                        und schickt sie als Move "pool" (≤ 60 KB, zufällig gekürzt) – die Spiel-Logik bleibt rein.
                        client-kiste.ts = Meme-Kiste als Vollbild-Ebene im Spiel (ansehen für alle, hochladen/löschen mit
                        Konto); nach einer Änderung lädt der Host seinen Pool neu (Mitspieler schicken ihm Relay {t:"kiste"})
                        client-theme.ts = Look „Neon-Kaschemme“ (immer dunkel per forceTheme, Fliesenwand, Neonschild;
                        stellt in `.sau` die globalen Variablen um, damit .card/.btn/.chip mitziehen)
  querbeet/             „Querbeet“ (Drift-Rennen auf endloser Landstraße, 1–8, alle gleichzeitig auf DERSELBEN Strecke):
                        Server würfelt pro Runde `seed` (Modus „tag“ = Tagesstrecke: daySeed(Tag in Berlin), für alle gleich);
                        jeder Browser fährt seine eigene Physik, Mitspieler erscheinen als Geister (Relay ~8/s, ungeprüft).
                        Züge: progress (alle 3 s, Lebenszeichen + Live-Stand), crash (Ende der Fahrt), quit (= kickMove);
                        Server begrenzt alles aufs Mögliche (rules.ts clampRun), wer verstummt, wird nach STALE_MS mit dem
                        letzten Stand gewertet. Ablauf prep → race → board → … → done; allein: Tippen = sofort nächste Fahrt.
                        Lackierungen + Neon sind frei wählbar (keine Münzen, kein Laden). Konto: nur auf der Tagesstrecke
                        takeSaves {score, day} → Directory.saveQuerbeet → Tabelle `daily_scores` (Tagesbestwert, 14 Tage);
                        `GET /api/me/querbeet` = Tagesrangliste (ich, Freunde, Gruppen).
                        client-engine.ts = Fahr-Engine aus dem Prototyp (Canvas, Straße/Deko/Verkehr/Tag-Nacht/Ton, // @ts-nocheck,
                        Strecke hängt NUR vom seed ab: extendRoad erzeugt Straße + Deko im festen Wechsel; Farben = Bildinhalt);
                        Landschaft (Felder mit Saatreihen, Alleen, Waldrand, Dorfzeilen mit Gärten, Ortsschilder, Strandkörbe …):
                        landSegs/landAt teilen jede Straßenseite in Stücke; Zufall dafür NUR aus hr() (Hash von seed + Punkt),
                        nie aus rnd() → Kurven/Hindernisse/Sterne bleiben bei Landschafts-Änderungen exakt gleich;
                        Bäume werden gebündelt gezeichnet (drawTrees, ein Pfad pro Farbe), Felder als zwischengespeicherte Path2D;
                        Streckenteile aus genPiece (rnd): Gabelung (forkPiece: Straße verbreitert sich, Verkehrsinsel = Hindernis
                        "isle" als Kantenzüge, enge Spur mit Sternen; R.pic/R.pih = Inselmitte/-halbbreite je Punkt) und Tunnel
                        (tunnelPiece: R.ptn, Berg mtOuter, Dunkelheit nur im Tunnel über renderNight, Lampen/Lüfter/Portale);
                        Glücks-Kisten (luckyAt, Inhalt aus hr() → für alle gleich; Effekte in car.fx, z. B. Schild = shieldHit());
                        client.ts = Seite (Modus/Runden, Garage, Rangliste) + bildschirmfüllendes Rennen (fixed Overlay);
                        Auswahl Fahrzeug/Lackierung/Ton in localStorage `jmp.querbeet`; Kachelbild: public/querbeet/thumb.svg
  fuchs/                „Fuchs im Anflug“ (Reaktionsspiel, 1–4 + Bots, echtes 3D per WebGL2 ohne Bibliothek; eigene Figuren/Namen):
                        Ein Fuchs kreist im Fass-Flieger um die Windmühle; Wippe (Bratpfanne) im richtigen Moment = weg mit ihm.
                        Ablauf prep (Host-Einstellungen, „Bereit“) → fly → board → fly → … → done; kickMove = Bot übernimmt.
                        logic.ts = Flugbahn als REINE Funktion der Serverzeit: Abschnitte (`Seg`) stehen beim Entstehen komplett fest
                        (Ziel, Ankunft T, Bot-Druck), Zufall nur aus seed + Abschnittsnummer → Server und alle Browser rechnen
                        mit `advance()` dasselbe voraus, übers Netz gehen nur Tastendrücke (Move press {at}). Der Server lässt `at`
                        bis GRACE rückwirkend gelten (Latenz-Ausgleich); Treffer werden erst danach endgültig. Änderungen an logic.ts
                        betreffen daher immer Server UND Anzeige. Eigener Druck wirkt sofort (Vorhersage in client.ts, `pending`).
                        client-gl.ts = Mini-Renderer (Modell-Baukasten `Build`, Schattenkarte, Himmel, Partikel, Tag/Nacht),
                        client-models.ts = alle Modelle aus Code (Farben = Bildinhalt), client-scene.ts = Kamera, Animation, Effekte,
                        senkt bei langsamen Geräten die Auflösung; client-sound.ts = Klänge; Kachelbild: public/fuchs/thumb.webp (gerendert)
  alpin/                „Alpine Rush“ (3D-Skirennen mit Three.js, 1–8, alle gleichzeitig auf DERSELBEN Piste): Ablauf
                        prep (Pisten-Abstimmung `vote`, Host: 1/3/5/∞ Rennen) → race → board → … → done; Cup-Punkte nach Platz.
                        Muster wie Querbeet: jeder Browser fährt seine eigene Physik, Mitspieler per Relay (~8/s, ≤ 100 Byte,
                        ungeprüft, allein wird NICHTS gesendet) halbtransparent und vorausberechnet; Züge progress (alle 5 s,
                        Lebenszeichen), finish (Zeit/Tore/Stil, clampFinish: Serveruhr läuft mit), quit (= kickMove).
                        Nach dem ersten Zieleinlauf haben die anderen CLOSE_MS. Verpasstes Tor = +1 s.
                        rules.ts = Pisten-Infos, Limits (NUR das importiert der Worker); track.ts = Piste aus festem seed: Mittellinie
                        ist eine Funktion cx(d), Höhe überall per Formel height(x,d) → Physik, Landschaft und Mitspieler nutzen
                        dieselbe; Änderungen an track.ts/physics.ts ändern Bestzeiten + Geister → Länge/Tore in rules.ts nachziehen (Test
                        prüft das); physics.ts = feste 60er-Schritte. Three.js steckt nur in client-race.ts & Co. und wird per
                        import() nachgeladen (client.ts importiert daraus nur Typen!); client-scene.ts = Welt (Abschnitte à 100 m,
                        Instancing, Schnee-/Himmel-Shader per onBeforeCompile, gemalte Schatten in der Ferne), client-geo.ts = Formen,
                        client-skier.ts = Figur (1 Mesh, 15 Knochen, Posen), client-fx.ts = Schneestaub/Spuren/Flocken/Windlinien,
                        client-theme.ts = Lichtstimmungen (Bildinhalt → feste Hex-Werte), client-sound.ts = Web Audio.
                        Grafikstufe (−1…2) passt sich der Bildrate an (`jmp.alpin`); Bildschleife läuft nur während der Fahrt;
                        destroy() gibt Szene + WebGL-Kontext frei. Neue Geometrien/Materialien in client-scene.ts immer durch keep().
                        Bestzeit + Aufzeichnung (Geist im Alleinspiel) im Browser `jmp.alpin.best.<piste>`; Konto: takeSaves {piste, ms}
                        → Tabelle `best_times` (Schema v15), `GET /api/me/alpin` = Bestzeiten (ich, Freunde, Gruppen).
                        Bilder: public/alpin/<piste>.webp (Vorschau) + thumb.webp; tests/alpin-pilot.ts = Autopilot nur für Tests
  wurmfutter/           „StöffStöff“ (früher „Wurmfutter“, Ordner und ID heißen weiter so; Fechten mit Knetmännchen, 1–4 Spieler + Bots, Canvas): Ablauf prep (Host: Modus Arena/Rennen,
                        1 gegen 1 / 1 gegen 1 gegen 1 / zu viert / 2 gegen 2 (Vorauswahl nach Zahl der Leute, `defaultConfig`), Karten in `KARTEN` (rules.ts), Extra, Punkte, Bots; alle: Platz = Farbe/Team, Waffe, Frisur; im Team haben beide dieselbe Farbe, der zweite trägt eine dunkle Hose) → play → done;
                        Rennen nur zu zweit; kickMove `quit` = Bot übernimmt. NETZ = ROLLBACK (client-netz.ts): Alle Browser rechnen mit 60 Schritten/s
                        denselben Kampf (logic.ts) aus denselben Tasten; per Relay gehen nur Tastendrücke (15×/s + bei Wechsel sofort, allein nichts).
                        `C` = sichere Welt (bestätigte Tasten), `P` = jetzt (fehlende Tasten geraten, bei Irrtum ab C neu gerechnet). Der Taktgeber
                        (`leader` im Server-Zustand, `epoch`) bestätigt Tasten (wartet max. 200 ms), steuert Bots und Leute, die weg sind, und meldet
                        `score`/`ziel`; fällt er aus oder wird sein Tab verborgen, wechselt er per Zug `lead`. Prüfsumme alle 2 s, bei Abweichung
                        oder nach Neuladen kommt die Welt in Stücken (≤ 4 KB) vom Taktgeber. Den Sieg entscheidet der Server (server.ts).
                        ⚠ logic.ts muss überall exakt gleich rechnen: kein Math.sin/hypot/pow, kein Zufall/Uhr, Zustand = JSON (Ausnahme bot():
                        läuft nur beim Taktgeber). Neue Ereignisse, die vom Gegner abhängen, in WAIT (client-netz.ts) eintragen.
                        Angriff = immer die eigene Waffe, auch in der Luft (Zustände `LUFT`, dort zielt `nk` = Neigung leicht nach oben/unten); zweites
                        Springen in der Luft = Flugkick (einer pro Sprung), mit Stoß-Handschuhen erst Dash, dann Kick.
                        Eine Besonderheit pro Karte, abschaltbar (`extra`). Weltraum: Station ohne Löcher, Planeten = runde Plattformen (`planet()`, Höhe per
                        `SIM.top`), Absturz nur ganz außen (`offen`). Hexenwald: Zauberpilz (PILZ: alle 15 s bereit, 8 s Wirkung: langsam / müder Arm / Dauer-Schild /
                        Gnom); Gnom (BOHR) = ohne Waffe und Schild, beim Bohren unverwundbar, nur ein Block stoppt ihn.
                        Geisterschiff (`geist`): Riesenwelle alle 30 s (WOGE; `woge(tick)` hängt nur an der Zeit, Glocke 3 s vorher), wirft alle unten um.
                        Drachenhöhle (`drache`): Zustand `dr` {n Kills, t Uhr, z Etage}; nach DRACHE.duell/viele Kills glüht eine der drei Etagen (`etage(y)`), dann brennt sie.
                        Samurai-Tempel (`samurai`): Papierwände (`papier` in MAPS, `w.pa` = Schritte bis wieder heil); dahinter zeichnet client-samurai.ts nur Schatten,
                        Pfeile bleiben am Rand stecken, Stich/Kick/Druckwelle/fliegende Körper reißen sie auf.
                        El Dorado (`gold`): drei Wasserfontänen (`quell` in MAPS, `quelle(tick, n)` hängt nur an der Zeit: erst blubbern, dann nach oben tragen), töten nicht.
                        Kulissen, die den Spielzustand brauchen, lesen `K.welt`. Tod durch die Karte selbst: `f.nat` setzen → Punkt nur für den, der das Opfer kurz vorher getroffen hat (`byT`), kein Minuspunkt.
                        rules.ts = Einstellungen/Aufstellung (NUR das importiert der Worker); client-kampf.ts = Eingabe, Kamera, Effekte, Bild;
                        client-figur.ts = Knetfiguren, client-buehne.ts = Orte + Farbspritzer,
                        client-orte.ts = Weltraum + Hexenwald, client-geist.ts = Geisterschiff, client-drache.ts = Drachenhöhle, client-samurai.ts = Samurai-Tempel, client-gold.ts = El Dorado (eigene Dateien, weil groß), client-feld.ts = Steuerfeld im Hochformat (pro Karte ein ruhendes Bild,
                        neue Karte → dort in MALEN ergänzen), client-sound.ts = Klänge (eine Datei klang.mp3 mit
                        Ausschnitten, freie CC0-Aufnahmen); Schrift „Lilita One“ (OFL) liegt lokal; Ton-Schalter in `jmp.wurmfutter`;
                        Bilder: public/wurmfutter/<karte>.webp + thumb.webp; tests/wurmfutter.test.ts prüft Balance NICHT, aber Netz mit Verzögerung/Ausfall
client/                 Frontend (Vanilla TypeScript, wird mit esbuild gebündelt)
  main.ts               Router: /, /spiel/<id>/<CODE>, /gruppe/<id>, /freunde, /konto
  session.ts            Login-Zustand, Hub-WebSocket, Einladungs-Popups (onSession abonnieren)
  views/topbar.ts       Kopfzeile mit Konto-Knopf (zeigt offene Anfragen)
  views/home.ts         Startseite: Schnellzeile (Gruppen/Freunde, nur mit Konto), Spiele;
                        „Mit Code beitreten“ ist ein kleiner Knopf → Modal (keine Code-Karte oben)
  views/game-browser.ts Spiele-Liste mit Suche + Sortierung (Standard / A–Z / Beliebt,
                        gemerkt in localStorage `jmp.sort`) – genutzt von Startseite und Gruppe
  views/room.ts         Raum: Name → Verbinden → Wartebereich (Link, QR, Freunde einladen)
                        → Spiel-UI → Ergebnis („Nochmal“ / „Zurück zur Gruppe“)
  views/group.ts        Gruppe: Spiel für alle starten, Rangliste, Mitglieder, Freunde hinzufügen
  views/friends.ts      Freunde: hinzufügen, Anfragen, Passwort-Hilfe (Code bestätigen), Liste mit Online-Status
  views/account.ts      Anmelden / Registrieren / Passwort vergessen / Profil mit Siegen / Konto löschen
  views/privacy.ts      /datenschutz – Datenschutzerklärung; Link in der Fußzeile (siteFooter in topbar.ts).
                        ⚠ Neue gespeicherte Daten/Cookies/Dienste → diese Seite anpassen!
  views/name-form.ts    Namensformular (Gäste)
  views/avatar.ts       Profilbild-Helfer (avatarImg mit Online-Punkt, avatarChoice) – nur Hub-Seiten
  socket.ts             ReconnectingSocket: Heartbeat + Reconnect (Raum und Hub)
  connection.ts         Raum-Verbindung auf Basis von socket.ts
  qr.ts                 QR-Code als SVG (Bibliothek `uqr`, wird erst bei Bedarf geladen)
  game-loader.ts        lädt games/<id>/client.ts automatisch (esbuild Glob-Import);
                        schlägt das fehl (alte Dateinamen nach Update), lädt die Seite 1× neu
  dom.ts                Helfer: h(), replace(), toast(), modal(), injectStyle(), confetti()
  storage.ts            localStorage: Name + geheimes Token
  power.ts              Akku: Ruhezustand, gedrosselte Deko, frameLoop() für Canvas-Spiele, audioWake()
  theme.ts              Tag-/Nachtmodus (auto/Tag/Nacht, Ereignis "themechange")
  api.ts                fetch-Wrapper für /api
  tsconfig.json         TS-Config fürs Frontend (DOM-Typen)
public/                 statische Dateien: index.html (inkl. Hintergrund-Szene als SVG),
                        sw.js + offline.html (Offline-Seite, siehe „Offline-Seite“),
                        styles.css (Design-Variablen, Komponenten, Szene, Nachtmodus),
                        favicon.svg (Logo), manifest.webmanifest (App auf dem Startbildschirm)
  icons/                App-Bild: icon.svg (Quelle) + PNGs (192, 512, maskable, apple-touch)
                        → nach Änderung an icon.svg `node scripts/make-icons.mjs` ausführen
  build/                ⚠ generiert von `npm run build:client` – nicht einchecken, nicht editieren
scripts/smoke-test.mjs  End-to-End-Test: Räume, Konten/Freunde/Gruppen, Siege, Passwort vergessen
scripts/smoke-schiffe.mjs  E2E-Test Schiffe versenken (inkl. Leak-Check über das Netz)
tests/                  Logik-Tests (`npm test`, ohne Framework: esbuild bündelt, Node führt aus;
                        neue Testdatei auch im `test`-Skript in package.json eintragen)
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
- **Helles „Himmel“-Thema.** Hinter allem liegt eine animierte Szene (`.scene` in
  `public/index.html`: Himmel-Verlauf, Sonne, Regenbogen, Wolken, Vögel, Hügel, Blumen,
  Bäume, Schmetterling). Inhalte stehen auf **fast deckenden Karten** (`.card` = `--glass` +
  `--shadow`, bewusst OHNE Blur), damit Text immer lesbar bleibt. Text, der direkt auf dem Himmel
  steht, kurz halten.
- Während einer laufenden Partie setzt der Rahmen `body.in-game` → die Szene wird
  abgedimmt und ihre Animationen angehalten (Akku!). Spiele müssen dafür nichts tun.
- **Akku sparen** (`client/power.ts`, gestartet in main.ts) – gilt auch für jedes neue Spiel:
  - **Kein `backdrop-filter`**, kein `filter`/`shadowBlur` auf Bewegtem (wird bei jedem Bild neu berechnet).
  - **Ruhezustand:** 20 s ohne Eingabe/neuen Spielstand (bei „Akku sparen“ 6 s) → `<html data-idle>`, alle
    Endlos-Animationen stehen; jede Berührung oder Server-Nachricht (`activity()`) weckt sie.
  - **Endlos-Animationen in CSS** (≥ 1 s) werden automatisch auf 15 Bilder/s gedrosselt (Web Animations: pausiert
    + von Hand weitergestellt). Spiele schreiben einfach normales CSS. Nie `content` o. Ä. animieren (Layout pro Bild).
  - **Die Szene** läuft im gemeinsamen 10-Hz-Takt (`steps(Dauer × 10)`, Verzögerungen in Zehntelsekunden) – Neues
    dort genauso bauen, nichts innerhalb eines SVG animieren.
  - **Canvas-/rAF-Schleifen nur über `frameLoop(draw, fps)`**: max. ~60 Bilder/s auch auf 120 Hz; `fps()` liefert
    weniger, wenn nichts passiert (Beispiele: krater, pong). Canvas-Auflösung max. 2× (Querbeet 1,5×).
    Unbewegtes vorab in ein eigenes Canvas zeichnen (pong `cachedField`).
  - **Ton:** vor jedem Ton `audioWake(ctx)`, beim Entsperren `audioWake(ctx, true)` – nach 20 s Stille schläft der Ausgang.
  - Zeitbalken per Timer (4×/s) setzen, ohne `transition … linear` (sonst 60 Bilder/s für die ganze Runde).
  - Langes Drücken auf ☀️/🌙 (Kopfzeile oder /konto, `calmOnLongPress` in client/theme.ts) schaltet `<html data-calm>`
    (localStorage `jmp.calm`, auch im Inline-Skript in index.html) → Szene, Logo und „Weitere Spiele folgen“ stehen still.
- **Tag-/Nachtmodus** (`client/theme.ts`): `<html data-theme="day|night">`. Standard
  „Automatisch“ (abends dunkel, je nach Monat), umschaltbar per ☀️/🌙 auf der Startseite
  und unter /konto (`localStorage` `jmp.theme`). Nachts: Sterne, Mond, Glühwürmchen statt
  Sonne/Regenbogen/Vögel, dunkle Karten. Alle Farben sind dieselben Variablen mit anderen
  Werten → **Spiele müssen nur Variablen nutzen, nie feste Farben**. Canvas-Spiele, die
  Farben zwischenspeichern, hören auf `window`-Ereignis `"themechange"` und lesen neu
  (Beispiel: `games/krater/client.ts`). Die Auto-Regel steht zusätzlich als Inline-Skript
  in `public/index.html` (verhindert Aufblitzen) – bei Änderungen beide anpassen.
  Spiele mit eigenem dunklen Look können per `forceTheme("night")` die ganze Seite für die
  Partie dunkel schalten und MÜSSEN im `destroy()` `forceTheme(null)` rufen (Beispiel: `games/sau`).
- Weiße/helle Werte in globalem CSS immer über Variablen (`--glass-border`, `--topbar-bg`,
  `--tint-base`, `--heading-glow`, `--dim`, `--sky-gradient`, `--hill-1…3`), damit
  der Nachtmodus sie umstellen kann.
- **Nur CSS-Variablen aus `public/styles.css`** verwenden: Grundfarben `--bg`, `--surface`,
  `--surface-2`, `--border`, `--text`, `--muted`, `--accent`, `--success`, `--danger`,
  `--warning`; Landschaft `--sky`, `--ground`, `--ground-edge` (für Spielfelder mit
  Himmel/Gelände); bunte Akzente `--fun-1…6` (rot, orange, gelb, grün, blau, lila);
  `--glass`, `--shadow`; Abstände `--space-1…6`; `--radius`, `--radius-lg`.
  Keine neuen Hex-Farben in Spielen. Canvas-Spiele lesen die Variablen per
  `getComputedStyle(document.documentElement)` (siehe `games/krater/client.ts`).
- Spielfeld-Hintergründe dürfen opak sein (`--bg`, `--sky`) – das Spiel soll sich vom
  bunten Hintergrund abheben.
- `confetti()` aus `client/dom.ts` gibt es für Jubelmomente (der Rahmen zündet es schon
  beim Sieg; Spiele können es z. B. bei „Schiff versenkt“ selbst nutzen).
- **Vorhandene Klassen nutzen:** `.card`, `.stack`, `.stack-lg`, `.btn`, `.btn-primary`,
  `.btn-ghost`, `.btn-lg`, `.input`, `.chip`, `.badge`, `.muted`, `.small`, `.h2`, `.label`, `.center`.
- **Spiel-spezifisches CSS** im `client.ts` per `injectStyle("<id>", css)`; alle Klassen mit
  Präfix `<id>-` (z. B. `.schiffe-grid`), damit nichts kollidiert.
- System-Schrift, `font-size` von Eingabefeldern ≥ 16 px (kein iOS-Zoom).
- Animationen nur mit `transform`/`opacity` (flüssig auf Handys) und bei
  `prefers-reduced-motion` abschalten.
- Safe-Areas beachten (`env(safe-area-inset-*)`), `100dvh` statt `100vh`.
- Spielfelder passen ohne horizontales Scrollen auf 360 px Breite (z. B. `min(100%, 90vw)`,
  `aspect-ratio`, CSS-Grid mit `fr`).
- Rückmeldungen per `api.toast()`; Fehler vom Server erscheinen automatisch als Toast.
- UI-Texte auf Deutsch, kurz, du-Form.
- Kein Framework, keine schweren Libraries. Neue npm-Abhängigkeiten nur nach Rückfrage.
  (Aktuell im Frontend: `uqr` für QR-Codes und `three` für 3D-Spiele, beide lazy geladen –
  `three` nie in Dateien importieren, die beim Seitenstart oder in anderen Spielen geladen werden.)
- Seiten, die Login-Daten anzeigen, abonnieren `onSession()` und geben die Abmelde-Funktion
  in ihrem Cleanup zurück; den aktuellen Stand immer über `getSession()`/`sessionReady()` holen.
- Was die Spiel-UI NICHT machen muss: Login, Freunde, Einladen, Gruppe – das macht der Rahmen.

## Das Spiel-Interface

### Server (`games/types.ts`)

```ts
export default defineGame<State, Move, View>({
  meta: { id, name, description, icon, minPlayers, maxPlayers,
          thumbnail?, rules? },  // optional: Kachelbild (Pfad in public/), Kurzregeln für die Lobby
  setup(ctx): State,                                   // Startzustand
  validateMove(state, playerId, move: unknown, ctx): string | null, // Fehlertext oder null
  applyMove(state, playerId, move: Move, ctx): State,  // nur nach erfolgreicher Prüfung
  getView(state, playerId, ctx): View,                 // NUR was dieser Spieler sehen darf
  getResult(state, ctx): GameResult | null,            // null = läuft noch
  // optional – Zeitlimit (z. B. Zug-Timer):
  nextDeadline?(state, ctx): number | null,            // Zeitpunkt (ms) oder null
  onTimeout?(state, ctx): State,                       // läuft, wenn der Zeitpunkt erreicht ist
  // optional – Zug für einen Spieler, den der Host mitten in der Partie entfernt (z. B. { type: "resign" }):
  kickMove?: unknown,
  // optional – Übertrag in die nächste Partie („Nochmal spielen“) → landet in ctx.carry:
  carryOver?(state): unknown,
  // optional – große Dateien (Bilder) per HTTP statt in jeder View:
  getAsset?(state, key): string | null,               // data:image/…;base64,… oder null
  // optional – dauerhaft ins Konto (z. B. seltene Drops); MUSS die Einträge aus dem Zustand entfernen:
  takeSaves?(state): { playerId: string; data: unknown }[],
});
```

- `ctx.players`: Spieler der Partie (`{ id, name, seat }`), `ctx.random()`, `ctx.now()`,
  `ctx.hostId` (Host des Raums), `ctx.carry` (Rückgabe von `carryOver` der letzten Partie oder null).
- **Bilder/Uploads:** nicht in die View packen (jede Änderung schickt allen die komplette View!).
  Bild als Daten-URL im Zustand halten (Größe + Format im `validateMove` prüfen, max. ~60 KB wegen
  64-KB-Nachrichtenlimit), in der View nur einen Schlüssel mit Hash liefern; der Client lädt es über
  `api.assetUrl(key)` → `GET /api/rooms/<CODE>/asset/<key>` → `getAsset`. Es verschwindet mit dem
  Raum (Aufräum-Alarm). Beispiel: `games/tom`.
- `meta.thumbnail` (optional) ersetzt auf der Kachel das Emoji durch ein Bild (z. B. SVG unter
  `public/<id>/thumb.svg`); `meta.rules` (optional, kurze Sätze) zeigt der Wartebereich unter „So geht's“.
- `validateMove` bekommt `unknown` – **immer Form prüfen** (`typeof`, Bereichsgrenzen,
  ganze Zahlen …) und dann Regeln (Wer ist dran? Feld frei?).
- `getResult` liefert `{ winners: string[], message?: string, title?: string }`; leeres `winners`
  = Unentschieden. `title` ersetzt die Überschrift für Nicht-Gewinner (z. B. „Verloren!“ im Koop).
- Exceptions in `validateMove` werden abgefangen und als „Ungültiger Zug“ gemeldet.
- **Echtzeit-Spiele (Relay, optional):** Ein Durable Object kann keine 60 Bilder/s rechnen.
  Für schnelle Spiele (Beispiel: `games/pong`) rechnet der Browser des Hosts die Physik und
  verteilt flüchtige Daten per `api.relay(data, to?)` → Empfang in `GameUI.relay(from, data)`.
  Relay-Nachrichten (`type: "relay"` in `shared/protocol.ts`) werden vom Raum nur
  weitergereicht – kein Speichern, kein Snapshot, max. `RELAY_MAX_BYTES`, nur während
  `playing` und nur unter Mitspielern der Partie. Sie sind **ungeprüft**: nie Spielstände darüber
  laufen lassen. Alles, was zählt (Punkte, Leben, Sieg), meldet der Host als normalen Zug,
  und der Server prüft/zählt es (bei Pong: `goal` mit Ballwechsel-Nummer gegen Doppelmeldungen).
- **Zeitlimit (optional):** Liefert `nextDeadline` einen Zeitpunkt, setzt der Raum einen
  DO-Alarm und ruft dort `onTimeout` auf – auch wenn niemand mehr verbunden ist.
  `onTimeout` muss die Deadline nach hinten schieben oder auf `null` setzen.
  Für einen Countdown im Client die Serverzeit (`ctx.now()`) mit in die `View` legen,
  damit falsch gehende Handy-Uhren keine Rolle spielen (Beispiel: `games/krater`).
- **Gemeinsamer reiner Code** (z. B. Physik, die der Client für Animationen braucht) darf in
  einer eigenen Datei im Spielordner liegen (z. B. `games/krater/logic.ts`) und von
  `server.ts` und `client.ts` normal importiert werden – solange sie rein ist (kein DOM,
  keine Cloudflare-APIs, kein Zufall, keine Zeit) und nichts Geheimes enthält.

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

- `api.sendMove(move)` schickt einen Zug; `api.toast(text)` zeigt eine Meldung;
  `api.assetUrl(key)` liefert die URL einer per `getAsset` ausgelieferten Datei.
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
     **`hidden: true` aus der Vorlage löschen**, sonst erscheint das Spiel nirgends.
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
| `npm test`          | Logik-Tests der Spiele (`tests/*.test.ts`, inkl. Bot-Simulation) |
| `npm run smoke`     | E2E-Test gegen laufenden Server (Standard `localhost:8787`)     |
| `npm run smoke:schiffe` | E2E-Test Schiffe versenken gegen laufenden Server           |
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
- Neue Directory-Endpunkte: Pfad in `DIRECTORY_PATHS` (src/index.ts) aufnehmen, in
  `Directory.fetch` routen, Rechte prüfen (Freund? Mitglied?), danach `notify(...)` für alle
  Betroffenen aufrufen, damit deren `HubState` live aktualisiert wird.
