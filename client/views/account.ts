/** /konto – Anmelden, Registrieren, Profil (Name ändern, Abmelden). */
import { MAX_NAME_LENGTH } from "../../shared/protocol";
import {
  AVATARS,
  DELETE_CONFIRM_WORD,
  PASSWORD_MIN,
  STATS_MIN_PLAYERS,
  USERNAME_MAX,
  avatarName,
  type AvatarId,
  type MyStats,
} from "../../shared/account";
import { post } from "../api";
import { h, modal, replace, toast } from "../dom";
import { navigate } from "../main";
import { checkReset, deleteAccount, login, logout, onSession, register, sessionReady, type Session } from "../session";
import { getName, getPendingReset, setPendingReset, type PendingReset } from "../storage";
import { calmOnLongPress, getThemePref, setThemePref, type ThemePref } from "../theme";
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

  let mode: "login" | "register" | "reset" = "login";
  let shownUser: string | null | undefined;
  /** Siege-Karte im Profil – wird bei jedem Hub-Update aufgefrischt */
  const statsCard = h("section", { class: "card stack" });
  /** Nachfragen „Hat ein Freund bestätigt?“ (Passwort vergessen) */
  let pollTimer: number | undefined;
  const stopPoll = () => clearTimeout(pollTimer);

  const render = (s: Session) => {
    if (s.state) renderStats(s.state.stats);
    const id = s.user?.id ?? null;
    if (id === shownUser) return; // Formular nicht bei jedem Hub-Update neu zeichnen
    shownUser = id;
    stopPoll();
    replace(content, s.user ? profile(s) : authForms());
  };

  function showForms(next: typeof mode): void {
    mode = next;
    stopPoll();
    replace(content, authForms());
  }

  function authForms(): HTMLElement {
    const pending = getPendingReset();
    if (pending) return waitForFriend(pending);
    if (mode === "reset") return resetForm();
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
      isLogin
        ? null
        : h(
            "p",
            { class: "muted small" },
            `Mindestens ${PASSWORD_MIN} Zeichen. Gut merken! Falls du es doch vergisst, kann ein Freund dir ein neues bestätigen.`,
          ),
      submit,
      isLogin
        ? h("button", { class: "btn btn-ghost btn-small", type: "button", onclick: () => showForms("reset") }, "Passwort vergessen?")
        : null,
    );
    const toggle = h(
      "button",
      { class: "btn btn-ghost", type: "button", onclick: () => showForms(isLogin ? "register" : "login") },
      isLogin ? "Noch kein Konto? Registrieren" : "Schon ein Konto? Anmelden",
    );
    queueMicrotask(() => username.focus());
    return h("div", { class: "stack" }, form, toggle);
  }

  /** Passwort vergessen, Schritt 1: Benutzername + neues Passwort → Code für den Freund */
  function resetForm(): HTMLElement {
    const username = h("input", {
      class: "input",
      id: "reset-username",
      autocomplete: "username",
      autocapitalize: "none",
      spellcheck: "false",
      maxlength: USERNAME_MAX,
      required: true,
    });
    const pw = h("input", { class: "input", id: "reset-pw", type: "password", autocomplete: "new-password", minlength: PASSWORD_MIN, required: true });
    const pw2 = h("input", { class: "input", id: "reset-pw2", type: "password", autocomplete: "new-password", minlength: PASSWORD_MIN, required: true });
    const submit = h("button", { class: "btn btn-primary btn-lg", type: "submit" }, "Weiter");
    queueMicrotask(() => username.focus());
    return h(
      "div",
      { class: "stack" },
      h(
        "form",
        {
          class: "card stack",
          onsubmit: async (e: Event) => {
            e.preventDefault();
            if (pw.value !== pw2.value) return toast("Die Passwörter sind nicht gleich");
            submit.disabled = true;
            try {
              const name = username.value.replace(/^@/, "").trim();
              const r = await post<Omit<PendingReset, "username">>("/api/auth/reset/start", { username: name, password: pw.value });
              setPendingReset({ ...r, username: name });
              replace(content, authForms());
            } catch (err) {
              toast((err as Error).message);
              submit.disabled = false;
            }
          },
        },
        h("h2", { class: "h2" }, "🔑 Passwort vergessen"),
        h(
          "p",
          { class: "muted small" },
          "Kein Problem: Such dir ein neues Passwort aus. Danach bekommst du einen Code – den sagst du einem Freund, ",
          "und sobald er ihn bestätigt, gilt dein neues Passwort.",
        ),
        h("label", { class: "label", for: "reset-username" }, "Dein Benutzername"),
        username,
        h("label", { class: "label", for: "reset-pw" }, "Neues Passwort"),
        pw,
        h("label", { class: "label", for: "reset-pw2" }, "Nochmal zur Sicherheit"),
        pw2,
        submit,
      ),
      h("button", { class: "btn btn-ghost", type: "button", onclick: () => showForms("login") }, "Zurück zum Anmelden"),
    );
  }

  /** Passwort vergessen, Schritt 2: Code zeigen und warten, bis ein Freund bestätigt */
  function waitForFriend(r: PendingReset): HTMLElement {
    const until = new Date(r.expiresAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    const poll = async () => {
      try {
        const status = await checkReset(r);
        if (status === "done") {
          setPendingReset(null);
          toast("Bestätigt! Dein neues Passwort gilt – du bist angemeldet 🎉");
          return afterLogin();
        }
        if (status === "gone") {
          setPendingReset(null);
          toast("Die Anfrage ist abgelaufen oder wurde abgelehnt");
          return showForms("login");
        }
      } catch {
        /* Netz weg – einfach weiter versuchen */
      }
      pollTimer = window.setTimeout(poll, 3000);
    };
    stopPoll();
    pollTimer = window.setTimeout(poll, 3000);
    return h(
      "section",
      { class: "card stack center" },
      h("p", { class: "label" }, `🔑 Neues Passwort für @${r.username}`),
      h("p", { class: "h2" }, "Sag diesen Code einem Freund"),
      h("p", { class: "account-reset-code", "aria-label": `Code ${r.code.split("").join(" ")}` }, `${r.code.slice(0, 3)} ${r.code.slice(3)}`),
      h(
        "p",
        { class: "muted small" },
        "Deine Freunde sehen deine Anfrage unter „Freunde“. Einer davon tippt den Code ein – ",
        "am besten sagst du ihn persönlich oder am Telefon. Diese Seite meldet sich, sobald es geklappt hat.",
      ),
      h("p", { class: "muted small" }, `Gültig bis ${until} Uhr`),
      h("div", { class: "account-wait", "aria-hidden": "true" }, "⏳"),
      h(
        "button",
        {
          class: "btn btn-ghost",
          type: "button",
          onclick: async () => {
            await post("/api/auth/reset/cancel", { id: r.id, secret: r.secret }).catch(() => {});
            setPendingReset(null);
            showForms("login");
          },
        },
        "Abbrechen",
      ),
    );
  }

  /** Siege im Profil: Gesamtzahl + Aufschlüsselung pro Spiel */
  function renderStats(stats: MyStats): void {
    const rate = stats.played ? Math.round((stats.wins / stats.played) * 100) : 0;
    replace(
      statsCard,
      h("h2", { class: "h2" }, "🏆 Deine Siege"),
      h(
        "div",
        { class: "account-stats" },
        h("div", { class: "account-stat" }, h("strong", null, String(stats.wins)), h("span", { class: "muted small" }, stats.wins === 1 ? "Sieg" : "Siege")),
        h("div", { class: "account-stat" }, h("strong", null, String(stats.played)), h("span", { class: "muted small" }, stats.played === 1 ? "Partie" : "Partien")),
        h("div", { class: "account-stat" }, h("strong", null, `${rate} %`), h("span", { class: "muted small" }, "gewonnen")),
      ),
      stats.byGame.length
        ? h(
            "ul",
            { class: "account-games" },
            stats.byGame.map((g) =>
              h(
                "li",
                null,
                h("span", { "aria-hidden": "true" }, g.gameIcon),
                h("span", { class: "account-game-name" }, g.gameName),
                h("span", { class: "muted small" }, `${g.wins} von ${g.played}`),
              ),
            ),
          )
        : null,
      h(
        "p",
        { class: "muted small" },
        stats.played
          ? `Es zählen Partien mit mindestens ${STATS_MIN_PLAYERS} Mitspielern, bei denen du angemeldet warst.`
          : `Noch keine Partie gezählt. Spiel angemeldet mit mindestens ${STATS_MIN_PLAYERS} Leuten – Siege landen dann hier.`,
      ),
    );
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
        options.map(([value, label]) => {
          const btn = h(
            "button",
            {
              type: "button",
              class: "theme-btn-option",
              "aria-pressed": String(getThemePref() === value),
              onclick: () => {
                setThemePref(value);
                draw();
              },
            },
            label,
          );
          calmOnLongPress(btn); // wie oben ☀️/🌙: lange drücken = Akku sparen
          return btn;
        }),
      );
    draw();
    return h(
      "section",
      { class: "card stack" },
      h("h2", { class: "h2" }, "Darstellung"),
      group,
      h("p", { class: "muted small" }, "Automatisch: abends wird es dunkel – im Winter früher, im Sommer später."),
      h("p", { class: "muted small" }, "🔋 Akku sparen: lange auf ☀️/🌙 drücken – dann steht der Hintergrund still. Nochmal lange drücken schaltet es wieder aus."),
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
      statsCard,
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
          `@${username} wird endgültig gelöscht – mit Freundesliste, Anfragen, Gruppen-Mitgliedschaften und Siegen. `,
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
    stopPoll();
    bar.dispose();
  };
}
