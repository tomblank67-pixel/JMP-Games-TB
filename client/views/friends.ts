/** /freunde – Freund hinzufügen, Anfragen annehmen, Freundesliste mit Online-Status. */
import type { Contact, ResetRequest, UserInfo } from "../../shared/account";
import { RESET_CODE_LENGTH, USERNAME_MAX } from "../../shared/account";
import { post } from "../api";
import { h, replace, toast } from "../dom";
import { navigate } from "../main";
import { onSession, sessionReady, type Session } from "../session";
import { avatarImg } from "./avatar";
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

  /**
   * Passwort-Hilfe: Karte pro Freund, der sein Passwort vergessen hat. Bleibt beim
   * Neuzeichnen erhalten (sonst wäre ein halb eingetippter Code weg).
   */
  const resetCards = new Map<string, HTMLElement>();
  const resetCard = (r: ResetRequest): HTMLElement => {
    const u = r.user;
    const known = resetCards.get(u.id);
    if (known) return known;
    const code = h("input", {
      class: "input friends-reset-code",
      inputmode: "numeric",
      autocomplete: "one-time-code",
      maxlength: RESET_CODE_LENGTH,
      placeholder: "Code",
      "aria-label": `Code von ${u.displayName}`,
    });
    const ok = h("button", { class: "btn btn-primary", type: "submit" }, "Bestätigen");
    const card = h(
      "form",
      {
        class: "card stack",
        onsubmit: async (e: Event) => {
          e.preventDefault();
          ok.disabled = true;
          try {
            await post("/api/friends/reset/confirm", { userId: u.id, code: code.value });
            toast(`Danke! ${u.displayName} kann sich jetzt wieder anmelden 🎉`);
          } catch (err) {
            toast((err as Error).message);
            code.select();
          }
          ok.disabled = false;
        },
      },
      h("h2", { class: "h2" }, "🔑 Passwort-Hilfe"),
      personRow(u, null),
      h(
        "p",
        { class: "small" },
        `${u.displayName} hat das Passwort vergessen und möchte ein neues. `,
        h("strong", null, `Bestätige nur, wenn ${u.displayName} dir den Code selbst gesagt hat`),
        " – am besten persönlich oder am Telefon. Mit dem Code bekommt das Konto das neue Passwort.",
      ),
      h("div", { class: "join-row" }, code, ok),
      h(
        "button",
        {
          class: "btn btn-ghost btn-small",
          type: "button",
          onclick: () =>
            confirm(`Anfrage ablehnen? ${u.displayName} muss dann neu anfragen.`) &&
            action("/api/friends/reset/decline", u.id, "Abgelehnt")(),
        },
        `Das war nicht ${u.displayName} – ablehnen`,
      ),
    );
    resetCards.set(u.id, card);
    return card;
  };

  const render = (s: Session) => {
    if (!s.user || !s.state) return navigate("/konto?weiter=/freunde", true);
    if (!main.contains(addForm)) replace(main, h("p", { class: "muted small" }, `Dein Benutzername: @${s.user.username}`), addForm, lists);
    const { incoming, outgoing, friends } = s.state;
    const resets = s.state.resetRequests.filter((r) => r.expiresAt > Date.now());
    for (const id of [...resetCards.keys()]) if (!resets.some((r) => r.user.id === id)) resetCards.delete(id);
    replace(
      lists,
      resets.map(resetCard),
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

/** Eine Zeile „Person“: Profilbild (+ Online-Punkt, falls bekannt), Name, @benutzername, Aktionen */
export function personRow(u: UserInfo, contact: Contact | null, ...actions: (HTMLElement | null)[]): HTMLElement {
  const playing = contact?.online ? contact.playing : null;
  return h(
    "div",
    { class: "player person-row" },
    avatarImg(u, 40, contact ? contact.online : undefined),
    h(
      "span",
      { class: "player-name" },
      u.displayName,
      " ",
      h("span", { class: "muted small" }, `@${u.username}`),
      playing ? h("span", { class: "person-playing small" }, `${playing.gameIcon} spielt ${playing.gameName}`) : null,
    ),
    playing?.joinable ? joinButton(u) : null,
    ...actions,
  );
}

/** „Mitspielen?“ – fragt beim Host des Raums an; die Antwort kommt per Hub (Toast bzw. direkt in den Raum) */
function joinButton(u: UserInfo): HTMLElement {
  const btn = h("button", { class: "btn btn-primary btn-small", type: "button" }, "Mitspielen?") as HTMLButtonElement;
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      await post("/api/friends/join", { userId: u.id });
      btn.textContent = "Gefragt …";
      toast(`Anfrage geschickt – der Host entscheidet`);
    } catch (e) {
      btn.disabled = false;
      toast((e as Error).message);
    }
  };
  return btn;
}
