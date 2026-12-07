/**
 * Spiele-Übersicht mit Suche und Sortierung (Startseite + Gruppenseite).
 *
 * Sortierung: „Standard“ = Reihenfolge in games/registry.ts, „A–Z“, „Beliebt“ = wie oft
 * ein Spiel insgesamt gestartet wurde (GET /api/games/popular). Die Wahl merkt sich der
 * Browser (localStorage `jmp.sort`).
 */
import type { GameMeta } from "../../games/types";
import { fetchGames, fetchPopularity } from "../api";
import { h, replace } from "../dom";

type SortMode = "standard" | "az" | "popular";
const SORT_KEY = "jmp.sort";
const SORTS: [SortMode, string][] = [
  ["standard", "Standard"],
  ["az", "A–Z"],
  ["popular", "🔥 Beliebt"],
];

function loadSort(): SortMode {
  try {
    const v = localStorage.getItem(SORT_KEY);
    return v === "az" || v === "popular" ? v : "standard";
  } catch {
    return "standard";
  }
}

function saveSort(mode: SortMode): void {
  try {
    if (mode === "standard") localStorage.removeItem(SORT_KEY);
    else localStorage.setItem(SORT_KEY, mode);
  } catch {
    /* egal */
  }
}

/** Für die Suche: klein, ohne Akzente/Umlaut-Punkte, ß → ss */
function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss");
}

export interface GameBrowser {
  el: HTMLElement;
  dispose(): void;
}

export function gameBrowser(onPick: (game: GameMeta) => Promise<void> | void): GameBrowser {
  let alive = true;
  let games: GameMeta[] = [];
  let plays: Record<string, number> | null = null;
  let sort = loadSort();
  let query = "";

  const search = h("input", {
    class: "input search-input",
    type: "search",
    placeholder: "🔍 Spiel suchen …",
    autocomplete: "off",
    spellcheck: "false",
    enterkeyhint: "search",
    "aria-label": "Spiel suchen",
    oninput: () => {
      query = search.value;
      renderGrid();
    },
  });
  const sortGroup = h("div", { class: "segmented", role: "group", "aria-label": "Sortierung" });
  const count = h("p", { class: "muted small", "aria-live": "polite" });
  const grid = h("div", { class: "tiles", "aria-busy": "true" }, h("p", { class: "muted" }, "Lade Spiele…"));
  // Unter dem letzten Spiel: Hinweis, dass noch mehr kommt (erst sichtbar, wenn Spiele da sind)
  const soon = comingSoon();
  soon.hidden = true;

  const renderSort = () =>
    replace(
      sortGroup,
      SORTS.map(([mode, label]) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(sort === mode),
            onclick: () => {
              sort = mode;
              saveSort(mode);
              renderSort();
              ensurePopularity();
              renderGrid();
            },
          },
          label,
        ),
      ),
    );

  function ensurePopularity() {
    if (sort !== "popular" || plays) return;
    fetchPopularity().then((p) => {
      plays = p;
      if (alive) renderGrid();
    });
  }

  function sorted(list: GameMeta[]): GameMeta[] {
    const order = new Map(games.map((g, i) => [g.id, i]));
    const byStandard = (a: GameMeta, b: GameMeta) => order.get(a.id)! - order.get(b.id)!;
    const copy = [...list];
    if (sort === "az") return copy.sort((a, b) => a.name.localeCompare(b.name, "de"));
    if (sort === "popular" && plays) {
      return copy.sort((a, b) => (plays![b.id] ?? 0) - (plays![a.id] ?? 0) || byStandard(a, b));
    }
    return copy.sort(byStandard);
  }

  function renderGrid() {
    if (!games.length) return;
    const q = norm(query.trim());
    const hits = q ? games.filter((g) => norm(`${g.name} ${g.description}`).includes(q)) : games;
    count.textContent = q ? `${hits.length} von ${games.length} Spielen` : `${games.length} Spiele`;
    if (!hits.length) {
      soon.hidden = true;
      replace(
        grid,
        h(
          "div",
          { class: "card center stack" },
          h("p", null, `Kein Spiel gefunden für „${query.trim()}“.`),
          h(
            "button",
            {
              class: "btn btn-ghost",
              type: "button",
              onclick: () => {
                search.value = query = "";
                renderGrid();
              },
            },
            "Suche löschen",
          ),
        ),
      );
      return;
    }
    const showPlays = sort === "popular" && plays;
    replace(
      grid,
      sorted(hits).map((g) => {
        const n = showPlays ? (plays![g.id] ?? 0) : null;
        return gameTile(g, () => onPick(g), !n ? undefined : `${n}× gespielt`);
      }),
    );
    soon.hidden = !!q; // beim Suchen ausblenden
  }

  renderSort();
  ensurePopularity();
  fetchGames()
    .then((list) => {
      if (!alive) return;
      games = list;
      grid.removeAttribute("aria-busy");
      if (!list.length) return replace(grid, h("p", { class: "muted" }, "Noch keine Spiele."));
      renderGrid();
    })
    .catch((e) => alive && replace(grid, h("p", { class: "error" }, `Fehler: ${(e as Error).message}`)));

  const el = h(
    "div",
    { class: "stack game-browser" },
    h("div", { class: "browser-tools" }, search, sortGroup),
    count,
    grid,
    soon,
  );
  return {
    el,
    dispose: () => {
      alive = false;
    },
  };
}

/** Box unter dem letzten Spiel: „Weitere Spiele folgen …“ */
function comingSoon(): HTMLElement {
  return h(
    "div",
    { class: "coming-soon", role: "note" },
    h("span", { class: "coming-soon-icon", "aria-hidden": "true" }, "🛠️"),
    h("p", { class: "coming-soon-title" }, "Weitere Spiele folgen …"),
    h("p", { class: "muted small" }, "Wir basteln schon am nächsten Spiel."),
  );
}

/** Spiel-Kachel. `extra` erscheint klein neben der Spielerzahl (z. B. „12× gespielt“). */
export function gameTile(game: GameMeta, onPick: () => Promise<void> | void, extra?: string): HTMLElement {
  const players =
    game.minPlayers === game.maxPlayers ? `${game.minPlayers} Spieler` : `${game.minPlayers}–${game.maxPlayers} Spieler`;
  const btn: HTMLButtonElement = h(
    "button",
    {
      class: "tile",
      type: "button",
      onclick: async () => {
        btn.disabled = true; // kein doppeltes Anlegen bei Doppeltipp
        try {
          await onPick();
        } finally {
          btn.disabled = false;
        }
      },
    },
    h(
      "span",
      { class: `tile-icon${game.thumbnail ? " tile-thumb" : ""}`, "aria-hidden": "true" },
      game.thumbnail ? h("img", { src: game.thumbnail, alt: "", width: 52, height: 52, loading: "lazy" }) : game.icon,
    ),
    h("span", { class: "tile-name" }, game.name),
    h("span", { class: "tile-desc" }, game.description),
    h("span", { class: "tile-meta" }, players, extra ? ` · ${extra}` : ""),
  );
  return btn;
}
