/**
 * Frontend-Einstieg: einfacher Router über die History-API.
 *   /                      → Startseite (Spiele-Kacheln)
 *   /spiel/<id>/<CODE>     → Raum (Wartebereich + Spiel)
 */
import { renderHome } from "./views/home";
import { renderRoom } from "./views/room";

/** Eine View rendert in `root` und liefert optional eine Aufräum-Funktion. */
export type View = (root: HTMLElement) => (() => void) | void;

const app = document.getElementById("app")!;
let cleanup: (() => void) | void;

function route(): void {
  cleanup?.();
  cleanup = undefined;
  app.replaceChildren();
  window.scrollTo(0, 0);
  const parts = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "spiel" && parts.length === 3) {
    cleanup = renderRoom(app, parts[1], parts[2].toUpperCase());
  } else {
    if (location.pathname !== "/") history.replaceState(null, "", "/");
    cleanup = renderHome(app);
  }
}

/** Zu einer Seite wechseln, ohne neu zu laden. */
export function navigate(path: string, replace = false): void {
  if (replace) history.replaceState(null, "", path);
  else history.pushState(null, "", path);
  route();
}

// Interne Links (<a data-link>) abfangen
document.addEventListener("click", (e) => {
  const a = (e.target as Element).closest?.("a[data-link]") as HTMLAnchorElement | null;
  if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  navigate(a.getAttribute("href") ?? "/");
});
window.addEventListener("popstate", route);
route();
