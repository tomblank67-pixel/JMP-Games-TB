/** /freunde – Freund hinzufügen, Anfragen annehmen, Freundesliste mit Online-Status. */
import type { Contact, UserInfo } from "../../shared/account";
import { USERNAME_MAX } from "../../shared/account";
import { post } from "../api";
import { h, replace, toast } from "../dom";
import { navigate } from "../main";
import { onSession, sessionReady, type Session } from "../session";
import { topbar } from "./topbar";

export function renderFriends(root: HTMLElement): () => void {
  const bar = topbar({ back: "/", title: "Freunde" });
  const main = h("main", { class: "page stack-lg" });
  const lists = h("div", { class: "stack-lg" });

  const input = h("input", {
    class: "input",
    id: "friend",
    placeholder: "Benutzername",
    autocapitalize: "none",
    autocomplete: "off",
    spellcheck: "false",
    maxlength: USERNAME_MAX + 1,
    enterkeyhint: "send",
  });
  const addForm = h(
    "form",
    {
      class: "card stack",
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const username = input.value.replace(/^@/, "").trim();
        if (!username) return;
        try {
          const r = await post<{ status: string }>("/api/friends/request", { username });
          toast(r.status === "friends" ? "Ihr seid jetzt befreundet 🎉" : "Anfrage gesendet");
          input.value = "";
        } catch (err) {
          toast((err as Error).message);
        }
      },
    },
    h("label", { class: "label", for: "friend" }, "Freund hinzufügen"),
    h("div", { class: "join-row" }, input, h("button", { class: "btn btn-primary", type: "submit" }, "Anfragen")),
  );

  replace(root, bar.el, main);
  replace(main, h("p", { class: "muted center" }, "Lade…"));

  const action = (path: string, userId: string, done?: string) => async () => {
    try {
      await post(path, { userId });
      if (done) toast(done);
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const render = (s: Session) => {
    if (!s.user || !s.state) return navigate("/konto?weiter=/freunde", true);
    if (!main.contains(addForm)) replace(main, h("p", { class: "muted small" }, `Dein Benutzername: @${s.user.username}`), addForm, lists);
    const { incoming, outgoing, friends } = s.state;
    replace(
      lists,
      incoming.length
        ? h(
            "section",
            { class: "card stack" },
            h("h2", { class: "h2" }, "Anfragen an dich"),
            incoming.map((u) =>
              personRow(
                u,
                null,
                h("button", { class: "btn btn-primary btn-small", type: "button", onclick: action("/api/friends/accept", u.id, "Angenommen") }, "Annehmen"),
                h("button", { class: "icon-btn small", type: "button", "aria-label": "Ablehnen", onclick: action("/api/friends/decline", u.id) }, "✕"),
              ),
            ),
          )
        : null,
      h(
        "section",
        { class: "card stack" },
        h("h2", { class: "h2" }, `Deine Freunde (${friends.length})`),
        friends.length
          ? friends.map((f) =>
              personRow(
                f,
                f,
                h(
                  "button",
                  {
                    class: "icon-btn small",
                    type: "button",
                    "aria-label": `${f.displayName} entfernen`,
                    onclick: () => confirm(`${f.displayName} als Freund entfernen?`) && action("/api/friends/remove", f.id)(),
                  },
                  "✕",
                ),
              ),
            )
          : h("p", { class: "muted small" }, "Noch keine Freunde. Frag nach ihrem Benutzernamen und schick oben eine Anfrage."),
      ),
      outgoing.length
        ? h(
            "section",
            { class: "card stack" },
            h("h2", { class: "h2" }, "Gesendete Anfragen"),
            outgoing.map((u) =>
              personRow(
                u,
                null,
                h("button", { class: "btn btn-ghost btn-small", type: "button", onclick: action("/api/friends/remove", u.id) }, "Zurückziehen"),
              ),
            ),
          )
        : null,
    );
  };

  sessionReady().then(render);
  const off = onSession(render);
  return () => {
    off();
    bar.dispose();
  };
}

/** Eine Zeile „Person“: Online-Punkt (falls bekannt), Name, @benutzername, Aktionen */
export function personRow(u: UserInfo, contact: Contact | null, ...actions: (HTMLElement | null)[]): HTMLElement {
  return h(
    "div",
    { class: "player" },
    contact ? h("span", { class: `dot ${contact.online ? "on" : "off"}`, title: contact.online ? "online" : "offline" }) : null,
    h("span", { class: "player-name" }, u.displayName, " ", h("span", { class: "muted small" }, `@${u.username}`)),
    ...actions,
  );
}
