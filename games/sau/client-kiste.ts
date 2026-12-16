/**
 * „Unter aller Sau“ – Meme-Kiste IM Spiel (Vollbild-Ebene über dem Spiel).
 *   - EINE gemeinsame Sammlung für alle Konten (Tabellen kiste_memes/kiste_cards, Directory)
 *   - Memes hochladen (viele auf einmal aus dem Fotoalbum, der Browser verkleinert sie)
 *   - eigene Fragen (mit ___ als Lücke) und Antworten anlegen
 *   - löschen darf jedes Konto (so abgesprochen); Ansehen geht auch als Gast
 * Nach jeder Änderung ruft die Ebene `onChange` → der Host lädt seinen Pool neu.
 * Die Ebene hängt an document.body (nicht im Spiel-Element, das per overflow/isolation
 * beschnitten ist) und trägt selbst die Klasse `sau`, damit der Kaschemmen-Look greift.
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
import { post, request } from "../../client/api";
import { h, replace } from "../../client/dom";
import { getSession, onSession } from "../../client/session";

type Tab = "memes" | "q" | "a";

export const KISTE_CSS = `
.sau.sau-kiste { position: fixed; inset: 0; z-index: 60; display: block; border-radius: 0; overflow-y: auto;
  overscroll-behavior: contain; padding: calc(var(--space-3) + env(safe-area-inset-top)) var(--space-3)
  calc(var(--space-5) + env(safe-area-inset-bottom)); }
.sau-kiste-in { max-width: var(--max-width); margin: 0 auto; display: grid; gap: var(--space-3); }
.sau-kiste-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-2); }
.sau-kiste-head h2 { margin: 0; font-size: 1.35rem; white-space: nowrap; }
.sau-kiste-tabs { display: flex; gap: var(--space-2); flex-wrap: wrap; }
.sau-kiste-tabs .chip { cursor: pointer; }
.sau-kiste-tabs .chip[aria-pressed="true"] { border-color: var(--sau-pink); color: var(--sau-pink); font-weight: 800;
  box-shadow: 0 0 10px color-mix(in srgb, var(--sau-hot) 40%, transparent); }
.sau-kiste-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-2); }
.sau-kiste-thumb { aspect-ratio: 1; padding: 0; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden;
  background: var(--surface-2); cursor: pointer; }
.sau-kiste-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.sau-kiste-upload { position: relative; overflow: hidden; }
.sau-kiste-upload input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 16px; }
.sau-kiste-big { width: 100%; max-height: 65dvh; object-fit: contain; border-radius: var(--radius); background: var(--surface-2); }
.sau-kiste-card { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-2); padding: var(--space-2) 0;
  border-top: 1px solid var(--border); }
.sau-kiste-card:first-child { border-top: 0; }
.sau-kiste-card span { overflow-wrap: anywhere; }
.sau-kiste-card small { display: block; color: var(--muted); font-size: .75rem; }
.sau-kiste-textarea { width: 100%; min-height: 5.5rem; resize: vertical; }
.sau-kiste-progress { height: 8px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
.sau-kiste-progress i { display: block; height: 100%; background: var(--sau-hot); box-shadow: 0 0 10px var(--sau-hot); transition: width .2s; }
@media (prefers-reduced-motion: reduce) { .sau-kiste-progress i { transition: none; } }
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

/** Öffnet die Kiste als Vollbild-Ebene; Rückgabe schließt sie wieder. */
export function openKiste(opts: { toast: (text: string) => void; onChange: () => void; onClose?: () => void }): () => void {
  const { toast, onChange } = opts;
  const sheet = h("div", { class: "sau sau-kiste", role: "dialog", "aria-modal": "true", "aria-label": "Meme-Kiste" });
  const inner = h("div", { class: "sau-kiste-in" });
  sheet.append(inner);
  document.body.append(sheet);

  let tab: Tab = "memes";
  let list: KisteList | null = null;
  let uploading: { done: number; total: number } | null = null;
  let detail: KisteMeme | null = null;
  let closed = false;
  const draft: Record<CardKind, string> = { q: "", a: "" };

  const loggedIn = () => !!getSession().user;

  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (detail) {
      detail = null;
      render();
    } else close();
  };
  document.addEventListener("keydown", onKey);
  const offSession = onSession(() => render());

  function close(): void {
    if (closed) return;
    closed = true;
    sheet.remove();
    document.removeEventListener("keydown", onKey);
    offSession();
    opts.onClose?.();
  }

  async function load(): Promise<void> {
    try {
      list = await request<KisteList>("/api/kiste");
    } catch (e) {
      toast((e as Error).message);
      list = list ?? { memes: [], cards: [] };
    }
    render();
  }

  async function changed(): Promise<void> {
    onChange();
    await load();
  }

  async function upload(files: File[]): Promise<void> {
    if (!files.length) return;
    uploading = { done: 0, total: files.length };
    render();
    let ok = 0;
    for (const file of files) {
      if (closed) break;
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
    if (ok) await changed();
    else render();
  }

  async function deleteMeme(m: KisteMeme): Promise<void> {
    if (!confirm("Meme für alle löschen?")) return;
    try {
      await post("/api/kiste/delete", { what: "meme", id: m.id });
      detail = null;
      toast("Gelöscht");
      await changed();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function addCard(kind: CardKind, text: string): Promise<void> {
    try {
      await post("/api/kiste/card", { kind, text });
      draft[kind] = "";
      toast("✍️ Karte gespeichert");
      await changed();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  async function deleteCard(c: KisteCard): Promise<void> {
    if (!confirm("Karte für alle löschen?")) return;
    try {
      await post("/api/kiste/delete", { what: "card", id: c.id });
      await changed();
    } catch (e) {
      toast((e as Error).message);
    }
  }

  function loginHint(): HTMLElement {
    const back = encodeURIComponent(location.pathname);
    return h(
      "section",
      { class: "card stack" },
      h("p", { style: "margin:0" }, "Zum Hochladen und Löschen brauchst du ein Konto. Danach kommst du hierher zurück."),
      h("a", { class: "btn btn-primary", href: `/konto?weiter=${back}`, "data-link": true }, "Anmelden"),
    );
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
                    { class: "sau-kiste-progress" },
                    h("i", { style: `width:${Math.round((uploading.done / uploading.total) * 100)}%` }),
                  ),
                ]
              : [
                  h("label", { class: "btn btn-primary btn-lg sau-kiste-upload" }, "📸 Memes hochladen", input),
                  h("p", { class: "muted small", style: "margin:0" }, "Du kannst viele auf einmal aus dem Fotoalbum wählen. Sie werden automatisch verkleinert."),
                ],
          )
        : loginHint(),
      memes.length
        ? h(
            "div",
            { class: "sau-kiste-grid" },
            memes.map((m) =>
              h(
                "button",
                { class: "sau-kiste-thumb", onclick: () => ((detail = m), render()), "aria-label": m.title || "Meme ansehen" },
                h("img", { src: `/api/kiste/meme/${m.id}`, alt: "", loading: "lazy", decoding: "async" }),
              ),
            ),
          )
        : h("p", { class: "muted center" }, "Noch leer. Lad die ersten Memes hoch! 🐷"),
    ];
  }

  function cardsTab(kind: CardKind, cards: KisteCard[]): HTMLElement[] {
    const area = h("textarea", {
      class: "input sau-kiste-textarea",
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
                { class: "sau-kiste-card" },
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

  function render(): void {
    if (closed) return;
    const head = h(
      "div",
      { class: "sau-kiste-head" },
      h("h2", null, "📦 Meme-Kiste"),
      h("button", { class: "btn", onclick: () => (detail ? ((detail = null), render()) : close()) }, detail ? "← Zurück" : "✕ Zum Spiel"),
    );
    if (detail) {
      const m = detail;
      replace(
        inner,
        head,
        h(
          "section",
          { class: "card stack" },
          h("img", { class: "sau-kiste-big", src: `/api/kiste/meme/${m.id}`, alt: m.title || "Meme" }),
          h("p", { class: "muted small", style: "margin:0" }, `${m.title ? `${m.title} · ` : ""}von ${m.by}`),
          loggedIn() ? h("button", { class: "btn btn-danger-ghost", onclick: () => void deleteMeme(m) }, "🗑️ Für alle löschen") : null,
        ),
      );
      return;
    }
    if (!list) {
      replace(inner, head, h("p", { class: "muted center" }, "Lade …"));
      return;
    }
    const qs = list.cards.filter((c) => c.kind === "q");
    const as = list.cards.filter((c) => c.kind === "a");
    const tabBtn = (id: Tab, label: string) =>
      h("button", { class: "chip", "aria-pressed": String(tab === id), onclick: () => ((tab = id), render()) }, label);
    replace(
      inner,
      head,
      h(
        "p",
        { class: "muted small", style: "margin:0" },
        "Eine gemeinsame Kiste für alle mit Konto. Was hier drin ist, kommt ins Spiel. Jeder kann hinzufügen und löschen.",
      ),
      h(
        "div",
        { class: "sau-kiste-tabs" },
        tabBtn("memes", `🖼️ Memes (${list.memes.length})`),
        tabBtn("q", `❓ Fragen (${qs.length})`),
        tabBtn("a", `💬 Antworten (${as.length})`),
      ),
      tab === "memes" ? memesTab(list.memes) : tab === "q" ? cardsTab("q", qs) : cardsTab("a", as),
    );
  }

  render();
  void load();
  return close;
}
