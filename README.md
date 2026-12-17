# Garantie-Tresor

Belege fotografieren, Garantie- und Rückgabefristen im Blick behalten und im Garantiefall einen fertigen Brief bekommen. Die App läuft im Browser und lässt sich auf dem iPhone wie eine normale App auf den Home-Bildschirm legen. Alle Daten bleiben auf dem Gerät.

## Funktionen (MVP)

- **Beleg erfassen:** Kassenbon fotografieren oder Foto/PDF-Rechnung auswählen.
- **Texterkennung auf dem Gerät:** Händler, Datum, Betrag und Produktzeilen werden vorgeschlagen (tesseract.js, Deutsch). PDFs mit Text werden direkt gelesen (pdf.js). Nichts wird hochgeladen.
- **Fristen-Logik:** Widerruf 14 Tage (online, ab Erhalt der Ware), freiwillige Händler-Rückgabe, gesetzliche Gewährleistung (2 Jahre / 1 Jahr / keine), Herstellergarantie. Jede Frist zeigt Datum und Grundlage.
- **Erinnerungen:** Fristen als Kalenderdatei (.ics) mit Alarm 30 und 7 Tage vorher, dazu Hinweise in der App.
- **Tresor und Suche:** Suche über Produkt, Händler, Seriennummer und erkannten Text; Filter und Sortierung.
- **Rückgabe-Assistent:** 3 Musterbriefe (Widerruf, Mängelanzeige, Garantiefall) als PDF, E-Mail oder Text. Formularvorlagen, keine Rechtsberatung.
- **Zusatzdokumente:** Bedienungsanleitung, Garantiekarte usw. an den Beleg hängen.
- **Sicherung:** Export und Import als JSON-Datei, „Alle Daten löschen“.
- **Offline:** Nach dem ersten Laden funktioniert die App ohne Internet (Service Worker).

## Auf dem iPhone nutzen

Adresse: **https://max-tech-maker.github.io/Garantie-tresor/** (großes G beachten)

1. Die Adresse in **Safari** öffnen.
2. Auf **Teilen** tippen, dann **„Zum Home-Bildschirm“**.
3. Die App wie jede andere App vom Home-Bildschirm starten.

## Technik

Reines HTML, CSS und JavaScript (ES-Module), kein Build-Schritt. Bibliotheken liegen lokal in `vendor/` (tesseract.js 7, tesseract.js-core 7, deutsche Sprachdaten, pdf.js 5 legacy, jsPDF 4).

```
index.html            App-Gerüst
css/app.css           Gestaltung (hell und dunkel)
js/app.js             Bildschirme und Abläufe
js/deadlines.js       Fristen-Logik
js/dates.js           Datumsrechnung ohne Zeitzonenfehler
js/parser.js          Auslesen von Bon-Text
js/letters.js         Musterbriefe
js/ics.js             Kalenderdateien
js/db.js              Lokale Datenbank (IndexedDB), Sicherung
js/ocr.js             Texterkennung und PDF-Text
sw.js                 Offline-Unterstützung
```

## Lokal starten und testen

```
npm install
npm start               # http://localhost:8080
npm run test:unit       # Logik-Tests (Node)
npm run test:e2e        # Klick-Tests im simulierten iPhone (Playwright, Chrome)
BASE_URL=https://max-tech-maker.github.io/Garantie-tresor/ npm run test:e2e   # gegen die veröffentlichte App
```

Bei einer neuen Version die Konstante `VERSION` in `sw.js` und `APP_VERSION` in `js/app.js` erhöhen.
