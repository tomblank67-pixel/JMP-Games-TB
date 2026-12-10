/**
 * Frontend-Einstieg: einfacher Router über die History-API.
 *   /                      → Startseite (Gruppen, Freunde, Spiel-Kacheln)
 *   /spiel/<id>/<CODE>     → Raum (Wartebereich + Spiel)
 *   /gruppe/<id>           → Gruppe
 *   /freunde               → Freunde
 *   /konto                 → Anmelden / Registrieren / Profil
 *   /datenschutz           → Datenschutzerklärung
 *   /kiste                 → Meme-Kiste (Memes + eigene Karten für „Unter aller Sau“)
 */
import { sessionReady } from "./session";
import { initTheme } from "./theme";
import { renderAccount } from "./views/account";
import { renderFriends } from "./views/friends";
import { renderGroup } from "./views/group";
import { renderHome } from "./views/home";
import { renderKiste } from "./views/kiste";
import { renderPrivacy } from "./views/privacy";
import { renderRoom } from "./views/room";

const app = document.getElementById("app")!;
let cleanup: (() => void) | void;

function route(): void {
  cleanup?.();
  cleanup = undefined;
  app.replaceChildren();
  window.scrollTo(0, 0);
  document.title = "MT Games";
  const parts = location.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  if (parts[0] === "spiel" && parts.length === 3) {
    cleanup = renderRoom(app, parts[1], parts[2].toUpperCase());
  } else if (parts[0] === "gruppe" && parts.length === 2) {
    cleanup = renderGroup(app, parts[1]);
  } else if (parts[0] === "freunde" && parts.length === 1) {
    cleanup = renderFriends(app);
  } else if (parts[0] === "konto" && parts.length === 1) {
    cleanup = renderAccount(app);
  } else if (parts[0] === "kiste" && parts.length === 1) {
    cleanup = renderKiste(app);
  } else if (parts[0] === "datenschutz" && parts.length === 1) {
    cleanup = renderPrivacy(app);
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

// Tag/Nacht anwenden, Login-Status laden (verbindet bei Bedarf den Hub), dann Seite zeichnen
initTheme();
sessionReady();
route();

// Service Worker: zeigt /offline.html, wenn die Seite ohne Netz geöffnet wird (public/sw.js)
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* z. B. privater Modus – dann eben ohne Offline-Seite */
    });
  });
}
