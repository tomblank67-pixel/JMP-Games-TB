/**
 * Startseite: oben (eingeloggt) Gruppen + Freunde als kompakte Leiste, dann alle Spiele
 * mit Suche und Sortierung. „Mit Code beitreten“ ist nur ein kleiner Knopf (öffnet ein
 * Fenster) – man landet also direkt bei den Spielen.
 */
import type { GameMeta } from "../../games/types";
import { CODE_LENGTH, isValidCode, normalizeCode } from "../../shared/protocol";
import { GROUP_NAME_MAX } from "../../shared/account";
import { createRoom, post, roomInfo } from "../api";
import { h, modal, replace, toast } from "../dom";
import { navigate } from "../main";
import { getSession, onSession, pendingCount, type Session } from "../session";
import { getName } from "../storage";
import { avatarImg } from "./avatar";
import { gameBrowser } from "./game-browser";
import { nameForm } from "./name-form";
import { siteFooter, topbar } from "./topbar";

export function renderHome(root: HTMLElement): () => void {
  const bar = topbar();
  const quick = h("div", { class: "quick-row", "aria-label": "Gruppen und Freunde" });
  const bottom = h("div", { class: "stack-lg" });
  const browser = gameBrowser((g) => start(g));

  replace(
    root,
    bar.el,
    h(
      "main",
      { class: "page stack-lg" },
      quick,
      h(
        "section",
        { class: "stack" },
        h(
          "div",
          { class: "row-between" },
          h("h2", { class: "h2" }, "Spiele"),
          h("button", { class: "btn btn-small", type: "button", onclick: joinByCode }, "🔑 Mit Code beitreten"),
        ),
        browser.el,
      ),
      bottom,
      siteFooter(),
    ),
  );

  const renderSocial = (s: Session) => {
    const loggedInNow = !!(s.user && s.state);
    quick.hidden = !loggedInNow;
    replace(quick, loggedInNow ? quickRow(s) : null);
    replace(bottom, loggedInNow ? null : loggedOut());
  };
  renderSocial(getSession());
  const off = onSession(renderSocial);

  return () => {
    off();
    bar.dispose();
    browser.dispose();
  };
}

/** Raumcode in einem kleinen Fenster abfragen (statt dauerhaft großer Karte). */
function joinByCode(): void {
  const codeInput = h("input", {
    class: "input code-input",
    id: "join-code",
    type: "text",
    placeholder: "CODE",
    maxlength: CODE_LENGTH,
    autocapitalize: "characters",
    autocomplete: "off",
    spellcheck: "false",
    enterkeyhint: "go",
  });
  const close = modal(
    h(
      "form",
      {
        class: "card stack",
        onsubmit: async (e: Event) => {
          e.preventDefault();
          const code = normalizeCode(codeInput.value);
          if (!isValidCode(code)) return toast(`Der Code hat ${CODE_LENGTH} Zeichen`);
          try {
            const info = await roomInfo(code);
            close();
            navigate(`/spiel/${info.gameId}/${code}`);
          } catch (err) {
            toast((err as Error).message);
          }
        },
      },
      h("label", { class: "label", for: "join-code" }, "Raumcode"),
      h("div", { class: "join-row" }, codeInput, h("button", { class: "btn btn-primary", type: "submit" }, "Beitreten")),
      h("p", { class: "muted small" }, "Den Code zeigt dir dein Freund im Wartebereich – oder er schickt dir einfach den Link."),
    ),
  );
  codeInput.focus();
}

/** Eingeloggt: kompakte Leiste mit Gruppen, Freunden und „+ Gruppe“ */
function quickRow(s: Session): HTMLElement[] {
  const state = s.state!;
  const online = state.friends.filter((f) => f.online).length;
  return [
    ...state.groups.map((g) => {
      const on = g.members.filter((m) => m.online).length;
      return h(
        "a",
        { class: "chip quick-chip", href: `/gruppe/${g.id}`, "data-link": true },
        "👥 ",
        h("strong", null, g.name),
        h("span", { class: "muted small" }, ` · ${on} online`),
      );
    }),
    h(
      "a",
      { class: "chip quick-chip", href: "/freunde", "data-link": true },
      online
        ? h(
            "span",
            { class: "avatar-stack", "aria-hidden": "true" },
            state.friends.filter((f) => f.online).slice(0, 3).map((f) => avatarImg(f, 24)),
          )
        : "🤝",
      " Freunde",
      h("span", { class: "muted small" }, ` · ${online} online`),
      pendingCount(state) ? h("span", { class: "dot-badge" }, String(pendingCount(state))) : null,
    ),
    h("button", { class: "chip quick-chip", type: "button", onclick: newGroup }, "+ Neue Gruppe"),
  ];
}

/** Nicht eingeloggt: Hinweis aufs Konto – unten, damit die Spiele zuerst kommen */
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
