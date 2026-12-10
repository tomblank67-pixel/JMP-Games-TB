/** /konto – Anmelden, Registrieren, Profil (Name ändern, Abmelden). */
import { MAX_NAME_LENGTH } from "../../shared/protocol";
import { AVATARS, DELETE_CONFIRM_WORD, PASSWORD_MIN, USERNAME_MAX, avatarName, type AvatarId } from "../../shared/account";
import { post } from "../api";
import { h, modal, replace, toast } from "../dom";
import { navigate } from "../main";
import { deleteAccount, getSession, login, logout, onSession, register, sessionReady, type Session } from "../session";
import { getName } from "../storage";
import { getThemePref, setThemePref, type ThemePref } from "../theme";
import { avatarChoice, avatarImg } from "./avatar";
import { siteFooter, topbar } from "./topbar";

export function renderAccount(root: HTMLElement): () => void {
  const bar = topbar({ back: "/", title: "Konto" });
  const main = h("main", { class: "page stack-lg" });
  const content = h("div", { class: "stack-lg" });
  replace(root, bar.el, main);
  // Darstellung (Tag/Nacht) – auch ohne Konto einstellbar
  replace(main, content, themeCard(), siteFooter());

  /** Nach dem Login dorthin zurück, wo man herkam (?weiter=/spiel/…) */
  const next = new URLSearchParams(location.search).get("weiter");
  const afterLogin = () => navigate(next && next.startsWith("/") ? next : "/");

  let mode: "login" | "register" = "login";
  let shownUser: string | null | undefined;

  const render = (s: Session) => {
    const id = s.user?.id ?? null;
    if (id === shownUser) return; // Formular nicht bei jedem Hub-Update neu zeichnen
    shownUser = id;
    replace(content, s.user ? profile(s) : authForms());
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
          replace(content, authForms());
        },
      },
      isLogin ? "Noch kein Konto? Registrieren" : "Schon ein Konto? Anmelden",
    );
    queueMicrotask(() => username.focus());
    return h("div", { class: "stack" }, form, toggle);
  }

  function themeCard(): HTMLElement {
    const options: [ThemePref, string][] = [
      ["auto", "🌗 Auto"],
      ["day", "☀️ Tag"],
      ["night", "🌙 Nacht"],
    ];
    const group = h("div", { class: "segmented", role: "group", "aria-label": "Darstellung" });
    const draw = () =>
      replace(
        group,
        options.map(([value, label]) =>
          h(
            "button",
            {
              type: "button",
              "aria-pressed": String(getThemePref() === value),
              onclick: () => {
                setThemePref(value);
                draw();
              },
            },
            label,
          ),
        ),
      );
    draw();
    return h(
      "section",
      { class: "card stack" },
      h("h2", { class: "h2" }, "Darstellung"),
      group,
      h("p", { class: "muted small" }, "Automatisch: abends wird es dunkel – im Winter früher, im Sommer später."),
    );
  }

  function profile(s: Session): HTMLElement {
    const user = s.user!;
    const current = h("div", { class: "account-avatar" }, avatarImg(user, 72));
    const nameInput = h("input", { class: "input", id: "displayName", maxlength: MAX_NAME_LENGTH, value: user.displayName });
    return h(
      "div",
      { class: "stack-lg" },
      h(
        "section",
        { class: "card account-head" },
        current,
        h(
          "div",
          { class: "stack" },
          h("p", { class: "label" }, "Benutzername"),
          h("p", { class: "h2" }, `@${user.username}`),
          h("p", { class: "muted small" }, "Diesen Namen gibst du Freunden, damit sie dich hinzufügen können."),
        ),
      ),
      avatarPicker(user.avatar, (id) => replace(current, avatarImg({ ...user, avatar: id }, 72))),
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
      h("a", { class: "btn", href: "/kiste", "data-link": true }, "📦 Meme-Kiste"),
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
      h(
        "button",
        { class: "btn btn-danger-ghost", type: "button", onclick: () => confirmDelete(user.username) },
        "🗑️ Konto löschen",
      ),
    );
  }

  /**
   * Profilbild auswählen: EINE Reihe zum Wischen, endlos im Kreis. Start mittig beim aktuellen
   * Tier; links/rechts schauen Nachbarn hervor → man sieht sofort, dass es weitergeht.
   * Antippen speichert sofort.
   */
  function avatarPicker(initial: AvatarId, onChange: (id: AvatarId) => void): HTMLElement {
    const COPIES = 5; // Liste 5× hintereinander; wir bleiben immer in der mittleren Kopie
    const MID = Math.floor(COPIES / 2);
    let selected = initial;
    const items: { id: AvatarId; btn: HTMLButtonElement }[] = [];
    const mark = () => items.forEach(({ id, btn }) => btn.setAttribute("aria-pressed", String(id === selected)));

    const pick = async (id: AvatarId, btn: HTMLButtonElement) => {
      centerOn(btn, true);
      if (id === selected) return;
      const before = selected;
      selected = id;
      mark();
      onChange(id);
      try {
        await post("/api/me", { avatar: id });
        toast(`${avatarName(id)} ist jetzt dein Profilbild`);
      } catch (err) {
        selected = before;
        mark();
        onChange(before);
        toast((err as Error).message);
      }
    };

    const track = h("div", { class: "avatar-track" });
    for (let c = 0; c < COPIES; c++) {
      for (const [id] of AVATARS) {
        const btn: HTMLButtonElement = h(
          "button",
          {
            type: "button",
            class: "avatar-option",
            title: avatarName(id),
            // Nur die mittlere Kopie für Screenreader/Tastatur – die anderen sind Wiederholungen
            tabindex: c === MID ? undefined : "-1",
            "aria-hidden": c === MID ? undefined : "true",
            onclick: () => pick(id, btn),
          },
          avatarChoice(id, 64),
        );
        items.push({ id, btn });
        track.append(btn);
      }
    }
    mark();

    const scroller = h("div", { class: "avatar-scroller", role: "group", "aria-label": "Profilbild – zum Wischen" }, track);
    const copyWidth = () => track.scrollWidth / COPIES;

    function centerOn(btn: HTMLElement, smooth = false) {
      const left = btn.offsetLeft - (scroller.clientWidth - btn.offsetWidth) / 2;
      scroller.scrollTo({ left, behavior: smooth ? "smooth" : "auto" });
    }

    // Endlos: nach dem Wischen unbemerkt in die mittlere Kopie zurückspringen
    let settle: number | undefined;
    const recenter = () => {
      const w = copyWidth();
      if (!w) return;
      const x = scroller.scrollLeft;
      if (x < w * (MID - 1) || x > w * (MID + 1)) {
        scroller.scrollLeft = x + Math.round((MID * w - x) / w) * w;
      }
    };
    scroller.addEventListener("scroll", () => {
      clearTimeout(settle);
      settle = window.setTimeout(recenter, 150);
    }, { passive: true });

    // Start: aktuelles Tier in der mittleren Kopie, mittig (sobald das Element im Layout ist)
    const start = () => {
      const target = items[MID * AVATARS.length + AVATARS.findIndex(([id]) => id === selected)]?.btn;
      if (target && scroller.clientWidth) centerOn(target);
      else requestAnimationFrame(start);
    };
    requestAnimationFrame(start);

    return h(
      "section",
      { class: "card stack" },
      h("p", { class: "label" }, "Profilbild"),
      h("p", { class: "muted small" }, "Wische zur Seite und tipp dein Tier an. Sehen deine Freunde, Gruppen und Mitspieler im Wartebereich – im Spiel selbst nicht."),
      scroller,
    );
  }

  /** Sicherheitsabfrage „Willst du dein Konto wirklich löschen?“ + Bestätigungswort tippen */
  function confirmDelete(username: string): void {
    const word = DELETE_CONFIRM_WORD;
    const submit = h("button", { class: "btn btn-danger btn-lg", type: "submit", disabled: true }, "Ja, Konto löschen");
    const pw = h("input", {
      class: "input delete-confirm-input",
      id: "delete-pw",
      type: "text",
      autocomplete: "off",
      autocapitalize: "characters",
      spellcheck: "false",
      placeholder: word,
      required: true,
      // Knopf erst aktiv, wenn das Wort stimmt
      oninput: () => (submit.disabled = pw.value.trim().toUpperCase() !== word),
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
              await deleteAccount(pw.value);
              close();
              toast("Dein Konto wurde gelöscht");
              navigate("/");
            } catch (err) {
              toast((err as Error).message);
              submit.disabled = false;
              pw.select();
            }
          },
        },
        h("p", { class: "h2" }, "Willst du dein Konto wirklich löschen?"),
        h(
          "p",
          { class: "muted small" },
          `@${username} wird endgültig gelöscht – mit Freundesliste, Anfragen und Gruppen-Mitgliedschaften. `,
          "Das lässt sich nicht rückgängig machen.",
        ),
        h("label", { class: "label", for: "delete-pw" }, `Zur Sicherheit tippe „${word}“ ein`),
        pw,
        submit,
        h("button", { class: "btn btn-ghost", type: "button", onclick: () => close() }, "Abbrechen"),
      ),
    );
    pw.focus();
  }

  replace(content, h("p", { class: "muted center" }, "Lade…"));
  sessionReady().then(render);
  const off = onSession(render);
  return () => {
    off();
    bar.dispose();
  };
}
