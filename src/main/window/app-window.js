// Fenster für Google-Apps: Mittelklick (oder Strg-/Umschalt-Klick) auf einen Link zu Kalender,
// Drive, Docs, Keep … öffnet ein neues App-Fenster statt eines Browser-Tabs. Ein normaler
// Klick wechselt dagegen im selben Fenster (siehe web-contents.js).
// Nutzt dieselbe Sitzung wie Gmail (persist:postfach), ist also schon angemeldet.
const { BrowserWindow } = require('electron');
const path = require('path');
const { paths } = require('../config');
const { settings, save: saveSettings } = require('../settings');
const { windowIcon } = require('./icon');
const { gmailWebPreferences } = require('./web-preferences');
const { visibleBounds, bringOnScreen } = require('./placement');

const { isGoogleApp } = require('../navigation/urls');

function openAppWindow(url) {
  const win = new BrowserWindow({
    ...visibleBounds(settings.appWindowBounds),
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: 'Postfach',
    icon: windowIcon(),
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: gmailWebPreferences(),
  });
  win.setMenuBarVisibility(false);

  const wc = win.webContents;
  // erst hier laden, sonst Ringabhängigkeit web-contents ↔ app-window
  require('./web-contents').wireWebContents(wc);

  win.once('ready-to-show', () => {
    bringOnScreen(win);
    if (settings.appWindowMaximized) win.maximize();
    win.show();
  });
  wc.on('did-fail-load', (_e, code, _desc, failedUrl, isMainFrame) => {
    if (isMainFrame && code !== -3 && !failedUrl.startsWith('file:')) {
      const ziel = isGoogleApp(failedUrl) ? failedUrl : url;
      wc.loadFile(path.join(paths.pages, 'offline.html'), { query: { ziel } });
    }
  });
  win.on('page-title-updated', (e, title) => {
    e.preventDefault();
    if (!title) win.setTitle('Postfach');
    else win.setTitle(/Postfach/.test(title) ? title : `${title} – Postfach`);
  });

  const store = () => {
    if (win.isDestroyed()) return;
    settings.appWindowMaximized = win.isMaximized();
    if (!settings.appWindowMaximized && !win.isMinimized() && !win.isFullScreen()) {
      settings.appWindowBounds = win.getBounds();
    }
    saveSettings();
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'close']) win.on(ev, store);

  wc.loadURL(url);
  return win;
}

module.exports = { openAppWindow };
