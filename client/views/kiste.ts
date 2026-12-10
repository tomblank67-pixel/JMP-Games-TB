/**
 * /kiste – Meme-Kiste: EINE gemeinsame Sammlung für alle mit Konto (für „Unter aller Sau“).
 *   - Memes hochladen (viele auf einmal aus dem Fotoalbum, der Browser verkleinert sie)
 *   - eigene Fragen (mit ___ als Lücke) und Antworten anlegen
 *   - löschen darf jedes Konto (so abgesprochen)
 * Ansehen geht auch ohne Konto; Hochladen/Löschen nur angemeldet.
 */
import {
  BLANK,
  CARD_MAX_LEN,
  MEME_MAX_CHARS,
  MEME_MAX_EDGE,
  type CardKind,
  type KisteCard,
  type KisteList,
  type KisteMeme,
} from "../../shared/kiste";
import { post, request } from "../api";
import { h, injectStyle, modal, replace, toast } from "../dom";
import { getSession, onSession, sessionReady } from "../session";
import { topbar } from "./topbar";

type Tab = "memes" | "q" | "a";

const CSS = `
.kiste-tabs { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.kiste-tabs .chip { cursor: pointer; }
.kiste-tabs .chip[aria-pressed="true"] { background: color-mix(in srgb, var(--fun-1) 16%, var(--surface)); border-color: var(--fun-1); font-weight: 800; }
.kiste-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-2); }
.kiste-thumb { aspect-ratio: 1; padding: 0; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden;
  background: var(--surface-2); cursor: pointer; }
.kiste-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.kiste-upload { position: relative; overflow: hidden; }
.kiste-upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 16px; }
.kiste-big { width: 100%; max-height: 65dvh; object-fit: contain; border-radius: var(--radius); background: var(--surface-2); }
.kiste-card { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-2); padding: var(--space-2) 0;
  border-top: 1px solid var(--border); }
.kiste-card:first-child { border-top: 0; }
.kiste-card span { overflow-wrap: anywhere; }
.kiste-card small { display: block; color: var(--muted); font-size: .75rem; }
.kiste-textarea { width: 100%; min-height: 5.5rem; resize: vertical; }
.kiste-progress { height: 8px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.kiste-progress i { display: block; height: 100%; background: var(--fun-1); transition: width .2s; }
`;

/** Datei → verkleinertes WebP/JPEG als Daten-URL (unter MEME_MAX_CHARS) */
async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    const webp = canvas.toDataURL("image/webp", 0.8).startsWith("data:image/webp");
    const type = webp ? "image/webp" : "image/jpeg";
    let edge = MEME_MAX_EDGE;
    for (let attempt = 0; attempt < 5; attempt++, edge = Math.round(edge * 0.8)) {
      const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      for (const q of [0.82, 0.7, 0.55, 0.4]) {
        const data = canvas.toDataURL(type, q);
        if (data.length <= MEME_MAX_CHARS) return data;
      }
    }
    throw new Error("Bild lässt sich nicht klein genug machen");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function renderKiste(root: HTMLElement): () => void {
  injectStyle("kiste", CSS);
  const bar = topbar({ back: "/", title: "Meme-Kiste" });
  document.title = "Meme-Kiste – MT Games";
  const main = h("main", { class: "page stack-lg" });
  replace(root, bar.el, main);

  let tab: Tab = "memes";
  let list: KisteList | null = null;
  let uploading: { done: number; total: number } | null = null;
  const draft: Record<CardKind, string> = { q: "", a: "" };

  const loggedIn = () => !!getSession().user;

  async function load(): Promise<void> {
    try {
      list = await request<KisteList>("/api/kiste");
    } catch (e) {
      toast((e as Error).message);
      list = { memes: [], cards: [] };
    }
    render();
  }

  async function upload(files: File[]): Promise<void> {
    if (!files.length) return;
    uploading = { done: 0, total: files.length };
    render();
    let ok = 0;
    for (const file of files) {
      try {
        const data = await compress(file);
        await post("/api/kiste/meme", { data });
        ok++;
      } catch (e) {
        toast(`${file.name}: ${(e as Error).message}`);
      }
      uploading.done++;
      render();
    }
    uploading = null;
    toast(ok ? `🎉 ${ok} Meme${ok === 1 ? "" : "s"} in der Kiste` : "Nichts hochgeladen");
    await load();
  }

  function openMeme(m: KisteMeme): void {
    const close = modal(
      h(
        "div",
        { class: "stack" },
        h("img", { class: "kiste-big", src: `/api/kiste/meme/${m.id}`, alt: m.title || "Meme" }),
        h("p", { class: "muted small", style: "margin:0" }, `${m.title ? `${m.title} · ` : ""}von ${m.by}`),
        loggedIn()
          ? h(
              "button",
              {
                class: "btn btn-danger-ghost",
                onclick: async () => {
                  if (!confirm("Meme für alle löschen?")) return;
                  try {
                    await post("/api/kiste/delete", { what: "meme", id: m.id });
                    close();
                    toast("Gelöscht");
                    await load();
                  } catch (e) {
                    toast((e as Error).message);
                  }
                },
              },
              "🗑️ Löschen",
            )
          : null,
        h("button", { class: "btn", onclick: () => close() }, "Schließen"),
      ),
    );
  }

  async function addCard(kind: CardKind, text: string): Promise<void> {
    try {
      await post("/api/kiste/card", { kind, text });
      draft[kind] = "";
      toast("✍️ Karte gespeichert");
      await load();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function deleteCard(c: KisteCard): Promise<void> {
    if (!confirm("Karte für alle löschen?")) return;
    try {
      await post("/api/kiste/delete", { what: "card", id: c.id });
      await load();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  function memesTab(memes: KisteMeme[]): HTMLElement[] {
    const input = h("input", {
      type: "file",
      accept: "image/*",
      multiple: true,
      onchange: (e: Event) => {
        const files = [...((e.target as HTMLInputElement).files ?? [])];
        (e.target as HTMLInputElement).value = "";
        void upload(files);
      },
    });
    return [
      loggedIn()
        ? h(
            "section",
            { class: "card stack" },
            uploading
              ? [
                  h("b", null, `Lade hoch … ${uploading.done}/${uploading.total}`),
                  h(
                    "div",
                    { class: "kiste-progress" },
                    h("i", { style: `width:${Math.round((uploading.done / uploading.total) * 100)}%` }),
                  ),
                ]
              : [
                  h("label", { class: "btn btn-primary btn-lg kiste-upload" }, "📸 Memes hochladen", input),
                  h("p", { class: "muted small", style: "margin:0" }, "Du kannst viele auf einmal aus dem Fotoalbum wählen. Sie werden automatisch verkleinert."),
                ],
          )
        : loginHint(),
      memes.length
        ? h(
            "div",
            { class: "kiste-grid" },
            memes.map((m) =>
              h(
                "button",
                { class: "kiste-thumb", onclick: () => openMeme(m), "aria-label": m.title || "Meme ansehen" },
                h("img", { src: `/api/kiste/meme/${m.id}`, alt: "", loading: "lazy", decoding: "async" }),
              ),
            ),
          )
        : h("p", { class: "muted center" }, "Noch leer. Lad die ersten Memes hoch! 🐷"),
    ];
  }

  function cardsTab(kind: CardKind, cards: KisteCard[]): HTMLElement[] {
    const area = h("textarea", {
      class: "input kiste-textarea",
      maxlength: CARD_MAX_LEN,
      placeholder: kind === "q" ? `z. B. „Was hat Tom im Keller versteckt?“ oder „Ich hasse ${BLANK}.“` : "z. B. „Toms Mutter beim Bauchtanz“",
      oninput: (e: Event) => (draft[kind] = (e.target as HTMLTextAreaElement).value),
    });
    area.value = draft[kind];
    return [
      loggedIn()
        ? h(
            "form",
            {
              class: "card stack",
              onsubmit: (e: Event) => {
                e.preventDefault();
                if (area.value.trim()) void addCard(kind, area.value);
              },
            },
            h("label", { class: "label" }, kind === "q" ? "Neue Frage" : "Neue Antwort"),
            area,
            kind === "q"
              ? h("p", { class: "muted small", style: "margin:0" }, `Schreib ${BLANK} (drei Unterstriche) für eine Lücke, höchstens zwei. Ohne Lücke wird die Antwort darunter gelegt.`)
              : null,
            h("button", { class: "btn btn-primary", type: "submit" }, "Speichern"),
          )
        : loginHint(),
      cards.length
        ? h(
            "section",
            { class: "card" },
            cards.map((c) =>
              h(
                "div",
                { class: "kiste-card" },
                h("span", null, c.text, h("small", null, `von ${c.by}`)),
                loggedIn()
                  ? h("button", { class: "icon-btn small", "aria-label": "Löschen", onclick: () => void deleteCard(c) }, "✕")
                  : null,
              ),
            ),
          )
        : h("p", { class: "muted center" }, "Noch keine eigenen Karten."),
    ];
  }

  function loginHint(): HTMLElement {
    return h(
      "section",
      { class: "card stack" },
      h("p", { style: "margin:0" }, "Zum Hochladen und Löschen brauchst du ein Konto."),
      h("a", { class: "btn btn-primary", href: "/konto?weiter=/kiste", "data-link": true }, "Anmelden"),
    );
  }

  function render(): void {
    if (!list) {
      replace(main, h("p", { class: "muted center" }, "Lade…"));
      return;
    }
    const qs = list.cards.filter((c) => c.kind === "q");
    const as = list.cards.filter((c) => c.kind === "a");
    const tabBtn = (id: Tab, label: string) =>
      h("button", { class: "chip", "aria-pressed": String(tab === id), onclick: () => ((tab = id), render()) }, label);
    replace(
      main,
      h(
        "section",
        { class: "card stack" },
        h("h1", { class: "h2", style: "margin:0" }, "📦 Meme-Kiste"),
        h(
          "p",
          { class: "muted small", style: "margin:0" },
          "Eine gemeinsame Kiste für alle mit Konto. Alles hier landet bei 🐷 Unter aller Sau im Spiel. Jeder kann hinzufügen und löschen.",
        ),
      ),
      h(
        "div",
        { class: "kiste-tabs" },
        tabBtn("memes", `🖼️ Memes (${list.memes.length})`),
        tabBtn("q", `❓ Fragen (${qs.length})`),
        tabBtn("a", `💬 Antworten (${as.length})`),
      ),
      tab === "memes" ? memesTab(list.memes) : tab === "q" ? cardsTab("q", qs) : cardsTab("a", as),
    );
  }

  render();
  void sessionReady().then(load);
  const off = onSession(() => render());
  return () => {
    off();
    bar.dispose();
  };
}
