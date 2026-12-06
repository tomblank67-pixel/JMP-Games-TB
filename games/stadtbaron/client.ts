/**
 * Stadtbaron – Client-UI.
 *
 * Bekommt nach jeder Aktion die komplette Sicht (View) plus die Ereignisse der letzten
 * Aktion (`events`, erkennbar an `seq`). Diese werden der Reihe nach abgespielt
 * (Würfel rollen → Figur hüpft Feld für Feld → Karte → Geld/Ton); erst danach wird
 * der neue Stand angezeigt. Kommen Updates schneller als die Animationen (Bots,
 * Reconnect), wird übersprungen und direkt der neueste Stand gezeigt.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, modal, replace } from "../../client/dom";
import type { PublicPlayer } from "../../shared/protocol";
import { actor, euro, netWorth, type GameEvent } from "./rules";
import type { Move, View } from "./server";
import { Board, seatColor, tokenIcon, tokenStates } from "./client-board";
import {
  actionPanel,
  deedCard,
  emptyDraft,
  isMine,
  logPanel,
  managePanel,
  playersPanel,
  setupPanel,
  tradePanel,
  type UiCtx,
} from "./client-panels";
import { Sfx } from "./client-sound";
import { injectStadtbaronStyle, k } from "./client-style";

const KEY_3D = "stadtbaron-3d";

export default defineClient<View, Move>((root, api) => {
  injectStadtbaronStyle();
  const sfx = new Sfx();

  let view: View | null = null;
  let you = "";
  let players: PublicPlayer[] = [];
  let clockOffset = 0;
  let destroyed = false;
  let celebrated = false;

  const queue: GameUIState<View>[] = [];
  let busy = false;

  // Lokaler UI-Zustand
  const picker = { seat: null as number | null };
  const bidInput = { value: "" };
  const logOpen = { value: false };
  const draft = emptyDraft();
  const cashEls = new Map<number, HTMLElement>();
  let threeD = false;
  try {
    threeD = localStorage.getItem(KEY_3D) === "on";
  } catch {
    /* egal */
  }

  // ---------------------------------------------------------------- Grundgerüst

  const board = new Board((i) => openDeed(i));
  board.set3d(threeD);

  const barMain = h("div", { class: k("bar-main") });
  const barSub = h("div", { class: k("bar-sub") });
  const soundBtn = h("button", { class: "icon-btn small", type: "button", "aria-label": "Ton an/aus" });
  const cubeBtn = h("button", { class: "icon-btn small", type: "button", "aria-label": "3D-Ansicht an/aus", title: "3D-Ansicht" }, "🧊");
  const paintToggles = () => {
    soundBtn.textContent = sfx.enabled ? "🔊" : "🔇";
    cubeBtn.classList.toggle("off", !threeD);
  };
  soundBtn.addEventListener("click", () => {
    sfx.toggle();
    paintToggles();
  });
  cubeBtn.addEventListener("click", () => {
    threeD = !threeD;
    board.set3d(threeD);
    try {
      localStorage.setItem(KEY_3D, threeD ? "on" : "off");
    } catch {
      /* egal */
    }
    paintToggles();
  });
  paintToggles();

  const bar = h("div", { class: k("bar") }, h("div", { class: k("bar-text") }, barMain, barSub), soundBtn, cubeBtn);
  const setupSlot = h("div");
  const actionsSlot = h("div");
  const playersSlot = h("div");
  const logSlot = h("div");
  const el = h("div", { class: k("root") }, bar, setupSlot, actionsSlot, board.stage, playersSlot, logSlot);
  root.append(el);

  const unlock = () => sfx.unlock();
  el.addEventListener("pointerdown", unlock);

  // Eingabefeld (Name) nicht unter den Fingern wegrendern
  let setupDirty = false;
  setupSlot.addEventListener("focusout", () => {
    if (setupDirty) setTimeout(() => setupDirty && render(), 0);
  });

  // ---------------------------------------------------------------- Fenster (Karte, Verwalten, Handel)

  let sheet: { box: HTMLElement; build: () => HTMLElement; close: () => void } | null = null;

  function openSheet(build: () => HTMLElement) {
    sheet?.close();
    const box = h("div", { class: "stack" });
    const close = modal(box);
    sheet = { box, build, close };
    fillSheet();
  }

  function fillSheet() {
    if (!sheet) return;
    if (!sheet.box.isConnected) return void (sheet = null);
    const s = sheet;
    replace(s.box, s.build(), h("button", { class: "btn", type: "button", onclick: () => s.close() }, "Schließen"));
  }

  function openDeed(i: number) {
    if (!view) return;
    board.focus(i);
    openSheet(() => deedCard(ctx(), i));
    const stop = setInterval(() => {
      if (!sheet?.box.isConnected) {
        board.focus(null);
        clearInterval(stop);
      }
    }, 300);
  }
  const openManage = () => openSheet(() => h("div", { class: "card" }, managePanel(ctx())));
  const openTrade = () =>
    openSheet(() =>
      h(
        "div",
        { class: "card" },
        tradePanel(ctx(), draft, fillSheet, () => sheet?.close()),
      ),
    );

  function ctx(): UiCtx {
    return {
      view: view!,
      you,
      players,
      send: (m) => {
        sfx.unlock();
        api.sendMove(m);
      },
      openDeed,
      openManage,
      openTrade,
    };
  }

  // ---------------------------------------------------------------- Countdown-Balken

  const tick = setInterval(() => {
    const now = Date.now() + clockOffset;
    for (const t of el.querySelectorAll<HTMLElement>("[data-deadline]")) {
      const left = Number(t.dataset.deadline) - now;
      const total = Number(t.dataset.total) || 1;
      t.style.transform = `scaleX(${Math.max(0, Math.min(1, left / total))})`;
    }
  }, 250);

  // ---------------------------------------------------------------- Anzeige

  function render() {
    const v = view;
    if (!v || destroyed) return;
    const c = ctx();
    const a = actor(v);

    // Kopfzeile
    if (v.phase === "setup") {
      barMain.textContent = "🎩 Stadtbaron – Tisch decken";
      barSub.textContent = `${v.seats.length} von 6 Plätzen besetzt`;
    } else if (v.phase === "over") {
      barMain.textContent = "🏆 Spiel vorbei";
      barSub.textContent = `nach ${v.round} Runden`;
    } else {
      const rounds = v.options.maxRounds ? ` von ${v.options.maxRounds}` : "";
      barMain.textContent = `Runde ${v.round}${rounds} · ${a ? `${tokenIcon(v.seats[a.seat]!.token)} ${v.seats[a.seat]!.name}` : ""}`;
      barSub.textContent = `🏠 ${v.housesLeft} Häuser · 🏨 ${v.hotelsLeft} Hotels in der Bank${v.options.jackpot ? ` · 🛶 Topf ${euro(v.pot)}` : ""}`;
    }

    // Tisch decken
    if (v.phase === "setup") {
      const focused = document.activeElement instanceof HTMLInputElement && setupSlot.contains(document.activeElement);
      if (focused) setupDirty = true;
      else {
        setupDirty = false;
        replace(setupSlot, setupPanel(c, picker, render));
      }
      actionsSlot.replaceChildren();
      playersSlot.replaceChildren();
      logSlot.replaceChildren();
    } else {
      setupSlot.replaceChildren();
      replace(actionsSlot, v.phase === "play" ? actionPanel(c, bidInput) : overPanel(v));
      cashEls.clear();
      replace(playersSlot, playersPanel(c, (seat, node) => cashEls.set(seat, node)));
      replace(logSlot, logPanel(v, logOpen));
    }

    // Brett
    board.renderProps(v.props, v.pot, v.options.jackpot, true);
    board.setActive(a?.seat ?? -1);
    if (v.phase === "over" && v.winner !== null) {
      const w = v.seats[v.winner]!;
      board.showWinner(w.token, `${w.name} ist Stadtbaron!`, `nach ${v.round} Runden · ${euro(netWorth(w, v.props))} Vermögen`);
      if (!celebrated) {
        celebrated = true;
        sfx.fanfare();
      }
    }
    fillSheet();
  }

  function overPanel(v: View): HTMLElement {
    const list = [...v.seats].sort((a, b) => {
      if (a.id === v.winner) return -1;
      if (b.id === v.winner) return 1;
      if (a.out !== b.out) return a.out ? 1 : -1;
      if (a.out) return b.outOrder - a.outOrder;
      return netWorth(b, v.props) - netWorth(a, v.props);
    });
    const medal = ["🥇", "🥈", "🥉"];
    return h(
      "section",
      { class: "card stack" },
      h("h2", { class: "h2" }, "🏆 Endstand"),
      h("p", null, v.endMsg),
      list.map((s, n) =>
        h(
          "div",
          { class: k("manage-row"), style: `--band:${seatColor(s.id)}` },
          h("i"),
          h("div", null, h("strong", null, `${medal[n] ?? `${n + 1}.`} ${tokenIcon(s.token)} ${s.name}`)),
          h("span", { class: "small" }, s.out ? "pleite" : `${euro(netWorth(s, v.props))} Vermögen`),
        ),
      ),
    );
  }

  /** Geld-Änderungen als kleine „+200 €“/„−50 €“-Zahlen an den Spielerkarten */
  function floatMoney(events: GameEvent[]) {
    const delta = new Map<number, number>();
    for (const e of events) if (e.k === "money") delta.set(e.seat, (delta.get(e.seat) ?? 0) + e.delta);
    for (const [seat, d] of delta) {
      const cash = cashEls.get(seat);
      if (!d || !cash?.parentElement) continue;
      const up = d > 0;
      cash.classList.add(up ? "up" : "down");
      cash.parentElement.append(h("span", { class: `${k("float")} ${up ? "up" : "down"}` }, `${up ? "+" : "−"}${euro(Math.abs(d))}`));
      setTimeout(() => {
        cash.classList.remove("up", "down");
        cash.parentElement?.querySelectorAll(`.${k("float")}`).forEach((n) => n.remove());
      }, 1500);
    }
  }

  // ---------------------------------------------------------------- Ereignisse abspielen

  async function play(events: GameEvent[], v: View) {
    const name = (seat: number) => v.seats[seat]?.name ?? "?";
    for (const e of events) {
      if (destroyed) return;
      switch (e.k) {
        case "dice":
          sfx.dice();
          await board.rollDice(e.d);
          break;
        case "move":
          await board.moveToken(e.seat, e.from, e.to, e.dir, (n) => sfx.step(n));
          break;
        case "jail":
          sfx.siren();
          break;
        case "card":
          sfx.card();
          await board.showCard(e.deck, e.text, name(e.seat));
          break;
        case "rent":
          sfx.cash();
          break;
        case "buy":
        case "trade":
          if (e.k === "buy" || e.ok) sfx.buy();
          break;
        case "build":
          if (e.up) sfx.build();
          else sfx.thud();
          break;
        case "mortgage":
          sfx.thud();
          break;
        case "bankrupt":
          sfx.sad();
          break;
        case "pot":
          sfx.fanfare();
          break;
        case "turn":
          if (isMine(v, you, e.seat)) sfx.turn();
          break;
        default:
          break;
      }
    }
  }

  async function pump() {
    if (busy) return;
    busy = true;
    try {
      while (queue.length && !destroyed) {
        const st = queue.shift()!;
        const prev = view;
        const v = st.view;
        const animate = !!prev && prev.phase !== "setup" && v.phase !== "setup" && v.seq === prev.seq + 1 && queue.length < 2;
        if (animate) {
          board.setActive(actor(prev!)?.seat ?? -1);
          // Während der Animation keine veralteten Knöpfe drücken lassen
          actionsSlot.inert = true;
          actionsSlot.style.opacity = ".6";
          try {
            await play(v.events, v);
          } finally {
            actionsSlot.inert = false;
            actionsSlot.style.opacity = "";
          }
        }
        if (destroyed) return;
        view = v;
        you = st.you;
        players = st.players;
        clockOffset = v.now - Date.now();
        if (prev?.phase === "setup" && v.phase !== "setup") board.closeOverlay();
        board.syncTokens(tokenStates(v.seats), actor(v)?.seat ?? -1);
        if (v.dice && !animate) board.setDice(v.dice, false);
        render();
        if (animate) floatMoney(v.events);
      }
    } finally {
      busy = false;
    }
  }

  return {
    update(state) {
      queue.push(state);
      void pump();
    },
    destroy() {
      destroyed = true;
      clearInterval(tick);
      sheet?.close();
      el.removeEventListener("pointerdown", unlock);
      sfx.close();
    },
  };
});
