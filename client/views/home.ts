/** Startseite: Name, „Mit Code beitreten“ und Kacheln aller Spiele. */
import type { GameMeta } from "../../games/types";
import { CODE_LENGTH, isValidCode, normalizeCode } from "../../shared/protocol";
import { createRoom, fetchGames, roomInfo } from "../api";
import { h, modal, replace, toast } from "../dom";
import { navigate } from "../main";
import { getName } from "../storage";
import { nameForm } from "./name-form";

export function renderHome(root: HTMLElement): () => void {
  let alive = true;

  const nameChip = h("button", { class: "chip", type: "button", onclick: () => askName(() => updateName()) });
  const updateName = () => replace(nameChip, "👤 ", getName() || "Name festlegen", " ✎");
  updateName();

  const grid = h("div", { class: "tiles", "aria-busy": "true" }, h("p", { class: "muted" }, "Lade Spiele…"));

  const codeInput = h("input", {
    class: "input code-input",
    type: "text",
    placeholder: "CODE",
    maxlength: CODE_LENGTH,
    autocapitalize: "characters",
    autocomplete: "off",
    spellcheck: "false",
    enterkeyhint: "go",
    "aria-label": "Raumcode",
  });
  const joinForm = h(
    "form",
    {
      class: "join-row",
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const code = normalizeCode(codeInput.value);
        if (!isValidCode(code)) return toast(`Der Code hat ${CODE_LENGTH} Zeichen`);
        try {
          const info = await roomInfo(code);
          navigate(`/spiel/${info.gameId}/${code}`);
        } catch (err) {
          toast((err as Error).message);
        }
      },
    },
    codeInput,
    h("button", { class: "btn", type: "submit" }, "Beitreten"),
  );

  replace(
    root,
    h(
      "header",
      { class: "topbar" },
      h("a", { class: "brand", href: "/", "data-link": true }, "🎲 JMP Games"),
      nameChip,
    ),
    h(
      "main",
      { class: "page stack-lg" },
      h("section", { class: "card stack" }, h("h2", { class: "h2" }, "Mit Code beitreten"), joinForm),
      h("section", { class: "stack" }, h("h2", { class: "h2" }, "Neues Spiel starten"), grid),
    ),
  );

  fetchGames()
    .then((games) => {
      if (!alive) return;
      grid.removeAttribute("aria-busy");
      replace(grid, games.length ? games.map(tile) : h("p", { class: "muted" }, "Noch keine Spiele registriert."));
    })
    .catch((e) => alive && replace(grid, h("p", { class: "error" }, `Fehler: ${(e as Error).message}`)));

  return () => {
    alive = false;
  };
}

function tile(game: GameMeta): HTMLElement {
  const players =
    game.minPlayers === game.maxPlayers ? `${game.minPlayers} Spieler` : `${game.minPlayers}–${game.maxPlayers} Spieler`;
  const btn = h(
    "button",
    { class: "tile", type: "button", onclick: () => (getName() ? start(game, btn) : askName(() => start(game, btn))) },
    h("span", { class: "tile-icon", "aria-hidden": "true" }, game.icon),
    h("span", { class: "tile-name" }, game.name),
    h("span", { class: "tile-desc" }, game.description),
    h("span", { class: "tile-meta" }, players),
  );
  return btn;
}

async function start(game: GameMeta, btn: HTMLButtonElement): Promise<void> {
  btn.disabled = true;
  try {
    const room = await createRoom(game.id);
    navigate(room.path);
  } catch (e) {
    toast((e as Error).message);
    btn.disabled = false;
  }
}

/** Fragt (in einem Overlay) nach dem Namen und ruft danach `then` auf. */
function askName(then: () => void): void {
  const close = modal(
    nameForm(() => {
      close();
      then();
    }, "Speichern"),
  );
}
