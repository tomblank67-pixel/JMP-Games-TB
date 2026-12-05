/** Kopfzeile: links Logo oder Zurück-Pfeil, Mitte Titel, rechts Konto-Knopf. */
import { h, replace } from "../dom";
import { getSession, onSession } from "../session";

export interface Topbar {
  el: HTMLElement;
  title: HTMLElement;
  /** Platz rechts neben dem Titel (z. B. Raumcode) */
  extra: HTMLElement;
  /** Zurück-Link (nur mit opts.back) – href lässt sich später ändern */
  backLink: HTMLAnchorElement | null;
  dispose(): void;
}

export function topbar(opts: { back?: string; title?: string } = {}): Topbar {
  const title = opts.back
    ? h("span", { class: "topbar-title" }, opts.title ?? "")
    : h("a", { class: "brand", href: "/", "data-link": true }, "🎲 JMP Games");
  const extra = h("span", { class: "topbar-extra" });
  const account = h("a", { class: "chip", href: "/konto", "data-link": true });

  const render = () => {
    const user = getSession().user;
    const pending = getSession().state?.incoming.length ?? 0;
    replace(
      account,
      user ? `👤 ${user.displayName}` : "Anmelden",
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
    account,
  );
  return { el, title, extra, backLink, dispose: off };
}
