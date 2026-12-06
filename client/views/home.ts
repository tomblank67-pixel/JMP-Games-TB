/**
 * Startseite: Gruppen + Freunde (wenn eingeloggt), „Mit Code beitreten“
 * und Kacheln aller Spiele.
 */
import type { GameMeta } from "../../games/types";
import { CODE_LENGTH, isValidCode, normalizeCode } from "../../shared/protocol";
import { GROUP_NAME_MAX } from "../../shared/account";
import { createRoom, fetchGames, post, roomInfo } from "../api";
import { h, modal, replace, toast } from "../dom";
import { navigate } from "../main";
import { getSession, onSession, type Session } from "../session";
import { getName } from "../storage";
import { nameForm } from "./name-form";
import { topbar } from "./topbar";

export function renderHome(root: HTMLElement): () => void {
  let alive = true;
  const bar = topbar();

  const social = h("div", { class: "stack-lg" });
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
    bar.el,
    h(
      "main",
      { class: "page stack-lg" },
      social,
      h("section", { class: "card stack" }, h("h2", { class: "h2" }, "Mit Code beitreten"), joinForm),
      h("section", { class: "stack" }, h("h2", { class: "h2" }, "Neues Spiel starten"), grid),
    ),
  );

  const renderSocial = (s: Session) => replace(social, s.user && s.state ? loggedIn(s) : loggedOut());
  renderSocial(getSession());
  const off = onSession(renderSocial);

  fetchGames()
    .then((games) => {
      if (!alive) return;
      grid.removeAttribute("aria-busy");
      replace(grid, games.length ? games.map((g) => gameTile(g, () => start(g))) : h("p", { class: "muted" }, "Noch keine Spiele."));
    })
    .catch((e) => alive && replace(grid, h("p", { class: "error" }, `Fehler: ${(e as Error).message}`)));

  return () => {
    alive = false;
    off();
    bar.dispose();
  };
}

function loggedOut(): HTMLElement {
  return h(
    "section",
    { class: "card stack" },
    h("h2", { class: "h2" }, "Mit Freunden spielen"),
    h("p", { class: "muted" }, "Mit einem Konto siehst du, wer online ist, lädst Freunde mit einem Tipp ein und spielst in festen Gruppen."),
    h("a", { class: "btn btn-primary", href: "/konto", "data-link": true }, "Anmelden oder registrieren"),
    h("p", { class: "muted small" }, `Ohne Konto spielst du als „${getName() || "Gast"}“ per Link oder Code.`),
  );
}

function loggedIn(s: Session): HTMLElement[] {
  const state = s.state!;
  const online = state.friends.filter((f) => f.online);
  const groups = h(
    "section",
    { class: "stack" },
    h(
      "div",
      { class: "row-between" },
      h("h2", { class: "h2" }, "Deine Gruppen"),
      h("button", { class: "btn btn-small", type: "button", onclick: newGroup }, "+ Neue Gruppe"),
    ),
    state.groups.length
      ? h(
          "div",
          { class: "list" },
          state.groups.map((g) => {
            const on = g.members.filter((m) => m.online).length;
            return h(
              "a",
              { class: "list-item", href: `/gruppe/${g.id}`, "data-link": true },
              h("span", { class: "list-icon" }, "👥"),
              h(
                "span",
                { class: "list-main" },
                h("strong", null, g.name),
                h("span", { class: "muted small" }, `${g.members.length} Mitglieder · ${on} online`),
              ),
              h("span", { class: "muted" }, "›"),
            );
          }),
        )
      : h("p", { class: "muted small" }, "Leg eine Gruppe an, um immer mit denselben Leuten zu spielen."),
  );
  const friends = h(
    "a",
    { class: "card list-item", href: "/freunde", "data-link": true },
    h("span", { class: "list-icon" }, "🤝"),
    h(
      "span",
      { class: "list-main" },
      h("strong", null, "Freunde"),
      h(
        "span",
        { class: "muted small" },
        `${state.friends.length} ${state.friends.length === 1 ? "Freund" : "Freunde"} · ${online.length} online`,
        state.incoming.length ? ` · ${state.incoming.length} neue Anfrage${state.incoming.length > 1 ? "n" : ""}` : "",
      ),
    ),
    state.incoming.length ? h("span", { class: "dot-badge" }, String(state.incoming.length)) : h("span", { class: "muted" }, "›"),
  );
  return [groups, friends];
}

function newGroup(): void {
  const input = h("input", { class: "input", id: "group-name", placeholder: "z. B. Spieleabend", maxlength: GROUP_NAME_MAX, required: true });
  const close = modal(
    h(
      "form",
      {
        class: "card stack",
        onsubmit: async (e: Event) => {
          e.preventDefault();
          try {
            const r = await post<{ id: string }>("/api/groups", { name: input.value });
            close();
            navigate(`/gruppe/${r.id}`);
          } catch (err) {
            toast((err as Error).message);
          }
        },
      },
      h("label", { class: "label", for: "group-name" }, "Name der Gruppe"),
      input,
      h("button", { class: "btn btn-primary", type: "submit" }, "Gruppe erstellen"),
    ),
  );
  input.focus();
}

/** Spiel-Kachel (auch auf der Gruppenseite benutzt) */
export function gameTile(game: GameMeta, onPick: () => Promise<void> | void): HTMLElement {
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
    h("span", { class: "tile-meta" }, players),
  );
  return btn;
}

/** Freies Spiel (ohne Gruppe) starten – Gäste werden vorher nach ihrem Namen gefragt. */
async function start(game: GameMeta): Promise<void> {
  const go = async () => {
    try {
      const room = await createRoom(game.id);
      navigate(room.path);
    } catch (e) {
      toast((e as Error).message);
    }
  };
  if (getSession().user || getName()) return go();
  const close = modal(
    nameForm(() => {
      close();
      go();
    }, "Speichern"),
  );
}
