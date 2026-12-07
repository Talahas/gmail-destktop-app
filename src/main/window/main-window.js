// Hauptfenster: erstellen, anzeigen, Größe merken, ins Infobereich schließen.
// Oben die Tab-Leiste (ein Tab je Google-Konto), darunter die Gmail-Ansichten (accounts.js).
const { BrowserWindow } = require('electron');
const path = require('path');
const { IS_WIN, paths } = require('../config');
const state = require('../state');
const events = require('../events');
const { settings, save: saveSettings } = require('../settings');
const { windowIcon } = require('./icon');
const { visibleBounds, bringOnScreen } = require('./placement');
const accounts = require('./accounts');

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
    // Das Fenster selbst zeigt nur die Tab-Leiste; Gmail läuft je Konto in einer eigenen
    // Ansicht darunter (accounts.js)
    webPreferences: {
      preload: paths.preload,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  state.mainWindow = win;
  win.setMenuBarVisibility(false);

  win.once('ready-to-show', () => {
    bringOnScreen(win);
    if (settings.maximized) win.maximize();
    if (!startHidden) win.show();
  });
  // Titel setzt accounts.js (Ungelesen gesamt), nicht die Tab-Leiste
  win.on('page-title-updated', (e) => e.preventDefault());
  // Tab-Leiste: keine Navigation, kein Rechtsklick-Menü des Browsers
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  rememberBounds(win);
  win.on('close', (e) => onClose(win, e));
  win.on('closed', () => { if (state.mainWindow === win) state.mainWindow = null; });

  win.webContents.loadFile(path.join(paths.pages, 'tabs.html'));
  accounts.attach(win);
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
