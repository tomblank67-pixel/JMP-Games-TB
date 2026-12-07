/**
 * Profilbilder (Tiere) – NUR im Hub (Freunde, Gruppen, Konto, Einladungen), nie in Spielen.
 * Liste + Dateien: shared/account.ts (AVATARS) bzw. public/avatars/<id>.webp.
 */
import { avatarName, avatarUrl, type AvatarId, type UserInfo } from "../../shared/account";
import { h } from "../dom";

/** Rundes Profilbild; mit `online` (true/false) zusätzlich ein kleiner Status-Punkt. */
export function avatarImg(user: Pick<UserInfo, "avatar" | "displayName">, size = 40, online?: boolean): HTMLElement {
  return h(
    "span",
    { class: "avatar", style: `--av:${size}px` },
    h("img", {
      src: avatarUrl(user.avatar),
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
