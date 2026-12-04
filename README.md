# Postfach – Gmail als eigenständige Windows-App

## Installieren
1. Am einfachsten: `Postfach-Setup-….exe` (aus den Releases) ausführen – installiert Postfach
   für alle Benutzer nach `C:\Program Files\Postfach` (Windows fragt nach Administratorrechten),
   mit Startmenü- und Desktop-Verknüpfung; Updates einfach drüber installieren.
   Der Zielordner lässt sich im Installer ändern.
   Ohne Installation: `Postfach-Portable-….exe` – eine einzelne Datei, einfach starten
   (startet etwas langsamer, weil sie sich bei jedem Start erst entpackt; am besten an einen
   festen Ort legen, z. B. `Dokumente\Postfach`, und dort lassen).
   Alternativ die ZIP-Version entpacken, z. B. nach `C:\Users\<Name>\AppData\Local\Postfach`.
2. `Postfach.exe` starten. Windows zeigt evtl. „Der Computer wurde durch Windows geschützt“
   (die App ist nicht signiert) → „Weitere Informationen“ → „Trotzdem ausführen“.
3. Beim ersten Start legt Postfach eine Verknüpfung im Startmenü und auf dem Desktop an.
4. Anmelden: Google erlaubt die Anmeldung nicht in App-Fenstern. Postfach öffnet dafür ein
   ganz normales Microsoft-Edge-Fenster mit eigenem Profil (nur für Postfach). Dort bei Google
   anmelden, bis Gmail zu sehen ist, dann in Postfach auf „Weiter“ klicken. Nach ca. 30 Sekunden
   schließt sich Edge und Postfach übernimmt die Anmeldung.
   Tipp: In diesem Edge-Fenster kann man die Bitwarden-Erweiterung installieren – dann klappt
   dort auch der Passkey aus Bitwarden, ohne Windows Hello.
   Tray-Menü → „Neu anmelden …“ startet die Anmeldung jederzeit von vorn.

## Funktionen
- Echtes Gmail: Suche, Labels, Filter, Gemini-Seitenleiste, Chat, Tastenkürzel, mehrere Konten
- Eigenes Rechtsklick-Menü (Kopieren/Einfügen, Rechtschreibvorschläge, Links, Bilder, „In Gmail suchen“)
- Gmails Menüs erscheinen als echte Windows-Menüs (Rechtsklick auf Mails, ⋮- und „Mehr“-Knöpfe);
  Rechtsklick auf ein Label in der Seitenleiste öffnet direkt dessen Optionen
  (die ⋮-Knöpfe in der Seitenleiste sind deshalb ausgeblendet).
  Menüs mit Suchfeld oder Farbauswahl bleiben in Gmail-Optik.
- Links aus Mails öffnen im Standardbrowser
- Symbol im Infobereich mit Ungelesen-Anzeige, Zahl auf dem Taskleistensymbol
- Schließen = läuft im Infobereich weiter (abschaltbar), „Mit Windows starten“ im Tray-Menü
- Windows-Benachrichtigungen bei neuen Mails (in Gmail: Einstellungen → Allgemein →
  Desktop-Benachrichtigungen → „Benachrichtigungen für neue E-Mails aktivieren“)
- Als Standard-Mailprogramm nutzbar (Tray-Menü → „Als Standard-Mailprogramm festlegen …“);
  E-Mail-Links öffnen das normale Gmail-Entwurfsfenster mit Empfänger, Betreff und Text
- Fenstergröße und Zoom werden gemerkt

## Tastenkürzel
Strg+N neue Mail · Strg+R neu laden · Strg+Plus/Minus/0 Zoom · F11 Vollbild ·
Alt+←/→ zurück/vor · Strg+P drucken · Strg+Q beenden · Alt blendet das Menü ein.
Alle Gmail-Tastenkürzel funktionieren wie gewohnt.

## Deinstallieren
Postfach beenden, Ordner löschen, Verknüpfungen in Startmenü/Desktop löschen.
Anmeldedaten liegen in `%APPDATA%\Postfach` (das Anmelde-Profil in `%APPDATA%\Postfach\Anmeldung`).

## Fertige Downloads (GitHub Actions)
Bei jedem Push auf `main` baut GitHub automatisch den Installer (`Postfach-Setup-….exe`),
die portable Einzeldatei (`Postfach-Portable-….exe`) und die ZIP-Version: unter **Actions → letzter Lauf → Artifacts → Postfach-Windows**.

Eine neue Version als Release veröffentlichen – der Tag bestimmt die Versionsnummer der App:
```
git tag v1.0.16
git push origin v1.0.16
```
oder im Browser: **Releases → „Draft a new release“ → neuen Tag (z. B. `v1.0.16`) eintragen →
„Publish release“**. Nach ein paar Minuten hängen Installer, portable .exe und ZIP am Release.
Tags mit Zusatz wie `v1.1.0-beta.1` werden als Vorabversion (Pre-release) veröffentlicht.

## Selbst bauen / anpassen
Node.js installieren, dann im Projektordner:
```
npm install
npm start        # bündelt den Preload und startet die App
npm run dist     # baut dist\Postfach-Setup-….exe, die portable .exe und die ZIP-Version
```

## Projektstruktur
```
src/
  main/                    Hauptprozess (Node.js/Electron)
    index.js               Einstieg: Start, Einzelinstanz, IPC
    config.js              feste Werte und Pfade
    state.js               gemeinsamer Zustand (Hauptfenster, Tray)
    settings.js            Einstellungen laden/speichern
    events.js              Ereignisse zwischen den Modulen
    session.js             Browser-Sitzung: Kennung, Berechtigungen, Downloads
    user-agent.js          Browser-Kennung
    tray.js                Symbol im Infobereich
    windows-integration.js Verknüpfungen, Anmeldung als Mailprogramm
    window/                Hauptfenster, Verhalten der Gmail-Fenster, Ungelesen-Anzeige
    menus/                 Rechtsklick-Menü, Gmail-Menüs als Windows-Menüs, App-Menü
    navigation/            welche Links in der App bleiben
    login/                 Google-Anmeldung über ein Edge-Fenster
    mailto/                E-Mail-Links → ausgefüllter Gmail-Entwurf
  preload/                 läuft in der Gmail-Seite; wird zu out/preload.js gebündelt
    index.js               Brücke zur App (window.postfachApp)
    page/                  Menü-Brücke, Benachrichtigungen, ⋮-Knöpfe
  pages/                   eigene Seiten (Anmeldung, offline)
assets/                    Symbole
```
