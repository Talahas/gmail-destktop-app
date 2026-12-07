// Symbol im Infobereich (Tray) mit Menü
const { app, Menu, Tray, webContents } = require('electron');
const path = require('path');
const { APP_EXE, IS_WIN, paths } = require('./config');
const state = require('./state');
const events = require('./events');
const { settings, save: saveSettings } = require('./settings');
const { showWindow } = require('./window/main-window');
const { newMail, openCalendar, quit } = require('./menus/app-menu');
const { openDefaultAppsSettings } = require('./windows-integration');
const { launcherMenuTemplate } = require('./window/apps-launcher');
const { applyThemeSource, refreshDarkPanels } = require('./window/dark-apps');
const accounts = require('./window/accounts');

const loginItem = { path: APP_EXE, args: ['--hidden'] };

function autostartEnabled() {
  return app.getLoginItemSettings(loginItem).openAtLogin;
}

function buildTrayMenu() {
  // bei mehreren Konten: jedes Konto mit Ungelesen-Zahl, Klick wechselt dorthin
  const list = accounts.accountsMenuTemplate(showWindow);
  return Menu.buildFromTemplate([
    { label: 'Postfach öffnen', click: showWindow },
    ...(list.length ? [{ type: 'separator' }, ...list, { type: 'separator' }] : []),
    { label: 'Neue E-Mail schreiben', click: newMail },
    { label: 'Kalender öffnen', click: () => openCalendar() },
    { label: 'Google-Konto hinzufügen …', click: () => { showWindow(); accounts.beginAddAccount(); } },
    { type: 'separator' },
    { label: 'Apps im Google-Apps-Menü', submenu: launcherMenuTemplate() },
    {
      label: 'Dunkles Design (Gemini, Kalender …)',
      type: 'checkbox',
      checked: settings.darkMode !== false,
      click: (item) => { settings.darkMode = item.checked; saveSettings(); applyThemeSource(); refreshDarkPanels(); },
    },
    {
      label: 'Kontakte dunkel darstellen',
      type: 'checkbox',
      checked: settings.darkContacts !== false,
      click: (item) => {
        settings.darkContacts = item.checked;
        saveSettings();
        // offene Kontakte-Ansichten neu laden, damit die Änderung greift
        for (const wc of webContents.getAllWebContents()) {
          if (wc.isDestroyed() || !wc.mainFrame) continue;
          if (wc.getURL().startsWith('https://contacts.google.com/') ||
              wc.mainFrame.framesInSubtree.some((f) => f.url.startsWith('https://contacts.google.com/'))) wc.reload();
        }
      },
    },
    {
      label: 'Mit Windows starten',
      type: 'checkbox',
      checked: autostartEnabled(),
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked, ...loginItem }),
    },
    {
      label: 'Beim Schließen im Infobereich weiterlaufen',
      type: 'checkbox',
      checked: settings.closeToTray,
      click: (item) => { settings.closeToTray = item.checked; saveSettings(); },
    },
    ...(IS_WIN ? [{ label: 'Als Standard-Mailprogramm festlegen …', click: openDefaultAppsSettings }] : []),
    { type: 'separator' },
    { label: 'Neu laden', click: () => accounts.activeContents()?.reload() },
    { label: 'Neu anmelden …', click: () => events.emit('login:needed') },
    { label: 'Beenden', click: quit },
  ]);
}

function createTray() {
  const tray = new Tray(path.join(paths.assets, 'tray.png'));
  state.tray = tray;
  tray.setToolTip('Postfach');
  tray.setContextMenu(buildTrayMenu());
  tray.on('click', () => {
    const win = state.mainWindow;
    if (win && win.isVisible() && win.isFocused()) win.hide();
    else showWindow();
  });
  // Häkchen aktuell halten
  tray.on('right-click', () => tray.setContextMenu(buildTrayMenu()));
  return tray;
}

module.exports = { createTray };
