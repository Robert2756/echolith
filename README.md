# Echolith

Granular-Synthesizer im Browser. Reine statische Website, kein Server-Code, kein Build-Schritt.

## Veröffentlichen
Alle Dateien dieses Ordners zusammen hochladen. HTTPS ist Pflicht, sonst funktionieren Audio-Engine und Mikrofon nicht.

- **GitHub Pages:** neues öffentliches Repository, Dateien hochladen, dann Settings > Pages > Deploy from a branch > main / (root).
- **Netlify:** auf app.netlify.com/drop den Ordner ins Fenster ziehen.

## Lokal testen
`python3 -m http.server` in diesem Ordner, dann http://localhost:8000. Doppelklick auf index.html reicht nicht.

## Aufbau
- `core.js` Klangkern (AudioWorklet), `listen.js` Analyse, `app.js` Fenster und Bedienung, `web.js` und `i18n.js` (Englisch) nur für die Website, `sw.js` Offline-Betrieb
- `start/` die Szene, die beim Öffnen auf dem Kreis liegt (`#leer` an der Adresse beginnt ohne sie)

## Lizenzen fremder Teile
- `saxophon.mp3`, `cello.mp3`, `start/akkorde.mp3`: bearbeitet aus tonejs-instruments, CC BY 3.0
- Schrift Gabarito: SIL Open Font License, siehe `fonts/OFL.txt`
