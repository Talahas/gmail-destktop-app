# Postfach – Projektwissen für Claude

Gmail als eigenständige Windows-Desktop-App (Electron). Besitzer: Marvin (GitHub **Talahas**),
Repo `Talahas/gmail-destktop-app`, Windows-PC mit Edge. Kommunikation auf **Deutsch**,
Code-Kommentare und UI-Texte ebenfalls auf Deutsch.

## Stack
- Electron 45 (Chromium 156, Node 24), electron-builder 26, esbuild für das Preload-Skript
- `npm start` = Preload bauen + starten, `npm run dist` = Installer (NSIS) + portable .exe
- Preload läuft **sandboxed** → kann keine lokalen Dateien `require`n, deshalb wird
  `src/preload/index.js` mit esbuild nach `out/preload.js` gebündelt.
  Funktionen für die Seite (`src/preload/page/*`) werden per
  `contextBridge.executeInMainWorld({ func })` eingeschleust und müssen **in sich geschlossen** sein
  (keine Closures/Imports).

## Struktur
- `src/main/index.js` – Einstieg: Single-Instance, mailto aus argv, Tray, Fenster, IPC
- `src/main/config.js` – Konstanten; `APP_EXE = PORTABLE_EXECUTABLE_FILE || process.execPath`
- `src/main/shortcuts.js` – Verknüpfungen; installierte Version erkennt man an
  `Uninstall Postfach.exe` neben der .exe (dann legt der Installer die Verknüpfungen an)
- `src/main/windows-integration.js` – Registrierung als Mailprogramm (HKCU, `Postfach.mailto`)
- `src/main/window/` – Hauptfenster, `placement.js` (Fenster zurück auf sichtbaren Monitor),
  `injected-css.js`, Ungelesen-Badge, `app-window.js`. Google-Apps (`isGoogleApp` in
  `navigation/urls.js`: *.google.com/.de, YouTube; ohne Gmail/Anmeldung/`/url`) bleiben in der
  App (gleiche Session): normaler Klick → im selben Fenster, Mittel-/Strg-/Umschalt-Klick und
  Pop-ups (`disposition` background-tab/new-window/new-popup) → neues App-Fenster; Rechtsklick
  auf Link → „In neuem Fenster öffnen“. Ungelesen-Zahl nur aus Gmail-Titeln.
  Tray „Kalender öffnen“ / Strg+Umschalt+K → Kalender im Hauptfenster.
  `apps-launcher.js`: Google-Apps-Menü (Iframe `ogs.google.com/…/widget/app`) per
  `webFrameMain.executeJavaScript` filtern; Auswahl `settings.launcherApps` (Standard Gmail,
  Kalender, Kontakte; `null` = alle), änderbar im Tray „Apps im Google-Apps-Menü“.
  `dark-apps.js`: `nativeTheme.themeSource = 'dark'` (Tray „Dunkles Design“, `settings.darkMode`)
  → Seiten mit „Gerätestandard“ werden dunkel. Die Gemini-Seitenleiste folgt dem NICHT: sie ist
  Teil der Gmail-Seite (`div.aHij0b-aLs`, sonst helle Fläche rechts mit „Gemini“ → Attribut
  `data-postfach-dark-panel`), per CSS `filter: invert(.9)` – **nur solange die Fläche selbst hell ist**
  (wird alle 2 s geprüft, sonst Markierung weg; Lese-/Schreibbereich `[role=main]`, `.adn`, `h2.hP`,
  Eingabefelder nie). Sonst wird ein dunkles Gmail-Design durchs Umkehren hell (Fehler vom 07.12.).
  Gemini hat ein eigenes Eingabefeld → allgemeine Eingabefelder (`contenteditable`, `role=textbox`)
  dürfen NICHT als Mailbereich gelten, sonst bleibt die Leiste hell (Fehler vom 11.12.); Entwurf
  erkennt man an `[g_editable]`/`.Am.Al`/`subjectbox`. Leiste mit durchsichtigem Hintergrund →
  Farbe in ihrer Mitte messen. `design.log` protokolliert „Gemini-Leiste: …“.
  Geöffnete Mail: ist Gmail dunkel (Body/Header) und die Mail-Ansicht in `[role=main]` weiß, wird die
  äußerste helle Fläche dort markiert (`data-postfach-dark-mail`) und mit `invert(.88)` dunkelgrau
  (#1f1f1f) gefärbt, Bilder zurückgedreht. Gehört zu „Dunkles Design“. Zusätzlich werden alle hellen, sichtbaren (≥200 px) direkten Iframes in Gmail invertiert (Hintergrund
  in der Mitte gemessen; auch mail.google.com-Iframes; durchsichtiger Iframe → Schriftfarbe entscheidet,
  helle Schrift = schon dunkel, z. B. Google Tasks; alle 2 s neu geprüft, Umkehrung fällt bei dunkler Seite weg; Protokoll `design.log` mit Ergebnis je
  Iframe und hellen Flächen direkt in der Gmail-Seite). Google Kontakte hat kein dunkles Design → Farben invertieren (auch als Iframe
  in der Gmail-Seitenleiste), Tray „Kontakte dunkel darstellen“ (`settings.darkContacts`).
  Normaler Klick auf Gmail aus anderer App / Apps-Menü → im selben Fenster (kein Pop-up)
- **Mehrere Konten** (`src/main/window/accounts.js`): Hauptfenster = Tab-Leiste (`src/pages/tabs.html`,
  36 px) + je Konto eine `WebContentsView` (alle in `persist:postfach`, wie mehrere Konten in einem
  Browserprofil). Konto-URL `mail/?authuser=<email>` (sonst `mail/u/<index>/`); E-Mail wird aus dem
  Gmail-Titel gelernt. `settings.accounts = [{id,email,index}]`, `settings.activeAccount`.
  „+“ → schon angemeldete Konten (`login/accounts-list.js`, `accounts.google.com/ListAccounts`) oder
  „Weiteres Konto anmelden“ = neuer Tab + Edge-Anmeldung mit `AddSession` (das Edge-Profil behält
  alle Konten, `copyCookies` übernimmt alle). Nach jeder Anmeldung werden alle Tabs neu geladen.
  `state.mainWindow.webContents` ist NICHT Gmail → immer `accounts.activeContents()` /
  `focusedContents()` benutzen; native Menüs brauchen `contentsOffset()` (Tab-Leiste).
  Ungelesen: Summe aller Konten (Taskleiste/Tray), Zahl je Tab. Strg+Tab / Strg+1…9 wechseln.
- `src/main/menus/` – nativer Menü-Bridge (Gmail-Webmenüs → Electron `Menu.popup`)
- `src/main/login/` – Google-Anmeldung über Edge (siehe unten)
- `src/main/mailto/` – mailto → Gmail-Inline-„Neue Nachricht“ befüllen
- `src/preload/` – Brücke `postfachApp`, Menü-Erkennung, Benachrichtigungen, ⋮-Punkte ausblenden
- `src/pages/` – login.html, offline.html
- Einstellungen: `%APPDATA%\Postfach\settings.json`, Log der Anmeldung: `anmeldung.log`

## Wichtige Erkenntnisse (nicht wieder kaputt machen)
- **Google-Anmeldung** wird in Electron blockiert (auch mit fremdem UA, auch CDP-gesteuertes Edge).
  Lösung: normales, *nicht* ferngesteuertes Edge-Fenster mit eigenem Profil
  `%APPDATA%\Postfach\Anmeldung`; nach „Weiter“ 32 s warten (Cookies werden verzögert gespeichert),
  Edge sanft schließen, Profil headless mit `--remote-debugging-pipe` öffnen und die
  Google-Cookies per `Storage.getCookies` in die Session `persist:postfach` kopieren. UA = Edge.
- **Menüs**: Webmenü wird per CSS (`html[data-postfach-expect]`) vorab unsichtbar gemacht,
  damit nichts aufflackert; Menüs mit Eingabefeldern/Tabellen bleiben Webmenüs.
- **mailto**: echter Klick (`sendInputEvent`) auf „Schreiben“, Compose während des Befüllens
  unsichtbar (`html[data-postfach-composing]`). Das An-Feld steckt in
  `[role=listbox][aria-multiselectable=true]` – **dieses Listbox nie ausblenden**
  (war die Ursache für „Empfänger wird nicht ausgefüllt“). An-Feld braucht echten Klick,
  dann `insertText` + Tab; Vorschlagsliste `ul[peoplekit-id="rymPhb"]` ausblenden.
  cc/bcc → Fallback über `?extsrc=mailto&url=…`.
- **Fenster unsichtbar/„UI öffnet nicht“** war gespeicherte Position auf abgestecktem
  Zweitmonitor → `placement.js`. Nicht vorschnell anderen Änderungen die Schuld geben.
- **Portable .exe** entpackt sich bei jedem Start (~100 MB) → langsam. Deshalb Installer
  (perMachine, `C:\Program Files\Postfach`) als Hauptweg; portable bleibt zusätzlich.
- App ist **nicht signiert** → SmartScreen-Warnung. Offene Idee: SignPath Foundation (kostenlos
  für Open Source, braucht LICENSE-Datei).

## CI / Releases
- `.github/workflows/build.yml` (windows-latest): baut bei jedem Push Installer + portable .exe
  als Artefakt. Tag `v1.2.3` → Version wird aus dem Tag übernommen und ein GitHub-Release
  erstellt (`-beta` o. ä. → Prerelease). Releases/Tags legt Marvin selbst an – nur nach Rückfrage.
- NSIS lässt sich unter Linux nicht bauen (wine) → Installer nur über CI prüfen.

## Arbeitsweise
- Kein Force-Push; Fehler mit `git revert` zurücknehmen.
- Vor dem Pushen: `node --check` auf alle Dateien, ESLint, Starttest unter xvfb
  (Electron mit `--no-sandbox`, Netz per `--host-resolver-rules` abgeklemmt).
- Testen auf Marvins PC ging bisher per Computer-Use (DevTools in Postfach: Strg+Umschalt+I).
