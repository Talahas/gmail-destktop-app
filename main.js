// Postfach – eigenständige Desktop-App für Gmail
const {
  app, BrowserWindow, Menu, Tray, shell, session, nativeImage, screen,
  clipboard, Notification, ipcMain,
} = require('electron');
const path = require('path');
const fs = require('fs');
const {
  setLogFile, runExternalLogin, isInteractiveLogin, loginStartUrl, DEFAULT_LOGIN_URL,
} = require('./login');

const APP_ID = 'de.postfach.gmail';
const HOME_URL = 'https://mail.google.com/mail/u/0/';
const COMPOSE_URL = 'https://mail.google.com/mail/u/0/#inbox?compose=new';
const PARTITION = 'persist:postfach';
const ASSETS = path.join(__dirname, 'assets');
const IS_WIN = process.platform === 'win32';
// Die portable Einzeldatei entpackt sich bei jedem Start in einen Temp-Ordner.
// Verknüpfungen, Mailprogramm-Eintrag und Autostart müssen auf die echte .exe zeigen.
const APP_EXE = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;

let mainWindow = null;
let tray = null;
let isQuitting = false;
let lastUnread = 0;
let pendingMailto = null;

// ---------------------------------------------------------------------------
// Einstellungen (Fenstergröße, Zoom, Verhalten) in %APPDATA%\Postfach\settings.json
// ---------------------------------------------------------------------------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const defaults = {
  bounds: { width: 1280, height: 860 },
  maximized: false,
  zoom: 1,
  closeToTray: true,
  trayHintShown: false,
};
let settings = { ...defaults };

function loadSettings() {
  try {
    settings = { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) };
  } catch (e) {
    settings = { ...defaults };
  }
}
let saveTimer = null;
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (e) { /* egal */ }
  }, 300);
}

// ---------------------------------------------------------------------------
// User-Agent: wie normales Chrome, sonst blockiert Google die Anmeldung
// ---------------------------------------------------------------------------
function chromeUserAgent() {
  const platform = IS_WIN
    ? 'Windows NT 10.0; Win64; x64'
    : process.platform === 'darwin'
      ? 'Macintosh; Intel Mac OS X 10_15_7'
      : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
}

// ---------------------------------------------------------------------------
// Google-Anmeldung über ein kurzes Edge-Fenster (siehe login.js)
// ---------------------------------------------------------------------------
let loginRun = null;
const loginProfileDir = () => path.join(app.getPath('userData'), 'Anmeldung');

function currentUserAgent() {
  return settings.userAgent || chromeUserAgent();
}

function showLoginPage(state, extra = {}) {
  if (!mainWindow) createMainWindow(false);
  const query = { state };
  for (const [k, v] of Object.entries(extra)) query[k] = String(v);
  mainWindow.webContents.loadFile(path.join(__dirname, 'login.html'), { query });
}

async function startLogin(fromUrl) {
  if (loginRun) return; // läuft schon
  const startUrl = loginStartUrl(fromUrl || DEFAULT_LOGIN_URL);
  let target = HOME_URL;
  try {
    const cont = new URL(startUrl).searchParams.get('continue') || '';
    if (cont.startsWith('https://mail.google.com/')) target = cont;
  } catch (e) { /* Standard */ }

  showWindow();
  showLoginPage('waiting');
  setLogFile(path.join(app.getPath('userData'), 'anmeldung.log'));
  loginRun = runExternalLogin({
    startUrl,
    profileDir: loginProfileDir(),
    ses: session.fromPartition(PARTITION),
    onHarvest: () => showLoginPage('harvesting'),
    onSaving: (secs) => showLoginPage('saving', { secs }),
  });
  const result = await loginRun.promise;
  loginRun = null;
  if (result.ok) {
    // Postfach gibt sich als derselbe Browser aus, in dem die Anmeldung stattfand
    if (result.userAgent) {
      settings.userAgent = result.userAgent;
      saveSettings();
      session.fromPartition(PARTITION).setUserAgent(result.userAgent, 'de-DE,de;q=0.9,en;q=0.8');
      app.userAgentFallback = result.userAgent;
    }
    if (mainWindow) mainWindow.webContents.loadURL(target);
    showWindow();
    if (mailtoAfterLogin) { const m = mailtoAfterLogin; mailtoAfterLogin = null; composeFromMailto(m); }
  } else {
    showLoginPage(result.reason || 'error', {
      msg: result.message || '',
      log: path.join(app.getPath('userData'), 'anmeldung.log'),
    });
  }
}

function finishLogin() {
  if (loginRun) loginRun.finish();
}

function cancelLogin() {
  if (loginRun) loginRun.cancel();
}

// ---------------------------------------------------------------------------
// Welche Adressen bleiben in der App, welche gehen in den normalen Browser?
// ---------------------------------------------------------------------------
function parseUrl(u) {
  try { return new URL(u); } catch (e) { return null; }
}
function hostIs(url, ...domains) {
  return domains.some((d) => url.hostname === d || url.hostname.endsWith('.' + d));
}
// Google leitet Links in Mails über google.com/url?q=… – das echte Ziel herausziehen
function unwrapGoogleRedirect(raw) {
  const u = parseUrl(raw);
  if (u && hostIs(u, 'google.com', 'google.de') && u.pathname === '/url') {
    return u.searchParams.get('q') || u.searchParams.get('url') || raw;
  }
  return raw;
}
// Seiten, die zum Anmelden/Benutzen von Gmail im App-Fenster bleiben dürfen
function isInternal(raw) {
  const u = parseUrl(raw);
  if (!u) return false;
  if (u.protocol === 'file:' || u.protocol === 'about:') return true;
  if (u.protocol !== 'https:') return false;
  if (hostIs(u, 'mail.google.com', 'accounts.google.com', 'accounts.youtube.com',
    'myaccount.google.com', 'gds.google.com', 'ogs.google.com', 'contacts.google.com')) return true;
  // Anmelde- und Einwilligungsseiten auf google.com / google.de
  if (hostIs(u, 'google.com', 'google.de') &&
      /^\/(accounts|signin|ServiceLogin|sorry|setgmail|intl)/i.test(u.pathname)) return true;
  return false;
}
function openExternal(raw) {
  const target = unwrapGoogleRedirect(raw);
  const u = parseUrl(target);
  if (u && ['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol)) {
    shell.openExternal(target);
  }
}

// ---------------------------------------------------------------------------
// Eigenes Rechtsklick-Menü (ersetzt das Browser-Menü)
// ---------------------------------------------------------------------------
function buildContextMenu(wc, p) {
  const t = [];
  const sep = () => { if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' }); };

  if (p.misspelledWord) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) {
      t.push({ label: s, click: () => wc.replaceMisspelling(s) });
    }
    if (!p.dictionarySuggestions.length) t.push({ label: 'Keine Vorschläge', enabled: false });
    t.push({
      label: 'Zum Wörterbuch hinzufügen',
      click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord),
    });
    sep();
  }

  if (p.linkURL) {
    const link = unwrapGoogleRedirect(p.linkURL);
    if (link.startsWith('mailto:')) {
      const addr = decodeURIComponent(link.slice(7).split('?')[0]);
      t.push({ label: 'E-Mail-Adresse kopieren', click: () => clipboard.writeText(addr) });
      t.push({ label: 'Neue E-Mail an diese Adresse', click: () => openMailto(link) });
    } else {
      t.push({ label: 'Link im Browser öffnen', click: () => openExternal(link) });
      t.push({ label: 'Link-Adresse kopieren', click: () => clipboard.writeText(link) });
    }
    sep();
  }

  if (p.mediaType === 'image' && p.srcURL) {
    t.push({ label: 'Bild kopieren', click: () => wc.copyImageAt(p.x, p.y) });
    t.push({ label: 'Bild speichern unter …', click: () => wc.downloadURL(p.srcURL) });
    t.push({ label: 'Bildadresse kopieren', click: () => clipboard.writeText(p.srcURL) });
    sep();
  }

  const f = p.editFlags;
  if (p.isEditable) {
    t.push({ label: 'Rückgängig', role: 'undo', enabled: f.canUndo, accelerator: 'CmdOrCtrl+Z' });
    t.push({ label: 'Wiederholen', role: 'redo', enabled: f.canRedo, accelerator: 'CmdOrCtrl+Y' });
    sep();
    t.push({ label: 'Ausschneiden', role: 'cut', enabled: f.canCut, accelerator: 'CmdOrCtrl+X' });
    t.push({ label: 'Kopieren', role: 'copy', enabled: f.canCopy, accelerator: 'CmdOrCtrl+C' });
    t.push({ label: 'Einfügen', role: 'paste', enabled: f.canPaste, accelerator: 'CmdOrCtrl+V' });
    t.push({ label: 'Als reinen Text einfügen', role: 'pasteAndMatchStyle', enabled: f.canPaste, accelerator: 'CmdOrCtrl+Shift+V' });
    t.push({ label: 'Alles auswählen', role: 'selectAll', accelerator: 'CmdOrCtrl+A' });
  } else if (p.selectionText && p.selectionText.trim()) {
    const text = p.selectionText.trim();
    t.push({ label: 'Kopieren', role: 'copy', accelerator: 'CmdOrCtrl+C' });
    const short = text.length > 24 ? text.slice(0, 24) + '…' : text;
    t.push({
      label: `In Gmail nach „${short}“ suchen`,
      click: () => wc.loadURL(`${HOME_URL}#search/${encodeURIComponent(text)}`),
    });
    t.push({
      label: 'Im Web suchen',
      click: () => shell.openExternal(`https://www.google.com/search?q=${encodeURIComponent(text)}`),
    });
  }

  if (!t.length || t[t.length - 1].type === 'separator') {
    if (t.length) t.pop();
    if (!t.length) {
      t.push({ label: 'Zurück', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() });
      t.push({ label: 'Neu laden', click: () => wc.reload() });
    }
  }
  return Menu.buildFromTemplate(t);
}

// ---------------------------------------------------------------------------
// Gmails Web-Menüs als native Menüs (Daten kommen aus preload.js / Menü-Brücke)
// ---------------------------------------------------------------------------
function showBridgedMenu(event, payload) {
  return new Promise((resolve) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const items = Array.isArray(payload && payload.items) ? payload.items.slice(0, 80) : [];
    const esc = (t) => String(t || '').slice(0, 80).replace(/&/g, '&&');

    // Nur für automatische Tests: Auswahl per Umgebungsvariable statt echtem Menü
    if (process.env.POSTFACH_TEST_MENU) {
      const queue = (global.__testPicks = global.__testPicks || JSON.parse(process.env.POSTFACH_TEST_MENU));
      const want = queue.shift();
      console.log('MENU', JSON.stringify(items.map((i) => (i.type === 'separator' ? '---' : i.type === 'header' ? `[${i.label}]` : `${i.checked ? '✓' : ''}${i.label}${i.submenu ? ' …' : ''}`))), '→', want);
      const hit = items.find((i) => i.label === want && i.idx !== undefined);
      resolve(hit ? hit.idx : null);
      return;
    }

    const tpl = [];
    for (const it of items) {
      if (it.type === 'separator') {
        if (tpl.length && tpl[tpl.length - 1].type !== 'separator') tpl.push({ type: 'separator' });
        continue;
      }
      if (it.type === 'header') {
        if (tpl.length && tpl[tpl.length - 1].type !== 'separator') tpl.push({ type: 'separator' });
        tpl.push({ label: esc(it.label), enabled: false });
        continue;
      }
      if (typeof it.idx !== 'number') continue;
      const entry = {
        label: esc(it.label) + (it.submenu ? ' …' : ''),
        enabled: !it.disabled,
        click: () => { chosen = it.idx; finish(it.idx); },
      };
      if (it.type === 'checkbox' || it.type === 'radio') {
        entry.type = 'checkbox'; // Radio-Gruppen von Electron würden sich gegenseitig umschalten
        entry.checked = !!it.checked;
      }
      tpl.push(entry);
    }
    while (tpl.length && tpl[tpl.length - 1].type === 'separator') tpl.pop();
    while (tpl.length && tpl[0].type === 'separator') tpl.shift();
    let chosen = null;
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    if (!tpl.length || !win) { finish(null); return; }
    Menu.buildFromTemplate(tpl).popup({
      window: win,
      x: Math.max(0, Math.round(payload.x || 0)),
      y: Math.max(0, Math.round(payload.y || 0)),
      callback: () => setTimeout(() => finish(chosen), 150),
    });
  });
}

// ---------------------------------------------------------------------------
// Fenster-Verhalten für Hauptfenster und Pop-ups (z. B. Entwurf im eigenen Fenster)
// ---------------------------------------------------------------------------
function windowIcon() {
  return nativeImage.createFromPath(path.join(ASSETS, IS_WIN ? 'icon.ico' : 'icon.png'));
}

function wireWebContents(wc) {
  // Anmeldeseiten abfangen und stattdessen das Anmeldefenster öffnen
  const interceptLogin = (url) => {
    if (!isInteractiveLogin(url)) return false;
    const win = BrowserWindow.fromWebContents(wc);
    if (win && win !== mainWindow) setImmediate(() => { if (!win.isDestroyed()) win.close(); });
    startLogin(url);
    return true;
  };
  wc.on('will-redirect', (e, url, _inPlace, isMainFrame) => {
    const main = e.isMainFrame !== undefined ? e.isMainFrame : isMainFrame;
    if (main && interceptLogin(url)) e.preventDefault();
  });
  // Gmail-Menüs unsichtbar halten, solange Postfach sie gerade in native Menüs umwandelt
  wc.on('dom-ready', () => {
    if (!wc.getURL().startsWith('https://mail.google.com/')) return;
    wc.insertCSS(
      'html[data-postfach-expect] [role="menu"]:not([data-postfach-keep]) ' +
      '{ opacity: 0 !important; pointer-events: none !important; transition: none !important; }' +
      // neues Entwurfsfenster unsichtbar, solange Postfach es aus einem E-Mail-Link ausfüllt
      'html[data-postfach-composing] :is([role="dialog"], .AD):has(input[name="subjectbox"]):not([data-postfach-keep-compose]) ' +
      '{ opacity: 0 !important; transition: none !important; }' +
      // Adressvorschläge, die beim automatischen Eintragen des Empfängers aufgehen
      // Achtung: In Gmail steckt das „An“-Feld selbst in einem role="listbox" (Empfänger-Chips).
      // Nur Listen ohne Eingabefeld ausblenden – sonst lässt sich das Feld nicht anklicken.
      'html[data-postfach-composing] [role="listbox"]:not(:has(input)):not([aria-multiselectable="true"]) { visibility: hidden !important; }',
      { cssOrigin: 'user' },
    ).catch(() => {});
  });
  wc.on('did-navigate', (_e, url) => {
    if (isInteractiveLogin(url)) interceptLogin(url);
  });

  wc.on('context-menu', (_e, params) => {
    const win = BrowserWindow.fromWebContents(wc);
    buildContextMenu(wc, params).popup({ window: win });
  });

  wc.setWindowOpenHandler(({ url, disposition }) => {
    const target = unwrapGoogleRedirect(url);
    const u = parseUrl(target);
    if (isInteractiveLogin(target)) {
      startLogin(target);
      return { action: 'deny' };
    }
    // Anhänge herunterladen statt leeres Fenster zu öffnen
    if (u && hostIs(u, 'googleusercontent.com') && /disp=attd|download|attachment/i.test(target)) {
      wc.downloadURL(target);
      return { action: 'deny' };
    }
    if (isInternal(target) || url === 'about:blank' || url === '') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 960, height: 760,
          autoHideMenuBar: true,
          icon: windowIcon(),
          backgroundColor: '#ffffff',
          webPreferences: {
            partition: PARTITION,
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            sandbox: true,
            spellcheck: true,
          },
        },
      };
    }
    openExternal(target);
    return { action: 'deny' };
  });

  wc.on('did-create-window', (child) => {
    child.setMenuBarVisibility(false);
    wireWebContents(child.webContents);
  });

  wc.on('will-navigate', (e, url) => {
    if (interceptLogin(url)) { e.preventDefault(); return; }
    if (!isInternal(url)) {
      e.preventDefault();
      openExternal(url);
    }
  });
}

// ---------------------------------------------------------------------------
// Fensterposition: Liegt die gespeicherte Position auf keinem angeschlossenen
// Bildschirm mehr (z. B. zweiter Monitor abgesteckt), mittig auf dem Hauptbildschirm öffnen
// ---------------------------------------------------------------------------
function isVisibleOnSomeDisplay(b) {
  return screen.getAllDisplays().some(({ workArea: w }) => {
    const ix = Math.min(b.x + b.width, w.x + w.width) - Math.max(b.x, w.x);
    const iy = Math.min(b.y + b.height, w.y + w.height) - Math.max(b.y, w.y);
    return ix >= 200 && iy >= 100; // ein gutes Stück des Fensters muss sichtbar sein
  });
}

function visibleBounds(b) {
  const width = (b && b.width) || 1280;
  const height = (b && b.height) || 860;
  if (b && Number.isFinite(b.x) && Number.isFinite(b.y) && isVisibleOnSomeDisplay({ ...b, width, height })) {
    return { x: b.x, y: b.y, width, height };
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(width, wa.width);
  const h = Math.min(height, wa.height);
  return { x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + Math.round((wa.height - h) / 2), width: w, height: h };
}

// Fenster auf einen sichtbaren Bildschirm zurückholen (auch maximierte Fenster)
function bringOnScreen(win) {
  if (!win || win.isDestroyed() || isVisibleOnSomeDisplay(win.getBounds())) return;
  const wasMaximized = win.isMaximized();
  if (wasMaximized) win.unmaximize();
  win.setBounds(visibleBounds(win.getNormalBounds ? win.getNormalBounds() : win.getBounds()));
  if (wasMaximized) win.maximize();
}

// ---------------------------------------------------------------------------
// Hauptfenster
// ---------------------------------------------------------------------------
function createMainWindow(startHidden) {
  mainWindow = new BrowserWindow({
    ...visibleBounds(settings.bounds),
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: 'Postfach',
    icon: windowIcon(),
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      partition: PARTITION,
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      spellcheck: true,
      backgroundThrottling: false, // Gmail prüft auch im Hintergrund auf neue Mails
    },
  });
  mainWindow.setMenuBarVisibility(false);

  const wc = mainWindow.webContents;
  wireWebContents(wc);

  mainWindow.once('ready-to-show', () => {
    bringOnScreen(mainWindow);
    if (settings.maximized) mainWindow.maximize();
    if (!startHidden) mainWindow.show();
  });

  wc.on('did-finish-load', () => wc.setZoomFactor(settings.zoom || 1));

  wc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    // -3 = abgebrochen (normal bei Weiterleitungen)
    if (isMainFrame && code !== -3 && !url.startsWith('file:')) {
      wc.loadFile(path.join(__dirname, 'offline.html'));
    }
  });

  // Ungelesene Mails aus dem Fenstertitel lesen: "Posteingang (12) - …"
  mainWindow.on('page-title-updated', (e, title) => {
    e.preventDefault();
    const m = title.match(/\((\d[\d.,]*)\)/);
    const unread = m ? parseInt(m[1].replace(/[.,]/g, ''), 10) : 0;
    mainWindow.setTitle(unread ? `Postfach (${unread})` : 'Postfach');
    updateUnread(unread);
  });

  const rememberBounds = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    settings.maximized = mainWindow.isMaximized();
    if (!settings.maximized && !mainWindow.isMinimized() && !mainWindow.isFullScreen()) {
      settings.bounds = mainWindow.getBounds();
    }
    saveSettings();
  };
  mainWindow.on('resize', rememberBounds);
  mainWindow.on('move', rememberBounds);
  mainWindow.on('maximize', rememberBounds);
  mainWindow.on('unmaximize', rememberBounds);

  mainWindow.on('close', (e) => {
    rememberBounds();
    if (!isQuitting && settings.closeToTray) {
      e.preventDefault();
      mainWindow.hide();
      if (!settings.trayHintShown && tray && IS_WIN) {
        tray.displayBalloon({
          iconType: 'info',
          title: 'Postfach läuft weiter',
          content: 'Postfach ist im Infobereich unten rechts. Rechtsklick auf das Symbol → „Beenden“ schließt die App ganz.',
        });
        settings.trayHintShown = true;
        saveSettings();
      }
    }
  });

  mainWindow.on('closed', () => { mainWindow = null; });

  wc.loadURL(HOME_URL);
  if (pendingMailto) {
    const m = pendingMailto;
    pendingMailto = null;
    composeFromMailto(m);
  }
}

function showWindow() {
  if (!mainWindow) { createMainWindow(false); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  bringOnScreen(mainWindow);
  mainWindow.show();
  mainWindow.focus();
}

// ---------------------------------------------------------------------------
// Ungelesen-Zähler: Taskleisten-Badge, Tray-Symbol, Blinken
// ---------------------------------------------------------------------------
function badgeImage(n) {
  const name = n > 9 ? '9plus' : String(n);
  return nativeImage.createFromPath(path.join(ASSETS, 'badges', `${name}.png`));
}

function updateUnread(n) {
  if (!mainWindow) return;
  if (IS_WIN) {
    mainWindow.setOverlayIcon(n ? badgeImage(n) : null, n ? `${n} ungelesen` : '');
  } else if (app.setBadgeCount) {
    app.setBadgeCount(n);
  }
  if (tray) {
    tray.setImage(path.join(ASSETS, n ? 'tray-unread.png' : 'tray.png'));
    tray.setToolTip(n ? `Postfach – ${n} ungelesen` : 'Postfach');
  }
  if (n > lastUnread && !mainWindow.isFocused()) mainWindow.flashFrame(true);
  lastUnread = n;
}

// ---------------------------------------------------------------------------
// Infobereich (Tray)
// ---------------------------------------------------------------------------
function autostartEnabled() {
  return app.getLoginItemSettings({ path: APP_EXE, args: ['--hidden'] }).openAtLogin;
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Postfach öffnen', click: showWindow },
    {
      label: 'Neue E-Mail schreiben',
      click: () => { showWindow(); mainWindow.webContents.loadURL(COMPOSE_URL); },
    },
    { type: 'separator' },
    {
      label: 'Mit Windows starten',
      type: 'checkbox',
      checked: autostartEnabled(),
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked, path: APP_EXE, args: ['--hidden'] });
      },
    },
    {
      label: 'Beim Schließen im Infobereich weiterlaufen',
      type: 'checkbox',
      checked: settings.closeToTray,
      click: (item) => { settings.closeToTray = item.checked; saveSettings(); },
    },
    ...(IS_WIN ? [{ label: 'Als Standard-Mailprogramm festlegen …', click: openDefaultAppsSettings }] : []),
    { type: 'separator' },
    { label: 'Neu laden', click: () => mainWindow && mainWindow.webContents.reload() },
    { label: 'Neu anmelden …', click: () => startLogin() },
    { label: 'Beenden', click: () => { isQuitting = true; app.quit(); } },
  ]);
}

function createTray() {
  tray = new Tray(path.join(ASSETS, 'tray.png'));
  tray.setToolTip('Postfach');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', () => {
    if (mainWindow && mainWindow.isVisible() && mainWindow.isFocused()) mainWindow.hide();
    else showWindow();
  });
  // Häkchen aktuell halten
  tray.on('right-click', () => tray.setContextMenu(buildTrayMenu()));
}

// ---------------------------------------------------------------------------
// Anwendungsmenü (versteckt, mit Alt einblendbar) – liefert die Tastenkürzel
// ---------------------------------------------------------------------------
function setZoom(delta) {
  if (!mainWindow) return;
  const wc = BrowserWindow.getFocusedWindow()?.webContents || mainWindow.webContents;
  const z = delta === 0 ? 1 : Math.min(2, Math.max(0.6, wc.getZoomFactor() + delta));
  wc.setZoomFactor(z);
  if (wc === mainWindow.webContents) { settings.zoom = z; saveSettings(); }
}

function buildAppMenu() {
  const focused = () => BrowserWindow.getFocusedWindow()?.webContents;
  return Menu.buildFromTemplate([
    {
      label: 'Datei',
      submenu: [
        { label: 'Neue E-Mail', accelerator: 'CmdOrCtrl+N', click: () => { showWindow(); mainWindow.webContents.loadURL(COMPOSE_URL); } },
        { label: 'Drucken …', accelerator: 'CmdOrCtrl+P', click: () => focused()?.print() },
        { type: 'separator' },
        { label: 'Fenster schließen', accelerator: 'CmdOrCtrl+W', click: () => BrowserWindow.getFocusedWindow()?.close() },
        { label: 'Beenden', accelerator: 'CmdOrCtrl+Q', click: () => { isQuitting = true; app.quit(); } },
      ],
    },
    {
      label: 'Bearbeiten',
      submenu: [
        { label: 'Rückgängig', role: 'undo' },
        { label: 'Wiederholen', role: 'redo' },
        { type: 'separator' },
        { label: 'Ausschneiden', role: 'cut' },
        { label: 'Kopieren', role: 'copy' },
        { label: 'Einfügen', role: 'paste' },
        { label: 'Als reinen Text einfügen', role: 'pasteAndMatchStyle' },
        { label: 'Alles auswählen', role: 'selectAll' },
      ],
    },
    {
      label: 'Ansicht',
      submenu: [
        { label: 'Posteingang', accelerator: 'CmdOrCtrl+Shift+H', click: () => mainWindow?.webContents.loadURL(HOME_URL) },
        { label: 'Neu laden', accelerator: 'CmdOrCtrl+R', click: () => focused()?.reload() },
        { label: 'Neu laden (ohne Cache)', accelerator: 'CmdOrCtrl+Shift+R', click: () => focused()?.reloadIgnoringCache() },
        { label: 'Zurück', accelerator: 'Alt+Left', click: () => { const w = focused(); if (w?.navigationHistory.canGoBack()) w.navigationHistory.goBack(); } },
        { label: 'Vor', accelerator: 'Alt+Right', click: () => { const w = focused(); if (w?.navigationHistory.canGoForward()) w.navigationHistory.goForward(); } },
        { type: 'separator' },
        { label: 'Vergrößern', accelerator: 'CmdOrCtrl+Plus', click: () => setZoom(0.1) },
        { label: 'Vergrößern', accelerator: 'CmdOrCtrl+=', visible: false, click: () => setZoom(0.1) },
        { label: 'Verkleinern', accelerator: 'CmdOrCtrl+-', click: () => setZoom(-0.1) },
        { label: 'Originalgröße', accelerator: 'CmdOrCtrl+0', click: () => setZoom(0) },
        { type: 'separator' },
        { label: 'Vollbild', role: 'togglefullscreen', accelerator: 'F11' },
        { label: 'Entwicklertools', accelerator: 'CmdOrCtrl+Shift+I', click: () => focused()?.toggleDevTools() },
      ],
    },
  ]);
}

// ---------------------------------------------------------------------------
// mailto:-Links (Postfach als Standard-Mailprogramm)
// ---------------------------------------------------------------------------
function mailtoToGmail(mailto) {
  return `https://mail.google.com/mail/?extsrc=mailto&url=${encodeURIComponent(mailto)}`;
}

// mailto:-Link zerlegen (Empfänger, Betreff, Text, Cc, Bcc)
function parseMailto(mailto) {
  const out = { to: [], cc: [], bcc: [], subject: '', body: '' };
  const raw = String(mailto).replace(/^mailto:/i, '');
  const q = raw.indexOf('?');
  const dec = (t) => { try { return decodeURIComponent(t.replace(/\+/g, '%2B')); } catch (e) { return t; } };
  const addrs = (t) => dec(t).split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  out.to.push(...addrs(q >= 0 ? raw.slice(0, q) : raw));
  if (q >= 0) {
    for (const part of raw.slice(q + 1).split('&')) {
      const [k, ...v] = part.split('=');
      const val = v.join('=');
      const key = dec(k).toLowerCase();
      if (key === 'to' || key === 'cc' || key === 'bcc') out[key].push(...addrs(val));
      else if (key === 'subject') out.subject = dec(val);
      else if (key === 'body') out.body = dec(val);
    }
  }
  return out;
}

let mailtoAfterLogin = null;
// ---------------------------------------------------------------------------
// Neue Mail aus einem E-Mail-Link: im normalen Gmail-Posteingang das Entwurfsfenster
// öffnen und ausfüllen – mit echten Maus- und Tastatureingaben, so wie von Hand.
// ---------------------------------------------------------------------------

// Hilfsfunktionen in der Gmail-Seite (werden bei jedem Aufruf neu angelegt)
const COMPOSE_HELPERS = `(() => {
  const vis = (el) => !!el && el.getClientRects().length > 0;
  const root = document.documentElement;
  const pf = window.__postfachCompose = window.__postfachCompose || {};
  pf.vis = vis;
  pf.subjects = () => Array.from(document.querySelectorAll('input[name="subjectbox"]'));
  pf.reveal = () => {
    root.removeAttribute('data-postfach-composing');
    document.querySelectorAll('[data-postfach-keep-compose]').forEach((e) => e.removeAttribute('data-postfach-keep-compose'));
    // Adressvorschläge erst wieder zulassen, wenn sie sich geschlossen haben
    const top = pf.sugTop;
    if (top) {
      pf.sugTop = null;
      setTimeout(() => {
        if (pf.sugPrev) top.style.setProperty('visibility', pf.sugPrev); else top.style.removeProperty('visibility');
      }, 400);
    }
  };
  // Gmails Adressvorschläge (eigene Liste außerhalb des Entwurfs) während des Ausfüllens verstecken
  pf.hideSuggest = () => {
    if (pf.sugTop) return;
    const f = pf.toInput && pf.toInput();
    const ul = (f && document.getElementById(f.getAttribute('aria-owns') || '')) ||
      document.querySelector('ul[peoplekit-id="rymPhb"]');
    if (!ul) return;
    let top = ul;
    while (top.parentElement && top.parentElement !== document.body) top = top.parentElement;
    if (!top.parentElement || (pf.box() && top.contains(pf.box()))) return; // nie den Entwurf selbst
    pf.sugTop = top;
    pf.sugPrev = top.style.getPropertyValue('visibility');
    top.style.setProperty('visibility', 'hidden', 'important');
  };
  pf.box = () => {
    const s = pf.subj;
    return s ? (s.closest('[role="dialog"]') || s.closest('.AD') || s.closest('table') || s.form || document.body) : null;
  };
  pf.lower = (t) => String(t || '').toLowerCase();
  pf.has = (addr) => {
    const box = pf.box();
    if (!box) return false;
    const a = pf.lower(addr);
    if (Array.from(box.querySelectorAll('[email], [data-hovercard-id]')).some((e) => pf.lower(e.getAttribute('email') || e.getAttribute('data-hovercard-id')) === a)) return true;
    return Array.from(box.querySelectorAll('input, textarea')).some((i) => i !== pf.subj && pf.lower(i.value).includes(a)) ||
      pf.lower(box.innerText).includes(a);
  };
  // „An“-Feld (in Gmail eingeklappt hinter der Zeile „Empfänger“, solange es nicht aktiv ist)
  pf.toInput = () => {
    const box = pf.box();
    return box && (box.querySelector('input[peoplekit-id="BbVjBd"]') ||
      box.querySelector('[name="to"] input') ||
      box.querySelector('input[aria-label*="„An“"], input[aria-label*="To recipients"], textarea[name="to"]'));
  };
  pf.recipientField = pf.toInput;
  const center = (el, maxX) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + (maxX ? Math.min(maxX, r.width / 2) : r.width / 2), y: r.top + r.height / 2 };
  };
  pf.toState = () => {
    const f = pf.toInput();
    const box = pf.box();
    const sum = box && box.querySelector('.aoD.hl');
    const target = f && f.getClientRects().length && f.getBoundingClientRect().width >= 8
      ? f : (f && (f.closest('td') || f.closest('[name="to"]')));
    const br = box ? box.getBoundingClientRect() : null;
    const a = document.activeElement;
    return {
      found: !!f,
      focused: !!f && a === f,
      visible: !!f && f.getClientRects().length > 0,
      summary: sum && sum.getClientRects().length ? center(sum, 80) : null,
      cell: target && target.getClientRects().length ? center(target, 40) : null,
      boxRect: br ? [Math.round(br.left), Math.round(br.top), Math.round(br.width), Math.round(br.height)].join(',') : '',
      active: a ? (a.tagName + '.' + (a.getAttribute('aria-label') || a.className || '')).slice(0, 60) : '',
    };
  };
  pf.body = () => { const box = pf.box(); return box && (box.querySelector('[g_editable="true"]') || box.querySelector('div[contenteditable="true"][role="textbox"]')); };
  pf.focusIs = (el) => document.activeElement === el;
  pf.inRecipients = () => {
    const a = document.activeElement; const box = pf.box();
    return !!a && !!box && box.contains(a) && a !== pf.subj && a !== pf.body() && /INPUT|TEXTAREA/.test(a.tagName);
  };
  return true;
})()`;

async function composeFromMailto(mailto) {
  if (!mainWindow) return;
  if (loginRun) { mailtoAfterLogin = mailto; return; } // erst nach der Anmeldung
  const wc = mainWindow.webContents;
  const d = parseMailto(mailto);
  // Cc/Bcc kann das Ausfüllen nicht zuverlässig → Gmails eigene Entwurfsansicht
  if (d.cc.length || d.bcc.length) { wc.loadURL(mailtoToGmail(mailto)); return; }
  const js = (code) => wc.executeJavaScript(code, true);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = async (keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode.length === 1) wc.sendInputEvent({ type: 'char', keyCode, modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(30);
  };
  // Protokoll in der Entwicklerkonsole (Ansicht → Entwicklertools), hilft bei der Fehlersuche
  const log = (m) => { wc.executeJavaScript(`console.log(${JSON.stringify('[Postfach] ' + m)})`).catch(() => {}); };
  let revealed = false;
  const reveal = async () => { if (!revealed) { revealed = true; await js('window.__postfachCompose && window.__postfachCompose.reveal()').catch(() => {}); } };

  try {
    // 1) Warten, bis Gmail (Posteingang) geladen ist
    if (!wc.getURL().startsWith('https://mail.google.com/mail/')) {
      await new Promise((resolve) => {
        const t = setTimeout(resolve, 30000);
        const check = () => {
          if (wc.getURL().startsWith('https://mail.google.com/mail/')) { clearTimeout(t); wc.off('did-navigate', check); resolve(); }
        };
        wc.on('did-navigate', check);
        check();
        if (!wc.isLoading() && !wc.getURL().startsWith('https://mail.google.com/')) wc.loadURL(HOME_URL);
      });
    }
    await js(COMPOSE_HELPERS);
    let btn = null;
    for (let i = 0; i < 150 && !btn; i++) { // bis zu 30 s
      btn = await js(`(() => {
        const b = Array.from(document.querySelectorAll('[gh="cm"]')).find(window.__postfachCompose.vis);
        if (!b) return null;
        const r = b.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      if (!btn) await sleep(200);
    }
    if (!btn) { wc.loadURL(mailtoToGmail(mailto)); return; }

    // 2) Neues Entwurfsfenster unsichtbar vorbereiten und „Schreiben“ einmal echt anklicken
    await js(`(() => {
      const pf = window.__postfachCompose;
      pf.before = new Set(pf.subjects());
      pf.subj = null;
      document.querySelectorAll('[role="dialog"], .AD').forEach((e) => e.setAttribute('data-postfach-keep-compose', ''));
      document.documentElement.setAttribute('data-postfach-composing', '');
      clearTimeout(pf.safety); pf.safety = setTimeout(pf.reveal, 10000);
    })()`);
    const z = wc.getZoomFactor();
    const x = Math.round(btn.x * z);
    const y = Math.round(btn.y * z);
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });

    let opened = false;
    for (let i = 0; i < 80 && !opened; i++) { // bis zu 4 s
      opened = await js(`(() => {
        const pf = window.__postfachCompose;
        pf.subj = pf.subjects().find((e) => !pf.before.has(e) && pf.vis(e)) || null;
        return !!pf.subj;
      })()`);
      if (!opened) await sleep(50);
    }
    if (!opened) { log('Kein neues Entwurfsfenster gefunden'); await reveal(); return; }
    log(`Entwurfsfenster offen, Empfänger: ${d.to.join(', ')}`);

    // 3) Empfänger eintragen – wie von Hand: ins „An“-Feld klicken, tippen, Tab.
    //    (Gmail zeigt das Feld oft eingeklappt als Zeile „Empfänger“; nur ein echter
    //    Klick klappt es auf, per Skript lässt es sich nicht aktivieren.)
    const click = async (pt) => {
      const zf = wc.getZoomFactor();
      const cx = Math.round(pt.x * zf);
      const cy = Math.round(pt.y * zf);
      wc.sendInputEvent({ type: 'mouseMove', x: cx, y: cy });
      wc.sendInputEvent({ type: 'mouseDown', x: cx, y: cy, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x: cx, y: cy, button: 'left', clickCount: 1 });
      await sleep(80);
    };
    const toState = () => js('window.__postfachCompose.toState()');
    // Gmail lässt das Entwurfsfenster hineingleiten – erst klicken, wenn es stillsteht
    const waitStill = async () => {
      let last = '';
      let same = 0;
      for (let i = 0; i < 40 && same < 2; i++) {
        const st = await toState();
        if (st.boxRect && st.boxRect === last) same++; else same = 0;
        last = st.boxRect;
        if (same < 2) await sleep(40);
      }
    };
    const focusTo = async () => {
      let st = await toState();
      // Gmail setzt den Cursor oft selbst ins „An“-Feld – kurz darauf warten
      for (let i = 0; i < 6 && st.found && !st.focused; i++) { await sleep(50); st = await toState(); }
      if (st.focused) { log('An-Feld von Gmail aktiviert'); return true; }
      for (let attempt = 1; attempt <= 3 && !st.focused; attempt++) {
        await waitStill();
        st = await toState();
        if (!st.visible && st.summary) {
          log(`Klick auf „Empfänger“-Zeile (Versuch ${attempt})`);
          await click(st.summary);
          await sleep(100);
          st = await toState();
        }
        if (!st.focused && st.cell) {
          log(`Klick ins An-Feld (Versuch ${attempt}) bei ${Math.round(st.cell.x)},${Math.round(st.cell.y)}`);
          await click(st.cell);
          await sleep(80);
          st = await toState();
        }
        log(`Fokus nach Versuch ${attempt}: ${st.focused ? 'An-Feld' : st.active}`);
      }
      if (!st.focused) {
        await js('(() => { const f = window.__postfachCompose.toInput(); if (f) f.focus(); })()');
        st = await toState();
        log(`Fokus per Skript: ${st.focused ? 'An-Feld' : st.active}`);
      }
      return st.focused;
    };
    const missingTo = () => js(`(${JSON.stringify(d.to)}).filter((a) => !window.__postfachCompose.has(a))`);
    if (d.to.length) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const missing = attempt === 0 ? d.to : await missingTo();
        if (!missing.length) break;
        if (!(await focusTo())) continue;
        await js('window.__postfachCompose.hideSuggest()');
        await wc.insertText(missing.join(', '));
        await sleep(120);
        await key('Tab'); // Adresse übernehmen, Cursor geht weiter zum Betreff
        await sleep(250);
        log(`Empfänger getippt (Durchgang ${attempt + 1}), fehlt noch: ${JSON.stringify(await missingTo())}`);
      }
    }

    // 4) Betreff und Text
    if (d.subject) {
      await js('window.__postfachCompose.subj.focus()');
      await wc.insertText(d.subject);
    }
    if (d.body) {
      const hasBody = await js('(() => { const b = window.__postfachCompose.body(); if (b) b.focus(); return !!b; })()');
      if (hasBody) {
        const lines = d.body.replace(/\r\n/g, '\n').split('\n');
        for (let i = 0; i < lines.length; i++) {
          if (i) await js("document.execCommand('insertLineBreak')");
          if (lines[i]) await wc.insertText(lines[i]);
        }
      }
    }

    // 5) Cursor dorthin, wo man als Nächstes schreibt (nicht ins „An“-Feld → keine Vorschläge)
    await js(`(() => {
      const pf = window.__postfachCompose;
      const next = (${JSON.stringify(!d.subject)} || !pf.body()) ? pf.subj : pf.body();
      next.focus();
    })()`);
    await sleep(120);
    await js(`(() => { const pf = window.__postfachCompose; if (pf.inRecipients()) ((${JSON.stringify(!d.subject)} || !pf.body()) ? pf.subj : pf.body()).focus(); })()`);
  } catch (e) {
    // Notlösung: Gmails eigene Entwurfsansicht
    if (mainWindow && !revealed) mainWindow.webContents.loadURL(mailtoToGmail(mailto));
  } finally {
    await reveal();
  }
}

function openMailto(mailto) {
  if (!app.isReady() || !mainWindow) { pendingMailto = mailto; if (app.isReady()) showWindow(); return; }
  showWindow();
  composeFromMailto(mailto);
}
function findMailto(argv) {
  return argv.find((a) => typeof a === 'string' && a.toLowerCase().startsWith('mailto:'));
}

// ---------------------------------------------------------------------------
// Windows-Integration beim ersten Start: Verknüpfungen + als Mailprogramm anmelden
// ---------------------------------------------------------------------------
function ensureShortcuts() {
  const opts = {
    target: APP_EXE,
    appUserModelId: APP_ID, // ohne Startmenü-Verknüpfung mit dieser ID zeigt Windows keine Benachrichtigungen
    description: 'Postfach – Gmail als Desktop-App',
    icon: APP_EXE,
    iconIndex: 0,
  };
  const startMenu = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Postfach.lnk');
  // 'create' überschreibt vorhandene Verknüpfungen – so zeigen sie immer auf die gerade gestartete Version
  try { shell.writeShortcutLink(startMenu, 'create', opts); } catch (e) { /* egal */ }
  const desktop = path.join(app.getPath('desktop'), 'Postfach.lnk');
  if (!settings.desktopShortcutCreated || fs.existsSync(desktop)) {
    try { shell.writeShortcutLink(desktop, 'create', opts); } catch (e) { /* egal */ }
    settings.desktopShortcutCreated = true;
    saveSettings();
  }
}

function registerAsMailClient() {
  if (settings.registeredExe === APP_EXE) return;
  const { execFile } = require('child_process');
  const exe = APP_EXE;
  const caps = 'HKCU\\Software\\Clients\\Mail\\Postfach\\Capabilities';
  const prog = 'HKCU\\Software\\Classes\\Postfach.mailto';
  const cmds = [
    ['HKCU\\Software\\Clients\\Mail\\Postfach', '/ve', '/d', 'Postfach'],
    [caps, '/v', 'ApplicationName', '/d', 'Postfach'],
    [caps, '/v', 'ApplicationDescription', '/d', 'Gmail als Desktop-App'],
    [caps, '/v', 'ApplicationIcon', '/d', `${exe},0`],
    [`${caps}\\URLAssociations`, '/v', 'mailto', '/d', 'Postfach.mailto'],
    [prog, '/ve', '/d', 'URL:MailTo-Protokoll'],
    [prog, '/v', 'URL Protocol', '/d', ''],
    [`${prog}\\DefaultIcon`, '/ve', '/d', `${exe},0`],
    [`${prog}\\shell\\open\\command`, '/ve', '/d', `"${exe}" "%1"`],
    ['HKCU\\Software\\RegisteredApplications', '/v', 'Postfach', '/d', 'Software\\Clients\\Mail\\Postfach\\Capabilities'],
  ];
  let remaining = cmds.length;
  let ok = true;
  for (const c of cmds) {
    execFile('reg', ['add', c[0], ...c.slice(1), '/f'], { windowsHide: true }, (err) => {
      if (err) ok = false;
      if (--remaining === 0 && ok) { settings.registeredExe = exe; saveSettings(); }
    });
  }
}

function openDefaultAppsSettings() {
  shell.openExternal('ms-settings:defaultapps?registeredAppUser=Postfach');
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const m = findMailto(argv);
    if (m) openMailto(m); else showWindow();
  });

  if (IS_WIN) app.setAppUserModelId(APP_ID); // nötig für Windows-Benachrichtigungen
  app.userAgentFallback = chromeUserAgent();

  const initialMailto = findMailto(process.argv);
  if (initialMailto) pendingMailto = initialMailto;

  app.whenReady().then(() => {
    loadSettings();
    app.userAgentFallback = currentUserAgent();

    if (IS_WIN && app.isPackaged) {
      ensureShortcuts();
      registerAsMailClient();
    } else if (process.defaultApp) {
      app.setAsDefaultProtocolClient('mailto', process.execPath, [path.resolve(process.argv[1])]);
    } else {
      app.setAsDefaultProtocolClient('mailto');
    }

    const ses = session.fromPartition(PARTITION);
    ses.setUserAgent(currentUserAgent(), 'de-DE,de;q=0.9,en;q=0.8');
    try { ses.setSpellCheckerLanguages(['de-DE', 'en-US']); } catch (e) { /* Windows nutzt eigene Rechtschreibprüfung */ }

    ipcMain.handle('postfach:menu', showBridgedMenu);
    ipcMain.on('postfach:start-login', () => startLogin());
    ipcMain.on('postfach:cancel-login', () => cancelLogin());
    ipcMain.on('postfach:finish-login', () => finishLogin());

    const allowed = new Set([
      'notifications', 'clipboard-read', 'clipboard-sanitized-write',
      'media', 'fullscreen', 'display-capture', 'idle-detection',
    ]);
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(allowed.has(permission)));
    ses.setPermissionCheckHandler((_wc, permission) => allowed.has(permission));

    ses.on('will-download', (_e, item) => {
      item.once('done', (_ev, state) => {
        if (state === 'completed' && Notification.isSupported()) {
          const file = item.getSavePath();
          const n = new Notification({
            title: 'Download abgeschlossen',
            body: path.basename(file),
            icon: path.join(ASSETS, 'icon.png'),
          });
          n.on('click', () => shell.showItemInFolder(file));
          n.show();
        }
      });
    });

    ipcMain.on('postfach:show', () => showWindow());

    // Monitor abgesteckt oder Auflösung geändert → Fenster zurück auf den Bildschirm
    screen.on('display-removed', () => bringOnScreen(mainWindow));
    screen.on('display-metrics-changed', () => bringOnScreen(mainWindow));

    Menu.setApplicationMenu(buildAppMenu());
    createTray();
    createMainWindow(process.argv.includes('--hidden') && !pendingMailto);
  });

  app.on('before-quit', () => { isQuitting = true; });
  app.on('activate', showWindow); // macOS
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && (isQuitting || !settings.closeToTray)) app.quit();
  });
}
