/**
 * /gruppe/<id> – Treffpunkt einer festen Gruppe.
 * Hier startet man Spiele für alle; wer gerade auf dieser Seite ist, wird automatisch
 * ins Spiel geholt, alle anderen Online-Mitglieder bekommen eine Einladung.
 * Nach dem Spiel führt „Zurück zur Gruppe“ wieder hierher.
 */
import type { GroupInfo } from "../../shared/account";
import { DELETE_CONFIRM_WORD, GROUP_NAME_MAX } from "../../shared/account";
import { post } from "../api";
import { h, modal, replace, toast } from "../dom";
import { navigate } from "../main";
import { getSession, onSession, sessionReady, type Session } from "../session";
import { getToken } from "../storage";
import { avatarImg } from "./avatar";
import { personRow } from "./friends";
import { gameBrowser } from "./game-browser";
import { topbar } from "./topbar";

/** So lange wird ein gestartetes Spiel als „läuft gerade“ angezeigt */
const CURRENT_GAME_MS = 3 * 60 * 60 * 1000;

export function renderGroup(root: HTMLElement, groupId: string): () => void {
  const bar = topbar({ back: "/", title: "Gruppe" });
  const main = h("main", { class: "page stack-lg" });
  const current = h("section", { class: "card stack current-game" });
  const members = h("section", { class: "card stack" });
  const ranking = h("section", { class: "card stack" });
  /** Rangliste: Siege in dieser Gruppe oder insgesamt (alle Spiele) */
  let rankMode: "group" | "total" = "group";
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

  const browser = gameBrowser((g) => play(g.id));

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
          browser.el,
        ),
        ranking,
        members,
        addCard,
        settings,
      );
    }
    bar.title.textContent = `👥 ${group.name}`;
    document.title = `${group.name} · MT Games`;
    renderCurrent(group);
    renderRanking(group, s);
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

  function renderRanking(group: GroupInfo, s: Session) {
    const me = s.user!.id;
    const inGroup = rankMode === "group";
    const stats = new Map(group.ranking.map((r) => [r.userId, r]));
    const rows = group.members
      .map((m) => {
        const r = stats.get(m.id);
        return {
          m,
          wins: (inGroup ? r?.groupWins : r?.totalWins) ?? 0,
          played: (inGroup ? r?.groupPlayed : r?.totalPlayed) ?? 0,
        };
      })
      .sort((a, b) => b.wins - a.wins || a.played - b.played || a.m.displayName.localeCompare(b.m.displayName));
    const medals = ["🥇", "🥈", "🥉"];
    let place = 0;
    const toggle = h(
      "div",
      { class: "segmented", role: "group", "aria-label": "Rangliste" },
      (
        [
          ["group", "👥 Gruppe"],
          ["total", "🌍 Gesamt"],
        ] as const
      ).map(([mode, label]) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(rankMode === mode),
            onclick: () => {
              rankMode = mode;
              renderRanking(group, s);
            },
          },
          label,
        ),
      ),
    );
    replace(
      ranking,
      h("h2", { class: "h2" }, "🏆 Rangliste"),
      toggle,
      h(
        "ol",
        { class: "group-rank" },
        rows.map((row, i) => {
          // Gleich viele Siege = gleicher Platz
          if (i === 0 || row.wins !== rows[i - 1].wins) place = i;
          const medal = row.wins > 0 ? medals[place] : undefined;
          return h(
            "li",
            { class: `group-rank-row${row.m.id === me ? " me" : ""}` },
            h("span", { class: "group-rank-place", "aria-label": `Platz ${place + 1}` }, medal ?? `${place + 1}.`),
            avatarImg(row.m, 32, row.m.online),
            h("span", { class: "player-name" }, row.m.displayName),
            h(
              "span",
              { class: "group-rank-score" },
              h("strong", null, String(row.wins)),
              h("span", { class: "muted small" }, ` ${row.wins === 1 ? "Sieg" : "Siege"} · ${row.played} gespielt`),
            ),
          );
        }),
      ),
      h(
        "p",
        { class: "muted small" },
        inGroup
          ? "Zählt Partien, die hier in der Gruppe gestartet wurden."
          : "Alle Siege aus allen Spielen – auch außerhalb der Gruppe.",
      ),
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
      group.ownerId === getSession().user?.id
        ? h("button", { class: "btn btn-danger-ghost", type: "button", onclick: () => confirmDelete(group) }, "🗑 Gruppe löschen")
        : null,
    );
  }

  /** „Gruppe wirklich löschen?“ – wie beim Konto mit Bestätigungswort */
  function confirmDelete(group: GroupInfo) {
    const word = DELETE_CONFIRM_WORD;
    const submit = h("button", { class: "btn btn-danger btn-lg", type: "submit", disabled: true }, "Ja, Gruppe löschen");
    const input = h("input", {
      class: "input delete-confirm-input",
      id: "group-delete",
      type: "text",
      autocomplete: "off",
      autocapitalize: "characters",
      spellcheck: "false",
      placeholder: word,
      required: true,
      oninput: () => (submit.disabled = input.value.trim().toUpperCase() !== word),
    });
    const close = modal(
      h(
        "form",
        {
          class: "card stack",
          onsubmit: async (e: Event) => {
            e.preventDefault();
            submit.disabled = true;
            try {
              await post(`/api/groups/${groupId}/delete`, { confirm: input.value });
              close();
              toast(`„${group.name}“ wurde gelöscht`);
              navigate("/");
            } catch (err) {
              toast((err as Error).message);
              submit.disabled = false;
            }
          },
        },
        h("p", { class: "h2" }, `„${group.name}“ wirklich löschen?`),
        h(
          "p",
          { class: "muted small" },
          `Die Gruppe verschwindet für alle ${group.members.length} Mitglieder, auch die Gruppen-Rangliste. `,
          "Eure Siege bleiben im Profil. Das lässt sich nicht rückgängig machen.",
        ),
        h("label", { class: "label", for: "group-delete" }, `Zur Sicherheit tippe „${word}“ ein`),
        input,
        submit,
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => close() }, "Abbrechen"),
      ),
    );
    input.focus();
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
    browser.dispose();
  };
}
