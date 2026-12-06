/**
 * Wortspione – Client-UI (mobile-first).
 *
 * - Teamwahl: zwei Team-Karten, je „Spionchef werden“ / „Als Agent beitreten“.
 * - Spiel: 5 × 5 Wortkarten. Chefs sehen die Farben (vom Server nur ihnen geschickt),
 *   Agenten tippen Karten an → „Aufdecken“ oder „Markieren“ (Tipp fürs eigene Team).
 * - Der Chef des Teams am Zug gibt Hinweis + Zahl ein; rules.ts prüft schon beim Tippen.
 * Regeln entscheidet immer der Server.
 */
import { defineClient, type GameUIState } from "../client-types";
import { h, injectStyle, replace } from "../../client/dom";
import { COMPUTER, KOOP_TEAM, RULES, TEAM_NAME, TEAMS, clueError, type CardColor, type Team } from "./rules";
import type { CardView, ClueView, Move, View } from "./server";

const CSS = `
.wortspione {
  --ws-rot: var(--fun-1);
  --ws-blau: var(--fun-5);
  --ws-neutral: color-mix(in srgb, var(--fun-3) 22%, var(--surface-2));
  display: flex; flex-direction: column; gap: var(--space-3);
}
.wortspione .ws-t-rot { --ws-c: var(--ws-rot); }
.wortspione .ws-t-blau { --ws-c: var(--ws-blau); }

/* ---------- Statuszeile ---------- */
.ws-status {
  display: flex; align-items: center; gap: var(--space-3);
  padding: var(--space-3) var(--space-4); border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--ws-c, var(--accent)) 16%, var(--surface));
  border: 2px solid var(--ws-c, var(--border));
}
.ws-status.mine { animation: ws-pulse 2s ease-in-out infinite; }
.ws-status-text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.25; }
.ws-status-main { font-weight: 800; font-size: 1.05rem; }
.ws-status-sub { font-size: .82rem; color: var(--muted); }
.ws-score { display: flex; gap: var(--space-2); flex: none; }
.ws-score span {
  min-width: 2.4rem; text-align: center; padding: var(--space-1) var(--space-2);
  border-radius: 999px; font-weight: 800; color: var(--on-accent); background: var(--ws-c);
}

/* ---------- Hinweis-Banner ---------- */
.ws-clue {
  display: flex; align-items: center; justify-content: center; gap: var(--space-3);
  padding: var(--space-2) var(--space-4); border-radius: var(--radius);
  background: var(--surface); border: 1px solid var(--border); flex-wrap: wrap;
}
.ws-clue-word { font-size: 1.35rem; font-weight: 900; letter-spacing: .04em; text-transform: uppercase; color: var(--ws-c); }
.ws-clue-num {
  min-width: 2rem; height: 2rem; display: inline-flex; align-items: center; justify-content: center;
  border-radius: 999px; background: var(--ws-c); color: var(--on-accent); font-weight: 900;
}

/* ---------- Spielfeld ---------- */
.ws-board {
  display: grid; grid-template-columns: repeat(${RULES.size}, minmax(0, 1fr)); gap: 5px;
  padding: 6px; border-radius: var(--radius-lg); background: var(--bg);
  border: 1px solid var(--border); box-shadow: var(--shadow);
}
.ws-card {
  position: relative; min-width: 0; min-height: 3.4rem;
  display: flex; align-items: center; justify-content: center; padding: 2px;
  border-radius: 8px; border: 2px solid var(--border); background: var(--surface);
  color: var(--text); font: inherit; font-weight: 750; line-height: 1.05; text-align: center;
  font-size: calc(var(--f, 1) * clamp(.6rem, 3.2vw, 1rem));
  overflow-wrap: anywhere; hyphens: auto; touch-action: manipulation; cursor: pointer;
  transition: transform .12s, box-shadow .15s;
  -webkit-user-select: none; user-select: none;
}
.ws-card:active { transform: scale(.95); }
.ws-card[disabled] { cursor: default; }
.ws-card[disabled]:active { transform: none; }
.ws-card.sel { box-shadow: 0 0 0 3px var(--accent); transform: translateY(-2px); }
/* Chef-Sicht: verdeckte Karten leicht eingefärbt */
.ws-card.key-rot { background: color-mix(in srgb, var(--ws-rot) 45%, var(--surface)); border-color: var(--ws-rot); border-width: 3px; }
.ws-card.key-blau { background: color-mix(in srgb, var(--ws-blau) 45%, var(--surface)); border-color: var(--ws-blau); border-width: 3px; }
.ws-card.key-neutral { background: var(--ws-neutral); border-style: dashed; }
.ws-card.key-bombe { background: color-mix(in srgb, var(--text) 22%, var(--surface)); border-color: var(--text); }
/* Aufgedeckt: kräftige Farbe, Wort tritt zurück */
.ws-card.rev { cursor: default; border-color: transparent; }
.ws-card.rev .ws-word { opacity: .55; }
.ws-card.rev-rot { background: var(--ws-rot); color: var(--on-accent); }
.ws-card.rev-blau { background: var(--ws-blau); color: var(--on-accent); }
.ws-card.rev-neutral { background: var(--ws-neutral); color: var(--muted); }
.ws-card.rev-bombe { background: var(--text); color: var(--bg); }
.ws-card.rev .ws-word { text-decoration: line-through; text-decoration-thickness: 2px; }
.ws-card.over:not(.rev) { opacity: .8; }
.ws-icon { position: absolute; top: 1px; right: 3px; font-size: .75rem; line-height: 1; }
.ws-marks { position: absolute; left: 1px; top: 1px; display: flex; gap: 2px; }
.ws-marks i {
  font-style: normal; font-size: .55rem; font-weight: 800; min-width: 1rem; height: 1rem; padding: 0 2px;
  display: inline-flex; align-items: center; justify-content: center; border-radius: 999px;
  background: var(--warning); color: var(--text);
}
.ws-card.flip { animation: ws-flip .5s ease-out; }
.ws-card.boom { animation: ws-shake .5s ease-in-out; }

/* ---------- Aktionen ---------- */
.ws-actions { display: grid; grid-template-columns: 1fr 1fr; gap: var(--space-2); }
.ws-actions .wide { grid-column: 1 / -1; }
.ws-nums { display: grid; grid-template-columns: repeat(6, 1fr); gap: var(--space-1); }
.ws-num {
  min-height: 44px; border-radius: var(--radius); border: 1px solid var(--border);
  background: var(--surface-2); color: var(--text); font: inherit; font-weight: 800; touch-action: manipulation;
}
.ws-num.on { background: var(--ws-c, var(--accent)); color: var(--on-accent); border-color: transparent; }
.ws-hint { font-size: .85rem; min-height: 1.2em; }
.ws-hint.bad { color: var(--danger); }

/* ---------- Teamwahl ---------- */
.ws-teams { display: grid; grid-template-columns: 1fr; gap: var(--space-3); }
@media (min-width: 560px) { .ws-teams { grid-template-columns: 1fr 1fr; } }
.ws-team { border-top: 6px solid var(--ws-c); }
.ws-team h3 { margin: 0; color: var(--ws-c); }
.ws-people { display: flex; flex-wrap: wrap; gap: var(--space-1); }
.ws-me { outline: 2px solid var(--ws-c); }
.ws-log { font-size: .9rem; }
.ws-log summary { cursor: pointer; min-height: var(--tap); display: flex; align-items: center; font-weight: 700; }
.ws-log-row { display: flex; flex-wrap: wrap; gap: var(--space-1); align-items: center; padding: var(--space-1) 0; border-top: 1px solid var(--border); }
.ws-dot { width: .7rem; height: .7rem; border-radius: 50%; display: inline-block; background: var(--ws-c); }
.ws-g { padding: 0 var(--space-2); border-radius: 999px; font-size: .78rem; font-weight: 700; }
.ws-g.c-rot { background: var(--ws-rot); color: var(--on-accent); }
.ws-g.c-blau { background: var(--ws-blau); color: var(--on-accent); }
.ws-g.c-neutral { background: var(--ws-neutral); color: var(--text); }
.ws-g.c-bombe { background: var(--text); color: var(--bg); }

@keyframes ws-pulse { 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--ws-c) 35%, transparent); } }
@keyframes ws-flip { 0% { transform: rotateY(90deg); } 100% { transform: rotateY(0); } }
@keyframes ws-shake { 20%, 60% { transform: translateX(-4px); } 40%, 80% { transform: translateX(4px); } }
@media (prefers-reduced-motion: reduce) {
  .ws-status.mine, .ws-card.flip, .ws-card.boom { animation: none; }
}
`;

const COLOR_ICON: Record<CardColor, string> = { rot: "🔴", blau: "🔵", neutral: "🚶", bombe: "💣" };
const COLOR_NAME: Record<CardColor, string> = { rot: "Rot", blau: "Blau", neutral: "Passant", bombe: "Bombe" };

/** Teamname für die Anzeige – im Koop „Euer Team“ gegen den „Gegner“. */
function teamName(view: View, t: Team): string {
  if (view.mode !== "koop") return TEAM_NAME[t];
  return t === KOOP_TEAM ? "Euer Team" : "🤖 Gegner";
}

function initials(name: string): string {
  return name.trim().slice(0, 2).toUpperCase() || "?";
}

function sizeFactor(word: string): number {
  if (word.length <= 6) return 1;
  if (word.length <= 8) return 0.88;
  if (word.length <= 10) return 0.76;
  return 0.68;
}

export default defineClient<View, Move>((root, api) => {
  injectStyle("wortspione", CSS);

  let selected: number | null = null;
  let seenSeq: number | null = null;
  /** Bis zum letzten Update aufgedeckte Karten (für die Aufdeck-Animation) */
  let seenRevealed: Set<number> | null = null;
  let clueNumber: number | null = 1;
  let last: GameUIState<View> | null = null;

  // --- dauerhafte Elemente (Eingabefeld behält Text/Fokus über Updates hinweg)
  const status = h("div", { class: "ws-status" });
  const clueBox = h("div", { class: "ws-clue" });
  const teamsBox = h("div", { class: "stack" });
  const board = h("div", { class: "ws-board", lang: "de" });
  const actions = h("div", { class: "ws-actions" });

  const clueInput = h("input", {
    class: "input",
    type: "text",
    maxlength: String(RULES.maxClueLength),
    placeholder: "Ein Wort als Hinweis",
    autocomplete: "off",
    autocapitalize: "off",
    enterkeyhint: "send",
    oninput: () => renderClueHint(),
    onkeydown: (e: KeyboardEvent) => e.key === "Enter" && sendClue(),
  });
  const clueHint = h("div", { class: "ws-hint muted" });
  const nums = h("div", { class: "ws-nums" });
  const clueSend = h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => sendClue() }, "Hinweis geben");
  const clueForm = h(
    "div",
    { class: "card stack" },
    h("div", { class: "label" }, "Dein Hinweis"),
    clueInput,
    clueHint,
    h("div", { class: "label" }, "Wie viele Karten passen?"),
    nums,
    clueSend,
  );
  const logBox = h("details", { class: "card ws-log" });
  const helpBox = h(
    "details",
    { class: "card ws-log" },
    h("summary", null, "Spielregeln"),
    h(
      "div",
      { class: "stack small" },
      h("p", null, "Jedes Team hat einen Spionchef. Nur die Chefs sehen, welche Wörter zu welchem Team gehören."),
      h(
        "p",
        null,
        "Der Chef am Zug gibt EIN Wort und eine Zahl als Hinweis (z. B. „Obst 2“). Die Agenten dürfen Zahl + 1 Karten aufdecken. Bei 0 oder ∞ unbegrenzt.",
      ),
      h(
        "p",
        null,
        "Eigene Farbe: weiterraten. Passant 🚶 oder Gegnerfarbe: Zug vorbei. Bombe 💣: sofort verloren!",
      ),
      h("p", null, "Wer zuerst alle eigenen Karten aufdeckt, gewinnt. Mit „Markieren“ zeigst du deinem Team deinen Tipp."),
      h(
        "p",
        null,
        "Zu zweit oder dritt (Koop): Ihr seid ein Team, Blau spielt der Computer. Nach jedem eurer Züge deckt er eine blaue Karte auf.",
      ),
    ),
  );

  root.append(h("div", { class: "wortspione" }, status, teamsBox, clueBox, board, actions, clueForm, logBox, helpBox));

  // ------------------------------------------------------------------ Aktionen

  function hiddenWords(view: View): string[] {
    return view.cards.filter((c) => !c.revealed).map((c) => c.word);
  }

  function renderClueHint(): void {
    if (!last) return;
    const text = clueInput.value.trim();
    const err = text ? clueError(text, hiddenWords(last.view)) : null;
    clueHint.textContent = err ?? (text ? `„${text}“ · ${clueNumber === null ? "∞" : clueNumber}` : "Kein Wort vom Tisch, nur ein Wort.");
    clueHint.className = `ws-hint ${err ? "bad" : "muted"}`;
    clueSend.disabled = !text || !!err;
  }

  function sendClue(): void {
    if (!last) return;
    const word = clueInput.value.trim();
    const err = clueError(word, hiddenWords(last.view));
    if (err) return api.toast(err);
    api.sendMove({ type: "clue", word, number: clueNumber });
    clueInput.value = "";
    clueInput.blur();
  }

  function renderNums(): void {
    const opts: (number | null)[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0, null];
    replace(
      nums,
      opts.map((n) =>
        h(
          "button",
          {
            class: `ws-num${n === clueNumber ? " on" : ""}`,
            type: "button",
            "aria-pressed": String(n === clueNumber),
            onclick: () => {
              clueNumber = n;
              renderNums();
              renderClueHint();
            },
          },
          n === null ? "∞" : String(n),
        ),
      ),
    );
  }

  // ------------------------------------------------------------------ Darstellung

  function render(state: GameUIState<View>): void {
    const { view, you, players, phase } = state;
    const name = (id: string) => (id === COMPUTER ? "Gegner" : (players.find((p) => p.id === id)?.name ?? "?"));
    const me = view.me;
    const finished = phase === "finished" || view.phase === "over";

    // --- Statuszeile
    renderStatus(view, name, finished);

    // --- Teamwahl
    teamsBox.hidden = view.phase !== "teams";
    if (view.phase === "teams") renderTeams(view, you, name);

    // --- Hinweis-Banner
    const clue = view.clue;
    clueBox.hidden = !clue;
    if (clue) {
      clueBox.className = `ws-clue ws-t-${clue.team}`;
      replace(
        clueBox,
        h("span", { class: "ws-clue-word" }, clue.word),
        h("span", { class: "ws-clue-num" }, clue.number === null ? "∞" : String(clue.number)),
        h(
          "span",
          { class: "small muted" },
          view.guessesLeft === null ? "unbegrenzt raten" : `noch ${view.guessesLeft} Versuch${view.guessesLeft === 1 ? "" : "e"}`,
        ),
      );
    }

    // --- Spielfeld
    board.hidden = view.phase === "teams";
    const canReveal = !finished && view.phase === "guess" && me?.role === "agent" && me.team === view.turn;
    const canMark = !finished && me?.role === "agent" && (view.phase === "clue" || view.phase === "guess");
    if (selected !== null && (!canMark || view.cards[selected]?.revealed)) selected = null;
    const fresh = view.lastReveal && seenSeq !== null && view.lastReveal.seq !== seenSeq ? view.lastReveal : null;
    seenSeq = view.lastReveal?.seq ?? 0;
    const revealedNow = new Set(view.cards.flatMap((c, i) => (c.revealed ? [i] : [])));
    const isNew = (i: number) => seenRevealed !== null && revealedNow.has(i) && !seenRevealed.has(i);
    if (view.phase !== "teams") {
      replace(
        board,
        view.cards.map((c, i) => renderCard(c, i, canMark, finished, isNew(i), name)),
      );
    }
    seenRevealed = view.phase === "teams" ? null : revealedNow;
    if (fresh) {
      const who = name(fresh.by);
      const what = COLOR_NAME[fresh.color];
      const word = view.cards[fresh.index]?.word;
      if (fresh.color === "bombe") api.toast(`💣 ${who} hat die Bombe erwischt!`);
      else if (fresh.by === COMPUTER) api.toast(`🤖 Der Gegner deckt „${word}“ auf – noch ${view.remaining[fresh.color as Team]}`);
      else if (fresh.by !== you) api.toast(`${who}: ${word} – ${what}`);
    }

    // --- Aktionen (Agenten)
    renderActions(view, canReveal, canMark);

    // --- Hinweis-Formular (Chef am Zug)
    const giveClue = !finished && view.phase === "clue" && me?.role === "chef" && me.team === view.turn;
    clueForm.hidden = !giveClue;
    clueForm.className = `card stack ws-t-${view.turn}`;
    if (giveClue) {
      renderNums();
      renderClueHint();
    }

    // --- Verlauf
    logBox.hidden = view.log.length === 0;
    const wasOpen = logBox.open;
    replace(
      logBox,
      h("summary", null, `Hinweise (${view.log.length})`),
      [...view.log].reverse().map((l) => renderLog(l, name)),
    );
    logBox.open = wasOpen;
    helpBox.hidden = finished;
  }

  function renderStatus(view: View, name: (id: string) => string, finished: boolean): void {
    const me = view.me;
    const team = view.phase === "over" && view.winner ? view.winner : view.turn;
    let main = "";
    let sub = "";
    let mine = false;
    if (view.phase === "teams") {
      main = "Teams wählen";
      sub = view.missing || "Alles bereit!";
    } else if ((view.phase === "over" || finished) && view.mode === "koop") {
      const won = view.winner === KOOP_TEAM;
      main = won ? "Gewonnen! 🎉" : "Verloren!";
      sub = won
        ? "Alle Agenten gefunden"
        : view.reason === "bombe"
          ? "Die Bombe ist hochgegangen 💣"
          : "Der Gegner war schneller 🤖";
    } else if (view.phase === "over" || finished) {
      main = view.winner ? `${TEAM_NAME[view.winner]} gewinnt!` : "Vorbei";
      sub = view.reason === "bombe" ? "Die Bombe ist hochgegangen 💣" : "Alle Agenten gefunden";
    } else if (view.mode === "koop") {
      const chefId = Object.keys(view.members).find((id) => view.members[id].role === "chef");
      if (view.phase === "clue") {
        mine = me?.role === "chef";
        main = mine ? "Du bist dran!" : "Hinweis kommt …";
        sub = mine ? "Gib deinem Team einen Hinweis." : `${chefId ? name(chefId) : "Der Spionchef"} überlegt …`;
      } else {
        mine = me?.role === "agent";
        main = mine ? "Ratet!" : "Dein Team rät";
        sub = mine ? "Karte antippen → aufdecken oder markieren." : "Du darfst nichts verraten 🤐";
      }
    } else {
      const ours = me?.team === view.turn;
      const chefId = Object.keys(view.members).find(
        (id) => view.members[id].team === view.turn && view.members[id].role === "chef",
      );
      if (view.phase === "clue") {
        if (ours && me?.role === "chef") {
          main = "Du bist dran!";
          sub = "Gib deinem Team einen Hinweis.";
          mine = true;
        } else {
          main = `${TEAM_NAME[view.turn]} ist dran`;
          sub = `${chefId ? name(chefId) : "Der Spionchef"} überlegt sich einen Hinweis …`;
        }
      } else {
        if (ours && me?.role === "agent") {
          main = "Ratet!";
          sub = "Karte antippen → aufdecken oder markieren.";
          mine = true;
        } else {
          main = `${TEAM_NAME[view.turn]} rät`;
          sub = ours ? "Dein Team rät – du darfst nichts verraten 🤐" : "Ihr könnt schon mal markieren.";
        }
      }
    }
    status.className = `ws-status ws-t-${team}${mine ? " mine" : ""}`;
    const roleText = me
      ? `${view.mode === "koop" ? "Koop" : TEAM_NAME[me.team]} · ${me.role === "chef" ? "Spionchef" : "Agent"}`
      : "";
    replace(
      status,
      h(
        "div",
        { class: "ws-status-text" },
        h("span", { class: "ws-status-main" }, main),
        h("span", { class: "ws-status-sub" }, sub),
        roleText && view.phase !== "teams" ? h("span", { class: "ws-status-sub" }, `Du: ${roleText}`) : null,
      ),
      view.phase === "teams"
        ? null
        : h(
            "div",
            { class: "ws-score", "aria-label": "Verbleibende Karten" },
            TEAMS.map((t) =>
              h(
                "span",
                { class: `ws-t-${t}`, title: `${teamName(view, t)}: noch ${view.remaining[t]}` },
                `${view.mode === "koop" && t !== KOOP_TEAM ? "🤖 " : ""}${view.remaining[t]}`,
              ),
            ),
          ),
    );
  }

  function renderTeams(view: View, you: string, name: (id: string) => string): void {
    const teamCard = (t: Team) => {
      const ids = Object.keys(view.members).filter((id) => view.members[id].team === t);
      const chef = ids.find((id) => view.members[id].role === "chef");
      const agents = ids.filter((id) => view.members[id].role === "agent");
      const mine = view.me?.team === t;
      const chip = (id: string) => h("span", { class: `chip${id === you ? " ws-me" : ""}` }, name(id));
      return h(
        "div",
        { class: `card stack ws-team ws-t-${t}` },
        h(
          "h3",
          null,
          view.mode === "koop"
            ? "🤝 Euer Team"
            : `${t === "rot" ? "🔴" : "🔵"} ${TEAM_NAME[t]}${t === view.startTeam ? " · beginnt" : ""}`,
        ),
        h("div", { class: "label" }, "🕵️ Spionchef"),
        h("div", { class: "ws-people" }, chef ? chip(chef) : h("span", { class: "muted small" }, "– noch frei –")),
        h("div", { class: "label" }, "🔎 Agenten"),
        h(
          "div",
          { class: "ws-people" },
          agents.length ? agents.map(chip) : h("span", { class: "muted small" }, "– noch niemand –"),
        ),
        h(
          "div",
          { class: "ws-actions" },
          h(
            "button",
            {
              class: "btn",
              type: "button",
              disabled: mine && view.me?.role === "chef",
              onclick: () => api.sendMove({ type: "join", team: t, role: "chef" }),
            },
            "Spionchef werden",
          ),
          h(
            "button",
            {
              class: "btn",
              type: "button",
              disabled: mine && view.me?.role === "agent",
              onclick: () => api.sendMove({ type: "join", team: t, role: "agent" }),
            },
            "Als Agent",
          ),
        ),
      );
    };
    replace(
      teamsBox,
      view.mode === "koop"
        ? h(
            "div",
            { class: "card stack small" },
            h("strong", null, "🤖 Koop-Modus (2–3 Spieler)"),
            h(
              "span",
              { class: "muted" },
              `Ihr spielt zusammen gegen den Computer. Nach jedem eurer Züge deckt er eine seiner ${RULES.startCards - 1} Karten auf. Findet eure ${RULES.startCards} Karten zuerst!`,
            ),
          )
        : null,
      h("div", { class: "ws-teams" }, (view.mode === "koop" ? [KOOP_TEAM] : TEAMS).map(teamCard)),
      view.canBegin
        ? h(
            "div",
            { class: "ws-actions" },
            h("button", { class: "btn", type: "button", onclick: () => api.sendMove({ type: "shuffle" }) }, "🎲 Mischen"),
            h(
              "button",
              {
                class: "btn btn-primary",
                type: "button",
                disabled: !!view.missing,
                onclick: () => api.sendMove({ type: "begin" }),
              },
              "Los geht's!",
            ),
          )
        : h("p", { class: "center muted small" }, "Der Host startet, sobald beide Teams stehen."),
    );
  }

  function renderCard(
    c: CardView,
    i: number,
    canMark: boolean,
    finished: boolean,
    isFresh: boolean,
    name: (id: string) => string,
  ): HTMLElement {
    const cls = ["ws-card"];
    if (c.revealed && c.color) cls.push("rev", `rev-${c.color}`);
    else if (c.color) cls.push(`key-${c.color}`);
    if (finished) cls.push("over");
    if (i === selected) cls.push("sel");
    if (isFresh) cls.push(c.color === "bombe" ? "boom" : "flip");
    const label = c.revealed && c.color ? `${c.word}: ${COLOR_NAME[c.color]}` : c.color ? `${c.word} (${COLOR_NAME[c.color]})` : c.word;
    return h(
      "button",
      {
        class: cls.join(" "),
        type: "button",
        style: `--f:${sizeFactor(c.word)}`,
        "aria-label": label,
        disabled: c.revealed || !canMark,
        onclick: () => {
          selected = selected === i ? null : i;
          if (last) render(last);
        },
      },
      h("span", { class: "ws-word" }, c.word),
      c.color && (c.revealed || c.color === "bombe")
        ? h("span", { class: "ws-icon", "aria-hidden": "true" }, COLOR_ICON[c.color])
        : null,
      c.marks.length
        ? h("span", { class: "ws-marks", "aria-hidden": "true" }, c.marks.slice(0, 3).map((id) => h("i", null, initials(name(id)))))
        : null,
    );
  }

  function renderActions(view: View, canReveal: boolean, canMark: boolean): void {
    const card = selected !== null ? view.cards[selected] : null;
    const btns: HTMLElement[] = [];
    if (card && canMark) {
      const index = selected!;
      if (canReveal) {
        btns.push(
          h(
            "button",
            {
              class: "btn btn-primary",
              type: "button",
              onclick: () => {
                selected = null;
                api.sendMove({ type: "reveal", index });
              },
            },
            `„${card.word}“ aufdecken`,
          ),
        );
      }
      const marked = last ? card.marks.includes(last.you) : false;
      btns.push(
        h(
          "button",
          {
            class: `btn${canReveal ? "" : " wide"}`,
            type: "button",
            onclick: () => {
              selected = null;
              api.sendMove({ type: "mark", index });
            },
          },
          marked ? "📌 Markierung weg" : "📌 Markieren",
        ),
      );
    }
    if (canReveal && view.clue && view.clue.guesses.length > 0) {
      btns.push(
        h(
          "button",
          {
            class: "btn btn-ghost wide",
            type: "button",
            onclick: () => {
              selected = null;
              api.sendMove({ type: "pass" });
            },
          },
          "Zug beenden",
        ),
      );
    }
    // Notfall: Spionchef des eigenen Teams ist offline → übernehmen
    const me = view.me;
    if (last && me?.role === "agent" && (view.phase === "clue" || view.phase === "guess")) {
      const chefId = Object.keys(view.members).find(
        (id) => view.members[id].team === me.team && view.members[id].role === "chef",
      );
      const chefOnline = chefId ? last.players.find((p) => p.id === chefId)?.connected : false;
      if (!chefOnline) {
        btns.push(
          h(
            "button",
            {
              class: "btn btn-ghost wide",
              type: "button",
              onclick: () => {
                if (confirm("Euer Spionchef ist offline. Willst du übernehmen? Du siehst dann alle Farben.")) {
                  api.sendMove({ type: "takeover" });
                }
              },
            },
            "🕵️ Spionchef übernehmen (offline)",
          ),
        );
      }
    }
    actions.hidden = btns.length === 0;
    replace(actions, btns);
  }

  function renderLog(l: ClueView, name: (id: string) => string): HTMLElement {
    if (l.by === COMPUTER) {
      return h(
        "div",
        { class: `ws-log-row ws-t-${l.team}` },
        h("span", { class: "ws-dot" }),
        h("span", { class: "muted" }, "🤖 Gegner deckt auf:"),
        l.guesses.map((g) => h("span", { class: `ws-g c-${g.color}` }, g.word)),
      );
    }
    return h(
      "div",
      { class: `ws-log-row ws-t-${l.team}` },
      h("span", { class: "ws-dot" }),
      h("strong", null, `${l.word} ${l.number === null ? "∞" : l.number}`),
      h("span", { class: "muted small" }, `(${name(l.by)})`),
      l.guesses.length
        ? l.guesses.map((g) => h("span", { class: `ws-g c-${g.color}`, title: name(g.by) }, g.word))
        : h("span", { class: "muted small" }, "–"),
    );
  }

  return {
    update(state) {
      last = state;
      render(state);
    },
  };
});
