/**
 * „Unter aller Sau“ – Vorlese-Roboter 🤖 (Sprachausgabe des Browsers, kein fremder Dienst).
 *
 * An/aus wird pro Gerät gemerkt (localStorage `jmp.sau.voice`). Standard: nur beim Host an,
 * damit im selben Raum nicht zehn Handys durcheinander reden.
 * iOS spricht erst nach einem Antippen – deshalb `unlock()` beim ersten Knopfdruck.
 */
const KEY = "jmp.sau.voice";

let voice: SpeechSynthesisVoice | null = null;

export function voiceSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

/** Gespeicherte Wahl (null = noch nie gewählt → Standard je nach Rolle) */
export function voicePref(): boolean | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "on" ? true : v === "off" ? false : null;
  } catch {
    return null;
  }
}

export function setVoicePref(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* egal */
  }
  if (!on) stopSpeaking();
}

function pickVoice(): SpeechSynthesisVoice | null {
  const all = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith("de"));
  // Am liebsten eine männlich-roboterhafte Stimme, sonst irgendeine deutsche
  return all.find((v) => /anna|markus|yannick|helena|stefan/i.test(v.name)) ?? all[0] ?? null;
}

/** Nach einer Nutzeraktion aufrufen – schaltet die Sprachausgabe auf iOS frei. */
export function unlockVoice(): void {
  if (!voiceSupported()) return;
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    speechSynthesis.speak(u);
  } catch {
    /* egal */
  }
}

/** Text vorlesen (unterbricht, was gerade gesprochen wird). */
export function speak(text: string): void {
  if (!voiceSupported() || !text.trim()) return;
  try {
    voice ??= pickVoice();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/\[Bild\]/g, "dieses Bild"));
    u.lang = "de-DE";
    if (voice) u.voice = voice;
    u.rate = 0.95;
    u.pitch = 0.7; // etwas tiefer = roboterhafter
    speechSynthesis.speak(u);
  } catch {
    /* egal */
  }
}

export function stopSpeaking(): void {
  if (!voiceSupported()) return;
  try {
    speechSynthesis.cancel();
  } catch {
    /* egal */
  }
}

if (voiceSupported()) {
  speechSynthesis.addEventListener?.("voiceschanged", () => (voice = pickVoice()));
}
