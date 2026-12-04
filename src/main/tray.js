// Symbol im Infobereich (Tray) mit Menü
const { app, Menu, Tray } = require('electron');
const path = require('path');
const { APP_EXE, IS_WIN, paths } = require('./config');
const state = require('./state');
const events = require('./events');
const { settings, save: saveSettings } = require('./settings');
const { showWindow } = require('./window/main-window');
const { newMail, openCalendar, quit } = require('./menus/app-menu');
const { openDefaultAppsSettings } = require('./windows-integration');
const { launcherMenuTemplate } = require('./window/apps-launcher');

const loginItem = { path: APP_EXE, args: ['--hidden'] };

function autostartEnabled() {
  return app.getLoginItemSettings(loginItem).openAtLogin;
}

function buildTrayMenu() {
  return Menu.buildFromTemplate([
    { label: 'Postfach öffnen', click: showWindow },
    { label: 'Neue E-Mail schreiben', click: newMail },
    { label: 'Kalender öffnen', click: () => openCalendar() },
    { type: 'separator' },
    { label: 'Apps im Google-Apps-Menü', submenu: launcherMenuTemplate() },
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
    { label: 'Neu laden', click: () => state.mainWindow?.webContents.reload() },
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
