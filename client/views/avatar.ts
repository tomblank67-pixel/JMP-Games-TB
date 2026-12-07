/**
 * Profilbilder (Tiere) – NUR im Hub (Freunde, Gruppen, Konto, Einladungen), nie in Spielen.
 * Liste + Dateien: shared/account.ts (AVATARS) bzw. public/avatars/<id>.webp.
 */
import { avatarName, avatarOf, avatarUrl, isAvatar, type AvatarId, type UserInfo } from "../../shared/account";
import { h } from "../dom";

/** Rundes Profilbild; mit `online` (true/false) zusätzlich ein kleiner Status-Punkt. */
export function avatarImg(
  user: Pick<UserInfo, "avatar" | "displayName"> & { id?: string },
  size = 40,
  online?: boolean,
): HTMLElement {
  return h(
    "span",
    { class: "avatar", style: `--av:${size}px` },
    h("img", {
      // Fehlt das Feld (z. B. alte Daten direkt nach einem Update), trotzdem ein Tier zeigen
      src: avatarUrl(avatarOf(user.id ?? user.displayName, user.avatar)),
      alt: "",
      width: size,
      height: size,
      loading: "lazy",
      decoding: "async",
      draggable: "false",
    }),
    online === undefined
      ? null
      : h("span", { class: `avatar-dot ${online ? "on" : "off"}`, title: online ? "online" : "offline" }),
  );
}

/** Nur das Bild eines Tiers (für die Auswahl). */
export function avatarChoice(id: AvatarId, size: number): HTMLImageElement {
  return h("img", { src: avatarUrl(id), alt: avatarName(id), width: size, height: size, loading: "lazy", draggable: "false" });
}

/**
 * Bild für einen Spieler im Wartebereich: Tier bei Angemeldeten, sonst das graue
 * Standardbild (Personen-Silhouette). `online` wie bei avatarImg.
 */
export function playerAvatar(avatar: string | null | undefined, size = 32, online?: boolean): HTMLElement {
  if (isAvatar(avatar)) return avatarImg({ avatar, displayName: "" }, size, online);
  const tpl = document.createElement("template");
  // Grauer Kreis + dunkelgraue Person (Farben über CSS, damit Tag/Nacht passt)
  tpl.innerHTML = `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true">
    <circle class="guest-bg" cx="32" cy="32" r="32"/>
    <circle class="guest-fg" cx="32" cy="25" r="11"/>
    <path class="guest-fg" d="M11 56c2-12 11-18 21-18s19 6 21 18a32 32 0 0 1-42 0z"/>
  </svg>`;
  return h(
    "span",
    { class: "avatar avatar-guest", style: `--av:${size}px`, title: "Gast" },
    tpl.content.firstElementChild as SVGSVGElement,
    online === undefined
      ? null
      : h("span", { class: `avatar-dot ${online ? "on" : "off"}`, title: online ? "online" : "offline" }),
  );
}
