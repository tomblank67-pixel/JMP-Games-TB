/**
 * „Kistenrausch“ – 🎒 Inventar (Konto) im Browser: Liste, Auswahl, 💰 Schnellverkauf, 🎡 Glücksrad.
 * Alles Wertvolle passiert auf dem Server (Directory: /api/me/kisten/sell, /api/me/kisten/wheel);
 * hier wird nur angezeigt und animiert.
 */
import { confetti, h, injectStyle, modal, replace } from "../../client/dom";
import { post, request } from "../../client/api";
import { getSession } from "../../client/session";
import type { DailyInfo } from "./daily";
import { RARITIES, SAVE_MIN_RARITY, isSavedDrop, isTrump, money, sellValue, type Drop, type SavedDrop } from "./items";
import { WHEEL_MAX_ITEMS, WHEEL_MIN_ITEMS, WHEEL_MIN_STAKE, WHEEL_TIERS, wheelChances } from "./wheel";
import type { Sfx } from "./client-sound";
import { bigArt, coin, dropInfo, lootTile, rarityOf, rc, showDrop } from "./client-ui";

export interface InvItem {
  id: number;
  data: SavedDrop;
  createdAt: number;
}

type WheelResponse = { roll: number; stake: number; rarity: number; drop: Drop; itemId: number } & DailyInfo;

const CSS = `
.kisten-invhead { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-2); flex-wrap: wrap; }
.kisten-invhead h3 { margin: 0; }
.kisten-invbar { position: sticky; bottom: calc(-1 * var(--space-4)); z-index: 2; display: flex; flex-direction: column; gap: var(--space-2);
  padding: var(--space-2) 0; background: var(--surface); border-top: 1px solid var(--border); }
.kisten-invbar .kisten-row { gap: var(--space-2); }
.kisten-invbar .btn { flex: 1; }
.kisten-loot .kisten-sel { box-shadow: inset 0 0 0 3px var(--accent), inset 0 -3px 0 var(--rc); position: relative; }
.kisten-loot .kisten-sel::after { content: "✓"; position: absolute; right: 4px; top: 4px; width: 22px; height: 22px; border-radius: 50%;
  display: grid; place-items: center; background: var(--accent); color: var(--surface); font-weight: 900; font-size: .8rem; }
.kisten-wheelbox { position: relative; width: min(78vw, 300px); aspect-ratio: 1; margin: 0 auto; }
.kisten-wheel { position: absolute; inset: 0; border-radius: 50%; will-change: transform;
  box-shadow: 0 0 0 6px color-mix(in srgb, var(--text) 20%, transparent), 0 10px 30px color-mix(in srgb, black 35%, transparent); }
.kisten-wheel::after { content: ""; position: absolute; inset: 0; border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, color-mix(in srgb, black 18%, transparent) 0deg .6deg, transparent .6deg 15deg); }
.kisten-hub { position: absolute; inset: 34%; border-radius: 50%; display: grid; place-items: center; text-align: center; z-index: 1;
  background: var(--surface); box-shadow: 0 0 0 4px var(--border); font-weight: 900; font-size: .9rem; line-height: 1.15; padding: 4px; }
.kisten-pointer { position: absolute; left: 50%; top: -14px; z-index: 2; transform: translateX(-50%); width: 0; height: 0;
  border: 14px solid transparent; border-top: 26px solid var(--text); filter: drop-shadow(0 2px 2px color-mix(in srgb, black 40%, transparent)); }
.kisten-legend { display: grid; gap: 4px; }
.kisten-legend .kisten-row { font-size: .92rem; }
.kisten-dot { width: 14px; height: 14px; border-radius: 4px; flex: none; background: var(--rc); }
`;

const TROST_CSS = "color-mix(in srgb, var(--fun-5) 30%, var(--surface-2))";
const pct = (p: number) => `${(p * 100).toLocaleString("de-DE", { maximumFractionDigits: p < 0.01 ? 2 : 1 })} %`;

/** Inventar-Speicher im Browser (Kopie der Server-Liste) */
export class Inventory {
  items: InvItem[] | null = null;
  private subs = new Set<() => void>();

  constructor(private onInfo: (info: DailyInfo) => void) {}

  subscribe(fn: () => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  private emit(): void {
    for (const fn of this.subs) fn();
  }

  get count(): number | null {
    return this.items?.length ?? null;
  }

  has(id: number): boolean {
    return !!this.items?.some((i) => i.id === id);
  }

  async load(force = false): Promise<InvItem[] | null> {
    if (!getSession().user) return null;
    if (this.items && !force) return this.items;
    const res = await request<{ items: { id: number; data: unknown; createdAt: number }[] }>("/api/me/items?game=kisten");
    this.items = res.items.filter((i): i is InvItem => isSavedDrop(i.data));
    this.emit();
    return this.items;
  }

  add(id: number, data: SavedDrop): void {
    if (!this.items || !id) return;
    this.items.unshift({ id, data, createdAt: Date.now() });
    this.emit();
  }

  private remove(ids: number[]): void {
    if (!this.items) return;
    const set = new Set(ids);
    this.items = this.items.filter((i) => !set.has(i.id));
  }

  /** Schnellverkauf → Erlös in Cent */
  async sell(ids: number[]): Promise<number> {
    const res = await post<{ sold: number; amount: number } & DailyInfo>("/api/me/kisten/sell", { ids });
    this.remove(ids);
    this.onInfo(res);
    this.emit();
    return res.amount;
  }

  async wheel(ids: number[]): Promise<WheelResponse> {
    const res = await post<WheelResponse>("/api/me/kisten/wheel", { ids });
    this.remove(ids);
    const { id: _id, ...data } = res.drop;
    if (this.items) this.items.unshift({ id: res.itemId, data, createdAt: Date.now() });
    this.onInfo(res);
    this.emit();
    return res;
  }
}

/** Knopf „💰 Verkaufen +X“ (verwandelt sich in „✓ Verkauft“) */
export function sellButton(inv: Inventory, id: number, d: SavedDrop, sfx: Sfx, cls = "btn", after?: () => void): HTMLElement {
  if (isTrump(d.skin)) return h("span", { class: "kisten-note" }, "◆ Unverkäuflich – für immer deins");
  const btn = h("button", { class: `${cls} kisten-sell`, type: "button" }, `💰 Verkaufen +${money(sellValue(d))}`) as HTMLButtonElement;
  btn.onclick = async () => {
    if (rarityOf(d) >= SAVE_MIN_RARITY && !confirm("So ein seltenes Item wirklich verkaufen?")) return;
    btn.disabled = true;
    try {
      const amount = await inv.sell([id]);
      btn.textContent = `✓ Verkauft +${money(amount)}`;
      sfx.vibrate(20);
      after?.();
    } catch (e) {
      btn.disabled = false;
      alert((e as Error).message);
    }
  };
  return btn;
}

/** Das 🎒 Inventar als Modal. onPrize: Glücksrad-Gewinn (z. B. für den Live-Tisch). */
export async function showInventory(inv: Inventory, sfx: Sfx, onPrize?: (d: Drop) => void): Promise<void> {
  injectStyle("kisten-inv", CSS);
  let close = () => {};
  const box = h("div", { class: "card stack kisten-modal" });
  close = modal(box);
  if (!getSession().user) {
    replace(
      box,
      h("h3", { class: "h2" }, "🎒 Dein Inventar"),
      h("p", null, "Mit Konto landet alles aus den Tageskisten und deine Duell-Gewinne dauerhaft hier – zum Sammeln, Verkaufen und fürs 🎡 Glücksrad."),
      h("a", { class: "btn btn-primary", href: "/konto", target: "_blank", rel: "noopener" }, "Konto anlegen / anmelden"),
      h("p", { class: "muted small" }, "Tipp: Nach dem Anmelden diesen Raum neu laden."),
      h("button", { class: "btn", onclick: () => close() }, "Schließen"),
    );
    return;
  }
  replace(box, h("h3", { class: "h2" }, "🎒 Dein Inventar"), h("p", { class: "muted" }, "Lädt …"));
  try {
    await inv.load(true);
  } catch (e) {
    replace(box, h("p", null, (e as Error).message), h("button", { class: "btn", onclick: () => close() }, "Schließen"));
    return;
  }

  let selecting = false;
  let sort: "wert" | "neu" = "wert";
  let limit = 90;
  const selected = new Set<number>();

  const render = () => {
    const all = [...(inv.items ?? [])];
    for (const id of [...selected]) if (!all.some((i) => i.id === id)) selected.delete(id);
    all.sort(sort === "wert" ? (a, b) => b.data.value - a.data.value : (a, b) => b.id - a.id);
    const total = all.reduce((s, i) => s + i.data.value, 0);
    const sel = all.filter((i) => selected.has(i.id));
    const selValue = sel.reduce((s, i) => s + i.data.value, 0);
    const selSell = sel.reduce((s, i) => s + sellValue(i.data), 0);
    const pickWhere = (fn: (i: InvItem) => boolean) => {
      for (const i of all) if (fn(i)) selected.add(i.id);
      render();
    };
    const chip = (label: string, on: boolean, fn: () => void) =>
      h("button", { class: "chip", type: "button", "aria-pressed": String(on), onclick: fn }, label);

    replace(
      box,
      h("div", { class: "kisten-invhead" }, h("h3", { class: "h2" }, "🎒 Dein Inventar"), h("span", { class: "muted small" }, `${all.length} ${all.length === 1 ? "Item" : "Items"} · ${coin(total)}`)),
      !all.length
        ? h("p", { class: "muted" }, "Noch leer. Öffne Tageskisten oder gewinne ein Duell – alles landet hier. 🍀")
        : [
            h(
              "div",
              { class: "kisten-seg" },
              chip("👆 Ansehen", !selecting, () => {
                selecting = false;
                selected.clear();
                render();
              }),
              chip("☑️ Auswählen", selecting, () => {
                selecting = true;
                render();
              }),
              chip(sort === "wert" ? "↓ Wert" : "↓ Neueste", false, () => {
                sort = sort === "wert" ? "neu" : "wert";
                render();
              }),
            ),
            selecting &&
              h(
                "div",
                { class: "kisten-seg" },
                chip("Alle Standard", false, () => pickWhere((i) => rarityOf(i.data) === 0)),
                chip("Alle bis Selten", false, () => pickWhere((i) => rarityOf(i.data) <= 1)),
                chip("Unter 1 🪙", false, () => pickWhere((i) => i.data.value < 100)),
                selected.size > 0 &&
                  chip("✕ Leeren", false, () => {
                    selected.clear();
                    render();
                  }),
              ),
            selecting && h("p", { class: "muted small" }, "Tippe Items an. Verkaufen bringt 90 % vom Wert – oder wirf sie ins 🎡 Glücksrad."),
            h(
              "div",
              { class: "kisten-loot" },
              all.slice(0, limit).map((it) =>
                lootTile(
                  it.data,
                  () => {
                    if (selecting && isTrump(it.data.skin)) detail(it);
                    else if (selecting) {
                      if (selected.has(it.id)) selected.delete(it.id);
                      else selected.add(it.id);
                      render();
                    } else detail(it);
                  },
                  { selected: selected.has(it.id) },
                ),
              ),
            ),
            all.length > limit &&
              h(
                "button",
                {
                  class: "btn btn-ghost",
                  onclick: () => {
                    limit += 120;
                    render();
                  },
                },
                `Mehr zeigen (${all.length - limit} weitere)`,
              ),
          ],
      selecting && selected.size > 0
        ? h(
            "div",
            { class: "kisten-invbar" },
            h("div", { class: "kisten-row" }, h("span", { class: "kisten-pname" }, `${sel.length} ausgewählt`), h("span", { class: "kisten-num" }, coin(selValue))),
            h(
              "div",
              { class: "kisten-row" },
              h(
                "button",
                {
                  class: "btn",
                  onclick: async () => {
                    const rare = sel.filter((i) => rarityOf(i.data) >= SAVE_MIN_RARITY).length;
                    if (!confirm(`${sel.length} Items für ${coin(selSell)} verkaufen?${rare ? `\nDarunter ${rare} Legendär/Mythisch!` : ""}`)) return;
                    try {
                      await inv.sell(sel.map((i) => i.id));
                      sfx.vibrate(30);
                      selected.clear();
                      render();
                    } catch (e) {
                      alert((e as Error).message);
                    }
                  },
                },
                `💰 +${money(selSell)}`,
              ),
              h(
                "button",
                {
                  class: "btn btn-primary",
                  disabled: sel.length < WHEEL_MIN_ITEMS || sel.length > WHEEL_MAX_ITEMS || selValue < WHEEL_MIN_STAKE,
                  onclick: () =>
                    showWheel(inv, sfx, sel, (d) => {
                      selected.clear();
                      render();
                      onPrize?.(d);
                    }),
                },
                sel.length > WHEEL_MAX_ITEMS ? `🎡 max. ${WHEEL_MAX_ITEMS}` : sel.length < WHEEL_MIN_ITEMS ? `🎡 ab ${WHEEL_MIN_ITEMS}` : selValue < WHEEL_MIN_STAKE ? `🎡 ab ${money(WHEEL_MIN_STAKE)}` : "🎡 Glücksrad",
              ),
            ),
          )
        : h("button", { class: "btn", onclick: () => close() }, "Schließen"),
    );
  };

  const detail = (it: InvItem) =>
    showDrop(it.data, (closeD) => [
      h("div", { class: "small center muted" }, `Bekommen am ${new Date(it.createdAt).toLocaleDateString("de-DE")}`),
      sellButton(inv, it.id, it.data, sfx, "btn btn-primary", () => {
        render();
        setTimeout(closeD, 500);
      }),
    ]);

  render();
}

/** Glücksrad: Items einwerfen → Rad drehen → Gewinn */
function showWheel(inv: Inventory, sfx: Sfx, items: InvItem[], onDone: (prize: Drop) => void): void {
  sfx.unlock();
  const stake = items.reduce((s, i) => s + i.data.value, 0);
  const chances = wheelChances(stake);
  const segs = [
    ...WHEEL_TIERS.map((t, i) => ({ label: t.label, p: chances.tiers[i], css: RARITIES[t.rarity].css })),
    { label: "Trostpreis", p: chances.consolation, css: TROST_CSS },
  ];
  let acc = 0;
  const stops = segs.map((s) => {
    const from = acc * 360;
    acc += s.p;
    return `${s.css} ${from.toFixed(3)}deg ${(acc * 360).toFixed(3)}deg`;
  });
  const wheel = h("div", { class: "kisten-wheel", style: `background: conic-gradient(from 0deg, ${stops.join(", ")})` });
  const hub = h("div", { class: "kisten-hub" }, h("div", null, "Einsatz", h("br"), coin(stake)));
  const legend = h(
    "div",
    { class: "kisten-legend" },
    segs.map((s) =>
      h("div", { class: "kisten-row", style: `--rc:${s.css}` }, h("span", { class: "kisten-dot" }), h("span", { class: "kisten-pname" }, s.label), h("span", { class: "kisten-num" }, pct(s.p))),
    ),
  );
  const result = h("div", { class: "stack" });
  let closeW = () => {};
  const spinBtn = h("button", { class: "btn btn-primary btn-lg", type: "button" }, "🎡 Drehen!") as HTMLButtonElement;
  const cancelBtn = h("button", { class: "btn", type: "button", onclick: () => closeW() }, "Abbrechen") as HTMLButtonElement;
  closeW = modal(
    h(
      "div",
      { class: "card stack kisten-modal" },
      h("div", { class: "kisten-invhead" }, h("h3", { class: "h2" }, "🎡 Glücksrad"), h("span", { class: "muted small" }, `${items.length} Items`)),
      h("div", { class: "kisten-wheelbox" }, wheel, hub, h("div", { class: "kisten-pointer" })),
      result,
      legend,
      h("p", { class: "muted small" }, "Gewinne kommen aus der Drachen-Kiste. Mehr Wert eingeworfen = größere Felder. Die eingeworfenen Items sind danach weg."),
      spinBtn,
      cancelBtn,
    ),
  );
  spinBtn.onclick = async () => {
    spinBtn.disabled = true;
    cancelBtn.disabled = true;
    spinBtn.textContent = "Dreht …";
    let res: WheelResponse;
    try {
      res = await inv.wheel(items.map((i) => i.id));
    } catch (e) {
      alert((e as Error).message);
      closeW();
      return;
    }
    sfx.open();
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dur = reduce ? 900 : 6500;
    // Zeiger steht oben (0°) → Rad so weit drehen, dass die Stelle `roll` unter dem Zeiger landet
    const final = 360 * (reduce ? 1 : 7) + (360 - res.roll * 360);
    const t0 = performance.now();
    let lastTick = 0;
    const frame = () => {
      const t = Math.min(1, (performance.now() - t0) / dur);
      const a = final * (1 - Math.pow(1 - t, 4));
      wheel.style.transform = `rotate(${a.toFixed(2)}deg)`;
      const tick = Math.floor(a / 15);
      if (tick !== lastTick) {
        lastTick = tick;
        sfx.tick(t);
      }
      if (t < 1) requestAnimationFrame(frame);
      else finish();
    };
    requestAnimationFrame(frame);
    const finish = () => {
      const r = res.rarity;
      sfx.land();
      setTimeout(() => sfx.reveal(r), 80);
      if (r >= SAVE_MIN_RARITY) setTimeout(() => confetti(r === 4 ? 180 : 100), 250);
      legend.remove();
      replace(
        result,
        h(
          "div",
          { class: "kisten-detail" },
          h(
            "div",
            { class: "kisten-reveal", style: rc(r) },
            h("div", { class: "small", style: "opacity:.8" }, r > 0 ? "🎉 Gewonnen!" : "Trostpreis"),
            bigArt(res.drop, { flash: true }),
            ...dropInfo(res.drop),
            h("div", { class: "kisten-value" }, coin(res.drop.value)),
          ),
        ),
      );
      spinBtn.remove();
      cancelBtn.disabled = false;
      cancelBtn.textContent = "Fertig";
      onDone(res.drop);
    };
  };
}
