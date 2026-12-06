/** Mini-Helfer fürs DOM – bewusst ohne Framework. */

type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown> & { class?: string; style?: string };

/**
 * Element erzeugen: h("button", { class: "btn", onclick: () => … }, "Text")
 * Props, die mit "on" beginnen, werden als Event-Listener gesetzt;
 * alles andere als Attribut (true → leeres Attribut, false/null → weglassen).
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props | null = null,
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith("on") && typeof value === "function") {
        el.addEventListener(key.slice(2), value as EventListener);
      } else if (key === "value" && "value" in el) {
        (el as HTMLInputElement).value = String(value);
      } else {
        el.setAttribute(key, value === true ? "" : String(value));
      }
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

/** Inhalt eines Elements ersetzen. */
export function replace(parent: Element, ...children: (Child | Child[])[]): void {
  parent.replaceChildren();
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    parent.append(child instanceof Node ? child : String(child));
  }
}

let toastTimer: number | undefined;

/** Kurze Meldung unten am Bildschirm. */
export function toast(message: string, ms = 2600): void {
  let el = document.getElementById("toast");
  if (!el) {
    el = h("div", { id: "toast", class: "toast", role: "status", "aria-live": "polite" });
    document.body.append(el);
  }
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el!.classList.remove("show"), ms);
}

/** Konfetti-Regen (z. B. beim Sieg). Respektiert „Weniger Bewegung“. */
export function confetti(pieces = 90): void {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const colors = ["--fun-1", "--fun-2", "--fun-3", "--fun-4", "--fun-5", "--fun-6"];
  const layer = h("div", { class: "confetti", "aria-hidden": "true" });
  for (let i = 0; i < pieces; i++) {
    const duration = 2.2 + Math.random() * 1.8;
    layer.append(
      h("i", {
        style:
          `left:${Math.random() * 100}%;background:var(${colors[i % colors.length]});` +
          `--dx:${(Math.random() - 0.5) * 160}px;--rot:${Math.random() * 900 - 450}deg;` +
          `animation-duration:${duration}s;animation-delay:${Math.random() * 0.6}s;` +
          `border-radius:${Math.random() < 0.3 ? "50%" : "2px"}`,
      }),
    );
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 4800);
}

/** CSS einer Spiel-UI einmalig in den <head> hängen. */
export function injectStyle(id: string, css: string): void {
  if (document.getElementById(`style-${id}`)) return;
  document.head.append(h("style", { id: `style-${id}` }, css));
}

/** Einfaches Overlay-Fenster. Liefert eine Funktion zum Schließen. */
export function modal(content: HTMLElement): () => void {
  const backdrop = h("div", { class: "modal-backdrop" }, h("div", { class: "modal" }, content));
  const close = () => {
    backdrop.remove();
    document.removeEventListener("keydown", onKey);
  };
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
  backdrop.addEventListener("click", (e) => e.target === backdrop && close());
  document.addEventListener("keydown", onKey);
  document.body.append(backdrop);
  return close;
}
