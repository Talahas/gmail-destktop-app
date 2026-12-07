// Postfach – eigenständige Desktop-App für Gmail (Einstiegspunkt des Hauptprozesses)
//
// Aufbau von src/main/:
//   config, state, settings, events   Grundlagen (Konstanten, Zustand, Einstellungen, Ereignisse)
//   window/        Hauptfenster mit Konto-Tabs, Verhalten der Gmail-Fenster, Ungelesen-Anzeige
//   menus/         Rechtsklick-Menü, Gmail-Menüs als Windows-Menüs, Anwendungsmenü
//   tray.js        Symbol im Infobereich
//   session.js     Browser-Sitzung (Kennung, Berechtigungen, Downloads)
//   login/         Google-Anmeldung über ein Edge-Fenster
//   mailto/        E-Mail-Links → ausgefüllter Gmail-Entwurf
//   shortcuts.js   Verknüpfungen (Startmenü, Desktop, Taskleiste)
//   windows-integration.js  Anmeldung als Mailprogramm
const { app, ipcMain, Menu } = require('electron');
const path = require('path');
const { APP_ID, IS_WIN } = require('./config');
const state = require('./state');
const events = require('./events');
const settingsStore = require('./settings');
const { chromeUserAgent, currentUserAgent } = require('./user-agent');
const { setupSession } = require('./session');
const { createMainWindow, showWindow } = require('./window/main-window');
const accounts = require('./window/accounts');
const { watchDisplays } = require('./window/placement');
const { applyThemeSource } = require('./window/dark-apps');
const { buildAppMenu } = require('./menus/app-menu');
const { showBridgedMenu } = require('./menus/native-menu');
const { createTray } = require('./tray');
const { registerAsMailClient } = require('./windows-integration');
const { ensureShortcuts } = require('./shortcuts');
const login = require('./login');
const mailto = require('./mailto');

function registerAsMailtoHandler() {
  if (IS_WIN && app.isPackaged) {
    ensureShortcuts();
    registerAsMailClient();
  } else if (process.defaultApp) {
    app.setAsDefaultProtocolClient('mailto', process.execPath, [path.resolve(process.argv[1])]);
  } else {
    app.setAsDefaultProtocolClient('mailto');
  }
}

function registerIpc() {
  ipcMain.handle('postfach:menu', showBridgedMenu);
  // z. B. Klick auf eine Benachrichtigung: Fenster zeigen und zum Konto der Mail wechseln
  ipcMain.on('postfach:show', (e) => { accounts.selectContents(e.sender); showWindow(); });
  ipcMain.on('postfach:start-login', (e) => login.startLogin(undefined, e.sender));
  ipcMain.on('postfach:cancel-login', () => login.cancelLogin());
  ipcMain.on('postfach:finish-login', () => login.finishLogin());
  // Tab-Leiste: nur vom Hauptfenster selbst (nicht aus einer Gmail-Seite)
  const fromBar = (fn) => (e, ...args) => { if (state.mainWindow && e.sender === state.mainWindow.webContents) fn(...args); };
  ipcMain.on('postfach:tabs-ready', fromBar(() => accounts.sendTabs()));
  ipcMain.on('postfach:select-tab', fromBar((id) => accounts.selectAccount(id)));
  ipcMain.on('postfach:tab-menu', fromBar((id) => accounts.showTabMenu(id)));
  ipcMain.on('postfach:add-account', fromBar(() => accounts.showAddMenu()));
}

function start() {
  app.on('second-instance', (_e, argv) => {
    const m = mailto.findMailto(argv);
    if (m) mailto.openMailto(m); else showWindow();
  });

  if (IS_WIN) app.setAppUserModelId(APP_ID); // nötig für Windows-Benachrichtigungen
  app.userAgentFallback = chromeUserAgent();

  const initialMailto = mailto.findMailto(process.argv);
  if (initialMailto) mailto.setPending(initialMailto);

  events.on('login:needed', (url, wc, opts) => login.startLogin(url, wc, opts));

  app.whenReady().then(() => {
    settingsStore.load();
    applyThemeSource(); // dunkles Design für Gemini & Co.
    app.userAgentFallback = currentUserAgent();
    registerAsMailtoHandler();
    setupSession();
    registerIpc();
    watchDisplays(() => state.mainWindow);
    Menu.setApplicationMenu(buildAppMenu());
    createTray();
    createMainWindow(process.argv.includes('--hidden') && !mailto.hasPending());
  });

  app.on('before-quit', () => { state.isQuitting = true; });
  app.on('activate', showWindow); // macOS
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && (state.isQuitting || !settingsStore.settings.closeToTray)) app.quit();
  });
}

if (app.requestSingleInstanceLock()) start();
else app.quit();
