/**
 * „Imposter“ – Wortlisten und Fragen (reine Daten, von Server UND UI genutzt).
 *
 * Kategorien: "Wort|Hinweis,Wort|Hinweis,…" (kompakt; wird unten in Objekte zerlegt).
 * Neue Kategorie: einfach eine Zeile ergänzen.
 */

export interface Word {
  /** das geheime Wort */
  w: string;
  /** vager Hinweis für den Imposter (optional, "" = keiner) */
  h: string;
}

const RAW: Record<string, string> = {
  "Weihnachten":"Tannenbaum|Nadeln,Lebkuchen|Gewürz,Rentier|Schlitten,Adventskranz|Kerzen,Glühwein|Markt,Schneemann|Karotte,Geschenk|Schleife,Weihnachtsmann|Bart,Plätzchen|Ofen,Krippe|Stall,Christbaumkugel|Glas,Nussknacker|Holz,Stollen|Puderzucker,Adventskalender|Türchen,Wunschzettel|Liste,Mistelzweig|Kuss,Schneeflocke|Kristall,Engel|Flügel",
  "Tiere":"Elefant|Rüssel,Pinguin|Eis,Giraffe|Hals,Krokodil|Zähne,Eule|Nacht,Känguru|Beutel,Delfin|Klug,Igel|Stacheln,Faultier|Langsam,Chamäleon|Farbe,Fledermaus|Höhle,Biene|Honig,Hai|Flosse,Papagei|Sprechen,Schnecke|Haus,Zebra|Streifen,Flamingo|Rosa,Kuh|Milch",
  "Essen":"Pizza|Italien,Sushi|Reis,Döner|Spieß,Spaghetti|Gabel,Burger|Brötchen,Pfannkuchen|Pfanne,Currywurst|Soße,Lasagne|Schichten,Brezel|Salz,Popcorn|Kino,Schnitzel|Paniert,Taco|Mexiko,Käsefondue|Schmelzen,Rührei|Frühstück,Eiscreme|Kalt,Kartoffelsalat|Grillen,Croissant|Butter",
  "Gegenstände":"Regenschirm|Nass,Schlüssel|Tür,Brille|Augen,Kerze|Flamme,Spiegel|Reflexion,Kopfhörer|Ohren,Armbanduhr|Zeit,Rucksack|Tragen,Kissen|Weich,Fernbedienung|Knöpfe,Zahnbürste|Morgen,Taschenlampe|Dunkel,Schere|Schneiden,Wecker|Laut,Bilderrahmen|Wand,Feuerzeug|Klein",
  "Filme":"Titanic|Schiff,Der König der Löwen|Savanne,Harry Potter|Zauberstab,Star Wars|Laser,Jurassic Park|Insel,Findet Nemo|Ozean,Avatar|Blau,Der Herr der Ringe|Reise,Shrek|Sumpf,Matrix|Pille,Die Eiskönigin|Schwester,Fluch der Karibik|Kompass,Toy Story|Kinderzimmer,Zurück in die Zukunft|Auto,Kevin allein zu Haus|Fallen,Ghostbusters|Schleim,Barbie|Pink,Der Pate|Familie",
  "Orte":"Strand|Sand,Flughafen|Koffer,Krankenhaus|Weiß,Bibliothek|Leise,Kino|Dunkel,Zoo|Gehege,Freizeitpark|Achterbahn,Schwimmbad|Chlor,Friedhof|Ruhe,Bahnhof|Gleis,Supermarkt|Kasse,Museum|Ausstellung,Gefängnis|Gitter,Fitnessstudio|Schweiß,Campingplatz|Zelt,Bäckerei|Duft,Kirche|Glocke,Club|Bass",
  "Sportarten":"Fußball|Tor,Basketball|Korb,Tennis|Netz,Schwimmen|Bahn,Boxen|Handschuhe,Skifahren|Berg,Golf|Loch,Volleyball|Strand,Eishockey|Puck,Surfen|Welle,Klettern|Seil,Bogenschießen|Ziel,Tischtennis|Platte,Reiten|Sattel,Darts|Pfeil,Handball|Halle,Formel 1|Boxenstopp,Rudern|Boot",
  "Berufe":"Arzt|Kittel,Feuerwehrmann|Schlauch,Pilot|Cockpit,Lehrer|Tafel,Koch|Messer,Polizist|Uniform,Friseur|Schere,Bäcker|Früh,Astronaut|Schwerelos,Zahnarzt|Bohren,Tierarzt|Pfote,Gärtner|Erde,Mechaniker|Öl,Richter|Hammer,Fotograf|Linse,Bauarbeiter|Helm,Detektiv|Lupe,Kellner|Tablett",
  "Marken":"Apple|Obst,Nike|Haken,McDonald's|Gelb,Coca-Cola|Rot,IKEA|Schweden,Adidas|Streifen,Lego|Steine,Netflix|Abend,Mercedes|Stern,Haribo|Gummi,Google|Suche,Nutella|Glas,Red Bull|Flügel,Samsung|Korea,Amazon|Paket,Spotify|Grün,PlayStation|Controller,Milka|Lila",
  "Werkzeuge":"Hammer|Nagel,Schraubenzieher|Drehen,Säge|Holz,Bohrmaschine|Loch,Zange|Greifen,Wasserwaage|Blase,Maßband|Länge,Schraubenschlüssel|Mutter,Pinsel|Farbe,Axt|Spalten,Lötkolben|Heiß,Schleifpapier|Rau,Spachtel|Glatt,Leiter|Hoch,Akkuschrauber|Akku,Meißel|Stein,Schubkarre|Rad",
  "Fahrzeuge":"Fahrrad|Pedale,Motorrad|Helm,U-Boot|Tauchen,Hubschrauber|Rotor,Traktor|Feld,Straßenbahn|Schienen,Heißluftballon|Korb,Feuerwehrauto|Sirene,Kreuzfahrtschiff|Urlaub,Skateboard|Rollen,Rakete|Countdown,Bagger|Schaufel,Taxi|Gelb,Segelboot|Wind,Krankenwagen|Blaulicht,E-Scooter|Leihen,Wohnmobil|Camping,Kutsche|Pferd",
  "Superkräfte":"Fliegen|Himmel,Unsichtbarkeit|Verschwinden,Gedankenlesen|Kopf,Teleportation|Sofort,Zeitreisen|Vergangenheit,Superstärke|Heben,Röntgenblick|Durchsehen,Unsterblichkeit|Ewig,Gestaltwandeln|Verwandeln,Telekinese|Bewegen,Selbstheilung|Wunden,Feuer kontrollieren|Hitze,Mit Tieren sprechen|Dolmetscher,Superschnelligkeit|Blitz,Zeit anhalten|Stopp,Unter Wasser atmen|Kiemen",
  "Ängste":"Spinnen|Netz,Höhenangst|Abgrund,Dunkelheit|Licht aus,Clowns|Schminke,Flugangst|Turbulenzen,Enge Räume|Fahrstuhl,Zahnarztbesuch|Bohrer,Prüfungsangst|Note,Schlangen|Zischen,Blut|Rot,Spritzen|Nadel,Vor Leuten reden|Bühne,Gewitter|Donner,Tiefes Wasser|Grund,Geister|Spuk,Einsamkeit|Allein",
  "Erfindungen":"Glühbirne|Licht,Rad|Rund,Telefon|Anruf,Internet|Netz,Buchdruck|Seiten,Auto|Motor,Flugzeug|Flügel,Kühlschrank|Frisch,Penicillin|Schimmel,Kamera|Foto,Computer|Tastatur,Fernseher|Bildschirm,Kompass|Norden,Dampfmaschine|Kohle,Klopapier|Rolle,Smartphone|Touch,Röntgengerät|Knochen,Uhr|Zeiger",
  "Prominente":"Albert Einstein|Physik,Taylor Swift|Tour,Cristiano Ronaldo|Portugal,Angela Merkel|Raute,Michael Jackson|Moonwalk,Elon Musk|Rakete,Beyoncé|Bühne,Lionel Messi|Argentinien,Heidi Klum|Laufsteg,Dieter Bohlen|Jury,Leonardo DiCaprio|Oscar,Barack Obama|Präsident,Rihanna|Barbados,Mozart|Klavier,Kim Kardashian|Reality,Jürgen Klopp|Trainer,Helene Fischer|Schlager,Shakira|Hüften",
  "Spiele":"Minecraft|Blöcke,Monopoly|Straßen,Schach|König,Fortnite|Battle Royale,Mario Kart|Bananenschale,Uno|Karten,Tetris|Linien,Mensch ärgere dich nicht|Würfel,Pokémon|Fangen,Among Us|Raumschiff,Jenga|Turm,Twister|Verknoten,Activity|Pantomime,GTA|Stadt,EA FC|Fußball,Catan|Rohstoffe,Verstecken|Suchen,Tabu|Verbotene Wörter",
  "Anime":"Naruto|Ninja,One Piece|Piraten,Dragon Ball|Kugeln,Attack on Titan|Mauern,Death Note|Notizbuch,Demon Slayer|Schwert,My Hero Academia|Helden,Sailor Moon|Mond,Detektiv Conan|Brille,Jujutsu Kaisen|Fluch,Chainsaw Man|Säge,Spy x Family|Spion,Tokyo Ghoul|Maske,Haikyu!!|Volleyball,Dr. Stone|Wissenschaft,Hunter x Hunter|Prüfung,Fullmetal Alchemist|Bruder,Solo Leveling|Level",
  "Körper und Gesundheit":"Herz|Schlagen,Lunge|Atmen,Gehirn|Denken,Knochen|Skelett,Zahn|Beißen,Muskel|Training,Fieber|Thermometer,Schnupfen|Taschentuch,Blut|Ader,Haut|Fühlen,Magen|Hunger,Pflaster|Kratzer,Impfung|Arm,Gips|Bruch,Schlaf|Bett,Vitamine|Obst,Niesen|Hatschi,Puls|Handgelenk",
  "Schule und Bildung":"Hausaufgaben|Abends,Zeugnis|Noten,Tafel|Kreide,Pausenhof|Klingel,Klassenfahrt|Bus,Mathe|Zahlen,Abitur|Abschluss,Spickzettel|Heimlich,Schulranzen|Rücken,Lehrerzimmer|Kaffee,Referat|Vortrag,Mensa|Essen,Sportunterricht|Turnhalle,Klassenbuch|Eintrag,Taschenrechner|Rechnen,Uni|Vorlesung,Radiergummi|Fehler,Elternabend|Gespräch",
  "Hobbys und Aktivitäten":"Angeln|Haken,Malen|Leinwand,Gärtnern|Pflanzen,Lesen|Seiten,Tanzen|Musik,Kochen|Rezept,Joggen|Laufen,Fotografieren|Kamera,Stricken|Wolle,Zocken|Konsole,Wandern|Berg,Yoga|Matte,Gitarre spielen|Saiten,Puzzeln|Teile,Zelten|Lagerfeuer,Karaoke|Mikrofon,Backen|Teig,Bouldern|Halle",
  "Länder":"Italien|Stiefel,Japan|Sushi,Brasilien|Karneval,Ägypten|Pyramiden,Frankreich|Baguette,Australien|Kängurus,Kanada|Ahorn,Mexiko|Sombrero,Indien|Curry,Griechenland|Inseln,Norwegen|Fjorde,Spanien|Flamenco,China|Mauer,USA|Sterne,Türkei|Basar,Schweiz|Käse,Island|Vulkan,Niederlande|Tulpen",
  "Städte":"Berlin|Mauer,Paris|Turm,New York|Wolkenkratzer,London|Nebel,Rom|Antik,Tokio|Neon,Hamburg|Hafen,München|Bier,Venedig|Gondel,Dubai|Wüste,Las Vegas|Casino,Köln|Dom,Barcelona|Fußball,Amsterdam|Grachten,Sydney|Oper,Rio de Janeiro|Strand,Wien|Walzer,Istanbul|Brücke",
};

/** Eingebaute Kategorien: Name → Wörter */
export const CATEGORIES: Record<string, Word[]> = Object.fromEntries(
  Object.entries(RAW).map(([name, list]) => [
    name,
    list.split(",").map((s) => {
      const [w, h = ""] = s.split("|");
      return { w, h };
    }),
  ]),
);

export const CATEGORY_NAMES = Object.keys(CATEGORIES);

/** Modus „Fragen“: Paare ähnlicher Fragen – die Crew bekommt die eine, der Imposter die andere. */
export const QUESTIONS: [string, string][] = [
  ["Wie viele Stunden schläfst du pro Nacht?","Wie viele Stunden bist du am Tag am Handy?"],
  ["Wie alt warst du bei deinem ersten Kuss?","Wie alt warst du, als du Fahrradfahren gelernt hast?"],
  ["Wie viele Tassen Kaffee trinkst du am Tag?","Wie viele Mahlzeiten isst du am Tag?"],
  ["In welches Land würdest du am liebsten reisen?","In welchem Land würdest du niemals leben wollen?"],
  ["Wie viele Paar Schuhe besitzt du?","Wie viele Jacken besitzt du?"],
  ["Was ist dein Lieblingsessen?","Was würdest du niemals essen?"],
  ["Wie viel würdest du für ein Konzertticket ausgeben (in €)?","Was hat dein teuerstes Kleidungsstück gekostet (in €)?"],
  ["Welches Tier wärst du gerne?","Vor welchem Tier hast du Angst?"],
  ["Wie viele Minuten brauchst du morgens im Bad?","Wie viele Minuten brauchst du zur Arbeit oder Schule?"],
  ["Wie viele Länder hast du schon besucht?","Wie viele Sprachen würdest du gerne sprechen?"],
  ["Wie gut kannst du kochen (1–10)?","Wie gut kannst du singen (1–10)?"],
  ["Wie viele Freunde könntest du nachts um 3 anrufen?","Wie viele Geschwister hättest du gerne?"],
  ["Was ist dein Lieblingsfilm?","Welchen Film findest du total überbewertet?"],
  ["Wie viele Stunden könntest du ohne Handy aushalten?","Wie viele Stunden könntest du ohne Essen aushalten?"],
  ["Welche Farbe hat dein Traumauto?","Welche Farbe hat dein Lieblingspullover?"],
  ["Wie viele Kinder möchtest du mal haben?","Wie viele Haustiere möchtest du mal haben?"],
  ["Mit wie viel Jahren möchtest du in Rente gehen?","Wie alt möchtest du werden?"],
  ["Was machst du morgens als Erstes?","Was machst du abends als Letztes?"],
  ["Wo würdest du am liebsten wohnen?","Wo würdest du gerne Urlaub machen?"],
  ["Wie oft pro Woche machst du Sport?","Wie oft pro Woche bestellst du Essen?"],
  ["Welches Lied singst du unter der Dusche?","Welches Lied kannst du nicht mehr hören?"],
  ["Wie viel Grad ist perfektes Wetter?","Bei wie viel Grad drehst du die Heizung auf?"],
  ["Was war dein erster Berufswunsch?","Welchen Beruf würdest du niemals machen?"],
  ["Welche Superkraft hättest du gerne?","Welche Superkraft wäre am nutzlosesten?"],
  ["Wie viele Stunden pro Woche zockst du?","Wie viele Stunden pro Woche liest du?"],
  ["Was ist dein Lieblingsgetränk?","Was trinkst du auf Partys?"],
  ["Wie viel Taschengeld hast du als Kind bekommen (in €)?","Wie viel würdest du für einen Haarschnitt zahlen (in €)?"],
  ["Wohin würdest du beim ersten Date gehen?","Wohin gehst du, wenn dir langweilig ist?"],
  ["Wie viele Apps hast du auf dem Handy?","Wie viele Kontakte hast du im Handy?"],
  ["Welchen Promi würdest du gerne treffen?","Welchen Promi findest du am nervigsten?"],
  ["Wie viele Stunden am Tag schaust du Serien?","Wie viele Stunden am Tag bist du draußen?"],
  ["Was ist deine größte Stärke?","Was ist deine schlechteste Angewohnheit?"],
];
