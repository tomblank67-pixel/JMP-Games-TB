/**
 * „Kistenrausch“ – 📖 Sammelalbum im Browser.
 *
 * Übersicht: Gesamtfortschritt, eine Zeile pro Kiste (Fortschritt, Belohnung, 🏅), ◆ Trumpf-Seite,
 * Meistersammler-Belohnung. Kisten-Seite: Sticker-Plätze nach Seltenheit – Gefundenes in Farbe,
 * Fehlendes als dunkler Schatten (Modell erkennbar, Name „???“), ★ Mythisch als Bonus-Seite.
 * Belohnungen holt der Server ab (POST /api/me/kisten/album/claim) – hier nur Anzeige + Jubel.
 * „NEU“-Sticker: was seit dem letzten Blick ins Album dazukam (localStorage, nur Deko).
 */
import { confetti, h, injectStyle, modal, replace, toast } from "../../client/dom";
import { post, request } from "../../client/api";
import { getSession } from "../../client/session";
import type { DailyInfo } from "./daily";
import { caseUrl, previewUrl } from "./client-art";
import type { Sfx } from "./client-sound";
import { coin, rc } from "./client-ui";
import {
  ALBUM_ALL,
  ALBUM_TOTAL,
  MYTHIC_TOTAL,
  albumBonus,
  albumHave,
  albumSet,
  allComplete,
  caseComplete,
  claimable,
  mythicSet,
  type AlbumSummary,
} from "./album";
import { CASES, MODELS, RARITIES, TRUMPS, TRUMP_RARITY, caseById, caseContents, type CaseId, type Skin } from "./items";

const CSS = `
.kisten-al { display: flex; flex-direction: column; gap: var(--space-3); }
.kisten-al-hero { position: relative; overflow: hidden; border-radius: var(--radius); padding: var(--space-3); color: white;
  background: radial-gradient(circle at 15% 0%, color-mix(in srgb, var(--fun-3) 35%, transparent), transparent 60%),
    linear-gradient(160deg, color-mix(in srgb, var(--fun-6) 45%, black), color-mix(in srgb, var(--fun-5) 25%, black)); }
.kisten-al-hero h3 { margin: 0; font-size: 1.2rem; display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-2); }
.kisten-al-hero h3 b { font-size: 1.6rem; font-variant-numeric: tabular-nums; }
.kisten-al-hero h3 small { font-size: .9rem; opacity: .7; }
.kisten-al-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: var(--space-2); }
.kisten-al-chips span { font-size: .78rem; font-weight: 800; padding: 2px 10px; border-radius: 999px; background: color-mix(in srgb, white 14%, transparent); }
.kisten-al-bar { height: 10px; border-radius: 999px; overflow: hidden; margin-top: 6px; background: color-mix(in srgb, var(--text) 14%, transparent); }
.kisten-al-hero .kisten-al-bar { background: color-mix(in srgb, white 18%, transparent); }
.kisten-al-bar i { display: block; height: 100%; border-radius: inherit; transform-origin: left;
  background: linear-gradient(90deg, var(--fun-5), var(--fun-6), var(--fun-1), var(--fun-3)); animation: kisten-al-grow .9s cubic-bezier(.2, .8, .3, 1) both; }
.kisten-al-done .kisten-al-bar i, .kisten-al-bar.kisten-al-full i { background: linear-gradient(90deg, var(--fun-3), var(--fun-2)); }
@keyframes kisten-al-grow { from { transform: scaleX(0); } }

.kisten-al-list { display: flex; flex-direction: column; gap: 8px; }
.kisten-al-case { all: unset; box-sizing: border-box; cursor: pointer; display: grid; grid-template-columns: 58px 1fr auto; align-items: center; gap: var(--space-2);
  padding: 8px 10px 8px 6px; border-radius: var(--radius); background: var(--surface-2); border: 2px solid transparent; position: relative; min-height: var(--tap); }
.kisten-al-case:focus-visible { outline: 3px solid var(--accent); }
.kisten-al-case img { width: 58px; display: block; }
.kisten-al-case b { display: block; font-size: .95rem; }
.kisten-al-case small { display: block; font-size: .78rem; color: var(--muted); }
.kisten-al-case .kisten-al-num { font-weight: 900; font-variant-numeric: tabular-nums; text-align: right; line-height: 1.15; }
.kisten-al-case .kisten-al-num em { display: block; font-style: normal; font-size: .72rem; color: var(--fun-3); font-weight: 800; }
.kisten-al-case.kisten-al-done { border-color: var(--fun-3); background: color-mix(in srgb, var(--fun-3) 12%, var(--surface-2)); }
.kisten-al-medal { position: absolute; left: 34px; top: 2px; font-size: 1.4rem; filter: drop-shadow(0 2px 2px color-mix(in srgb, black 40%, transparent)); }
.kisten-al-claim { all: unset; box-sizing: border-box; cursor: pointer; grid-column: 1 / -1; text-align: center; font-weight: 900; padding: 10px; min-height: 44px;
  border-radius: 999px; color: black; background: linear-gradient(180deg, color-mix(in srgb, var(--fun-3) 70%, white), var(--fun-2));
  box-shadow: 0 0 0 0 color-mix(in srgb, var(--fun-3) 70%, transparent); animation: kisten-al-pulse 1.4s ease-out infinite; }
.kisten-al-claim:disabled { opacity: .6; animation: none; }
@keyframes kisten-al-pulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--fun-3) 70%, transparent); } 100% { box-shadow: 0 0 0 14px transparent; } }
.kisten-al-stamp { position: absolute; right: 10px; top: 50%; pointer-events: none; font-weight: 900; font-size: .9rem; letter-spacing: .12em; color: var(--fun-1);
  border: 3px solid var(--fun-1); border-radius: 8px; padding: 2px 8px; transform: translateY(-50%) rotate(-12deg); opacity: .9;
  animation: kisten-al-stamp .45s cubic-bezier(.3, 1.6, .5, 1) both; background: color-mix(in srgb, var(--surface) 70%, transparent); }
@keyframes kisten-al-stamp { from { opacity: 0; transform: translateY(-50%) rotate(-12deg) scale(2.6); } }

.kisten-al-back { all: unset; cursor: pointer; font-weight: 800; color: var(--accent); min-height: 40px; display: inline-flex; align-items: center; }
.kisten-al-head { display: grid; grid-template-columns: 84px 1fr; gap: var(--space-3); align-items: center; }
.kisten-al-head img { width: 84px; display: block; }
.kisten-al-head h3 { margin: 0; }
.kisten-al-reward { font-size: .85rem; font-weight: 800; margin-top: 6px; }
.kisten-al-sec { display: flex; justify-content: space-between; align-items: baseline; margin: var(--space-2) 0 6px; color: var(--rc); font-weight: 900; }
.kisten-al-sec small { color: var(--muted); font-weight: 700; }
.kisten-al-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(98px, 1fr)); gap: 8px; }
.kisten-al-grid.kisten-al-mini { grid-template-columns: repeat(4, 1fr); gap: 5px; }
.kisten-al-slot { all: unset; box-sizing: border-box; cursor: pointer; position: relative; display: flex; flex-direction: column; border-radius: 10px; overflow: hidden;
  background: color-mix(in srgb, var(--rc) 12%, var(--surface-2)); box-shadow: inset 0 -3px 0 var(--rc); }
.kisten-al-slot:focus-visible { outline: 3px solid var(--accent); }
.kisten-al-pic { aspect-ratio: 2 / 1.15; display: grid; place-items: center;
  background: radial-gradient(circle at 50% 35%, color-mix(in srgb, var(--rc) 50%, black), color-mix(in srgb, var(--rc) 14%, black) 75%); }
.kisten-al-pic img { width: 94%; pointer-events: none; }
.kisten-al-slot span { font-size: .68rem; line-height: 1.2; padding: 3px 6px 6px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.kisten-al-slot .kisten-al-no { position: absolute; left: 5px; top: 4px; font-size: .62rem; font-weight: 900; color: white; opacity: .75; font-variant-numeric: tabular-nums; }
.kisten-al-miss { background: var(--surface-2); box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--rc) 35%, transparent); }
.kisten-al-miss .kisten-al-pic { background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--text) 6%, transparent) 0 6px, transparent 6px 12px); }
.kisten-al-miss .kisten-al-pic img { filter: brightness(0); opacity: .28; }
.kisten-al-miss span { color: var(--muted); }
.kisten-al-miss .kisten-al-no { color: var(--muted); }
.kisten-al-q { font-style: normal; font-size: 1.3rem; font-weight: 900; color: color-mix(in srgb, var(--rc) 70%, var(--muted)); }
.kisten-al-new { position: absolute; right: 4px; top: 4px; font-size: .6rem; font-weight: 900; letter-spacing: .06em; padding: 1px 6px; border-radius: 999px;
  color: black; background: var(--fun-3); transform: rotate(6deg); box-shadow: 0 1px 4px color-mix(in srgb, black 40%, transparent); }
.kisten-al-mini .kisten-al-slot span { display: none; }
.kisten-al-row-label { font-size: .75rem; font-weight: 800; margin: 6px 0 3px; color: var(--muted); }
.kisten-al-master { border-radius: var(--radius); padding: var(--space-3); text-align: center; border: 2px dashed color-mix(in srgb, var(--fun-3) 60%, transparent);
  background: color-mix(in srgb, var(--fun-3) 8%, var(--surface-2)); }
.kisten-al-master.kisten-al-done { border-style: solid; background: color-mix(in srgb, var(--fun-3) 22%, var(--surface-2)); }
.kisten-al-master b { display: block; font-size: 1.05rem; }

.kisten-pick-al { position: absolute; left: 3px; top: 3px; font-style: normal; font-size: .62rem; font-weight: 900; padding: 0 5px; border-radius: 999px;
  background: color-mix(in srgb, black 55%, transparent); color: white; font-variant-numeric: tabular-nums; }
.kisten-pick-al.kisten-pick-al-done { background: var(--fun-3); color: black; }
.kisten-iconbtn { position: relative; }
.kisten-al-dot { position: absolute; right: 2px; top: 2px; min-width: 16px; height: 16px; border-radius: 999px; font-size: .62rem; font-weight: 900; display: grid; place-items: center;
  background: var(--danger); color: white; padding: 0 3px; }
.kisten-al-fresh { display: inline-flex; align-items: center; gap: 6px; font-size: .82rem; font-weight: 900; color: black; padding: 3px 12px; border-radius: 999px;
  background: var(--fun-3); animation: kisten-al-pop .5s cubic-bezier(.3, 1.6, .5, 1) .35s both; }
@keyframes kisten-al-pop { from { opacity: 0; transform: scale(2) rotate(-8deg); } }
.kisten-al-go { all: unset; cursor: pointer; font-size: .85rem; font-weight: 900; color: var(--fun-3); text-decoration: underline; min-height: 32px; }

@media (prefers-reduced-motion: reduce) {
  .kisten-al-bar i, .kisten-al-claim, .kisten-al-stamp, .kisten-al-fresh { animation: none !important; }
}
`;

/** CSS früh laden – Abzeichen in der Kisten-Auswahl und „NEU im Album“ brauchen es schon vor dem ersten Öffnen */
export function albumStyle(): void {
  injectStyle("kisten-album", CSS);
}

// ------------------------------------------------------------------ Helfer

const SEEN_KEY = "kisten-album-seen";
function loadSeen(): Set<string> | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    return raw ? new Set(JSON.parse(raw) as string[]) : null;
  } catch {
    return null;
  }
}
function storeSeen(ids: string[]): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(ids));
  } catch {
    /* egal */
  }
}

const bar = (have: number, total: number) =>
  h("div", { class: `kisten-al-bar${have >= total ? " kisten-al-full" : ""}` }, h("i", { style: `width:${Math.min(100, (have / Math.max(1, total)) * 100).toFixed(1)}%` }));

/** Chance eines bestimmten Skins pro geöffneter Kiste */
function skinChance(s: Skin): number {
  const pool = caseContents(s.case)[s.rarity]?.length ?? 1;
  return RARITIES[s.rarity].chance / pool;
}
const pct = (p: number) => `${(p * 100).toLocaleString("de-DE", { maximumFractionDigits: p < 0.001 ? 3 : 2 })} %`;

/** Kurztext für die Kisten-Auswahl: „9/14“, „🎁“ oder „🏅“ */
export function albumBadge(a: AlbumSummary | undefined, id: CaseId): { text: string; done: boolean } | null {
  if (!a) return null;
  if (caseComplete(a, id)) return { text: a.claimed.includes(id) ? "🏅" : "🎁", done: true };
  return { text: `${a.have[id] ?? 0}/${albumSet(id).length}`, done: false };
}

/** Zeile unter dem Gewinn, wenn der Skin neu im Album ist */
export function freshNote(a: AlbumSummary, s: Skin, onOpen: (c: CaseId) => void): HTMLElement {
  const isCase = s.rarity <= 3;
  const text =
    s.rarity === TRUMP_RARITY
      ? `◆ ${a.trumps}/${TRUMPS.length}`
      : isCase
        ? `${a.have[s.case] ?? 0}/${albumSet(s.case).length}`
        : `★ ${a.mythic[s.case] ?? 0}/${mythicSet(s.case).length}`;
  const complete = isCase && caseComplete(a, s.case) && !a.claimed.includes(s.case);
  return h(
    "div",
    { class: "stack", style: "align-items:center;gap:2px" },
    h("span", { class: "kisten-al-fresh" }, "📖 NEU im Album", h("span", { style: "opacity:.75" }, text)),
    complete && h("button", { class: "kisten-al-go", type: "button", onclick: () => onOpen(s.case) }, `🎁 Kiste komplett! ${coin(albumBonus(s.case))} abholen`),
  );
}

/** Karte unter der Bühne: Fortschritt + Knopf */
export function albumCard(a: AlbumSummary | undefined, onOpen: () => void): HTMLElement {
  if (!getSession().user) return h("p", { class: "muted small" }, "Mit Konto füllst du dein 📖 Sammelalbum – volle Kisten bringen Münzen.");
  if (!a) return h("p", { class: "muted small" }, "Lädt …");
  const have = albumHave(a);
  const open = claimable(a).length;
  const done = CASES.filter((c) => caseComplete(a, c.id)).length;
  return h(
    "div",
    { class: "stack" },
    h("div", { class: "kisten-row" }, h("span", { class: "kisten-pname" }, `${have} / ${ALBUM_TOTAL} Skins`), h("span", { class: "muted small" }, `🏅 ${done}/${CASES.length} Kisten`)),
    bar(have, ALBUM_TOTAL),
    h("button", { class: open ? "btn btn-primary" : "btn", onclick: onOpen }, open ? `🎁 ${open} ${open === 1 ? "Belohnung" : "Belohnungen"} abholen` : "📖 Album öffnen"),
  );
}

// ------------------------------------------------------------------ Album-Fenster

type AlbumResponse = { skins: string[] } & DailyInfo;
type ClaimResponse = { reward: string; amount: number } & DailyInfo;

let openAlbum: (() => void) | null = null;

/** Beim Verlassen des Raums */
export function closeAlbum(): void {
  openAlbum?.();
}

/** Album öffnen (optional direkt auf einer Kisten-Seite). `onInfo` bekommt neue Kontostände. */
export function showAlbum(sfx: Sfx, onInfo: (info: DailyInfo) => void, startCase?: CaseId): void {
  if (openAlbum) return;
  if (!getSession().user) {
    toast("Das Sammelalbum gibt's mit Konto");
    return;
  }
  albumStyle();
  const body = h("div", { class: "kisten-al" }, h("p", { class: "muted center" }, "Album wird geladen …"));
  const card = h("div", { class: "card stack kisten-modal" }, body, h("button", { class: "btn", onclick: () => close() }, "Schließen"));
  const closeModal = modal(card);
  const close = () => {
    openAlbum = null;
    closeModal();
    // Alles Gesehene gilt ab jetzt nicht mehr als „NEU“
    if (owned) storeSeen([...owned]);
  };
  openAlbum = close;
  // Schließen per Hintergrund/Escape räumt ebenfalls auf
  const watch = new MutationObserver(() => {
    if (!card.isConnected) {
      watch.disconnect();
      if (openAlbum === close) {
        openAlbum = null;
        if (owned) storeSeen([...owned]);
      }
    }
  });
  watch.observe(document.body, { childList: true });

  let owned: Set<string> | null = null;
  let seen: Set<string> | null = null;
  let album: AlbumSummary | null = null;
  let page: CaseId | null = startCase ?? null;
  let stampFor: string | null = null;

  const isNew = (id: string) => !!seen && !seen.has(id);

  request<AlbumResponse>("/api/me/kisten/album")
    .then((res) => {
      owned = new Set(res.skins);
      album = res.album;
      // Erster Besuch: nichts als „NEU“ markieren (sonst leuchtet alles)
      seen = loadSeen() ?? new Set(res.skins);
      onInfo(res);
      render();
    })
    .catch((e: Error) => replace(body, h("p", { class: "center" }, e.message)));

  function render(): void {
    if (!album || !owned) return;
    const scroller = card;
    const keep = scroller.scrollTop;
    if (page) replace(body, ...casePage(page));
    else replace(body, ...overview());
    scroller.scrollTop = page ? 0 : keep;
  }

  function claimBtn(reward: string, label: string): HTMLElement {
    const b = h("button", { class: "kisten-al-claim", type: "button" }, label) as HTMLButtonElement;
    b.onclick = (e) => {
      e.stopPropagation();
      b.disabled = true;
      sfx.unlock();
      post<ClaimResponse>("/api/me/kisten/album/claim", { reward })
        .then((res) => {
          album = res.album;
          onInfo(res);
          stampFor = reward;
          sfx.stamp();
          confetti(reward === ALBUM_ALL ? 260 : 150);
          toast(`+${coin(res.amount)} aufs Sparkonto 💰`);
          render();
          stampFor = null;
        })
        .catch((err: Error) => {
          b.disabled = false;
          toast(err.message);
        });
    };
    return b;
  }

  function overview(): (HTMLElement | false)[] {
    const a = album!;
    const have = albumHave(a);
    const doneCases = CASES.filter((c) => caseComplete(a, c.id)).length;
    const mythic = CASES.reduce((n, c) => n + (a.mythic[c.id] ?? 0), 0);
    const all = allComplete(a);
    const masterClaimed = a.claimed.includes(ALBUM_ALL);
    return [
      h(
        "div",
        { class: "kisten-al-hero" },
        h("h3", null, h("span", null, "📖 Sammelalbum"), h("span", null, h("b", null, String(have)), h("small", null, ` / ${ALBUM_TOTAL}`))),
        bar(have, ALBUM_TOTAL),
        h(
          "div",
          { class: "kisten-al-chips" },
          h("span", null, `🏅 ${doneCases}/${CASES.length} Kisten`),
          h("span", null, `★ ${mythic}/${MYTHIC_TOTAL}`),
          h("span", null, `◆ ${a.trumps}/${TRUMPS.length}`),
        ),
      ),
      h("p", { class: "muted small", style: "margin:0" }, "Jeder Skin zählt, sobald du ihn einmal hattest – auch wenn du ihn verkaufst. Volle Kiste = Münzen aufs Sparkonto."),
      h(
        "div",
        { class: "kisten-al-list" },
        CASES.map((c) => {
          const n = a.have[c.id] ?? 0;
          const total = albumSet(c.id).length;
          const done = n >= total;
          const claimed = a.claimed.includes(c.id);
          const newHere = [...albumSet(c.id), ...mythicSet(c.id)].some((s) => owned!.has(s.id) && isNew(s.id));
          return h(
            "div",
            {
              class: `kisten-al-case${done ? " kisten-al-done" : ""}`,
              role: "button",
              tabindex: "0",
              "aria-label": `${c.name}: ${n} von ${total}`,
              onclick: () => go(c.id),
              onkeydown: (e: KeyboardEvent) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), go(c.id)),
            },
            h("img", { src: caseUrl(c.id), alt: "" }),
            done && claimed && h("span", { class: "kisten-al-medal" }, "🏅"),
            h(
              "div",
              null,
              h("b", null, c.name.replace("-Kiste", ""), newHere ? h("span", { class: "kisten-al-new", style: "position:static;margin-left:6px;display:inline-block" }, "NEU") : null),
              bar(n, total),
              h("small", null, done ? (claimed ? "Komplett · Belohnung abgeholt" : "Komplett!") : `Komplett: +${coin(albumBonus(c.id))}`),
            ),
            h("div", { class: "kisten-al-num" }, `${n}/${total}`, (a.mythic[c.id] ?? 0) > 0 ? h("em", null, `★ ${a.mythic[c.id]}`) : null),
            done && !claimed && claimBtn(c.id, `🎁 ${coin(albumBonus(c.id))} abholen`),
            stampFor === c.id && h("span", { class: "kisten-al-stamp" }, "KOMPLETT"),
          );
        }),
      ),
      h("div", { class: "kisten-al-sec", style: rc(TRUMP_RARITY) }, h("span", null, "◆ Trumpf"), h("small", null, `${a.trumps}/${TRUMPS.length} · je nur 3× auf dem Server`)),
      h("div", { class: "kisten-al-grid" }, TRUMPS.map((s) => slot(s, null))),
      h(
        "div",
        { class: `kisten-al-master${all ? " kisten-al-done" : ""}`, style: "position:relative" },
        h("b", null, masterClaimed ? "👑 Meistersammler" : "👑 Meistersammler werden"),
        h("div", { class: "small muted" }, masterClaimed ? "Alle Kisten komplett. Respekt!" : `Alle ${CASES.length} Kisten komplett → +${coin(albumBonus(ALBUM_ALL))}`),
        h("div", { style: "margin-top:8px" }, bar(doneCases, CASES.length)),
        all && !masterClaimed && h("div", { style: "margin-top:8px;display:grid" }, claimBtn(ALBUM_ALL, `👑 ${coin(albumBonus(ALBUM_ALL))} abholen`)),
        stampFor === ALBUM_ALL && h("span", { class: "kisten-al-stamp" }, "MEISTER"),
      ),
    ];
  }

  function go(id: CaseId | null): void {
    page = id;
    render();
  }

  /** Ein Sticker-Platz. `no` = Nummer auf der Seite (null = ohne) */
  function slot(s: Skin, no: number | null): HTMLElement {
    const have = owned!.has(s.id);
    const model = MODELS[s.model].name;
    const mystery = !have && s.rarity >= 4;
    const el = h(
      "button",
      {
        class: `kisten-al-slot${have ? "" : " kisten-al-miss"}`,
        type: "button",
        style: rc(s.rarity),
        "aria-label": have ? `${model} | ${s.name}` : "Noch nicht gefunden",
        onclick: () => {
          if (have) toast(`${model} | ${s.name} · ${RARITIES[s.rarity].name}`);
          else if (s.rarity === TRUMP_RARITY) toast("◆ Noch nicht gefunden · 1 : 50.000 pro Tageskiste");
          else toast(`Noch nicht gefunden · Chance pro Kiste ${pct(skinChance(s))}`);
        },
      },
      h(
        "div",
        { class: "kisten-al-pic" },
        mystery ? h("i", { class: "kisten-al-q" }, s.rarity === TRUMP_RARITY ? "◆" : "★") : h("img", { src: previewUrl(s), alt: "", decoding: "async", loading: "lazy" }),
      ),
      h("span", null, have ? (s.rarity >= 4 ? s.name : `${model} | ${s.name}`) : s.rarity >= 4 ? "???" : `${model} | ???`),
      no !== null && h("b", { class: "kisten-al-no" }, `Nr. ${String(no).padStart(2, "0")}`),
      have && isNew(s.id) && h("b", { class: "kisten-al-new" }, "NEU"),
    );
    return el;
  }

  function casePage(id: CaseId): (HTMLElement | false | null)[] {
    const a = album!;
    const c = caseById(id)!;
    const set = albumSet(id);
    const n = a.have[id] ?? 0;
    const done = n >= set.length;
    const claimed = a.claimed.includes(id);
    // Nummern wie im Sticker-Album: Standard zuerst; angezeigt wird Legendär oben
    const numberOf = new Map(set.map((s, i) => [s.id, i + 1]));
    const sections: HTMLElement[] = [];
    for (let r = 3; r >= 0; r--) {
      const skins = set.filter((s) => s.rarity === r);
      const got = skins.filter((s) => owned!.has(s.id)).length;
      sections.push(
        h("div", { class: "kisten-al-sec", style: rc(r) }, h("span", null, RARITIES[r].name), h("small", null, `${got}/${skins.length}`)),
        h("div", { class: "kisten-al-grid" }, skins.map((s) => slot(s, numberOf.get(s.id) ?? null))),
      );
    }
    // ★ Mythisch: je Gold-Muster eine Reihe mit allen Modellen
    const gold = mythicSet(id);
    const patterns = [...new Set(gold.map((s) => s.name))];
    const gotGold = gold.filter((s) => owned!.has(s.id)).length;
    const mythic = h(
      "div",
      null,
      h("div", { class: "kisten-al-sec", style: rc(4) }, h("span", null, "★ Mythisch · Bonus-Seite"), h("small", null, `${gotGold}/${gold.length}`)),
      ...patterns.map((p) =>
        h(
          "div",
          null,
          h("div", { class: "kisten-al-row-label" }, `★ ${p}`),
          h("div", { class: "kisten-al-grid kisten-al-mini" }, gold.filter((s) => s.name === p).map((s) => slot(s, null))),
        ),
      ),
    );
    return [
      h("button", { class: "kisten-al-back", type: "button", onclick: () => go(null) }, "‹ Alle Kisten"),
      h(
        "div",
        { class: `kisten-al-head${done ? " kisten-al-done" : ""}`, style: "position:relative" },
        h("img", { src: caseUrl(id), alt: "" }),
        h(
          "div",
          null,
          h("h3", null, c.name),
          h("div", { class: "kisten-row", style: "justify-content:space-between" }, h("span", { class: "muted small" }, done ? "Komplett! 🏅" : "Gesammelt"), h("b", null, `${n}/${set.length}`)),
          bar(n, set.length),
          h(
            "div",
            { class: "kisten-al-reward" },
            done ? (claimed ? `🏅 Belohnung abgeholt (+${coin(albumBonus(id))})` : "") : `🎁 Komplett: +${coin(albumBonus(id))} aufs Sparkonto`,
          ),
        ),
        stampFor === id && h("span", { class: "kisten-al-stamp" }, "KOMPLETT"),
      ),
      done && !claimed && h("div", { style: "display:grid" }, claimBtn(id, `🎁 ${coin(albumBonus(id))} abholen`)),
      ...sections,
      mythic,
      h("p", { class: "muted small" }, "Tipp auf einen leeren Platz zeigt die Chance pro Kiste."),
    ];
  }
}
