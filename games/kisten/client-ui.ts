/**
 * „Kistenrausch“ – kleine UI-Bausteine, die Bühne, Inventar und Glücksrad gemeinsam nutzen.
 */
import { h, modal } from "../../client/dom";
import { itemUrl } from "./client-art";
import { CONDITIONS, MODELS, RARITIES, TRUMP_LIMIT, TRUMP_RARITY, TRUMP_STORY, conditionOf, fullName, money, skinById, type SavedDrop } from "./items";

export const rc = (rarity: number) => `--rc:${RARITIES[rarity].css}`;
export const coin = (cents: number) => `${money(cents)} 🪙`;
export const rarityOf = (d: SavedDrop) => skinById(d.skin)?.rarity ?? 0;

/** Großes Item-Bild mit Strahlen (ab Episch), Schimmer-Glanz und Aufblitzen */
export function bigArt(d: SavedDrop, opts: { flash?: boolean } = {}): HTMLElement {
  const skin = skinById(d.skin)!;
  const url = itemUrl(skin, { seed: d.seed, wear: d.wear, shimmer: d.shimmer });
  const art = h("div", { class: `kisten-art${skin.rarity === TRUMP_RARITY ? " kisten-art-trump" : ""}`, style: rc(skin.rarity) });
  if (skin.rarity >= 2) art.append(h("div", { class: "kisten-rays" }));
  art.append(h("div", { class: "kisten-halo" }), h("img", { src: url, alt: fullName(skin) }));
  if (d.shimmer) art.append(h("div", { class: "kisten-holo", style: `-webkit-mask-image:url(${url});mask-image:url(${url})` }));
  if (opts.flash) art.append(h("div", { class: "kisten-flash" }));
  return art;
}

/** Seltenheit, Name, Zustand/Abnutzung/Muster, Abnutzungs-Balken */
export function dropInfo(d: SavedDrop): HTMLElement[] {
  const skin = skinById(d.skin)!;
  const cond = conditionOf(d.wear);
  return [
    h("div", { class: "kisten-rarity" }, RARITIES[skin.rarity].name),
    h("div", { class: "kisten-name" }, `${d.shimmer && !d.serial ? "✦ " : ""}${fullName(skin)}`),
    h(
      "div",
      { class: "kisten-meta" },
      h("span", null, cond.name),
      h("span", null, `Abn. ${d.wear.toFixed(3).replace(".", ",")}`),
      h("span", null, `#${d.seed}`),
      d.serial && h("span", { class: "kisten-shim" }, `◆ Nr. ${d.serial} von ${TRUMP_LIMIT}`),
      d.shimmer && !d.serial && h("span", { class: "kisten-shim" }, "✦ Schimmer"),
    ),
    h("div", { class: "kisten-wear", title: "Abnutzung" }, h("i", { style: `left:${Math.min(100, d.wear * 100)}%` })),
  ];
}

export function lootCard(d: SavedDrop): HTMLElement {
  const skin = skinById(d.skin)!;
  return h(
    "div",
    { class: `kisten-card${skin.rarity === TRUMP_RARITY ? " kisten-card-trump" : ""}`, style: rc(skin.rarity) },
    skin.rarity === TRUMP_RARITY && h("span", { class: "kisten-trump-ring" }),
    skin.rarity === TRUMP_RARITY && h("span", { class: "kisten-trump-core" }),
    h("img", { src: itemUrl(skin, { seed: d.seed, wear: d.wear, shimmer: d.shimmer }), alt: "", decoding: "async", loading: "lazy" }),
  );
}

/** Kachel fürs Raster (Beute, Inventar) */
export function lootTile(d: SavedDrop, onClick: () => void, opts: { selected?: boolean; sub?: string } = {}): HTMLElement {
  const skin = skinById(d.skin)!;
  return h(
    "button",
    { type: "button", style: rc(skin.rarity), class: opts.selected ? "kisten-sel" : "", onclick: onClick },
    lootCard(d),
    h("span", null, `${d.serial ? "◆ " : d.shimmer ? "✦ " : ""}${MODELS[skin.model].name}`, h("br"), h("b", null, opts.sub ?? coin(d.value))),
  );
}

/** Item groß im Modal; `actions` z. B. Verkaufen-Knopf */
export function showDrop(d: SavedDrop, extra?: (close: () => void) => (HTMLElement | null | false)[]): void {
  const skin = skinById(d.skin)!;
  let close = () => {};
  close = modal(
    h(
      "div",
      { class: "card stack kisten-modal" },
      h(
        "div",
        { class: "kisten-detail" },
        h(
          "div",
          { class: `kisten-reveal${skin.rarity === TRUMP_RARITY ? " kisten-reveal-trump" : ""}`, style: rc(skin.rarity) },
          skin.rarity === TRUMP_RARITY && h("div", { class: "kisten-trump-title" }, "◆ TRUMPF ◆", h("small", null, `Eine von nur ${TRUMP_LIMIT}`)),
          bigArt(d),
          ...dropInfo(d),
          skin.rarity === TRUMP_RARITY && TRUMP_STORY[skin.id] && h("div", { class: "small", style: "opacity:.85" }, TRUMP_STORY[skin.id]), h("div", { class: "kisten-value" }, coin(d.value))),
      ),
      ...(extra ? extra(() => close()) : []),
      h("button", { class: "btn", onclick: () => close() }, "Schließen"),
    ),
  );
}

export const CONDITION_NAMES = CONDITIONS.map((x) => x.name).join(" · ");
