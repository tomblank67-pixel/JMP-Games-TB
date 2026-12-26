/**
 * /datenschutz – Datenschutzerklärung (DSGVO Art. 13).
 *
 * ⚠ Bei Änderungen an gespeicherten Daten (neue Tabelle, neues Cookie, neuer Dienst)
 *    diese Seite mit anpassen!
 */
import { h, replace } from "../dom";
import { topbar } from "./topbar";

/** Verantwortlicher im Sinne der DSGVO – Name und Kontakt (z. B. E-Mail). */
const OPERATOR_NAME = "";
const OPERATOR_CONTACT = "kontakt.allgemein.mt@gmail.com";
const UPDATED = "Dezember 2026";

function section(title: string, ...body: (Node | string)[]): HTMLElement {
  return h("section", { class: "card stack privacy-section" }, h("h2", { class: "h2" }, title), ...body);
}

const p = (...c: (Node | string)[]) => h("p", null, ...c);
const list = (...items: (Node | string)[]) => h("ul", { class: "privacy-list" }, ...items.map((i) => h("li", null, i)));
const b = (t: string) => h("strong", null, t);

export function renderPrivacy(root: HTMLElement): () => void {
  const bar = topbar({ back: "/", title: "Datenschutz" });
  document.title = "Datenschutz – MT Games";

  replace(
    root,
    bar.el,
    h(
      "main",
      { class: "page stack-lg privacy" },
      section(
        "Kurz gesagt",
        list(
          "MT Games ist ein privates, nicht-kommerzielles Hobby-Projekt für Freunde.",
          "Keine Werbung, kein Tracking, keine Analyse-Tools, kein Verkauf von Daten.",
          "Wir speichern nur, was zum Spielen nötig ist – Spielräume verschwinden nach 6 Stunden ohne Aktivität.",
          "Ein Konto ist freiwillig und lässt sich jederzeit unter „Konto“ löschen.",
        ),
      ),
      section(
        "Verantwortlich",
        p(OPERATOR_NAME || "Betreiber von MT Games"),
        p(
          "Kontakt: ",
          OPERATOR_CONTACT ? h("a", { href: `mailto:${OPERATOR_CONTACT}` }, OPERATOR_CONTACT) : "wird noch ergänzt",
        ),
      ),
      section(
        "Ohne Konto (als Gast)",
        p("Auf deinem Gerät (im Browser-Speicher, „localStorage“) liegen:"),
        list(
          "dein Spielername",
          "ein zufälliges, geheimes Spieler-Token – damit du nach einem Neuladen wieder auf deinem Platz sitzt",
          "eine zufällige Besucher-ID – damit die Online-Anzeige mehrere Tabs nur einmal zählt",
          "Einstellungen wie Tag-/Nachtmodus, „Akku sparen“, Sortierung und Spiel-Einstellungen (z. B. Fahrzeug und Ton in „Querbeet“)",
          "in „Alpine Rush“: deine Bestzeit pro Piste samt Aufzeichnung der Fahrt – damit du gegen dich selbst fahren kannst",
          "während „Passwort vergessen“ läuft: Code und ein geheimer Schlüssel der Anfrage (danach gelöscht)",
          "eine kleine „Keine Verbindung“-Seite im Browser-Cache, damit ohne Internet keine leere Seite erscheint",
        ),
        p(
          "Auf dem Server liegen nur in den Spielräumen, in denen du mitspielst: dein Name, die Zuordnung Token → Platz ",
          "und der Spielstand (inkl. hochgeladener Fotos und Zeichnungen). Ein Raum wird ",
          b("6 Stunden nach der letzten Aktivität automatisch gelöscht"),
          ".",
        ),
        p(
          "Die Zahl „👤 online“ ist anonym: Der Server zählt nur offene Verbindungen. ",
          "Für die Sortierung „Beliebt“ wird pro Spiel nur gezählt, wie oft es gestartet wurde – ohne Bezug zu Personen.",
        ),
      ),
      section(
        "Mit Konto",
        list(
          "Benutzername, Anzeigename und dein Profilbild (eins von 16 Tieren)",
          "Passwort – nur als sicherer Hash (PBKDF2 mit Salt), nie im Klartext",
          "Anmelde-Sitzungen (gespeichert wird nur ein Hash; laufen nach 30 Tagen ohne Nutzung ab)",
          "Freunde, Freundschaftsanfragen, Gruppen und deren Mitglieder",
          "wie viele Partien du pro Spiel gespielt und gewonnen hast (nur Partien mit mindestens 2 Mitspielern, " +
            "bei denen du angemeldet warst) – für dein Profil und die Ranglisten deiner Gruppen",
          "„Passwort vergessen“: das neue Passwort (nur als Hash) und ein Bestätigungscode – höchstens 30 Minuten, " +
            "bis ein Freund bestätigt oder die Anfrage verfällt",
          "Spiel-Sammlungen, die du selbst erspielst (z. B. dein Inventar mit seltenen Drops in „Kistenrausch“)",
          "dein Münzstand in „Kistenrausch“ (heute ausgegebene Tagesmünzen und Münzen aus Verkäufen)",
          "dein „Kistenrausch“-Sammelalbum: welche Skins du schon einmal hattest (mit Zeitpunkt) und welche Album-Belohnungen du abgeholt hast",
          "wenn du in „Kistenrausch“ eine ◆ Trumpfwaffe ziehst: welche Nummer an dein Konto ging und wann (deine Freunde bekommen dazu eine kurze Meldung)",
          "in „Querbeet“: dein Tagesbestwert auf der Tagesstrecke " +
            "(sehen deine Freunde und Mitglieder deiner Gruppen in der Tagesrangliste; ältere Tage werden nach 14 Tagen gelöscht)",
          "in „Alpine Rush“: deine Bestzeit pro Piste (sehen deine Freunde und Mitglieder deiner Gruppen)",
        ),
        p(
          "Ob du gerade online bist und welches Spiel du gerade spielst (ohne Raumcode), sehen nur deine Freunde und Mitglieder deiner Gruppen; deine Siege nur Mitglieder deiner Gruppen. Fragt jemand, ob er mitspielen darf, sieht der Host des Raums dessen Namen und Profilbild. ",
          "Wir fragen keine E-Mail-Adresse und keine weiteren Angaben ab.",
        ),
        p(
          b("Löschen: "),
          "Unter „Konto“ → „Konto löschen“ entfernst du dein Konto sofort und endgültig, ",
          "mit Sitzungen, Freundesliste, Anfragen, Gruppen-Mitgliedschaften, Siegen, Spiel-Sammlungen und Münzen.",
        ),
      ),
      section(
        "Meme-Kiste (für „Unter aller Sau“)",
        p(
          "Wer angemeldet ist, kann im Spiel „Unter aller Sau“ (Knopf 📦) Bilder und eigene Spielkarten in die gemeinsame Meme-Kiste legen. ",
          "Diese Inhalte werden ",
          b("dauerhaft"),
          " gespeichert und sind für alle Nutzer der Seite sichtbar, zusammen mit dem Anzeigenamen der Person, ",
          "die sie hochgeladen hat. Jedes Konto kann Inhalte der Kiste löschen. Bilder werden vor dem Hochladen ",
          "in deinem Browser verkleinert; dabei gehen Metadaten wie Ort und Kamera verloren.",
        ),
        p(
          "Lade nur Bilder hoch, die du teilen darfst, und keine Fotos von Personen, die damit nicht einverstanden sind. ",
          "Löschst du dein Konto, bleiben deine Beiträge in der Kiste, aber ohne deinen Namen („Gelöschtes Konto“).",
        ),
      ),
      section(
        "Imgflip-Vorlagen",
        p(
          "Im Spiel „Unter aller Sau“ kann der Host bekannte Meme-Vorlagen von Imgflip (imgflip.com, USA) dazuschalten. ",
          "Die Liste holt unser Server; die Bilder lädt dein Browser aber direkt von i.imgflip.com. Dabei sieht Imgflip ",
          "deine IP-Adresse und welche Bilder geladen werden (wir senden keinen Referrer mit). ",
          "Ist die Option „Imgflip-Klassiker“ aus, wird nichts von Imgflip geladen.",
        ),
      ),
      section(
        "Cookies",
        p(
          "Wir setzen genau ein Cookie: ",
          h("code", null, "sid"),
          " – nur wenn du dich anmeldest, damit du angemeldet bleibst. Es ist technisch notwendig ",
          "(§ 25 Abs. 2 TDDDG); deshalb gibt es kein Cookie-Banner.",
        ),
      ),
      section(
        "Hosting: Cloudflare",
        p(
          "Die Seite läuft bei Cloudflare, Inc. (101 Townsend St, San Francisco, CA 94107, USA). ",
          "Beim Aufruf verarbeitet Cloudflare technisch nötige Daten wie deine IP-Adresse, um die Seite auszuliefern ",
          "und vor Angriffen zu schützen. Cloudflare handelt dabei als Auftragsverarbeiter (Art. 28 DSGVO) ",
          "und ist nach dem EU-US Data Privacy Framework zertifiziert.",
        ),
        p(
          "Es werden keine Schriften oder Skripte von anderen Anbietern geladen. Einzige Ausnahme bei Bildern: ",
          "die Imgflip-Vorlagen im Spiel „Unter aller Sau“ (siehe oben).",
        ),
      ),
      section(
        "Rechtsgrundlagen",
        list(
          "Konto und Spielen: Art. 6 Abs. 1 lit. b DSGVO (du nutzt den Dienst)",
          "Betrieb, Sicherheit, Schutz vor Missbrauch: Art. 6 Abs. 1 lit. f DSGVO (berechtigtes Interesse)",
        ),
      ),
      // Pflichtangaben nach Art. 13 Abs. 2 DSGVO (Rechte + Beschwerderecht) – freundlich formuliert
      section(
        "Deine Daten, deine Entscheidung 💙",
        p(
          "Du kannst jederzeit fragen, was über dich gespeichert ist, deinen Namen ändern oder dein Konto löschen ",
          "(geht direkt unter „Konto“). Du kannst auch verlangen, dass wir deine Daten nicht mehr nutzen oder sie dir ",
          "mitgeben. Und falls du mal gar nicht zufrieden bist, darfst du eine Datenschutz-Aufsichtsbehörde kontaktieren.",
        ),
        h("p", { class: "muted small" }, `Stand: ${UPDATED}`),
      ),
    ),
  );

  return () => bar.dispose();
}
