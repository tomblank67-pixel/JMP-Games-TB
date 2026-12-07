# Spiele-Ideen (Merkzettel für spätere Umsetzung)

Kurz-Spezifikationen für mögliche neue Spiele. Vor der Umsetzung offene Fragen mit dem
Nutzer klären (siehe jeweils „Offen“). Umsetzung nach CLAUDE.md („Neues Spiel hinzufügen“).

---

## 1. Gleiche Welle (Arbeitstitel)

**Idee:** Gefühls-Skala zwischen zwei Gegensätzen, z. B. „kalt ↔ heiß“, „unnötig ↔ unverzichtbar“.

- **Ablauf pro Runde:** Ein Spieler ist **Hinweisgeber** und sieht als Einziger eine geheime
  Zielposition auf der Skala (0–100). Er gibt einen Hinweis als Freitext (z. B. „Kaffee“ bei
  „kalt ↔ heiß“, Ziel bei 80). Die anderen schieben gemeinsam oder einzeln einen Regler dorthin,
  wo sie das Ziel vermuten. Danach wird das Ziel aufgedeckt.
- **Punkte:** nach Abstand zum Ziel (z. B. Volltreffer 4, nah 3, ungefähr 2).
- **Reihum:** Der Hinweisgeber wechselt jede Runde, ca. 1 bis 2 Runden pro Spieler.
- **Varianten:** Teams (Rot gegen Blau, das andere Team tippt „links/rechts daneben“ für
  Bonuspunkte); Koop-Modus (gemeinsame Punktzahl, Ziel z. B. 20 Punkte).
- **Technik:** Zielposition nur in der View des Hinweisgebers. Skalen-Paare als Liste im Server.
  Tipps gleichzeitig abgeben, aufgedeckt wird erst, wenn alle fertig sind.
- **Offen:** Einzeltipps (jeder für sich) oder ein gemeinsamer Regler? Teams oder alle gegen alle?
  Darf der Hinweisgeber zwischen zwei Skalen wählen?

---

## 2. Mal-Raten (Arbeitstitel)

**Idee:** Einer malt live einen Begriff, alle anderen raten per Texteingabe.

- **Ablauf:** Der Zeichner wählt aus 3 Begriffen einen. Er hat 60–80 s, die anderen sehen das Bild
  live entstehen und tippen Tipps. Richtige Tipps werden nicht angezeigt, nur „Anna hat's!“.
  Falsche Tipps sieht jeder im Chat-Verlauf.
- **Punkte:** Rater nach Schnelligkeit (der Erste bekommt am meisten), der Zeichner pro Rater,
  der es erraten hat.
- **Hilfen:** Nach Ablauf eines Teils der Zeit werden Buchstaben aufgedeckt („_ a _ _ e“).
- **Runden:** Jeder zeichnet 1–3 Mal.
- **Technik:** Zeichenfläche und tolerantes Raten aus `games/strich` wiederverwenden
  (`rules.ts`: `simplifyStroke`, `guessMatches`). Die Live-Striche laufen per **Relay**
  (flüchtig), fertige Striche als Zug, damit Neuladen und Reconnect das Bild zurückbringen.
  Der Begriff steht nur in der View des Zeichners. Tipps prüft nur der Server.
  „Fast richtig“ (Abstand 1–2) kann privat zurückgemeldet werden.
- **Offen:** Farben, Pinselstärke, Radierer und Rückgängig? Wortliste eigene oder aus strich/words.ts
  erweitern? Freie Begriffe durch den Host?

---

## 3. Meme-Duell (Arbeitstitel)

**Idee:** Alle sehen dieselbe Situation, jeder schreibt die witzigste Pointe, dann wird abgestimmt.

- **Ablauf pro Runde:** Eine Vorlage wird gezeigt, als Lückensatz („Das Schlimmste an Montagen ist ___“)
  oder als Situation/Bild. Jeder tippt geheim eine Antwort (60–90 s). Danach werden die Antworten
  **anonym** angezeigt und alle stimmen ab, nicht für sich selbst. Aufgelöst wird mit Namen.
- **Punkte:** pro erhaltener Stimme, plus Bonus für den Rundensieger.
- **Varianten:** Duell-Modus (immer zwei Spieler treten gegeneinander an, alle anderen stimmen ab,
  wie Turnier-Paarungen); eigenes Foto als Vorlage hochladen (wie bei `games/tom` über `getAsset`).
- **Technik:** Antworten bis zur Abstimmung geheim (in der View nur „hat abgegeben ✓“).
  Reihenfolge der Antworten beim Abstimmen mischen. Längenlimit z. B. 80 Zeichen.
  Bilder nicht in die View, sondern per `getAsset`.
- **Offen:** Nur Text-Vorlagen oder auch Bilder (Bildrechte: nur eigene, gezeichnete Vorlagen
  oder Uploads der Spieler)? Duell-Modus oder alle gleichzeitig? Inhaltsfilter für Familienrunden?

---

## 4. Mehr oder weniger (Arbeitstitel) – mit mehreren Modi

**Idee:** Zwei Dinge werden verglichen: Welches hat mehr Einwohner, Kalorien, Höhe, Alter …?
Datenbasis: Liste mit `{ name, wert, einheit, kategorie, quelle }`, **nur auf dem Server**
(Werte erst nach der Antwort in die View, wie bei `kuizzler/questions`).

**Modi** (Host wählt in Phase „prep“, dazu Kategorien und Zeit):

1. **Serie (Klassisch):** Ding A mit Wert ist sichtbar, Ding B ohne Wert. Gefragt ist „Mehr oder
   weniger?“. Richtig → B wird das neue A, weiter geht's. Falsch → raus. Alle spielen gleichzeitig
   dieselbe Folge; wer die längste Serie hat, gewinnt.
2. **Duell (gleichzeitig):** Feste Anzahl Fragen (z. B. 10), alle antworten gleichzeitig, Punkte
   für richtig plus Tempo-Bonus. Nach jeder Frage gibt es eine Auflösung mit Werten.
3. **Schätzen:** Statt „mehr/weniger“ den genauen Wert schätzen (Regler oder Zahl).
   Punkte nach prozentualem Abstand, wie die Schätzfragen in Kuizzler.
4. **Sortieren:** 4–5 Dinge per Ziehen nach Wert ordnen. Punkte pro richtig platziertem Eintrag.
5. **Zeitstrahl:** Ereignisse oder Erfindungen mit Jahreszahl. Reihum legt jeder ein neues
   Ereignis an die richtige Stelle der bisherigen Reihe. Falsch → Leben weg, letzter Spieler gewinnt.
6. **Leben-Modus / K.-o.:** Wie Duell, aber jeder hat 3 Leben; wer falsch liegt, verliert eins.
7. **Team-Modus:** Zwei Teams, pro Team zählt die Mehrheitsantwort.

- **Kategorien-Ideen:** Einwohner (Städte/Länder), Höhe (Berge/Gebäude), Kalorien,
  Geschwindigkeit (Tiere/Fahrzeuge), Alter/Jahr (Erfindungen, Filme nur allgemein),
  Fläche, Preise (Alltag), Gewicht (Tiere).
- **Technik:** Werte nie vor der Antwort in die View. Zeitlimit über `nextDeadline`.
  Gleichzeitige Antworten, Auflösung erst, wenn alle geantwortet haben oder die Zeit abläuft.
  Datenliste mit Stand/Quelle pflegen (Werte können veralten).
- **Offen:** Welche Modi zuerst (Vorschlag: Duell + Serie + Sortieren)? Wie groß soll die
  Datenbasis sein? Eigene Datei pro Kategorie wie bei Kuizzler?
