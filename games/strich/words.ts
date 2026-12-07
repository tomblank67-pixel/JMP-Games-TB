/**
 * „Strich-Imposter“ – Begriffe nach Kategorien (rein, nur vom Server genutzt).
 *
 * Format: "Anzeigename|Alternative|Alternative" – die Alternativen zählen beim
 * Raten des Imposters ebenfalls als richtig (z. B. „Rad“ für „Fahrrad“).
 * Begriffe sollen gut zeichenbar sein und nicht zu speziell.
 */
export const WORDS: Record<string, string[]> = {
  Tiere: [
    "Katze|Kater|Mieze",
    "Hund",
    "Elefant",
    "Giraffe",
    "Schlange",
    "Schnecke",
    "Fisch",
    "Spinne",
    "Schildkröte",
    "Pinguin",
    "Hase|Kaninchen",
    "Krokodil",
    "Schmetterling",
    "Eule",
    "Pferd",
    "Schwein",
  ],
  Essen: [
    "Pizza",
    "Banane",
    "Apfel",
    "Eis|Eiscreme|Eistüte",
    "Brezel|Breze",
    "Hamburger|Burger",
    "Torte|Kuchen",
    "Ei|Spiegelei",
    "Karotte|Möhre|Mohrrübe",
    "Erdbeere",
    "Würstchen|Wurst",
    "Pommes|Pommes frites",
    "Birne",
    "Kirsche",
  ],
  Fahrzeuge: [
    "Fahrrad|Rad|Velo",
    "Auto",
    "Flugzeug",
    "Schiff|Boot",
    "Zug|Eisenbahn|Lok",
    "Hubschrauber|Helikopter",
    "Rakete",
    "Traktor|Trecker",
    "Motorrad",
    "Bus",
    "Skateboard",
    "Heißluftballon|Ballon",
  ],
  Haushalt: [
    "Stuhl",
    "Lampe",
    "Brille",
    "Schere",
    "Regenschirm|Schirm",
    "Tasse|Becher",
    "Schlüssel",
    "Kerze",
    "Uhr|Wecker",
    "Bett",
    "Gabel",
    "Kamm",
    "Zahnbürste",
    "Glühbirne",
    "Besen",
  ],
  Natur: [
    "Baum",
    "Sonne",
    "Mond",
    "Wolke",
    "Berg",
    "Blume|Blüte",
    "Regenbogen",
    "Blitz",
    "Vulkan",
    "Pilz",
    "Kaktus",
    "Insel",
    "Schneemann",
    "Stern",
  ],
  Gebäude: [
    "Haus",
    "Burg|Schloss",
    "Kirche",
    "Leuchtturm",
    "Zelt",
    "Iglu",
    "Brücke",
    "Pyramide",
    "Windmühle|Mühle",
    "Hochhaus|Wolkenkratzer",
  ],
  Kleidung: [
    "Hose",
    "Hut",
    "Schuh",
    "Socke|Strumpf",
    "Krawatte|Schlips",
    "Kleid",
    "Handschuh",
    "Mütze",
    "T-Shirt|Shirt",
    "Krone",
  ],
  Freizeit: [
    "Gitarre",
    "Fußball|Ball",
    "Rutsche",
    "Schaukel",
    "Trommel",
    "Angel",
    "Kamera|Fotoapparat",
    "Würfel",
    "Geschenk|Paket",
    "Schneeflocke",
    "Luftballon",
    "Sandburg",
  ],
  Figuren: [
    "Gespenst|Geist",
    "Roboter",
    "Pirat",
    "Engel",
    "Hexe",
    "Drache",
    "Meerjungfrau|Nixe",
    "Ritter",
    "Clown",
    "Zauberer",
    "Außerirdischer|Alien",
  ],
};

export interface Term {
  category: string;
  /** Anzeigename (erste Schreibweise) */
  word: string;
  /** alle akzeptierten Schreibweisen inkl. Anzeigename */
  accepted: string[];
}

/** Alle Begriffe als flache Liste (Reihenfolge stabil → Index als Schlüssel nutzbar). */
export const TERMS: Term[] = Object.entries(WORDS).flatMap(([category, list]) =>
  list.map((entry) => {
    const accepted = entry.split("|").map((s) => s.trim());
    return { category, word: accepted[0], accepted };
  }),
);
