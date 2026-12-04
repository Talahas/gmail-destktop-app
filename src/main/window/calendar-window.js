// Kalender-Fenster: Google Kalender in einem eigenen App-Fenster statt im Browser.
// Nutzt dieselbe Sitzung wie Gmail (persist:postfach), ist also schon angemeldet.
// Es gibt immer höchstens ein Kalender-Fenster; weitere Kalender-Links öffnen darin.
const { BrowserWindow } = require('electron');
const path = require('path');
const { paths } = require('../config');
const state = require('../state');
const { settings, save: saveSettings } = require('../settings');
const { windowIcon } = require('./icon');
const { gmailWebPreferences } = require('./web-preferences');
const { visibleBounds, bringOnScreen } = require('./placement');

const CALENDAR_URL = 'https://calendar.google.com/calendar/u/0/r';

function openCalendar(url = CALENDAR_URL) {
  const existing = state.calendarWindow;
  if (existing && !existing.isDestroyed()) {
    // Bestimmter Termin o. Ä. → dorthin wechseln; reine Startadresse → nur nach vorne holen
    if (url !== CALENDAR_URL) existing.webContents.loadURL(url);
    if (existing.isMinimized()) existing.restore();
    bringOnScreen(existing);
    existing.show();
    existing.focus();
    return existing;
  }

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
  state.calendarWindow = win;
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
  win.on('closed', () => { if (state.calendarWindow === win) state.calendarWindow = null; });

  wc.loadURL(url);
  return win;
}

const isCalendarWindow = (wc) => {
  const win = state.calendarWindow;
  return !!win && !win.isDestroyed() && win.webContents === wc;
};

module.exports = { openCalendar, isCalendarWindow, CALENDAR_URL };
