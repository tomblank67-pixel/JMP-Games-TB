/**
 * Wortspione – Wörterpool (deutsch).
 *
 * Bewusst viele Wörter mit mehreren Bedeutungen (Bank, Schloss, Birne …), denn
 * genau die machen die Hinweise spannend. Alle Wörter: ein Wort, keine Leerzeichen,
 * höchstens 12 Buchstaben (passt auf die Karten bei 360 px Breite).
 * Doppelte Einträge werden beim Laden entfernt; ein Test prüft die Regeln.
 *
 * Erweitern: einfach Wörter (durch Leerzeichen/Zeilenumbruch getrennt) anhängen.
 */
const RAW = `
Bank Schloss Birne Kiefer Leiter Ball Strauß Hahn Feder Gericht Mutter Absatz
Blatt Bogen Decke Erde Flügel Gang Glocke Hamster Jura Kater Kette Kiwi Krone
Läufer Maus Netz Note Pflaster Pony Raupe Ring Rock Schimmel Schnecke Schuppen
Stamm Steuer Stift Stock Tau Tor Wurf Zug Zylinder Linse Messe Fliege Mark
Bauer Dame König Turm Springer Pferd Esel Bock Brücke Wanze Mine Pilot Leben
Atlas Kran Kreuz Koffer Taube Strom Welle Karte Schlange Schuss Schirm Kamm
Nagel Hut Horn Hering Puppe Fall Fuchs Gabel Hund Iglu Kamera Kapelle Kater
Kerze Kiste Knopf Korb Kuchen Kugel Lampe Laster Löwe Mantel Maske Matte Mond
Nadel Nuss Orgel Palme Pass Pause Pfeife Pinsel Planet Platte Post Presse Rad
Rakete Rasen Riese Rolle Rose Rücken Sattel Säge Schale Schatz Schere Schild
Schnee Schuh Seife Sonne Spiegel Spinne Stern Stuhl Tafel Tank Tasche Teller
Tinte Tisch Topf Trommel Tube Uhr Vase Wal Wanne Würfel Zahn Zange Zelt Ziege
Zirkus Zucker Anker Apfel Arzt Auge Bad Bär Baum Becken Berg Bett Bild Blitz
Blume Boot Brief Brille Brot Buch Burg Dach Dorn Drache Dusche Eis Engel Ente
Eule Fabrik Fahne Farbe Fass Fenster Feuer Film Fisch Flasche Floh Flöte Frosch
Gans Garten Geist Geld Gift Gitarre Glas Gold Gras Gurke Hafen Hai Hammer Hand
Harfe Haus Haut Held Herz Himmel Hirsch Honig Hose Hotel Insel Jacke Jäger
Kabel Kaffee Käfer Kakao Kamel Kanal Kanone Kasse Katze Keller Kino Kirche
Kirsche Klavier Kleber Knochen Koch Komet Kopf Krake Krebs Krokodil Kuh Kunst
Land Laser Laus Leder Licht Limo Löffel Luft Magier Mais Märchen Markt Meer
Messer Milch Möbel Motor Muschel Musik Nase Nebel Nest Ninja Oase Ofen Ohr
Oper Panda Papier Park Pfeffer Pfote Pinguin Pirat Pizza Polizei Prinz Puls
Pyramide Quelle Radio Rätsel Regen Reifen Ritter Roboter Rubin Sack Salz Sand
Schaf Schal Schiff Schrank Schwan Seil Sessel Sirene Ski Socke Sofa Spion
Stadt Staub Strand Straße Sturm Suppe Tanne Tee Teppich Tiger Toast Tomate
Traum Treppe Tulpe Tunnel Vampir Vogel Vulkan Wagen Wald Wasser Wecker Wolke
Wolf Wurm Wurst Wüste Zauber Zaun Zebra Zwerg Zwiebel Ahorn Alarm Alpen
Ameise Antenne Arena Asche Ast Auto Axt Baby Bagger Ballon Banane Batterie
Becher Beere Besen Beton Biene Bier Bombe Bonbon Börse Boxer Brett Brunnen
Büffel Bürste Butter Chip Code Computer Daumen Delfin Diamant Diesel Disco
Dose Draht Dschungel Echo Eimer Elefant Eltern Erbse Fackel Fallschirm Faust
Festung Fieber Finger Flamme Flut Formel Fußball Gabel Galgen Garage Gas
Geige Gewitter Giraffe Gletscher Gorilla Grab Gürtel Hagel Hecke Heft Helm
Hexe Hölle Höhle Holz Hummel Igel  Jeans Joker Kaktus Kalender Kanu
Kapitän Karussell Käse Kaugummi Kegel  Kino Klee Klinge Knoten Kobold
Kohle Komma Kompass Konzert Kopfkissen Korken Kostüm Kraft Kralle Kranich
Kräuter Krieg Krücke Küche Kühlschrank Kurve Labor Lager Lakritz Lasso Laterne
Lawine Leim Leuchtturm Lineal Lippe Loch Lupe Magnet Mammut Mandel Manege
Marmor Mast Matrose Mauer Medaille Mehl Melone Mikrofon Möwe Mumie Münze
Muskel Nilpferd Nudel Oktopus Olive Orange Orkan Paket Palast Panzer
Papagei Paprika Parfüm Pfanne Pfau Pflanze Pfütze Pille Pinzette Plakat
Popcorn Prinzessin Propeller Puzzle Quark Rabe Rahmen Rasierer Ratte Raum
Reh Reiter Rentier Rettich Riegel Rinde Robbe  Rucksack Rüssel Rutsche
Saft Salami Salat Sauna Schach Schatten Schaukel Schaum Scheune Schinken
Schlitten Schlüssel Falter Schnabel Schnur Schokolade Schornstein
Schraube Schublade Schule Schwamm Schwert Segel Sekt Senf Sense Sieb Silber
Sirup Skelett Smaragd Socken Spaten Spatz Speer Spinat Spritze Stachel Stall
Star Statue Stempel Stiefel Stier Storch Strumpf Sumpf Tablett Tacho Tapete
Tasse Taxi Teich Tempel Tennis Theater Thron Tinte Toilette Tonne Torte
Trampolin Traube Trophäe Truthahn Tuba Turban Turbine Ufo Uniform Ventil
Vorhang Waage Waffel Wappen Waschbär Watte Weide Wein Weizen Wespe Wiege
Wiese Wikinger Windel Winter Wippe Wolle Zahnrad Zapfen Zebra Zeitung Zepter
Ziegel Zitrone Zoo Zunge Zwilling Adler Agent Akku Album Alien Ampel Angel
Anzug Apotheke Aquarium Arche Archiv Ärmel Asteroid Atom Auktion Bahn Balkon
Band Bart Basis Bauch Bein Benzin Bibel Bikini Blase Blei Block Bluse Bohne
Bohrer Bord Botschaft Brand Braut Brei Brücke Bühne Bürger Bus Café Chaos
Chor Clown Dampf Deich Detektiv Dieb Dino Dirigent Dolch Dom Donner Dorf
Drohne Düne Ecke Ei Eiche Eimer Elfe  Energie Erfinder Fähre Faden
Falke Fächer Feld Fels Ferien Fett Figur Filter Flasche Flagge Fluss Folie
Föhn Forscher Foto Frost Funke Futter Galaxie Garnele Gast Gebirge Gehirn
Gelee Gemälde Gepard Gipfel Gips Glück Gnom Gong Gravur Grenze Griff Grill
Gruft Gulasch Gummi Gutschein Hacke Hälfte Halle Hals Handy Hantel Haken
Harke Heizung Hemd Hexe Hitze Hobel Hof Höhe  Hupe Hütte Hymne
Imker Impfung Joghurt Journal Jubel Junge Kabine Kai Kajak Kalb Kamin Kampf
Kapsel Karate Karotte Karpfen Kater Kegel Kelle Kern Kessel Kissen Klippe
Klo Kloster Knall Knete Koala Kobra Koffein Kolibri Kommode  Korn
Korsett Kosmos Kran Kreide Kreis Krimi Krug Kruste Kufe Küken Kupfer Kutsche
Labyrinth Lack Lama Lappen Lasagne Laub Lava Lehrer Leopard Libelle Liebe
Lift Likör Lilie Liste Lotto Luchs Lücke Luke Made Magen Mähne Malerei Mango
Manager Mandarine Marder Marine Marke Maschine Matratze Medizin Meister Mensch
Meteor Metro Miete Mikroskop Minze Mixer Modell Mönch Monster Moor Moos
Mops Mörser Mosaik Motte Mühle Müll Mund Museum Mütze Nacht Nadelöhr Narbe
Narr Nashorn Natter Neon Nerv Niere Nixe Nonne Norden Notar Null Oboe Ochse
Ohrring Öl Omelett Onkel Orakel Orchester Orden Orient Paddel Pagode Panik
Pantoffel Papst Parade Pech Pedal Pegel Pelz Pendel Perle Perücke Pfand
Pfeil Pfirsich Pfund Phantom Pickel Picknick Pilz Pinnwand Pistole Plan
Plüsch Pokal Pol Polster Portal Poster Pracht Praxis Preis Prisma Profi
Projekt Prosa Protest Pudding Puder Pudel Pullover Pulver Pumpe Punkt
Qualle Quiz Rabatt Rache Radar Rampe Rand Rasse Raubtier Rauch Rechnung
Reform Regal Reise Rekord Rennen Rente Revier Rezept Rind Rinne Rippe Robe
Rodeo Roggen Rollschuh Rost Rudel Ruder Ruine Rum Runde Rüstung Safari Saite
Salbe Samen Samt Sänfte Sardine Satellit Satz Sauger Schacht Schädel
 Schemel Schicht Schienen Schlag Schlamm Schleim Schleife
Schmuck Schnitzel Schnuller Schokokuss Schrei Schrott Schulter Schürze
Schwanz Schwein Seele See Segler Sekunde Senat Serum Sheriff Sichel Siegel
Signal Sitz Skandal Skizze Smoking Soldat Sommer Sonde Spaghetti Spalt
Speck Speicher Spiel Spitze Sport Sprache Spray Spur Stab Stadion Stahl
Stapel Station Steak Stecker Steg Stein Steppe Stimme Stirn Stoff Strahl
Strand Streik Stroh Strudel Studio Stufe Stunde Sushi Symbol Szene Tabak
Tacker Takt Tal Talent Tanz Tarnung Tatze Taucher Tausch Teig Telefon
Teleskop Tempo Terminal Teufel Text Thermometer Ticket Tinktur Titan Toaster
Tofu Ton Topas Torpedo Tracht Traktor Trend Tresor Tribüne Trick Trinkgeld
Tritt Trolley Tropen Truhe Thunfisch Tür Turnier Türsteher Tusche Ufer Umhang
Universum Unwetter Urlaub Urwald Vanille Verband Vers Video Villa Virus Visier
Vitamin Vlies Volk Vollmond Wächter Waffe Wal Wange Ware Warze Watt Weg
Weiche Welpe Werft Werk Wette Wetter Wiesel Wind Wipfel Wirbel Wirt Witz
Wodka Wohnung Wrack Wunde Wunder Wunsch Zacke Zahl Zander Zecke Zehe Zeichen
Zeit Zentrum Zettel Zeuge Ziel Zimmer Zimt Zinn Zins Zitat Zoll Zone Zopf
Zukunft Zwerg Zwirn Zyklop Ader Akte Alm Amsel Anwalt Apfelbaum Asphalt
Bambus Baron Basar Bergbau Biber Bistro Blech Boje Bude Bunker Burger
Butler Dackel Dattel Diadem Dirndl Dynamit Echse Eisberg Ekel Elch Erdbeere
Feige Fjord Flosse Flugzeug Fohlen Frack Gecko Geysir Gondel Granit Greif
Hafer Hammel Harz Hecht Heuschrecke Holunder Hydrant Jaguar Jet Joch Juwel
Kaiser Kakadu Kandidat Kaninchen Kantine Kapuze Karamell Kastanie Keks
Klinik Knast Kokosnuss  Kondor Krater Kristall Kröte Kuckuck Kürbis
Lachs Lavendel Lebkuchen Leguan Lehm Lerche  Lorbeer Lotus
Marmelade Marzipan Meerjungfrau Meißel Moped Mumie Murmel Muskat Nougat
Obelisk Otter Pantomime Papaya Pavian Pfannkuchen Pflaume Pistazie Polarstern
Pommes Quitte Radieschen Regenbogen Rosine Rubel Safran Saturn Schakal
Schlumpf Schneemann Schwalbe Seepferd Skorpion Spargel Spuk Stachelbeere
Stadtmauer Taifun Tornado Trüffel Tsunami Tukan Wachtel Walross Wasserfall
Hochhaus Yeti Zauberer Zikade Zirkuszelt Zucchini
`;

/** Alle Wörter, ohne Duplikate (Groß-/Kleinschreibung egal). */
export const WORDS: string[] = (() => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const w of RAW.split(/\s+/)) {
    const word = w.trim();
    if (!word || word.length > 12) continue;
    const key = word.toLocaleLowerCase("de");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(word);
  }
  return out;
})();
