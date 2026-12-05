/**
 * Raum-Seite /spiel/<id>/<CODE>:
 * Name abfragen → verbinden → Wartebereich → Spiel-UI → Ergebnis.
 */
import type { GameUI } from "../../games/client-types";
import { CloseCode, isValidCode, type PublicPlayer, type RoomSnapshot } from "../../shared/protocol";
import { RoomConnection, type ConnectionStatus } from "../connection";
import { h, replace, toast } from "../dom";
import { loadGameUI } from "../game-loader";
import { navigate } from "../main";
import { getName, getToken } from "../storage";
import { nameForm } from "./name-form";

export function renderRoom(root: HTMLElement, gameId: string, code: string): () => void {
  const title = h("span", { class: "topbar-title" }, "Raum");
  const codeChip = h("span", { class: "chip chip-code", "aria-label": "Raumcode" }, code);
  const banner = h("div", { class: "banner", hidden: true, role: "status" });
  const main = h("main", { class: "page stack-lg" });

  replace(
    root,
    h(
      "header",
      { class: "topbar" },
      h("a", { class: "icon-btn", href: "/", "data-link": true, "aria-label": "Zur Startseite" }, "←"),
      title,
      codeChip,
    ),
    banner,
    main,
  );

  if (!isValidCode(code)) {
    showMessage(main, "Ungültiger Raumcode", `„${code}“ ist kein gültiger Code.`);
    return () => {};
  }

  let conn: RoomConnection | null = null;
  let disposed = false;

  // Bereiche der Seite (werden bei jedem Snapshot aktualisiert)
  const shareCard = h("section", { class: "card stack share" });
  const playersCard = h("section", { class: "card stack" });
  const actions = h("div", { class: "stack" });
  const gameRoot = h("section", { class: "game-root" });
  const resultCard = h("section", { class: "card stack result", hidden: true });

  let ui: GameUI<unknown> | null = null;
  let uiLoading = false;
  let latest: RoomSnapshot | null = null;

  const start = (name: string) => {
    replace(main, h("p", { class: "muted center" }, "Verbinde…"));
    conn = new RoomConnection(code, getToken(), name, {
      onSnapshot: (snap) => {
        if (disposed) return;
        if (!latest) replace(main, shareCard, resultCard, gameRoot, playersCard, actions);
        latest = snap;
        if (snap.game.id !== gameId) history.replaceState(null, "", `/spiel/${snap.game.id}/${snap.code}`);
        render(snap);
      },
      onError: (msg) => toast(msg),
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
        if (closeCode === CloseCode.LEFT) return navigate("/");
        showMessage(main, "Verbindung beendet", msgs[closeCode] ?? reason ?? "Unbekannter Fehler");
      },
    });
  };

  const name = getName();
  if (name) start(name);
  else replace(main, nameForm(start, "Beitreten"));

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

    const inLobby = snap.phase === "lobby";
    shareCard.hidden = !inLobby;
    actions.hidden = !inLobby;
    if (inLobby) {
      renderShare(snap);
      renderLobbyActions(snap, isHost);
    }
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
    replace(
      shareCard,
      h("p", { class: "label" }, "Raumcode"),
      h("p", { class: "big-code" }, snap.code),
      h("button", { class: "btn btn-primary", type: "button", onclick: share }, "🔗 Einladungslink teilen"),
      h("p", { class: "muted small break" }, url),
    );
  }

  function renderPlayers(snap: RoomSnapshot, isHost: boolean) {
    const { minPlayers, maxPlayers } = snap.game;
    const canKick = isHost && snap.phase === "lobby";
    const row = (p: PublicPlayer) =>
      h(
        "li",
        { class: `player${p.id === snap.you ? " me" : ""}` },
        h("span", { class: `dot ${p.connected ? "on" : "off"}`, title: p.connected ? "online" : "offline" }),
        h("span", { class: "player-name" }, p.name, p.id === snap.you ? " (du)" : ""),
        p.id === snap.hostId ? h("span", { class: "badge" }, "Host") : null,
        canKick && p.id !== snap.you
          ? h(
              "button",
              {
                class: "icon-btn small",
                type: "button",
                "aria-label": `${p.name} entfernen`,
                onclick: () => confirm(`${p.name} aus dem Raum entfernen?`) && conn?.send({ type: "kick", playerId: p.id }),
              },
              "✕",
            )
          : null,
      );
    replace(
      playersCard,
      h("h2", { class: "h2" }, `Spieler ${snap.players.length}/${maxPlayers}`),
      h("ul", { class: "players" }, snap.players.map(row)),
      snap.phase === "lobby" && snap.players.length < minPlayers
        ? h("p", { class: "muted waiting" }, `Warte auf Mitspieler … (mind. ${minPlayers})`)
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
    if (resultCard.hidden || !snap.result) return;
    const names = snap.result.winners.map((id) => snap.players.find((p) => p.id === id)?.name ?? "?");
    const iWon = snap.result.winners.includes(snap.you);
    replace(
      resultCard,
      h("p", { class: "result-title" }, iWon ? "🏆 Gewonnen!" : names.length ? "Spiel vorbei" : "Unentschieden"),
      snap.result.message ? h("p", null, snap.result.message) : null,
      names.length && !iWon ? h("p", { class: "muted" }, `Gewinner: ${names.join(", ")}`) : null,
      isHost
        ? h(
            "button",
            { class: "btn btn-primary", type: "button", onclick: () => conn?.send({ type: "backToLobby" }) },
            "Nochmal spielen",
          )
        : h("p", { class: "muted small" }, "Der Host kann eine neue Runde starten."),
      h("a", { class: "btn btn-ghost", href: "/", "data-link": true }, "Zur Startseite"),
    );
  }

  // ------------------------------------------------------------ Spiel-UI

  function updateUI(snap: RoomSnapshot) {
    const state = { view: snap.view, you: snap.you, players: snap.players, phase: snap.phase, result: snap.result };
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
          toast,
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
