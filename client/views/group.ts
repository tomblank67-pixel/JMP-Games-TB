/**
 * /gruppe/<id> – Treffpunkt einer festen Gruppe.
 * Hier startet man Spiele für alle; wer gerade auf dieser Seite ist, wird automatisch
 * ins Spiel geholt, alle anderen Online-Mitglieder bekommen eine Einladung.
 * Nach dem Spiel führt „Zurück zur Gruppe“ wieder hierher.
 */
import type { GroupInfo } from "../../shared/account";
import { GROUP_NAME_MAX } from "../../shared/account";
import { fetchGames, post } from "../api";
import { h, modal, replace, toast } from "../dom";
import { navigate } from "../main";
import { onSession, sessionReady, type Session } from "../session";
import { getToken } from "../storage";
import { personRow } from "./friends";
import { gameTile } from "./home";
import { topbar } from "./topbar";

/** So lange wird ein gestartetes Spiel als „läuft gerade“ angezeigt */
const CURRENT_GAME_MS = 3 * 60 * 60 * 1000;

export function renderGroup(root: HTMLElement, groupId: string): () => void {
  const bar = topbar({ back: "/", title: "Gruppe" });
  const main = h("main", { class: "page stack-lg" });
  const current = h("section", { class: "card stack current-game" });
  const tiles = h("div", { class: "tiles" });
  const members = h("section", { class: "card stack" });
  const addCard = h("section", { class: "card stack" });
  const settings = h("section", { class: "stack" });
  replace(root, bar.el, main);
  replace(main, h("p", { class: "muted center" }, "Lade…"));
  let built = false;

  const play = async (gameId: string) => {
    try {
      const r = await post<{ path: string }>(`/api/groups/${groupId}/play`, { gameId, token: getToken() });
      navigate(r.path);
    } catch (err) {
      toast((err as Error).message);
    }
  };

  fetchGames()
    .then((games) => replace(tiles, games.map((g) => gameTile(g, () => play(g.id)))))
    .catch((e) => replace(tiles, h("p", { class: "error" }, (e as Error).message)));

  const render = (s: Session) => {
    if (!s.user || !s.state) return navigate(`/konto?weiter=/gruppe/${groupId}`, true);
    const group = s.state.groups.find((g) => g.id === groupId);
    if (!group) {
      built = false;
      return replace(
        main,
        h(
          "section",
          { class: "card stack center" },
          h("h2", { class: "h2" }, "Gruppe nicht gefunden"),
          h("p", { class: "muted" }, "Vielleicht wurdest du entfernt oder die Gruppe gibt es nicht mehr."),
          h("a", { class: "btn btn-primary", href: "/", "data-link": true }, "Zur Startseite"),
        ),
      );
    }
    if (!built) {
      built = true;
      replace(
        main,
        current,
        h(
          "section",
          { class: "stack" },
          h("h2", { class: "h2" }, "Spiel für die Gruppe starten"),
          h("p", { class: "muted small" }, "Wer gerade hier ist, kommt automatisch mit. Alle anderen Online-Mitglieder bekommen eine Einladung."),
          tiles,
        ),
        members,
        addCard,
        settings,
      );
    }
    bar.title.textContent = `👥 ${group.name}`;
    document.title = `${group.name} · JMP Games`;
    renderCurrent(group);
    renderMembers(group, s);
    renderAdd(group, s);
    renderSettings(group);
  };

  function renderCurrent(group: GroupInfo) {
    const g = group.currentGame;
    current.hidden = !g || Date.now() - g.startedAt > CURRENT_GAME_MS;
    if (current.hidden || !g) return;
    replace(
      current,
      h("p", { class: "label" }, "Zuletzt gestartet"),
      h("p", { class: "h2" }, `${g.gameIcon} ${g.gameName}`),
      h("p", { class: "muted small" }, `von ${g.startedBy}`),
      h("a", { class: "btn btn-primary", href: `/spiel/${g.gameId}/${g.code}`, "data-link": true }, "Beitreten"),
    );
  }

  function renderMembers(group: GroupInfo, s: Session) {
    const me = s.user!.id;
    const isOwner = group.ownerId === me;
    const online = group.members.filter((m) => m.online).length;
    replace(
      members,
      h("h2", { class: "h2" }, `Mitglieder · ${online}/${group.members.length} online`),
      group.members.map((m) =>
        personRow(
          m,
          m,
          m.id === group.ownerId ? h("span", { class: "badge" }, "Ersteller") : null,
          m.id === me ? h("span", { class: "badge" }, "du") : null,
          isOwner && m.id !== me
            ? h(
                "button",
                {
                  class: "icon-btn small",
                  type: "button",
                  "aria-label": `${m.displayName} entfernen`,
                  onclick: () =>
                    confirm(`${m.displayName} aus der Gruppe entfernen?`) &&
                    post(`/api/groups/${groupId}/remove`, { userId: m.id }).catch((e) => toast(e.message)),
                },
                "✕",
              )
            : null,
        ),
      ),
    );
  }

  function renderAdd(group: GroupInfo, s: Session) {
    const inGroup = new Set(group.members.map((m) => m.id));
    const candidates = s.state!.friends.filter((f) => !inGroup.has(f.id));
    replace(
      addCard,
      h("h2", { class: "h2" }, "Freunde hinzufügen"),
      candidates.length
        ? candidates.map((f) =>
            personRow(
              f,
              f,
              h(
                "button",
                {
                  class: "btn btn-small",
                  type: "button",
                  onclick: () => post(`/api/groups/${groupId}/add`, { userId: f.id }).catch((e) => toast(e.message)),
                },
                "+ Hinzufügen",
              ),
            ),
          )
        : h(
            "p",
            { class: "muted small" },
            "Alle deine Freunde sind schon drin. Neue Freunde fügst du unter ",
            h("a", { href: "/freunde", "data-link": true }, "Freunde"),
            " hinzu.",
          ),
    );
  }

  function renderSettings(group: GroupInfo) {
    replace(
      settings,
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => rename(group) }, "✎ Gruppe umbenennen"),
      h(
        "button",
        {
          class: "btn btn-ghost danger",
          type: "button",
          onclick: async () => {
            if (!confirm(`„${group.name}“ verlassen?`)) return;
            try {
              await post(`/api/groups/${groupId}/remove`, {});
              navigate("/");
            } catch (e) {
              toast((e as Error).message);
            }
          },
        },
        "Gruppe verlassen",
      ),
    );
  }

  function rename(group: GroupInfo) {
    const input = h("input", { class: "input", id: "group-name", maxlength: GROUP_NAME_MAX, value: group.name, required: true });
    const close = modal(
      h(
        "form",
        {
          class: "card stack",
          onsubmit: async (e: Event) => {
            e.preventDefault();
            try {
              await post(`/api/groups/${groupId}/rename`, { name: input.value });
              close();
            } catch (err) {
              toast((err as Error).message);
            }
          },
        },
        h("label", { class: "label", for: "group-name" }, "Name der Gruppe"),
        input,
        h("button", { class: "btn btn-primary", type: "submit" }, "Speichern"),
      ),
    );
    input.focus();
  }

  sessionReady().then(render);
  const off = onSession(render);
  return () => {
    off();
    bar.dispose();
  };
}
