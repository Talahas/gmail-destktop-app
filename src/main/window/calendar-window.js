// Kalender-Fenster: Mittelklick (oder Strg-/Umschalt-Klick) auf einen Google-Kalender-Link
// öffnet ein neues App-Fenster statt eines Browser-Tabs. Ein normaler Klick wechselt dagegen
// im selben Fenster zum Kalender (siehe web-contents.js).
// Nutzt dieselbe Sitzung wie Gmail (persist:postfach), ist also schon angemeldet.
const { BrowserWindow } = require('electron');
const path = require('path');
const { paths } = require('../config');
const { settings, save: saveSettings } = require('../settings');
const { windowIcon } = require('./icon');
const { gmailWebPreferences } = require('./web-preferences');
const { visibleBounds, bringOnScreen } = require('./placement');

const CALENDAR_URL = 'https://calendar.google.com/calendar/u/0/r';

function openCalendarWindow(url = CALENDAR_URL) {
  const win = new BrowserWindow({
    ...visibleBounds(settings.calendarBounds),
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: 'Kalender – Postfach',
    icon: windowIcon(),
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: gmailWebPreferences(),
  });
  win.setMenuBarVisibility(false);

  const wc = win.webContents;
  // erst hier laden, sonst Ringabhängigkeit web-contents ↔ calendar-window
  require('./web-contents').wireWebContents(wc);

  win.once('ready-to-show', () => {
    bringOnScreen(win);
    if (settings.calendarMaximized) win.maximize();
    win.show();
  });
  wc.on('did-fail-load', (_e, code, _desc, failedUrl, isMainFrame) => {
    if (isMainFrame && code !== -3 && !failedUrl.startsWith('file:')) {
      const ziel = failedUrl.startsWith('https://calendar.google.com/') ? failedUrl : CALENDAR_URL;
      wc.loadFile(path.join(paths.pages, 'offline.html'), { query: { ziel } });
    }
  });
  win.on('page-title-updated', (e, title) => {
    e.preventDefault();
    if (!title || /^Google Kalender$/i.test(title)) win.setTitle('Kalender – Postfach');
    else win.setTitle(/Postfach/.test(title) ? title : `${title} – Postfach`);
  });

  const store = () => {
    if (win.isDestroyed()) return;
    settings.calendarMaximized = win.isMaximized();
    if (!settings.calendarMaximized && !win.isMinimized() && !win.isFullScreen()) {
      settings.calendarBounds = win.getBounds();
    }
    saveSettings();
  };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize', 'close']) win.on(ev, store);

  wc.loadURL(url);
  return win;
}

module.exports = { openCalendarWindow, CALENDAR_URL };
