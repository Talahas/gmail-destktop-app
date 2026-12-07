// Anwendungsmenü (versteckt, mit Alt einblendbar) – liefert die Tastenkürzel
const { app, BrowserWindow, Menu } = require('electron');
const state = require('../state');
const { settings, save: saveSettings } = require('../settings');
const { showWindow } = require('../window/main-window');
const accounts = require('../window/accounts');
const { calendarUrl } = require('../navigation/urls');

// Fenster mit Fokus; beim Hauptfenster die Gmail-Ansicht des sichtbaren Kontos
const focused = () => accounts.focusedContents();

// Neue Mail im sichtbaren Konto
function newMail() {
  showWindow();
  const wc = accounts.activeContents();
  wc?.loadURL(`${accounts.gmailBaseFor(wc)}#inbox?compose=new`);
}

// Kalender des sichtbaren Kontos im Hauptfenster (Strg+Umschalt+H führt zurück zum Posteingang)
function openCalendar() {
  showWindow();
  const wc = accounts.activeContents();
  wc?.loadURL(calendarUrl(accounts.authUserFor(wc)));
}

function goHome() {
  const wc = accounts.activeContents();
  wc?.loadURL(accounts.homeUrlFor(wc));
}

function quit() {
  state.isQuitting = true;
  app.quit();
}

function setZoom(delta) {
  const wc = focused() || accounts.activeContents();
  if (!wc) return;
  const z = delta === 0 ? 1 : Math.min(2, Math.max(0.6, wc.getZoomFactor() + delta));
  if (accounts.isAccountContents(wc)) {
    // gilt für alle Konten gleich
    for (const c of accounts.allAccountContents()) c.setZoomFactor(z);
    settings.zoom = z;
    saveSettings();
  } else {
    wc.setZoomFactor(z);
  }
}

function goBack() { const w = focused(); if (w?.navigationHistory.canGoBack()) w.navigationHistory.goBack(); }
function goForward() { const w = focused(); if (w?.navigationHistory.canGoForward()) w.navigationHistory.goForward(); }

function buildAppMenu() {
  return Menu.buildFromTemplate([
    {
      label: 'Datei',
      submenu: [
        { label: 'Neue E-Mail', accelerator: 'CmdOrCtrl+N', click: newMail },
        { label: 'Google-Konto hinzufügen …', click: () => { showWindow(); accounts.beginAddAccount(); } },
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
        { label: 'Posteingang', accelerator: 'CmdOrCtrl+Shift+H', click: goHome },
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
        { label: 'Nächstes Konto', accelerator: 'Ctrl+Tab', click: () => accounts.selectRelative(1) },
        { label: 'Vorheriges Konto', accelerator: 'Ctrl+Shift+Tab', click: () => accounts.selectRelative(-1) },
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
          label: `Konto ${n}`, accelerator: `CmdOrCtrl+${n}`, visible: false, click: () => accounts.selectNumber(n),
        })),
        { type: 'separator' },
        { label: 'Vollbild', role: 'togglefullscreen', accelerator: 'F11' },
        { label: 'Entwicklertools', accelerator: 'CmdOrCtrl+Shift+I', click: () => focused()?.toggleDevTools() },
      ],
    },
  ]);
}

module.exports = { buildAppMenu, newMail, openCalendar, quit };
