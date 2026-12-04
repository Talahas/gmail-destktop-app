// Anwendungsmenü (versteckt, mit Alt einblendbar) – liefert die Tastenkürzel
const { app, BrowserWindow, Menu } = require('electron');
const { HOME_URL, COMPOSE_URL } = require('../config');
const state = require('../state');
const { settings, save: saveSettings } = require('../settings');
const { showWindow } = require('../window/main-window');
const { CALENDAR_URL } = require('../window/calendar-window');

const focused = () => BrowserWindow.getFocusedWindow()?.webContents;

function newMail() {
  showWindow();
  state.mainWindow.webContents.loadURL(COMPOSE_URL);
}

// Kalender im Hauptfenster (Strg+Umschalt+H führt zurück zum Posteingang)
function openCalendar() {
  showWindow();
  state.mainWindow.webContents.loadURL(CALENDAR_URL);
}

function quit() {
  state.isQuitting = true;
  app.quit();
}

function setZoom(delta) {
  const main = state.mainWindow;
  if (!main) return;
  const wc = focused() || main.webContents;
  const z = delta === 0 ? 1 : Math.min(2, Math.max(0.6, wc.getZoomFactor() + delta));
  wc.setZoomFactor(z);
  if (wc === main.webContents) { settings.zoom = z; saveSettings(); }
}

function goBack() { const w = focused(); if (w?.navigationHistory.canGoBack()) w.navigationHistory.goBack(); }
function goForward() { const w = focused(); if (w?.navigationHistory.canGoForward()) w.navigationHistory.goForward(); }

function buildAppMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Datei',
      submenu: [
        { label: 'Neue E-Mail', accelerator: 'CmdOrCtrl+N', click: newMail },
        { label: 'Drucken …', accelerator: 'CmdOrCtrl+P', click: () => focused()?.print() },
        { type: 'separator' },
        { label: 'Fenster schließen', accelerator: 'CmdOrCtrl+W', click: () => BrowserWindow.getFocusedWindow()?.close() },
        { label: 'Beenden', accelerator: 'CmdOrCtrl+Q', click: quit },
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
        { label: 'Posteingang', accelerator: 'CmdOrCtrl+Shift+H', click: () => state.mainWindow?.webContents.loadURL(HOME_URL) },
        { label: 'Kalender', accelerator: 'CmdOrCtrl+Shift+K', click: () => openCalendar() },
        { label: 'Neu laden', accelerator: 'CmdOrCtrl+R', click: () => focused()?.reload() },
        { label: 'Neu laden (ohne Cache)', accelerator: 'CmdOrCtrl+Shift+R', click: () => focused()?.reloadIgnoringCache() },
        { label: 'Zurück', accelerator: 'Alt+Left', click: goBack },
        { label: 'Vor', accelerator: 'Alt+Right', click: goForward },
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

module.exports = { buildAppMenu, newMail, openCalendar, quit };
