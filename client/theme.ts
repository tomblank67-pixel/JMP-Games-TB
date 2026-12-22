/**
 * Tag-/Nachtmodus.
 *
 * - Einstellung "auto" (Standard): nachts automatisch dunkel – wann es dunkel ist,
 *   hängt grob vom Monat ab (im Winter früher als im Sommer).
 * - "day" / "night": fest eingestellt (Knopf ☀️/🌙 auf der Startseite, Auswahl unter /konto).
 * - Das Thema steht als <html data-theme="day|night">; alle Farben kommen aus CSS-Variablen.
 * - Bei jedem Wechsel feuert `window` das Ereignis "themechange" – Canvas-Spiele lesen
 *   dann ihre Farben neu (siehe games/krater/client.ts).
 *
 * - „Akku sparen“ (<html data-calm>, localStorage `jmp.calm`): Hintergrund-Animationen angehalten.
 *   Umschalten durch langes Drücken auf den Tag/Nacht-Knopf (`calmOnLongPress`).
 *
 * ⚠ Die Auto-Regel (und data-calm) steht zusätzlich als kleines Inline-Skript in public/index.html,
 *   damit beim Laden nichts aufblitzt. Bei Änderungen beide Stellen anpassen.
 */

export type ThemePref = "auto" | "day" | "night";
export type Theme = "day" | "night";

import { toast } from "./dom";

const KEY = "jmp.theme";
const CALM_KEY = "jmp.calm";
/** So lange gedrückt halten, um „Akku sparen“ umzuschalten */
const LONG_PRESS_MS = 550;
/** Ab dieser Stunde dunkel (Jan … Dez) */
const DARK_FROM = [17, 18, 19, 20, 21, 21, 21, 21, 20, 19, 17, 17];
/** Bis zu dieser Stunde dunkel (Jan … Dez) */
const DARK_UNTIL = [8, 7, 7, 6, 6, 5, 5, 6, 7, 7, 7, 8];
const THEME_COLOR: Record<Theme, string> = { day: "#6ec3ff", night: "#0b1030" };

/** Von einem Spiel vorübergehend erzwungenes Thema (null = Einstellung des Nutzers) */
let forced: Theme | null = null;

/**
 * Spiele mit eigenem Look (z. B. „Unter aller Sau“) können das Thema für die Dauer
 * der Partie festlegen. Im `destroy()` der Spiel-UI unbedingt `forceTheme(null)` aufrufen.
 * Die gespeicherte Einstellung des Nutzers bleibt unverändert.
 */
export function forceTheme(theme: Theme | null): void {
  forced = theme;
  applyTheme();
}

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "day" || v === "night" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* privater Modus */
  }
  applyTheme();
}

export function isDarkNow(date = new Date()): boolean {
  const m = date.getMonth();
  const hour = date.getHours();
  return hour >= DARK_FROM[m] || hour < DARK_UNTIL[m];
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "night" ? "night" : "day";
}

export function applyTheme(): void {
  const pref = getThemePref();
  const theme: Theme = forced ?? (pref === "auto" ? (isDarkNow() ? "night" : "day") : pref);
  const root = document.documentElement;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  if (root.dataset.theme === theme) return;
  root.dataset.theme = theme;
  window.dispatchEvent(new Event("themechange"));
}

/** Einmal beim Start: anwenden und im Auto-Modus jede Minute prüfen. */
export function initTheme(): void {
  applyTheme();
  applyCalm();
  setInterval(applyTheme, 60_000);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && applyTheme());
}

/** Zwischen Tag und Nacht umschalten (fest), z. B. per Knopf. */
export function toggleTheme(): void {
  setThemePref(currentTheme() === "night" ? "day" : "night");
}

// ------------------------------------------------------------ Akku sparen

export function isCalm(): boolean {
  try {
    return localStorage.getItem(CALM_KEY) === "1";
  } catch {
    return false;
  }
}

export function setCalm(on: boolean): void {
  try {
    if (on) localStorage.setItem(CALM_KEY, "1");
    else localStorage.removeItem(CALM_KEY);
  } catch {
    /* privater Modus */
  }
  applyCalm();
}

function applyCalm(): void {
  const root = document.documentElement;
  if (isCalm()) root.dataset.calm = "1";
  else delete root.dataset.calm;
}

/**
 * Langes Drücken auf `el` schaltet „Akku sparen“ um (kurzes Tippen bleibt, was es war).
 * Der Klick nach einem langen Druck wird verschluckt.
 */
export function calmOnLongPress(el: HTMLElement): void {
  let timer = 0;
  let fired = false;
  const cancel = () => clearTimeout(timer);
  el.addEventListener("pointerdown", () => {
    fired = false;
    cancel();
    timer = window.setTimeout(() => {
      fired = true;
      const on = !isCalm();
      setCalm(on);
      navigator.vibrate?.(30);
      toast(on ? "🔋 Akku sparen an – der Hintergrund steht still" : "✨ Akku sparen aus – alles bewegt sich wieder");
    }, LONG_PRESS_MS);
  });
  for (const type of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(type, cancel);
  el.addEventListener("contextmenu", (e) => e.preventDefault()); // kein Menü beim langen Drücken
  el.addEventListener(
    "click",
    (e) => {
      if (!fired) return;
      fired = false;
      e.preventDefault();
      e.stopImmediatePropagation();
    },
    true,
  );
}
