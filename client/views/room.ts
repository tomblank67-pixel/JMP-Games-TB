/**
 * Raum-Seite /spiel/<id>/<CODE>:
 * Name abfragen (nur Gäste) → verbinden → Wartebereich (Link, QR-Code, Freunde einladen)
 * → Spiel-UI → Ergebnis (→ „Nochmal“ oder „Zurück zur Gruppe“).
 */
import type { GameUI } from "../../games/client-types";
import { CloseCode, isValidCode, type JoinRequest, type PublicPlayer, type RoomSnapshot } from "../../shared/protocol";
import type { Contact } from "../../shared/account";
import { post } from "../api";
import { RoomConnection, type ConnectionStatus } from "../connection";
import { confetti, h, modal, replace, toast } from "../dom";
import { loadGameUI } from "../game-loader";
import { navigate } from "../main";
import { qrSvg } from "../qr";
import { getSession, onSession, sessionReady } from "../session";
import { getName, getToken } from "../storage";
import { nameForm } from "./name-form";
import { avatarImg, playerAvatar } from "./avatar";
import { topbar } from "./topbar";

export function renderRoom(root: HTMLElement, gameId: string, code: string): () => void {
  const bar = topbar({ back: "/", title: "Raum", inGame: true });
  const title = bar.title;
  bar.extra.append(h("span", { class: "chip chip-code", "aria-label": "Raumcode" }, code));
  const banner = h("div", { class: "banner", hidden: true, role: "status" });
  const main = h("main", { class: "page stack-lg" });

  replace(root, bar.el, banner, main);

  if (!isValidCode(code)) {
    showMessage(main, "Ungültiger Raumcode", `„${code}“ ist kein gültiger Code.`);
    return () => bar.dispose();
  }

  let conn: RoomConnection | null = null;
  let disposed = false;

  // Bereiche der Seite (werden bei jedem Snapshot aktualisiert)
  const shareCard = h("section", { class: "card stack share" });
  const inviteCard = h("section", { class: "card stack", hidden: true });
  const invited = new Set<string>();
  let sharedUrl = "";
  const playersCard = h("section", { class: "card stack" });
  /** Beitrittsanfragen (nur Host) – ganz oben, damit man sie nicht übersieht */
  const requestsCard = h("section", { class: "card stack join-requests-card" });
  requestsCard.hidden = true;
  const rulesCard = h("section", { class: "card stack", hidden: true });
  const actions = h("div", { class: "stack" });
  const gameRoot = h("section", { class: "game-root" });
  const resultCard = h("section", { class: "card stack result", hidden: true });

  let ui: GameUI<unknown> | null = null;
  let uiLoading = false;
  let latest: RoomSnapshot | null = null;
  let celebrated = "";

  const start = (name: string) => {
    replace(main, h("p", { class: "muted center" }, "Verbinde…"));
    conn = new RoomConnection(code, getToken(), name, {
      onSnapshot: (snap) => {
        if (disposed) return;
        if (!latest) replace(main, requestsCard, shareCard, resultCard, gameRoot, playersCard, rulesCard, inviteCard, actions);
        latest = snap;
        if (snap.game.id !== gameId) history.replaceState(null, "", `/spiel/${snap.game.id}/${snap.code}`);
        render(snap);
      },
      onError: (msg) => toast(msg),
      onRelay: (from, data) => ui?.relay?.(from, data),
      onStatus: (s) => setStatus(s),
      onFatal: (closeCode, reason) => {
        destroyUI();
        const msgs: Record<number, string> = {
          [CloseCode.ROOM_NOT_FOUND]: "Diesen Raum gibt es nicht (mehr).",
          [CloseCode.ROOM_FULL]: "Der Raum ist leider voll.",
          [CloseCode.ALREADY_STARTED]: "Das Spiel hat ohne dich begonnen.",
          [CloseCode.REPLACED]: "Du hast diesen Raum in einem anderen Fenster geöffnet.",
          [CloseCode.KICKED]: "Du wurdest vom Host entfernt.",
          [CloseCode.LEFT]: "Du hast den Raum verlassen.",
        };
        if (closeCode === CloseCode.LEFT) return navigate(latest?.groupId ? `/gruppe/${latest.groupId}` : "/");
        showMessage(main, "Verbindung beendet", msgs[closeCode] ?? reason ?? "Unbekannter Fehler");
      },
    }, () => getSession().user?.avatar ?? null); // Profilbild nur für den Wartebereich
  };

  // Eingeloggt → Anzeigename aus dem Konto; Gast → Name abfragen (falls noch keiner gespeichert)
  replace(main, h("p", { class: "muted center" }, "Lade…"));
  sessionReady().then((s) => {
    if (disposed) return;
    const name = s.user?.displayName ?? getName();
    if (name) start(name);
    else replace(main, nameForm(start, "Beitreten"));
  });
  // Tier unter „Konto“ gewechselt (oder an-/abgemeldet) → im Wartebereich sofort mitziehen
  let sentAvatar: string | null | undefined;
  const offSession = onSession((s) => {
    if (latest) renderInvites(latest);
    const avatar = s.user?.avatar ?? null;
    const mine = latest?.players.find((p) => p.id === latest?.you);
    if (conn && mine && mine.avatar !== avatar && sentAvatar !== avatar) {
      sentAvatar = avatar;
      conn.send({ type: "avatar", avatar });
    }
  });

  // ------------------------------------------------------------ Rendering

  function setStatus(s: ConnectionStatus) {
    const text: Partial<Record<ConnectionStatus, string>> = {
      reconnecting: "Verbindung unterbrochen – verbinde neu…",
    };
    banner.hidden = !text[s];
    banner.textContent = text[s] ?? "";
  }

  function render(snap: RoomSnapshot) {
    const me = snap.players.find((p) => p.id === snap.you);
    const isHost = snap.hostId === snap.you;
    title.textContent = `${snap.game.icon} ${snap.game.name}`;
    document.title = `${snap.game.name} · ${snap.code}`;

    if (bar.backLink) bar.backLink.href = snap.groupId ? `/gruppe/${snap.groupId}` : "/";
    const inLobby = snap.phase === "lobby";
    document.body.classList.toggle("in-game", snap.phase === "playing"); // Hintergrund abdimmen
    shareCard.hidden = !inLobby;
    actions.hidden = !inLobby;
    rulesCard.hidden = !inLobby || !snap.game.rules?.length;
    if (inLobby) {
      renderShare(snap);
      renderRules(snap);
      renderLobbyActions(snap, isHost);
    }
    renderInvites(snap);
    renderPlayers(snap, isHost);
    renderResult(snap, isHost);

    if (inLobby || snap.view === null) {
      destroyUI();
      gameRoot.hidden = true;
    } else {
      gameRoot.hidden = false;
      updateUI(snap);
    }
    if (!me) toast("Du bist nicht mehr in diesem Raum");
  }

  function renderShare(snap: RoomSnapshot) {
    const url = `${location.origin}/spiel/${snap.game.id}/${snap.code}`;
    const share = async () => {
      if (navigator.share) {
        try {
          await navigator.share({ title: snap.game.name, text: `Spiel mit mir ${snap.game.name}!`, url });
          return;
        } catch (e) {
          if ((e as Error).name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        toast("Link kopiert");
      } catch {
        prompt("Link kopieren:", url);
      }
    };
    if (sharedUrl === url) return; // QR-Code nicht bei jedem Update neu erzeugen
    sharedUrl = url;
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(url);
        toast("Link kopiert");
      } catch {
        prompt("Link kopieren:", url);
      }
    };
    const qr = h("div", { class: "qr", role: "img", "aria-label": "QR-Code zum Beitreten" });
    qrSvg(url)
      .then((svg) => (qr.innerHTML = svg))
      .catch(() => qr.remove());
    replace(
      shareCard,
      h("p", { class: "label" }, "Raumcode"),
      h("p", { class: "big-code" }, snap.code),
      qr,
      h("p", { class: "muted small" }, "Freund scannt den QR-Code mit der Handy-Kamera – fertig."),
      h(
        "div",
        { class: "btn-row" },
        h("button", { class: "btn btn-primary", type: "button", onclick: share }, "🔗 Link teilen"),
        h("button", { class: "btn", type: "button", onclick: copy }, "Kopieren"),
      ),
      h("p", { class: "muted small break" }, url),
    );
  }

  /** Kurzregeln des Spiels im Wartebereich (falls das Spiel welche mitbringt). */
  function renderRules(snap: RoomSnapshot) {
    if (!snap.game.rules?.length) return;
    replace(
      rulesCard,
      h("h2", { class: "h2" }, "So geht's"),
      h("ul", { class: "rules-list" }, snap.game.rules.map((r) => h("li", null, r))),
    );
  }

  /** Eingeloggt + Wartebereich: Freunde und Gruppenmitglieder mit einem Tipp einladen. */
  function renderInvites(snap: RoomSnapshot) {
    const s = getSession();
    inviteCard.hidden = snap.phase !== "lobby" || !s.state;
    if (inviteCard.hidden || !s.state) return;
    const contacts = new Map<string, Contact>();
    for (const f of s.state.friends) contacts.set(f.id, f);
    for (const g of s.state.groups) for (const m of g.members) if (m.id !== s.state.me.id) contacts.set(m.id, m);
    const list = [...contacts.values()].sort(
      (a, b) => Number(b.online) - Number(a.online) || a.displayName.localeCompare(b.displayName),
    );
    // Räume kennen nur Namen, keine Konten → wer mit gleichem Namen drin ist, gilt als „im Raum“
    const inRoom = new Set(snap.players.map((p) => p.name));
    const invite = async (c: Contact, btn: HTMLButtonElement) => {
      btn.disabled = true;
      try {
        await post("/api/invite", { userId: c.id, code: snap.code });
        invited.add(c.id);
        btn.textContent = "Eingeladen ✓";
        toast(`${c.displayName} wurde eingeladen`);
      } catch (e) {
        btn.disabled = false;
        toast((e as Error).message);
      }
    };
    replace(
      inviteCard,
      h("h2", { class: "h2" }, "Freunde einladen"),
      list.length
        ? list.map((c) => {
            const btn: HTMLButtonElement = h(
              "button",
              {
                class: "btn btn-small",
                type: "button",
                disabled: !c.online || invited.has(c.id) || inRoom.has(c.displayName),
                onclick: () => invite(c, btn),
              },
              inRoom.has(c.displayName)
                ? "im Raum"
                : invited.has(c.id)
                  ? "Eingeladen ✓"
                  : c.online
                    ? "Einladen"
                    : "offline",
            );
            return h(
              "div",
              { class: "player" },
              h("span", { class: `dot ${c.online ? "on" : "off"}` }),
              avatarImg(c, 32),
              h("span", { class: "player-name" }, c.displayName),
              btn,
            );
          })
        : h(
            "p",
            { class: "muted small" },
            "Noch keine Freunde. ",
            h("a", { href: "/freunde", "data-link": true }, "Freunde hinzufügen"),
          ),
    );
  }

  const seenRequests = new Set<string>();

  /** Host entfernt jemanden – mitten in der Partie mit Wahl, wie es weitergeht */
  function askKick(snap: RoomSnapshot, p: PublicPlayer) {
    const kick = (endRound = false) => conn?.send({ type: "kick", playerId: p.id, endRound });
    if (snap.phase !== "playing") {
      if (confirm(`${p.name} aus dem Raum entfernen?`)) kick();
      return;
    }
    if (snap.kickContinues) {
      if (confirm(`${p.name} rauswerfen? Das zählt wie Aufgeben – ihr spielt ohne ${p.name} weiter.`)) kick();
      return;
    }
    const close = modal(
      h(
        "div",
        { class: "card stack" },
        h("p", { class: "h2" }, `${p.name} rauswerfen?`),
        h("p", { class: "muted small" }, `${p.name} fliegt aus dem Raum. Wie soll es weitergehen?`),
        h(
          "button",
          { class: "btn btn-primary", type: "button", onclick: () => (close(), kick(true)) },
          "Runde beenden & neu starten",
        ),
        h(
          "button",
          { class: "btn btn-ghost", type: "button", onclick: () => (close(), kick(false)) },
          "Weiterspielen, Platz bleibt leer",
        ),
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => close() }, "Abbrechen"),
      ),
    );
  }
  function renderPlayers(snap: RoomSnapshot, isHost: boolean) {
    const { minPlayers, maxPlayers } = snap.game;
    const canKick = isHost;
    const row = (p: PublicPlayer) =>
      h(
        "li",
        { class: `player${p.id === snap.you ? " me" : ""}` },
        h("span", { class: `dot ${p.connected ? "on" : "off"}`, title: p.connected ? "online" : "offline" }),
        // Profilbilder nur im Wartebereich, nicht während/nach dem Spiel
        snap.phase === "lobby" ? playerAvatar(p.avatar, 32) : null,
        h("span", { class: "player-name" }, p.name, p.id === snap.you ? " (du)" : ""),
        p.id === snap.hostId ? h("span", { class: "badge" }, "Host") : null,
        canKick && p.id !== snap.you
          ? h(
              "button",
              {
                class: "icon-btn small",
                type: "button",
                "aria-label": `${p.name} entfernen`,
                onclick: () => askKick(snap, p),
              },
              "✕",
            )
          : null,
      );
    // Beitrittsanfragen (nur der Host bekommt sie): neue kurz ankündigen
    const requests = snap.joinRequests ?? [];
    for (const r of requests) {
      if (seenRequests.has(r.id)) continue;
      seenRequests.add(r.id);
      toast(`${r.name} möchte mitspielen`);
      navigator.vibrate?.(60);
    }
    const requestRow = (r: JoinRequest) =>
      h(
        "li",
        { class: "player join-request" },
        playerAvatar(r.avatar, 32),
        h("span", { class: "player-name" }, r.name),
        h(
          "button",
          { class: "btn btn-primary btn-small", type: "button", onclick: () => conn?.send({ type: "joinAnswer", id: r.id, accept: true }) },
          "Annehmen",
        ),
        h(
          "button",
          {
            class: "icon-btn small",
            type: "button",
            "aria-label": `${r.name} ablehnen`,
            onclick: () => conn?.send({ type: "joinAnswer", id: r.id, accept: false }),
          },
          "✕",
        ),
      );
    requestsCard.hidden = !requests.length;
    replace(
      requestsCard,
      h("h2", { class: "h2" }, requests.length > 1 ? "Möchten mitspielen" : "Möchte mitspielen"),
      h("ul", { class: "players" }, requests.map(requestRow)),
    );
    replace(
      playersCard,
      h("h2", { class: "h2" }, `Spieler ${snap.players.length}/${maxPlayers}`),
      h("ul", { class: "players" }, snap.players.map(row)),
      snap.phase === "lobby" && snap.players.length < minPlayers
        ? h("p", { class: "muted waiting" }, `Warte auf Mitspieler … (mind. ${minPlayers})`)
        : null,
      isHost && snap.phase === "playing"
        ? h(
            "button",
            {
              class: "btn btn-ghost btn-small",
              type: "button",
              onclick: () => confirm("Runde für alle abbrechen? Ihr landet wieder im Wartebereich.") && conn?.send({ type: "endRound" }),
            },
            "Runde abbrechen",
          )
        : null,
    );
  }

  function renderLobbyActions(snap: RoomSnapshot, isHost: boolean) {
    const enough = snap.players.length >= snap.game.minPlayers;
    replace(
      actions,
      isHost
        ? h(
            "button",
            {
              class: "btn btn-primary btn-lg",
              type: "button",
              disabled: !enough,
              onclick: () => conn?.send({ type: "start" }),
            },
            enough ? "Spiel starten" : "Warte auf Spieler…",
          )
        : h("p", { class: "muted center" }, enough ? "Warte, bis der Host startet…" : "Warte auf Mitspieler…"),
      h(
        "button",
        { class: "btn btn-ghost", type: "button", onclick: () => conn?.send({ type: "leave" }) },
        "Raum verlassen",
      ),
    );
  }

  function renderResult(snap: RoomSnapshot, isHost: boolean) {
    resultCard.hidden = snap.phase !== "finished" || !snap.result;
    if (resultCard.hidden || !snap.result) {
      celebrated = ""; // neue Runde → beim nächsten Sieg wieder Konfetti
      return;
    }
    const names = snap.result.winners.map((id) => snap.players.find((p) => p.id === id)?.name ?? "?");
    const iWon = snap.result.winners.includes(snap.you);
    // Konfetti einmal pro gewonnener Runde (nicht bei jedem Update erneut)
    const roundKey = `${snap.code}:${snap.result.winners.join()}:${snap.result.message ?? ""}`;
    if (iWon && celebrated !== roundKey) confetti();
    celebrated = roundKey;
    replace(
      resultCard,
      h("p", { class: "result-title" }, iWon ? "🏆 Gewonnen!" : (snap.result.title ?? (names.length || snap.result.message ? "Spiel vorbei" : "Unentschieden"))),
      snap.result.message ? h("p", null, snap.result.message) : null,
      names.length && !iWon ? h("p", { class: "muted" }, `Gewinner: ${names.join(", ")}`) : null,
      isHost
        ? h(
            "button",
            { class: "btn btn-primary", type: "button", onclick: () => conn?.send({ type: "backToLobby" }) },
            "Nochmal spielen",
          )
        : h("p", { class: "muted small" }, "Der Host kann eine neue Runde starten."),
      snap.groupId
        ? h("a", { class: "btn", href: `/gruppe/${snap.groupId}`, "data-link": true }, "👥 Zurück zur Gruppe")
        : null,
      h("a", { class: "btn btn-ghost", href: "/", "data-link": true }, "Zur Startseite"),
    );
  }

  // ------------------------------------------------------------ Spiel-UI

  function updateUI(snap: RoomSnapshot) {
    // Spiele bekommen kein Profilbild (nur Wartebereich/Hub)
    const players = snap.players.map(({ avatar: _avatar, ...p }) => ({ ...p, avatar: null }));
    const state = { view: snap.view, you: snap.you, players, phase: snap.phase, result: snap.result };
    if (ui) return ui.update(state);
    if (uiLoading) return; // wird nach dem Laden mit `latest` aktualisiert
    uiLoading = true;
    loadGameUI(snap.game.id)
      .then((factory) => {
        uiLoading = false;
        if (disposed || !latest || latest.phase === "lobby" || latest.view === null) return;
        gameRoot.replaceChildren();
        ui = factory(gameRoot, {
          sendMove: (move) => conn?.send({ type: "move", move }),
          relay: (data, to) => conn?.relay(data, to),
          toast,
          assetUrl: (key) => `/api/rooms/${encodeURIComponent(snap.code)}/asset/${encodeURIComponent(key)}`,
        });
        updateUI(latest);
      })
      .catch((e) => {
        uiLoading = false;
        replace(gameRoot, h("p", { class: "error" }, `Spiel konnte nicht geladen werden: ${(e as Error).message}`));
      });
  }

  function destroyUI() {
    try {
      ui?.destroy?.();
    } finally {
      ui = null;
      gameRoot.replaceChildren();
    }
  }

  return () => {
    disposed = true;
    destroyUI();
    conn?.close();
    offSession();
    bar.dispose();
    document.body.classList.remove("in-game");
  };
}

function showMessage(main: HTMLElement, heading: string, text: string) {
  replace(
    main,
    h(
      "section",
      { class: "card stack center" },
      h("h2", { class: "h2" }, heading),
      h("p", null, text),
      h("a", { class: "btn btn-primary", href: "/", "data-link": true }, "Zur Startseite"),
    ),
  );
}
