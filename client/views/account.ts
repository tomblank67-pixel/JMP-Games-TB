/** /konto – Anmelden, Registrieren, Profil (Name ändern, Abmelden). */
import { MAX_NAME_LENGTH } from "../../shared/protocol";
import { PASSWORD_MIN, USERNAME_MAX } from "../../shared/account";
import { post } from "../api";
import { h, replace, toast } from "../dom";
import { navigate } from "../main";
import { getSession, login, logout, onSession, register, sessionReady, type Session } from "../session";
import { getName } from "../storage";
import { topbar } from "./topbar";

export function renderAccount(root: HTMLElement): () => void {
  const bar = topbar({ back: "/", title: "Konto" });
  const main = h("main", { class: "page stack-lg" });
  replace(root, bar.el, main);

  /** Nach dem Login dorthin zurück, wo man herkam (?weiter=/spiel/…) */
  const next = new URLSearchParams(location.search).get("weiter");
  const afterLogin = () => navigate(next && next.startsWith("/") ? next : "/");

  let mode: "login" | "register" = "login";
  let shownUser: string | null | undefined;

  const render = (s: Session) => {
    const id = s.user?.id ?? null;
    if (id === shownUser) return; // Formular nicht bei jedem Hub-Update neu zeichnen
    shownUser = id;
    replace(main, s.user ? profile(s) : authForms());
  };

  function authForms(): HTMLElement {
    const isLogin = mode === "login";
    const username = h("input", {
      class: "input",
      id: "username",
      name: "username",
      autocomplete: "username",
      autocapitalize: "none",
      spellcheck: "false",
      maxlength: USERNAME_MAX,
      required: true,
    });
    const displayName = h("input", {
      class: "input",
      id: "displayName",
      maxlength: MAX_NAME_LENGTH,
      value: getName(),
      autocomplete: "nickname",
    });
    const password = h("input", {
      class: "input",
      id: "password",
      type: "password",
      name: "password",
      autocomplete: isLogin ? "current-password" : "new-password",
      minlength: isLogin ? null : PASSWORD_MIN,
      required: true,
    });
    const submit = h("button", { class: "btn btn-primary btn-lg", type: "submit" }, isLogin ? "Anmelden" : "Konto erstellen");

    const form = h(
      "form",
      {
        class: "card stack",
        onsubmit: async (e: Event) => {
          e.preventDefault();
          submit.disabled = true;
          try {
            if (isLogin) await login(username.value, password.value);
            else await register(username.value, password.value, displayName.value || username.value);
            afterLogin();
          } catch (err) {
            toast((err as Error).message);
            submit.disabled = false;
          }
        },
      },
      h("h2", { class: "h2" }, isLogin ? "Anmelden" : "Neues Konto"),
      h("label", { class: "label", for: "username" }, "Benutzername"),
      username,
      isLogin ? null : h("p", { class: "muted small" }, "Damit finden dich Freunde. 3–20 Zeichen: a–z, 0–9, _ . -"),
      isLogin ? null : h("label", { class: "label", for: "displayName" }, "Anzeigename"),
      isLogin ? null : displayName,
      h("label", { class: "label", for: "password" }, "Passwort"),
      password,
      isLogin ? null : h("p", { class: "muted small" }, `Mindestens ${PASSWORD_MIN} Zeichen. Gut merken – es gibt (noch) kein Zurücksetzen per E-Mail.`),
      submit,
    );
    const toggle = h(
      "button",
      {
        class: "btn btn-ghost",
        type: "button",
        onclick: () => {
          mode = isLogin ? "register" : "login";
          replace(main, authForms());
        },
      },
      isLogin ? "Noch kein Konto? Registrieren" : "Schon ein Konto? Anmelden",
    );
    queueMicrotask(() => username.focus());
    return h("div", { class: "stack" }, form, toggle);
  }

  function profile(s: Session): HTMLElement {
    const user = s.user!;
    const nameInput = h("input", { class: "input", id: "displayName", maxlength: MAX_NAME_LENGTH, value: user.displayName });
    return h(
      "div",
      { class: "stack-lg" },
      h(
        "section",
        { class: "card stack" },
        h("p", { class: "label" }, "Benutzername"),
        h("p", { class: "h2" }, `@${user.username}`),
        h("p", { class: "muted small" }, "Diesen Namen gibst du Freunden, damit sie dich hinzufügen können."),
      ),
      h(
        "form",
        {
          class: "card stack",
          onsubmit: async (e: Event) => {
            e.preventDefault();
            try {
              await post("/api/me", { displayName: nameInput.value });
              toast("Gespeichert");
            } catch (err) {
              toast((err as Error).message);
            }
          },
        },
        h("label", { class: "label", for: "displayName" }, "Anzeigename"),
        nameInput,
        h("button", { class: "btn", type: "submit" }, "Speichern"),
      ),
      h("a", { class: "btn", href: "/freunde", "data-link": true }, "🤝 Freunde verwalten"),
      h(
        "button",
        {
          class: "btn btn-ghost",
          type: "button",
          onclick: async () => {
            await logout();
            toast("Abgemeldet");
          },
        },
        "Abmelden",
      ),
    );
  }

  replace(main, h("p", { class: "muted center" }, "Lade…"));
  sessionReady().then(render);
  const off = onSession(render);
  return () => {
    off();
    bar.dispose();
  };
}
