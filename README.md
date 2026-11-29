# ARISE · RealLife Leveling

Gamifizierte PWA für Training und Ernährung im Stil eines Dark-Fantasy-„Systems“.
Alle Daten bleiben lokal auf dem Gerät (localStorage), Backup per Export/Import.

## Spielmechanik
| Bereich | Was passiert |
|---|---|
| **Tägliche Quests** | +15 XP pro Quest, +60 XP (+2 pro Serientag) wenn alle erfüllt |
| **Strafzone** | Verpasster Tag → −50 XP, Serie weg, Strafquest. Bis erfüllt: nur 50 % XP |
| **Ruhetag** | 1× pro Woche, keine Strafe |
| **Dungeons** | Gym / Bodyweight / Cardio / Sport (Fußball, Krav Maga …). XP aus Dauer × Intensität + Volumen/Wiederholungen/Distanz |
| **Bosse** | Neuer persönlicher Rekord (e1RM bzw. max. Wiederholungen) = +40 XP |
| **Versorgung** | Proteinziel → Quest, Kalorienziel ±10 % → +20 XP am Folgetag |
| **Wasser** | Tracker mit Schnell-Buttons, Tagesziel → automatische Wasser-Quest |
| **Ränge** | E (1–9) · D (10) · C (20) · B (35) · A (50) · S (70) |
| **Attribute** | Wachsen automatisch + 3 Punkte pro Level-Up |

Bodyweight-Übungen mit gleichem Namen wie eine Quest (z. B. „Liegestütze“) zählen automatisch für die Quest und für die Strafquest.

## Lebensmittel
- ~60 Grundnahrungsmittel offline eingebaut
- Open Food Facts: Suche (search.openfoodfacts.org) + Barcode (Scan-Button in Chrome/Android oder Barcode ins Suchfeld tippen)
- Eigene Lebensmittel (pro 100 g oder pro Portion) und Mahlzeiten-Favoriten
- Ernährungsziele frei einstellbar: Makros in Gramm oder % der Kalorien, Vorlagen, Protein pro kg

## Backup
Status → 💾 Backup: als Datei speichern, teilen (Drive/iCloud/Mail) oder eine Backup-Datei importieren.
Vor jedem Import wird automatisch eine Sicherheitskopie angelegt (rückgängig machbar).

## Lokal starten
```
node server.js
```
→ http://localhost:5173

## Aufs Handy
Die App braucht HTTPS, um installierbar zu sein (und für den Kamera-Scanner). Den Ordner z. B. auf
GitHub Pages, Netlify oder Cloudflare Pages hochladen, die URL im Handy-Browser öffnen →
„Zum Startbildschirm hinzufügen“. Nach Änderungen `VERSION` in `sw.js` erhöhen.
