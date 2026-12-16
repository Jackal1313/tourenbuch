# Roadmap / Queue

Stand: nach v2 (Ideen/Gemacht, Teilen, Listen, Begleitung, geheime Links).

## Queue (feste Aufträge, Reihenfolge)
1. v2 abschließen: Sicherheitsreview (Token, Rechte, Migration), Prod-Migration nach Plausibilitätsprüfung, Deploy, CSP scharf nach Browser-Klicktest, Kartenkacheln mit `Referrer-Policy` prüfen (erledigt: strict-origin).
2. Konto Verena anlegen, drei gemachte Touren per URL-Import eintragen (Torkopf 18.10.2026, Seekarkreuz 29.11.2026, Hirschberg 06.12.2026), Begleitung eintragen.
3. Logo überarbeiten: Buch muss erkennbar sein, Kreuz weniger prägnant (wirkt kirchlich). Mehrere Vorschläge erstellen.
4. Neue Importer (erledigt 16.12.2026: bergfex, bergsteigen.com voll; hikr.org, alpenvereinaktiv.com, outdooractive.com blockiert -> `blocked_by_site`, GPX-Upload): bergfex, bergsteigen.com, hikr.org, alpenvereinaktiv.com, outdooractive.com. Bot-Sperren werden nicht umgangen; wo ein Abruf blockiert wird: GPX-Upload oder offizielle API.
5. Aufräumen: Reste in `.claude/worktrees`, Login-Weiterleitung nach "Anmeldelink senden", React-Warnung "script tag".

## Feature-Ideen (neu)
- Gipfel-Challenges: Listen wie 4000er, Wittelsbacher Höhenweg, Allgäuer Hochgrate mit Fortschrittsanzeige aus dem Gipfelbuch.
- Kalender-/Jahresansicht und Jahresrückblick (Höhenmeter, Gipfel, Begleitung, schönste Tour), als teilbarer Link oder PDF-Jahrbuch.
- Fotos auf der Karte und GPS-Zuordnung zu Trackpunkten.
- Tour-Vergleich und Wiederholungen (gleiche Route, Zeit-/Tempoverlauf).
- Lawinen-, Wetter- und Hüttenstatus-Hinweise bei Ideen (Link zur Lawinenwarnung, Hütte offen/geschlossen laut Katalog).
- Saison- und Schwierigkeitsfilter für Ideen ("passt zu mir": Kondition aus Historie, Jahreszeit, Anfahrt).
- Anfahrt/ÖPNV: Startpunkt-Link, Fahrzeit ab Wohnort, Kosten.
- Benachrichtigungen: Mail wenn jemand etwas mit dir teilt oder dich als Begleitung einträgt.
- Kommentare/Reaktionen an geteilten Touren.
- Ausrüstungsverwaltung (Material, Gewicht, Packlisten-Vorlagen je Tourtyp).
- Hütten: Reservierungs-Erinnerung, Übernachtungs-Historie mit Begleitung.
- Weitere Importe: Garmin Connect, Apple Health/Fit-Dateien, Wikiloc.
- Offline-Karten für Ideen (Tiles der Region vorab laden).
- Globale Suche (Touren, Gipfel, Hütten, Listen).
