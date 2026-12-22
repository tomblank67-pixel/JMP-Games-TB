/** Kopfzeile: links Logo oder Zurück-Pfeil, Mitte Titel, rechts Konto-Knopf. */
import { h, replace } from "../dom";
import { avatarImg } from "./avatar";

/** Logo: kleiner Regenbogen über einer Wolke (gleiches Motiv wie favicon.svg) */
function logo(): SVGSVGElement {
  const tpl = document.createElement("template");
  tpl.innerHTML = `<svg class="brand-logo" viewBox="0 0 64 64" aria-hidden="true">
    <g fill="none" stroke-width="5">
      <path d="M7 46 A25 25 0 0 1 57 46" stroke="#ff5c5c"/>
      <path d="M12 46 A20 20 0 0 1 52 46" stroke="#ffd93d"/>
      <path d="M17 46 A15 15 0 0 1 47 46" stroke="#6bcb77"/>
      <path d="M22 46 A10 10 0 0 1 42 46" stroke="#4d96ff"/>
    </g>
    <g fill="#fff" stroke="#cfe3f7" stroke-width="1.5">
      <circle cx="18" cy="47" r="8"/><circle cx="27" cy="43" r="9"/><circle cx="46" cy="47" r="8"/><circle cx="38" cy="44" r="7"/>
    </g>
    <rect x="10" y="47" width="44" height="9" rx="4.5" fill="#fff"/>
  </svg>`;
  return tpl.content.firstElementChild as SVGSVGElement;
}
import { getOnlineCount, getSession, onOnlineCount, onSession, pendingCount } from "../session";
import { calmOnLongPress, currentTheme, toggleTheme } from "../theme";

export interface Topbar {
  el: HTMLElement;
  title: HTMLElement;
  /** Platz rechts neben dem Titel (z. B. Raumcode) */
  extra: HTMLElement;
  /** Zurück-Link (nur mit opts.back) – href lässt sich später ändern */
  backLink: HTMLAnchorElement | null;
  dispose(): void;
}

/**
 * `inGame`: im Spielraum kein Profilbild zeigen (Profilbilder gibt es nur im Hub).
 */
export function topbar(opts: { back?: string; title?: string; inGame?: boolean } = {}): Topbar {
  // Startseite: neben dem Logo, wie viele Leute gerade online sind (z. B. „2 👤“)
  const online = opts.back ? null : h("span", { class: "online-count", role: "status" });
  const renderOnline = (n: number | null) => {
    if (!online) return;
    online.hidden = n === null;
    replace(online, String(n ?? ""), h("span", { class: "online-count-icon", "aria-hidden": "true" }, "👤"));
    online.setAttribute("aria-label", n === 1 ? "1 Person online" : `${n} Leute online`);
    online.title = online.getAttribute("aria-label") ?? "";
  };
  renderOnline(getOnlineCount());
  const offOnline = online ? onOnlineCount(renderOnline) : () => {};

  const title = opts.back
    ? h("span", { class: "topbar-title" }, opts.title ?? "")
    : h(
        "div",
        { class: "brand-wrap" },
        h("a", { class: "brand", href: "/", "data-link": true }, logo(), h("span", null, h("span", { class: "brand-mt", "aria-label": "MT" }, h("span", { "aria-hidden": "true" }, "M"), h("span", { "aria-hidden": "true" }, "T")), " Games")),
        online,
      );
  const extra = h("span", { class: "topbar-extra" });
  const account = h("a", { class: "chip account-chip", href: "/konto", "data-link": true });

  // Tag/Nacht-Knopf nur auf Seiten ohne Zurück-Pfeil (Startseite) – sonst wird es zu eng
  const themeBtn = opts.back
    ? null
    : h("button", { class: "icon-btn theme-btn", type: "button", onclick: () => toggleTheme() });
  const renderTheme = () => {
    if (!themeBtn) return;
    const night = currentTheme() === "night";
    themeBtn.textContent = night ? "☀️" : "🌙";
    themeBtn.setAttribute("aria-label", night ? "Tagmodus" : "Nachtmodus");
  };
  if (themeBtn) calmOnLongPress(themeBtn); // lange drücken = Akku sparen an/aus
  renderTheme();
  window.addEventListener("themechange", renderTheme);

  const render = () => {
    const user = getSession().user;
    const pending = pendingCount(getSession().state);
    replace(
      account,
      user && !opts.inGame ? avatarImg(user, 28) : null,
      h("span", { class: "account-name" }, user ? (opts.inGame ? `👤 ${user.displayName}` : user.displayName) : "Anmelden"),
      pending ? h("span", { class: "dot-badge", "aria-label": `${pending} Anfragen` }, String(pending)) : null,
    );
  };
  render();
  const off = onSession(render);

  const backLink = opts.back
    ? h("a", { class: "icon-btn", href: opts.back, "data-link": true, "aria-label": "Zurück" }, "←")
    : null;
  const el = h(
    "header",
    { class: "topbar" },
    backLink,
    title,
    extra,
    themeBtn,
    account,
  );
  return {
    el,
    title,
    extra,
    backLink,
    dispose: () => {
      off();
      offOnline();
      window.removeEventListener("themechange", renderTheme);
    },
  };
}

/** Kleine Fußzeile mit Link zur Datenschutzerklärung (Startseite, Konto). */
export function siteFooter(): HTMLElement {
  return h(
    "footer",
    { class: "site-footer" },
    h("a", { href: "/datenschutz", "data-link": true }, "Datenschutz"),
    h("span", { "aria-hidden": "true" }, " · "),
    h("span", null, "MT Games – ein Spaßprojekt unter Freunden"),
  );
}
