// js/widgets/registry.js – Metadaten-Katalog für alle 129 Coden Chat-Elemente (14 Basis + 115 neue).
// Reines ES-Modul ohne Browser-DOM-Abhängigkeiten, damit es in Node-Tests & System-Prompt importierbar bleibt.

export const WIDGET_CATEGORIES = [
    { id: 'all', label: 'Alle', icon: 'apps' },
    { id: 'live', label: 'Wetter & Live-Daten', icon: 'partly_cloudy_day' },
    { id: 'github', label: 'GitHub & Dev', icon: 'code' },
    { id: 'finance', label: 'Finanzen & Krypto', icon: 'trending_up' },
    { id: 'search', label: 'Suche & Medien', icon: 'travel_explore' },
    { id: 'travel', label: 'Karten & Reisen', icon: 'map' },
    { id: 'charts', label: 'Diagramme & Daten', icon: 'monitoring' },
    { id: 'productivity', label: 'Planung & Arbeit', icon: 'view_kanban' },
    { id: 'science', label: 'Schule & Wissen', icon: 'science' },
    { id: 'tools', label: 'Tools & Generatoren', icon: 'build' },
    { id: 'lifestyle', label: 'Sport & Alltag', icon: 'fitness_center' },
    { id: 'core', label: 'Basis-Elemente', icon: 'auto_awesome' }
];

const CORE_CATALOG = [
    { id: 'quiz', name: 'Interaktives Quiz', category: 'core', icon: 'quiz', desc: 'Multiple-Choice-Quiz mit Hinweisen, Erklärung & Auswertung', sample: '<quiz title="Schnell-Quiz">\n? Welche Programmiersprache läuft direkt im Browser?\n+ JavaScript\n- Rust\n- Swift\n! Denke an das Web.\n> JavaScript ist die native Sprache aller Browser.\n</quiz>' },
    { id: 'flashcards', name: 'Karteikarten', category: 'core', icon: 'style', desc: 'Wendbare Lernkarten mit Gewusst-Zähler', sample: '<flashcards title="Grundlagen">\nHTML :: Struktur einer Webseite\nCSS :: Gestaltung & Layout\nJS :: Interaktivität\n</flashcards>' },
    { id: 'steps', name: 'Schritt-Anleitung', category: 'core', icon: 'format_list_numbered', desc: 'Nummerierte Schritt-für-Schritt-Karten', sample: '<steps>\nVorbereiten: Projektordner anlegen.\nStarten: Server mit npm start hochfahren.\nPrüfen: Seite im Browser testen.\n</steps>' },
    { id: 'stats', name: 'Kennzahlen', category: 'core', icon: 'monitoring', desc: 'Wichtige Metriken auf einen Blick', sample: '<stats>\n99,9 % | Verfügbarkeit | grün\n42 ms | Antwortzeit | blau\n129 | Chat-Elemente | lila\n</stats>' },
    { id: 'proscons', name: 'Vor- & Nachteile', category: 'core', icon: 'thumbs_up_down', desc: 'Zweispaltige Gegenüberstellung', sample: '<proscons>\n+ Sehr schnell\n+ Live-Daten\n- Internet nötig\n</proscons>' },
    { id: 'bars', name: 'Balkenvergleich', category: 'core', icon: 'bar_chart', desc: 'Horizontale Vergleichsbalken', sample: '<bars title="Beliebtheit" unit=" %">\nJavaScript | 64 | blau\nPython | 51 | grün\nTypeScript | 39 | lila\n</bars>' },
    { id: 'tabs', name: 'Tabs', category: 'core', icon: 'tab', desc: 'Mehrere Ansichten umschaltbar', sample: '<tabs>\n## Kurz\nKompakte Übersicht.\n## Detail\nAusführliche Erklärung mit Beispielen.\n</tabs>' },
    { id: 'plot', name: 'Funktionsgraph', category: 'core', icon: 'show_chart', desc: 'Interaktiver Mathe-Graph mit Fadenkreuz', sample: '<plot title="Parabel" x="-4..4">\nf(x) = x^2 - 2 | blau\ng(x) = x + 1 | rot\n</plot>' },
    { id: 'pie', name: 'Kreisdiagramm', category: 'core', icon: 'pie_chart', desc: 'Donut-Diagramm für Anteile & Prozente', sample: '<pie title="Zeitaufteilung" unit=" %">\nCode | 50 | blau\nDesign | 30 | lila\nTests | 20 | grün\n</pie>' },
    { id: 'lernplan', name: 'Lernplan', category: 'core', icon: 'event_note', desc: 'Wochenplan direkt fürs Lern-Studio', sample: '<lernplan title="Prüfungswoche">\n2026-12-01 | 16:00 | 45 | Mathe | Quadratische Gleichungen\n2026-12-02 | 17:00 | 30 | Englisch | Vokabeln\n</lernplan>' },
    { id: 'handwriting', name: 'Handschrift', category: 'core', icon: 'stylus_note', desc: 'Lösungen auf Karopapier in deiner Handschrift', sample: '<handwriting title="Aufgabe 1" paper="karo">\nAufgabe 1\nx² - 4 = 0\n→ ==grün:x₁ = 2, x₂ = -2==\n</handwriting>' },
    { id: 'browser', name: 'Web-Vorschau', category: 'core', icon: 'public', desc: 'Vorschaukarte mit Öffnen im Split-Browser', sample: '<browser url="https://de.wikipedia.org" title="Wikipedia">\nDie freie Enzyklopädie mit Millionen Artikeln.\n</browser>' },
    { id: 'spotifycard', name: 'Spotify-Karte', category: 'core', icon: 'music_note', desc: 'Steuerung und Suche für Spotify', sample: '<spotifycard></spotifycard>' },
    { id: 'connectorcard', name: 'Konnektor-Karte', category: 'core', icon: 'hub', desc: 'Ergebnisse verbundener Dienste', sample: '<connectorcard></connectorcard>' }
];

export const EXTRA_CATALOG = [
    // 1. Live-Daten & Wetter (10)
    { id: 'weather', name: 'Live-Wetter', category: 'live', icon: 'partly_cloudy_day', live: true, desc: 'Aktuelles Wetter, 7-Tage-Vorhersage, Wind & Regen (Open-Meteo)', sample: '<weather city="Berlin"/>' },
    { id: 'weather_hourly', name: 'Stündliches Wetter', category: 'live', icon: 'schedule', live: true, desc: '24-Stunden Temperatur- & Regenverlauf', sample: '<weather_hourly city="München"/>' },
    { id: 'air_quality', name: 'Luftqualität (AQI)', category: 'live', icon: 'air', live: true, desc: 'Live EU-AQI, Feinstaub PM2.5/PM10 & Ozon', sample: '<air_quality city="Hamburg"/>' },
    { id: 'uv_index', name: 'UV-Index', category: 'live', icon: 'wb_sunny', live: true, desc: 'Aktuelle UV-Belastung & Sonnenschutz-Empfehlung', sample: '<uv_index city="Köln"/>' },
    { id: 'sun_moon', name: 'Sonne & Mond', category: 'live', icon: 'wb_twilight', live: true, desc: 'Sonnenauf- & -untergang, Tageslänge & Mondphase', sample: '<sun_moon city="Frankfurt"/>' },
    { id: 'tides', name: 'Gezeiten (Ebbe & Flut)', category: 'live', icon: 'waves', desc: 'Hoch- und Niedrigwasser-Übersicht', sample: '<tides location="Sylt (List)">\nHochwasser | 06:42 | +1,8 m\nNiedrigwasser | 12:58 | -0,2 m\nHochwasser | 19:11 | +1,9 m\n</tides>' },
    { id: 'earthquake', name: 'Live-Erdbeben', category: 'live', icon: 'public', live: true, desc: 'Aktuelle globale Erdbeben (USGS Live-Feed)', sample: '<earthquake min="4.5"/>' },
    { id: 'world_clock', name: 'Weltuhr (Live)', category: 'live', icon: 'schedule', live: true, desc: 'Tickende Echtzeit-Uhren für mehrere Zeitzonen', sample: '<world_clock zones="Europe/Berlin,America/New_York,Asia/Tokyo,Europe/London"/>' },
    { id: 'timezone_convert', name: 'Zeitzonen-Umrechner', category: 'live', icon: 'update', desc: 'Interaktiver Zeitvergleich zwischen Städten', sample: '<timezone_convert from="Europe/Berlin" to="America/New_York" time="15:00"/>' },
    { id: 'flight_status', name: 'Flugstatus-Karte', category: 'live', icon: 'flight', desc: 'Flugnummer, Route, Gate, Status & Zeiten', sample: '<flight_status code="LH400" status="Pünktlich">\nVon: Frankfurt (FRA)\nNach: New York (JFK)\nAbflug: 11:00\nAnkunft: 13:45\nGate: Z62\n</flight_status>' },

    // 2. GitHub & Developer Suite (15)
    { id: 'github_preview', name: 'GitHub Live-Vorschau', category: 'github', icon: 'play_circle', live: true, desc: 'Interaktive Live-Vorschau von GitHub-Web-Repos direkt im Chat', sample: '<github_preview repo="mdn/dom-examples"/>' },
    { id: 'github_repo', name: 'GitHub Repo-Karte', category: 'github', icon: 'folder_code', live: true, desc: 'Live-Sterne, Forks, Sprache, Lizenz & Themen', sample: '<github_repo repo="facebook/react"/>' },
    { id: 'github_tree', name: 'GitHub Dateibaum', category: 'github', icon: 'account_tree', live: true, desc: 'Interaktiver Repo-Explorer mit Klick-Code-Vorschau', sample: '<github_tree repo="expressjs/express"/>' },
    { id: 'github_file', name: 'GitHub Code-Viewer', category: 'github', icon: 'code', live: true, desc: 'Syntax-Code-Ansicht einer Datei mit Zeilennummern & Kopieren', sample: '<github_file repo="expressjs/express" path="package.json"/>' },
    { id: 'github_readme', name: 'GitHub README', category: 'github', icon: 'description', live: true, desc: 'Gerenderte README-Vorschau eines GitHub-Repos', sample: '<github_readme repo="expressjs/express"/>' },
    { id: 'github_diff', name: 'GitHub Commit-Diff', category: 'github', icon: 'difference', live: true, desc: 'Farbiger Code-Diff (+ / -) für Commits', sample: '<github_diff repo="expressjs/express"/>' },
    { id: 'github_pr', name: 'GitHub Pull Requests', category: 'github', icon: 'merge', live: true, desc: 'Live-Liste offener & gemergter Pull Requests', sample: '<github_pr repo="facebook/react"/>' },
    { id: 'github_issue', name: 'GitHub Issues', category: 'github', icon: 'bug_report', live: true, desc: 'Live-Issues mit Labels, Autor & Kommentarzahl', sample: '<github_issue repo="facebook/react"/>' },
    { id: 'github_release', name: 'GitHub Releases', category: 'github', icon: 'new_releases', live: true, desc: 'Aktuelle Versionen & Release-Notes', sample: '<github_release repo="vitejs/vite"/>' },
    { id: 'github_actions', name: 'GitHub Actions Status', category: 'github', icon: 'pending_actions', live: true, desc: 'Live CI/CD Workflow-Läufe (Success/Failed/Running)', sample: '<github_actions repo="vitejs/vite"/>' },
    { id: 'github_contributors', name: 'GitHub Contributors', category: 'github', icon: 'groups', live: true, desc: 'Top-Mitwirkende mit Avataren & Commit-Balken', sample: '<github_contributors repo="vitejs/vite"/>' },
    { id: 'github_langs', name: 'GitHub Sprachen', category: 'github', icon: 'data_usage', live: true, desc: 'Programmiersprachen-Verteilung eines Repos', sample: '<github_langs repo="microsoft/vscode"/>' },
    { id: 'github_commits', name: 'GitHub Commits', category: 'github', icon: 'commit', live: true, desc: 'Letzte Commits mit SHA, Autor & Klick-Diff', sample: '<github_commits repo="vitejs/vite"/>' },
    { id: 'github_profile', name: 'GitHub Profil', category: 'github', icon: 'person', live: true, desc: 'Entwicklerprofil mit Bio, Followern & Top-Repos', sample: '<github_profile user="torvalds"/>' },
    { id: 'code_sandbox', name: 'Mini Code-Sandbox', category: 'github', icon: 'terminal', desc: 'Editierbare HTML/CSS/JS-Live-Sandbox im Chat', sample: '<code_sandbox title="Zähler-Demo">\n<button id="b" style="padding:10px 18px;font-size:15px">Klicks: 0</button>\n<script>let n=0;b.onclick=()=>b.textContent="Klicks: "+(++n);</script>\n</code_sandbox>' },

    // 3. Finanzen & Krypto (10)
    { id: 'stock', name: 'Live-Aktienkurs', category: 'finance', icon: 'candlestick_chart', live: true, desc: 'Echtzeit-Kurs, Tagesänderung & 1M-Sparkline', sample: '<stock symbol="AAPL"/>' },
    { id: 'crypto', name: 'Live-Krypto', category: 'finance', icon: 'currency_bitcoin', live: true, desc: 'Live-Kurs in EUR/USD, 24h-Change & Marktkapitalisierung', sample: '<crypto coin="bitcoin"/>' },
    { id: 'currency', name: 'Währungsrechner (Live)', category: 'finance', icon: 'currency_exchange', live: true, desc: 'Interaktiver Live-Umrechner mit EZB-Wechselkursen', sample: '<currency from="EUR" to="USD" amount="100"/>' },
    { id: 'portfolio', name: 'Portfolio-Übersicht', category: 'finance', icon: 'pie_chart', desc: 'Depot-Positionen mit Gewichtung & Rendite', sample: '<portfolio title="Muster-Depot">\nMSCI World ETF | 5500 € | +12,4 %\nApple | 2400 € | +18,1 %\nCash | 1100 € | +2,5 %\n</portfolio>' },
    { id: 'budget', name: 'Budget-Planer', category: 'finance', icon: 'account_balance_wallet', desc: 'Einnahmen vs. Ausgaben mit Sparquote', sample: '<budget title="Monatsbudget">\nEinnahme | Gehalt | 2800\nAusgabe | Miete | 950\nAusgabe | Lebensmittel | 380\nAusgabe | Freizeit | 220\n</budget>' },
    { id: 'invoice', name: 'Rechnungs-Vorschau', category: 'finance', icon: 'receipt_long', desc: 'Positionen, Netto, MwSt. & Gesamtbetrag', sample: '<invoice title="Rechnung #2026-04" tax="19">\nWebdesign | 1 | 850\nEntwicklung (Std.) | 6 | 95\nHosting (Jahr) | 1 | 120\n</invoice>' },
    { id: 'pricing', name: 'Preistabelle', category: 'finance', icon: 'sell', desc: 'Vergleich von Tarifen / Plänen', sample: '<pricing>\nStarter | 0 €/Monat | Basis-Features, 3 Projekte\nPro | 19 €/Monat | Unbegrenzt, Priorität | empfohlen\nTeam | 49 €/Monat | 5 Plätze, Admin-Konsole\n</pricing>' },
    { id: 'roi_calc', name: 'ROI-Rechner', category: 'finance', icon: 'calculate', desc: 'Interaktiver Return-on-Investment-Rechner', sample: '<roi_calc invest="1000" return="1450"/>' },
    { id: 'loan_calc', name: 'Kreditrechner', category: 'finance', icon: 'real_estate_agent', desc: 'Monatsrate, Gesamtzins & Tilgung interaktiv', sample: '<loan_calc amount="20000" rate="4.5" years="5"/>' },
    { id: 'compound_calc', name: 'Zinseszins-Rechner', category: 'finance', icon: 'savings', desc: 'Interaktiver Spar- & Zinseszins-Simulator mit Kurve', sample: '<compound_calc start="1000" monthly="150" rate="7" years="15"/>' },

    // 4. Suche, Web & Medien (12)
    { id: 'search_results', name: 'Web-Suchergebnisse', category: 'search', icon: 'search', live: true, desc: 'Quellen-Karten, Bild-Strip & News direkt im Chat', sample: '<search_results q="Quantencomputer 2026"/>' },
    { id: 'news_feed', name: 'News-Feed', category: 'search', icon: 'newspaper', live: true, desc: 'Aktuelle Schlagzeilen zu einem Thema (Google News)', sample: '<news_feed q="Technologie"/>' },
    { id: 'image_gallery', name: 'Bildergalerie', category: 'search', icon: 'photo_library', live: true, desc: 'Bilder-Raster mit Lightbox-Ansicht', sample: '<image_gallery q="Alpen Berge"/>' },
    { id: 'youtube', name: 'YouTube-Video', category: 'search', icon: 'smart_display', live: true, desc: 'YouTube-Video direkt im Chat abspielen (per Suche, Link oder Video-ID)', sample: '<youtube q="JavaScript in 100 Sekunden"/>' },
    { id: 'video_card', name: 'Video-Karte', category: 'search', icon: 'smart_display', desc: 'Video-Vorschau / YouTube-Player mit Kanal, Dauer & Direktlink', sample: '<video_card title="JavaScript in 100 Sekunden" channel="Fireship" duration="2:36" url="https://www.youtube.com/watch?v=DHjqpvDnNGE"/>' },
    { id: 'podcast_card', name: 'Podcast-Karte', category: 'search', icon: 'podcasts', desc: 'Episode, Show, Dauer & Beschreibung', sample: '<podcast_card title="KI im Alltag" show="Tech Briefing" duration="34 min">\nEin Gespräch über moderne Assistenten und offene Standards.\n</podcast_card>' },
    { id: 'music_track', name: 'Song-Karte', category: 'search', icon: 'album', desc: 'Titel, Künstler, Album, Dauer & Genre', sample: '<music_track title="Blinding Lights" artist="The Weeknd" album="After Hours" duration="3:20" year="2020"/>' },
    { id: 'book_card', name: 'Buch-Karte', category: 'search', icon: 'menu_book', desc: 'Buchtitel, Autor, Bewertung, Seiten & Kurzbeschreibung', sample: '<book_card title="Clean Code" author="Robert C. Martin" year="2008" rating="4.7" pages="464">\nEin Handbuch für saubere, wartbare Softwarearchitektur.\n</book_card>' },
    { id: 'movie_card', name: 'Film- & Serien-Karte', category: 'search', icon: 'movie', desc: 'Titel, Jahr, Laufzeit, Genre, Rating & Handlung', sample: '<movie_card title="Interstellar" year="2014" rating="8.7" runtime="169 min" genre="Sci-Fi · Drama">\nEin Team reist durch ein Wurmloch, um eine neue Heimat für die Menschheit zu finden.\n</movie_card>' },
    { id: 'product_card', name: 'Produkt-Karte', category: 'search', icon: 'shopping_bag', desc: 'Produkt, Preis, Bewertung, Pros & Shop-Link', sample: '<product_card title="Sony WH-1000XM5" price="299 €" rating="4.6" store="Elektronik">\nStarkes Active Noise Cancelling, 30 Std. Akku, Multipoint Bluetooth.\n</product_card>' },
    { id: 'price_compare', name: 'Preisvergleich', category: 'search', icon: 'compare_arrows', desc: 'Angebote mehrerer Shops sortiert nach Bestpreis', sample: '<price_compare title="Kopfhörer Preisvergleich">\nShop A | 279 € | Auf Lager | https://example.com\nShop B | 295 € | Versand frei | https://example.com\nShop C | 309 € | 2 Tage | https://example.com\n</price_compare>' },
    { id: 'link_card', name: 'Link-Vorschaukarte', category: 'search', icon: 'link', desc: 'Kompakte Link-Karte mit Domain & Öffnen im Browser', sample: '<link_card url="https://developer.mozilla.org/de/" title="MDN Web Docs">\nOffizielle Dokumentation für HTML, CSS und JavaScript.\n</link_card>' },
    { id: 'social_post', name: 'Social-Post-Vorschau', category: 'search', icon: 'forum', desc: 'Vorschaukarte für Social-Media-Beiträge', sample: '<social_post author="Coden Dev" handle="@coden_ai" platform="X" likes="412" reposts="68">\nNeuer Multi-Tab Visual-Browser und 100+ interaktive Live-Elemente sind jetzt live!\n</social_post>' },

    // 5. Karten, Reisen & Orte (8)
    { id: 'map_card', name: 'Interaktive Karte', category: 'travel', icon: 'map', live: true, desc: 'Echte OpenStreetMap-Karte für Stadt oder Koordinaten', sample: '<map_card lat="52.52" lon="13.405" label="Berlin"/>' },
    { id: 'route_card', name: 'Routen-Karte', category: 'travel', icon: 'directions', desc: 'Start, Ziel, Distanz, Fahrzeit & Zwischenstopps', sample: '<route_card from="Berlin" to="München" distance="585 km" duration="5 h 35 min" mode="Auto">\nLeipzig (Pause)\nNürnberg\nMünchen Zentrum\n</route_card>' },
    { id: 'place_card', name: 'Orts-Karte', category: 'travel', icon: 'location_on', desc: 'Sehenswürdigkeit/Restaurant mit Adresse, Zeiten & Rating', sample: '<place_card name="Brandenburger Tor" rating="4.8" category="Wahrzeichen" hours="24 Stunden geöffnet">\nPariser Platz, 10117 Berlin\n</place_card>' },
    { id: 'itinerary', name: 'Reiseplan', category: 'travel', icon: 'luggage', desc: 'Tagesweise gegliederte Reise-Etappen', sample: '<itinerary title="Wochenende in Rom">\nTag 1 | 10:00 | Kolosseum & Forum Romanum\nTag 1 | 15:00 | Trevi-Brunnen & Spanische Treppe\nTag 2 | 09:30 | Vatikanische Museen\n</itinerary>' },
    { id: 'packing_list', name: 'Packliste', category: 'travel', icon: 'backpack', desc: 'Abhakbare Reise-Packliste mit Fortschritt', sample: '<packing_list title="Städtetrip">\nReisepass / Ausweis\nLadekabel & Powerbank\nWetterfeste Jacke\nBequeme Schuhe\n</packing_list>' },
    { id: 'hotel_card', name: 'Unterkunfts-Karte', category: 'travel', icon: 'hotel', desc: 'Hotel mit Preis/Nacht, Bewertung & Ausstattung', sample: '<hotel_card name="Motel One Berlin-Mitte" price="109 € / Nacht" rating="4.5" location="Berlin-Mitte">\nWLAN · Frühstück optional · 24h Rezeption\n</hotel_card>' },
    { id: 'distance_calc', name: 'Entfernungsrechner', category: 'travel', icon: 'straighten', desc: 'Luftlinie & geschätzte Reisezeit berechnen', sample: '<distance_calc from="Berlin" to="Paris" km="878"/>' },
    { id: 'country_card', name: 'Länder-Steckbrief (Live)', category: 'travel', icon: 'flag', live: true, desc: 'Live-Flagge, Hauptstadt, Einwohner, Währung & Sprachen', sample: '<country_card country="Germany"/>' },

    // 6. Diagramme & Daten (12)
    { id: 'line_chart', name: 'Liniendiagramm', category: 'charts', icon: 'show_chart', desc: 'SVG-Liniendiagramm mit Hover-Werten', sample: '<line_chart title="Wachstum" unit=" Nutzer">\nJan | 120\nFeb | 185\nMär | 240\nApr | 310\nMai | 420\n</line_chart>' },
    { id: 'area_chart', name: 'Flächendiagramm', category: 'charts', icon: 'area_chart', desc: 'Gefülltes Verlaufsdiagramm', sample: '<area_chart title="Umsatz (Tsd. €)">\nQ1 | 45\nQ2 | 62\nQ3 | 78\nQ4 | 104\n</area_chart>' },
    { id: 'scatter_chart', name: 'Streudiagramm', category: 'charts', icon: 'scatter_plot', desc: 'X/Y-Punktwolke mit Beschriftung', sample: '<scatter_chart title="Lernzeit vs. Punkte">\nA | 2 | 55\nB | 4 | 71\nC | 6 | 83\nD | 8 | 94\n</scatter_chart>' },
    { id: 'radar_chart', name: 'Netzdiagramm (Radar)', category: 'charts', icon: 'radar', desc: 'Multi-Achsen-Profilvergleich', sample: '<radar_chart title="Skill-Profil">\nFrontend | 90\nBackend | 80\nDesign | 85\nTesting | 70\nDevOps | 65\n</radar_chart>' },
    { id: 'heatmap', name: 'Heatmap', category: 'charts', icon: 'grid_on', desc: 'Farbcodierte Intensitäts-Matrix', sample: '<heatmap title="Aktivität nach Wochentag">\nMo | 3, 6, 8, 5\nDi | 4, 9, 7, 6\nMi | 2, 5, 9, 8\nDo | 6, 8, 6, 4\n</heatmap>' },
    { id: 'gauge', name: 'Tacho / Gauge', category: 'charts', icon: 'speed', desc: 'Halbkreis-Fortschritts- oder Score-Anzeige', sample: '<gauge value="84" max="100" label="Performance Score" unit=" / 100"/>' },
    { id: 'sparkline', name: 'Sparkline-Zeilen', category: 'charts', icon: 'ssid_chart', desc: 'Kompakte Mini-Trends pro Kennzahl', sample: '<sparkline title="Wochentrends">\nBesucher | 120,145,132,168,190,210,240 | +18 %\nUmsatz | 40,42,39,48,51,55,61 | +12 %\n</sparkline>' },
    { id: 'funnel', name: 'Funnel / Trichter', category: 'charts', icon: 'filter_alt', desc: 'Conversion-Stufen mit Prozentabfall', sample: '<funnel title="Onboarding-Trichter">\nBesucher | 10000\nRegistriert | 3200\nAktiv | 1850\nPro-Abo | 420\n</funnel>' },
    { id: 'treemap', name: 'Treemap', category: 'charts', icon: 'dashboard', desc: 'Flächenproportionale Aufteilung', sample: '<treemap title="Speicherverbrauch (GB)">\nVideos | 42\nFotos | 26\nApps | 18\nDokumente | 9\n</treemap>' },
    { id: 'gantt', name: 'Gantt-Zeitplan', category: 'charts', icon: 'view_timeline', desc: 'Projektphasen auf einer Zeitachse', sample: '<gantt title="Release-Plan">\nKonzept | 1 | 3 | blau\nEntwicklung | 3 | 8 | lila\nTesting | 7 | 10 | grün\nLaunch | 10 | 11 | orange\n</gantt>' },
    { id: 'matrix', name: '2×2-Matrix', category: 'charts', icon: 'grid_view', desc: 'Vier-Quadranten-Bewertung', sample: '<matrix title="Prioritäten" x="Aufwand" y="Wirkung">\nQuick Wins: Caching, Kompression\nGroße Projekte: Multi-Tab Browser\nNebenbei: Icons prüfen\nSpäter: Seltene Exporte\n</matrix>' },
    { id: 'kpi_grid', name: 'KPI-Dashboard', category: 'charts', icon: 'analytics', desc: 'Karten-Raster mit Wert, Delta & Trendpfeil', sample: '<kpi_grid>\nAktive Nutzer | 14.820 | +14,2 % | up\nLadezeit | 180 ms | -22 % | up\nFehlerrate | 0,12 % | -0,05 % | up\n</kpi_grid>' },

    // 7. Produktivität & Planung (12)
    { id: 'kanban', name: 'Kanban-Board', category: 'productivity', icon: 'view_kanban', desc: 'Interaktives Board (Offen / In Arbeit / Erledigt)', sample: '<kanban title="Sprint-Board">\nOffen | Dokumentation aktualisieren\nIn Arbeit | Browser Visual-Proxy\nIn Arbeit | GitHub Live-Vorschau\nErledigt | Websuche reparieren\n</kanban>' },
    { id: 'checklist', name: 'Interaktive Checkliste', category: 'productivity', icon: 'checklist', desc: 'Abhakbare Aufgaben mit Live-Fortschrittsbalken', sample: '<checklist title="Launch-Check">\n[x] Backend-Routen prüfen\n[ ] Browser-Ansicht testen\n[ ] Widgets im Chat ausprobieren\n</checklist>' },
    { id: 'timeline', name: 'Zeitleiste', category: 'productivity', icon: 'timeline', desc: 'Chronologische Meilensteine', sample: '<timeline title="Projekt-Meilensteine">\n09:00 | Kickoff & Planung\n11:30 | Erster Prototyp\n15:00 | Live-Demo & Feedback\n</timeline>' },
    { id: 'roadmap', name: 'Produkt-Roadmap', category: 'productivity', icon: 'alt_route', desc: 'Phasenweise Roadmap (Jetzt / Nächstes / Später)', sample: '<roadmap title="Roadmap">\nJetzt | Multi-Tab Browser, Live-Suche\nNächstes | Offline-Modus, Team-Sync\nSpäter | Plugin-Marktplatz\n</roadmap>' },
    { id: 'calendar_view', name: 'Kalender-Ansicht', category: 'productivity', icon: 'calendar_month', desc: 'Monatskalender mit markierten Terminen', sample: '<calendar_view month="2026-12">\n3 | Mathe-Klassenarbeit\n12 | Projekt-Abgabe\n24 | Ferienbeginn\n</calendar_view>' },
    { id: 'agenda', name: 'Tages-Agenda', category: 'productivity', icon: 'today', desc: 'Strukturierter Tagesablauf mit Uhrzeiten', sample: '<agenda title="Heute">\n09:00 | Standup | 15 min\n10:00 | Deep Work: Frontend | 120 min\n14:00 | Review | 45 min\n</agenda>' },
    { id: 'okr', name: 'OKR-Tracker', category: 'productivity', icon: 'track_changes', desc: 'Objectives & Key Results mit Fortschrittsbalken', sample: '<okr title="Q4 Ziel: Beste Websuche">\nAntwortzeit unter 1,5 s | 85\nTrefferquote über 95 % | 92\n100+ Live-Elemente | 100\n</okr>' },
    { id: 'decision_matrix', name: 'Entscheidungsmatrix', category: 'productivity', icon: 'fact_check', desc: 'Gewichtete Bewertung mehrerer Optionen', sample: '<decision_matrix title="Framework-Wahl">\nKriterium | Gewicht | Option A | Option B\nGeschwindigkeit | 3 | 9 | 7\nLernkurve | 2 | 8 | 9\nÖkosystem | 2 | 9 | 8\n</decision_matrix>' },
    { id: 'swot', name: 'SWOT-Analyse', category: 'productivity', icon: 'hub', desc: 'Stärken, Schwächen, Chancen & Risiken', sample: '<swot title="App-Analyse">\nStärken: Schnell, lokal-freundlich, viele Tools\nSchwächen: Komplexer Funktionsumfang\nChancen: Live-Daten & GitHub-Integration\nRisiken: Externe API-Limits\n</swot>' },
    { id: 'eisenhower', name: 'Eisenhower-Matrix', category: 'productivity', icon: 'priority_high', desc: 'Dringend vs. Wichtig in 4 Feldern', sample: '<eisenhower>\nSofort tun: Bugfix Websuche\nPlanen: Neue Dokumentation\nDelegieren: Grafik-Export\nStreichen: Unnötige Meetings\n</eisenhower>' },
    { id: 'meeting_notes', name: 'Meeting-Protokoll', category: 'productivity', icon: 'groups', desc: 'Teilnehmer, Beschlüsse & Action Items', sample: '<meeting_notes title="Produkt-Sync" date="Heute">\nTeilnehmer: Team Frontend, Backend\nBeschluss: Visual-Proxy wird Standardansicht\nAufgabe: Tests erweitern (bis Freitag)\n</meeting_notes>' },
    { id: 'changelog', name: 'Changelog', category: 'productivity', icon: 'history', desc: 'Strukturierte Versionshistorie (Neu/Fix/Verbessert)', sample: '<changelog version="v4.2">\nNeu | Multi-Tab Visual-Browser\nNeu | 115+ interaktive Live-Widgets\nFix | Zuverlässige Websuche mit Bildern & News\n</changelog>' },

    // 8. Schule, Wissenschaft & Mathe (12)
    { id: 'periodic_element', name: 'Periodensystem-Element', category: 'science', icon: 'science', desc: 'Interaktive Element-Karte (Ordnungszahl, Masse, Schalen)', sample: '<periodic_element symbol="Au"/>' },
    { id: 'molecule', name: 'Molekül-Karte', category: 'science', icon: 'biotech', desc: 'Summenformel, Molmasse, Eigenschaften & Struktur', sample: '<molecule name="Wasser" formula="H₂O" mass="18,015 g/mol" geometry="Gewinkelt (104,5°)">\nPolares Lösungsmittel, Siedepunkt 100 °C, Schmelzpunkt 0 °C.\n</molecule>' },
    { id: 'formula_card', name: 'Formelkarte', category: 'science', icon: 'functions', desc: 'Hervorgehobene Formel mit Variablen-Legende', sample: '<formula_card title="Satz des Pythagoras" formula="a² + b² = c²">\na, b | Katheten des rechtwinkligen Dreiecks\nc | Hypotenuse (gegenüber dem rechten Winkel)\n</formula_card>' },
    { id: 'unit_convert', name: 'Einheiten-Umrechner', category: 'science', icon: 'swap_horiz', desc: 'Interaktiver Umrechner für Länge, Gewicht, Temp, Daten & Speed', sample: '<unit_convert category="length" value="5" from="km" to="mi"/>' },
    { id: 'equation_steps', name: 'Gleichungs-Schritte', category: 'science', icon: 'calculate', desc: 'Schrittweise Umformungen mit Operator rechts', sample: '<equation_steps title="Lineare Gleichung">\n3x + 6 = 21 | - 6\n3x = 15 | : 3\nx = 5 | Lösung\n</equation_steps>' },
    { id: 'truth_table', name: 'Wahrheitstabelle', category: 'science', icon: 'table_chart', desc: 'Farbige 0/1-Logiktabelle für Informatik & Mathe', sample: '<truth_table title="XOR (A ⊕ B)">\nA | B | A ⊕ B\n0 | 0 | 0\n0 | 1 | 1\n1 | 0 | 1\n1 | 1 | 0\n</truth_table>' },
    { id: 'grammar_card', name: 'Grammatik-Karte', category: 'science', icon: 'translate', desc: 'Regel, Signalwörter & Beispiele für Sprachfächer', sample: '<grammar_card title="Present Perfect" rule="have/has + Past Participle">\nSignalwörter: already, just, yet, since, for\nBeispiel: She has lived in Berlin since 2022.\n</grammar_card>' },
    { id: 'vocab_trainer', name: 'Vokabeltrainer', category: 'science', icon: 'spellcheck', desc: 'Interaktive Abfrage mit Tippen & Sofort-Check', sample: '<vocab_trainer title="Englisch">\nEntwicklung :: development\nZuverlässig :: reliable\nWissenschaft :: science\n</vocab_trainer>' },
    { id: 'concept_map', name: 'Begriffsnetz (Mindmap)', category: 'science', icon: 'account_tree', desc: 'Zentraler Begriff mit verknüpften Unterthemen', sample: '<concept_map center="Photosynthese">\nLichtreaktion | Chlorophyll, ATP, Sauerstoff\nDunkelreaktion | Calvin-Zyklus, Glucose\nVoraussetzungen | Licht, CO₂, Wasser\n</concept_map>' },
    { id: 'timeline_history', name: 'Geschichts-Zeitstrahl', category: 'science', icon: 'history_edu', desc: 'Epochen & Jahreszahlen kompakt gegliedert', sample: '<timeline_history title="Weimarer Republik">\n1918 | Novemberrevolution & Ausrufung der Republik\n1923 | Hyperinflation & Krisenjahr\n1929 | Weltwirtschaftskrise\n</timeline_history>' },
    { id: 'citation_card', name: 'Quellen- & Zitierkarte', category: 'science', icon: 'format_quote', desc: 'APA, MLA & BibTeX mit 1-Klick-Kopieren', sample: '<citation_card author="Mustermann, M." year="2025" title="Moderne Web-Architektur" publisher="Tech Verlag" url="https://example.com"/>' },
    { id: 'rubric', name: 'Bewertungsraster', category: 'science', icon: 'grading', desc: 'Kriterien, Punkte & Leistungsstufen', sample: '<rubric title="Referat-Bewertung">\nInhalt & Struktur | 10 Pkt | Klare Gliederung, fachlich korrekt\nVortragsweise | 6 Pkt | Frei gesprochen, Blickkontakt\nFolien & Medien | 4 Pkt | Übersichtlich, gut lesbar\n</rubric>' },

    // 9. Interaktive Tools & Generatoren (14)
    { id: 'calculator', name: 'Taschenrechner', category: 'tools', icon: 'calculate', desc: 'Funktionierender wissenschaftlicher Rechner im Chat', sample: '<calculator expr="(12 + 8) * 3"/>' },
    { id: 'timer', name: 'Countdown-Timer', category: 'tools', icon: 'timer', desc: 'Start/Pause/Reset-Timer mit Signal', sample: '<timer minutes="5" label="Kurze Pause"/>' },
    { id: 'stopwatch', name: 'Stoppuhr', category: 'tools', icon: 'av_timer', desc: 'Präzise Stoppuhr mit Rundenzeiten', sample: '<stopwatch title="Stoppuhr"/>' },
    { id: 'pomodoro', name: 'Pomodoro-Timer', category: 'tools', icon: 'self_improvement', desc: '25/5-Minuten Fokus- & Pausen-Timer', sample: '<pomodoro focus="25" break="5"/>' },
    { id: 'countdown', name: 'Event-Countdown', category: 'tools', icon: 'hourglass_top', desc: 'Live-Tage/Stunden/Minuten/Sekunden bis zu einem Datum', sample: '<countdown title="Neujahr 2027" date="2027-01-01T00:00:00"/>' },
    { id: 'color_palette', name: 'Farbpalette', category: 'tools', icon: 'palette', desc: 'Klickbare Hex/RGB-Swatches zum Kopieren', sample: '<color_palette title="Studio-Palette">\n#1C1C1F | Hintergrund\n#8B7CF6 | Akzent\n#22C55E | Erfolg\n#F59E0B | Warnung\n</color_palette>' },
    { id: 'gradient_maker', name: 'CSS-Verlaufs-Generator', category: 'tools', icon: 'gradient', desc: 'Interaktiver Winkel- & Farb-Editor mit CSS-Kopieren', sample: '<gradient_maker from="#8B7CF6" to="#3B82F6" angle="135"/>' },
    { id: 'regex_tester', name: 'Regex-Tester', category: 'tools', icon: 'regular_expression', desc: 'Live-Highlighting für Reguläre Ausdrücke', sample: '<regex_tester pattern="\\b[A-Z][a-z]+\\b" flags="g">\nCoden AI findet Alle Namen und Wörter automatisch.\n</regex_tester>' },
    { id: 'json_viewer', name: 'JSON-Explorer', category: 'tools', icon: 'data_object', desc: 'Formatieren, Aufklappen & Kopieren von JSON', sample: '<json_viewer title="Beispiel-Konfiguration">\n{"app":"Coden AI","version":4.2,"features":["browser","search","widgets"]}\n</json_viewer>' },
    { id: 'jwt_decoder', name: 'JWT-Decoder', category: 'tools', icon: 'key', desc: 'Dekodiert Header & Payload eines JWT lokal im Browser', sample: '<jwt_decoder token="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJjb2RlbiIsIm5hbWUiOiJLYXlkZW4iLCJpYXQiOjE3MDAwMDAwMDB9.sig"/>' },
    { id: 'cron_viewer', name: 'Cron-Erklärer', category: 'tools', icon: 'schedule_send', desc: 'Übersetzt Cron-Ausdrücke ins Deutsche', sample: '<cron_viewer expr="0 7 * * 1-5"/>' },
    { id: 'qr_card', name: 'QR-Code-Generator', category: 'tools', icon: 'qr_code_2', desc: 'Erzeugt echten scanbaren QR-Code mit PNG-Download', sample: '<qr_card value="https://github.com" label="GitHub öffnen"/>' },
    { id: 'password_gen', name: 'Passwort-Generator', category: 'tools', icon: 'password', desc: 'Kryptografisch sicherer Generator (Web Crypto)', sample: '<password_gen length="18"/>' },
    { id: 'diff_text', name: 'Text-Vergleich (Diff)', category: 'tools', icon: 'compare', desc: 'Zeilenweiser Vergleich zweier Texte', sample: '<diff_text title="Änderungen">\n--- Alt\nHallo Welt\nAlte Zeile\n+++ Neu\nHallo Coden Welt\nNeue Zeile\n</diff_text>' },

    // 10. Lifestyle, Sport & Gesundheit (10)
    { id: 'recipe', name: 'Rezept-Karte', category: 'lifestyle', icon: 'restaurant', desc: 'Interaktiver Portionen-Umrechner, Zutaten & Schritte', sample: '<recipe title="Pasta Aglio e Olio" servings="2" time="15 min">\n250 g Spaghetti\n3 Zehen Knoblauch\n4 EL Olivenöl\n1 Prise Chili & Petersilie\n---\nNudeln al dente kochen.\nKnoblauch sanft in Olivenöl anschwitzen.\nAlles mit etwas Nudelwasser schwenken.\n</recipe>' },
    { id: 'nutrition', name: 'Nährwert-Tabelle', category: 'lifestyle', icon: 'nutrition', desc: 'Kalorien & Makros (Protein, Carbs, Fett) als Balken', sample: '<nutrition title="Haferflocken-Bowl" kcal="420" protein="18" carbs="62" fat="10"/>' },
    { id: 'workout', name: 'Workout-Plan', category: 'lifestyle', icon: 'fitness_center', desc: 'Übungen mit Sätzen, Abhaken & integriertem Pausentimer', sample: '<workout title="Ganzkörper-Express">\nLiegestütze | 3 × 12\nKniebeugen | 3 × 15\nPlank | 3 × 45 Sek.\n</workout>' },
    { id: 'scoreboard', name: 'Spielstand-Tafel', category: 'lifestyle', icon: 'scoreboard', desc: 'Live-Scoreboard mit +/- Zählern für Spiele', sample: '<scoreboard home="Team A" away="Team B" hscore="2" ascore="1" status="2. Halbzeit"/>' },
    { id: 'league_table', name: 'Liga-Tabelle', category: 'lifestyle', icon: 'leaderboard', desc: 'Rangliste mit Spielen, Punkten & Tordifferenz', sample: '<league_table title="Tabelle">\n1 | FC Bayern | 24 | +38 | 58\n2 | Bayer Leverkusen | 24 | +29 | 54\n3 | Borussia Dortmund | 24 | +19 | 47\n</league_table>' },
    { id: 'match_card', name: 'Spiel-Karte', category: 'lifestyle', icon: 'sports_soccer', desc: 'Paarung, Anpfiff, Stadion & Ergebnis', sample: '<match_card home="Deutschland" away="Spanien" score="2 : 1" competition="Länderspiel" status="Abpfiff"/>' },
    { id: 'bmi_calc', name: 'BMI-Rechner', category: 'lifestyle', icon: 'monitor_weight', desc: 'Interaktiver Rechner mit Einordnungs-Skala', sample: '<bmi_calc height="178" weight="72"/>' },
    { id: 'water_tracker', name: 'Wasser-Tracker', category: 'lifestyle', icon: 'water_drop', desc: 'Interaktiver Trink-Zähler mit Tagesziel', sample: '<water_tracker goal="8" current="3"/>' },
    { id: 'habit_grid', name: 'Gewohnheits-Tracker', category: 'lifestyle', icon: 'event_available', desc: 'Anklickbares 7-Tage-Habit-Raster', sample: '<habit_grid title="Diese Woche">\n30 min Lernen\nSport / Bewegung\n2L Wasser\n</habit_grid>' },
    { id: 'poll', name: 'Mini-Umfrage', category: 'lifestyle', icon: 'poll', desc: 'Interaktive Abstimmung mit Live-Prozentbalken', sample: '<poll question="Welches Feature nutzt du am meisten?">\nVisual-Browser\nGitHub Live-Vorschau\nLive-Wetter & Kurse\nKI-Chat\n</poll>' }
];

export const WIDGET_CATALOG = [...CORE_CATALOG, ...EXTRA_CATALOG];
export const EXTRA_WIDGET_NAMES = EXTRA_CATALOG.map(w => w.id);

// Kompakter Katalog für den Systemprompt (erfüllt auch den Vollständigkeitstest in test/rich-elements.test.js)
export const CATALOG_PROMPT_INDEX = (() => {
    const byCat = new Map();
    for (const c of WIDGET_CATEGORIES) if (c.id !== 'all' && c.id !== 'core') byCat.set(c.id, { label: c.label, items: [] });
    for (const w of EXTRA_CATALOG) {
        const bucket = byCat.get(w.category);
        if (bucket) bucket.items.push(w);
    }
    const lines = [
        '### 1d. Erweiterter Live- & Widget-Katalog (115+ interaktive Elemente)',
        'Setze diese Blöcke aktiv ein, wenn sie zur Anfrage passen (z. B. Wetter → `<weather city="Berlin"/>`, Aktien → `<stock symbol="AAPL"/>`, Krypto → `<crypto coin="bitcoin"/>`, Währung → `<currency from="EUR" to="USD" amount="100"/>`, GitHub Live-Vorschau → `<github_preview repo="owner/name"/>`, GitHub-Infos → `<github_repo repo="owner/name"/>`, Karte → `<map_card lat="52.52" lon="13.405" label="Berlin"/>`, Land → `<country_card country="Germany"/>`). Alle Live-Elemente holen echte Echtzeitdaten vom Server — du musst KEINE veralteten Zahlen raten!'
    ];
    for (const { label, items } of byCat.values()) {
        lines.push(`- **${label}**: ${items.map(w => `\`<${w.id}>\``).join(', ')}`);
    }
    lines.push('Beispiele: `<weather city="Berlin"/>`, `<youtube q="Photosynthese einfach erklärt"/>`, `<youtube url="https://www.youtube.com/watch?v=DHjqpvDnNGE" title="JS in 100s"/>`, `<github_preview repo="owner/repo"/>`, `<github_repo repo="owner/repo"/>`, `<github_tree repo="owner/repo"/>`, `<github_file repo="owner/repo" path="index.js"/>`, `<github_readme repo="owner/repo"/>`, `<github_diff repo="owner/repo"/>`, `<github_pr repo="owner/repo"/>`, `<github_issue repo="owner/repo"/>`, `<github_release repo="owner/repo"/>`, `<github_actions repo="owner/repo"/>`, `<github_contributors repo="owner/repo"/>`, `<github_langs repo="owner/repo"/>`, `<github_commits repo="owner/repo"/>`, `<github_profile user="name"/>`, `<stock symbol="NVDA"/>`, `<crypto coin="ethereum"/>`, `<currency from="EUR" to="USD" amount="50"/>`, `<search_results q="Thema"/>`, `<qr_card value="https://..."/>`, `<kanban title="Board">Offen | Aufgabe</kanban>`.');
    return lines.join('\n');
})();

// ---------- Reine Parser-Hilfen (DOM-frei) ----------
export function parseLines(body) {
    return String(body || '').split('\n').map(l => l.trim()).filter(Boolean);
}

export function parseKV(body) {
    const map = {};
    for (const l of parseLines(body)) {
        const m = l.match(/^([^:|]{1,40})\s*[:|]\s*(.+)$/);
        if (m) map[m[1].trim().toLowerCase()] = m[2].trim();
    }
    return map;
}

export function parseTable(body) {
    return parseLines(body).map(l => l.replace(/^[-*]\s*/, '').split(/\s*\|\s*/).map(c => c.trim()));
}

export function safeHttpUrl(u) {
    return /^https?:\/\//i.test(String(u || '').trim()) ? String(u).trim() : '';
}

const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
export function extractYouTubeId(input) {
    const raw = String(input || '').trim();
    if (!raw) return '';
    if (YT_ID_RE.test(raw)) return raw;
    try {
        const u = new URL(raw);
        const host = u.hostname.replace(/^(www\.|m\.|music\.)/i, '').toLowerCase();
        if (host === 'youtu.be') {
            const seg = u.pathname.split('/').filter(Boolean)[0] || '';
            return YT_ID_RE.test(seg) ? seg : '';
        }
        if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
            const v = u.searchParams.get('v') || '';
            if (YT_ID_RE.test(v)) return v;
            const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/);
            if (m && YT_ID_RE.test(m[1])) return m[1];
        }
    } catch (_) {}
    return '';
}

export function fmtDe(n, digits = 2) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '–';
    return v.toLocaleString('de-DE', { maximumFractionDigits: digits });
}
