// Hauptfenster: erstellen, anzeigen, Größe merken, ins Infobereich schließen
const { BrowserWindow } = require('electron');
const path = require('path');
const { HOME_URL, IS_WIN, paths } = require('../config');
const state = require('../state');
const events = require('../events');
const { settings, save: saveSettings } = require('../settings');
const { windowIcon } = require('./icon');
const { gmailWebPreferences } = require('./web-preferences');
const { wireWebContents } = require('./web-contents');
const { unreadFromTitle, updateUnread } = require('./unread');
const { visibleBounds, bringOnScreen } = require('./placement');
const { isGoogleApp } = require('../navigation/urls');

function createMainWindow(startHidden) {
  const win = new BrowserWindow({
    ...visibleBounds(settings.bounds),
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: 'Postfach',
    icon: windowIcon(),
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    // Gmail prüft auch im Hintergrund auf neue Mails
    webPreferences: gmailWebPreferences({ backgroundThrottling: false }),
  });
  state.mainWindow = win;
  win.setMenuBarVisibility(false);

  const wc = win.webContents;
  wireWebContents(wc);

  win.once('ready-to-show', () => {
    bringOnScreen(win);
    if (settings.maximized) win.maximize();
    if (!startHidden) win.show();
  });

  wc.on('did-finish-load', () => wc.setZoomFactor(settings.zoom || 1));
  wc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    // -3 = abgebrochen (normal bei Weiterleitungen)
    if (isMainFrame && code !== -3 && !url.startsWith('file:')) {
      // Google-App im Hauptfenster → nach der Verbindung wieder dorthin
      const query = isGoogleApp(url) ? { ziel: url } : {};
      wc.loadFile(path.join(paths.pages, 'offline.html'), { query });
    }
  });

  win.on('page-title-updated', (e, title) => {
    e.preventDefault();
    // Nur Gmail liefert die Ungelesen-Zahl; in anderen Google-Apps den letzten Stand behalten
    if (!wc.getURL().startsWith('https://mail.google.com/')) { win.setTitle('Postfach'); return; }
    const unread = unreadFromTitle(title);
    win.setTitle(unread ? `Postfach (${unread})` : 'Postfach');
    updateUnread(unread);
  });

  rememberBounds(win);
  win.on('close', (e) => onClose(win, e));
  win.on('closed', () => { if (state.mainWindow === win) state.mainWindow = null; });

  wc.loadURL(HOME_URL);
  events.emit('window:created');
  return win;
}

// Fenstergröße und -position merken
function rememberBounds(win) {
  const store = () => {
    if (win.isDestroyed()) return;
    settings.maximized = win.isMaximized();
    if (!settings.maximized && !win.isMinimized() && !win.isFullScreen()) {
      settings.bounds = win.getBounds();
    }
    saveSettings();
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'close']) win.on(ev, store);
}

// Schließen = im Infobereich weiterlaufen (abschaltbar)
function onClose(win, e) {
  if (state.isQuitting || !settings.closeToTray) return;
  e.preventDefault();
  win.hide();
  if (!settings.trayHintShown && state.tray && IS_WIN) {
    state.tray.displayBalloon({
      iconType: 'info',
      title: 'Postfach läuft weiter',
      content: 'Postfach ist im Infobereich unten rechts. Rechtsklick auf das Symbol → „Beenden“ schließt die App ganz.',
    });
    settings.trayHintShown = true;
    saveSettings();
  }
}

function showWindow() {
  const win = state.mainWindow;
  if (!win) { createMainWindow(false); return; }
  if (win.isMinimized()) win.restore();
  bringOnScreen(win);
  win.show();
  win.focus();
}

module.exports = { createMainWindow, showWindow };
