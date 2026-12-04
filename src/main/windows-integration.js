// Windows-Integration: Verknüpfungen im Startmenü/auf dem Desktop und Anmeldung als
// Mailprogramm (damit Postfach unter Standard-Apps → MAILTO auswählbar ist)
const { app, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { APP_ID, APP_EXE } = require('./config');
const { settings, save: saveSettings } = require('./settings');

// Mit dem Installer (Setup.exe) installiert? Dann liegt das Deinstallationsprogramm daneben,
// und der Installer hat Startmenü- und Desktop-Verknüpfung bereits angelegt.
function installedBySetup() {
  return fs.existsSync(path.join(path.dirname(APP_EXE), 'Uninstall Postfach.exe'));
}

// Verknüpfungen für die ZIP- und die portable Version selbst anlegen
function ensureShortcuts() {
  if (installedBySetup()) return;
  const opts = {
    target: APP_EXE,
    appUserModelId: APP_ID, // ohne Startmenü-Verknüpfung mit dieser ID zeigt Windows keine Benachrichtigungen
    description: 'Postfach – Gmail als Desktop-App',
    icon: APP_EXE,
    iconIndex: 0,
  };
  const startMenu = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Postfach.lnk');
  // 'create' überschreibt vorhandene Verknüpfungen – so zeigen sie immer auf die gerade gestartete Version
  try { shell.writeShortcutLink(startMenu, 'create', opts); } catch (e) { /* egal */ }
  const desktop = path.join(app.getPath('desktop'), 'Postfach.lnk');
  if (!settings.desktopShortcutCreated || fs.existsSync(desktop)) {
    try { shell.writeShortcutLink(desktop, 'create', opts); } catch (e) { /* egal */ }
    settings.desktopShortcutCreated = true;
    saveSettings();
  }
}

function registerAsMailClient() {
  if (settings.registeredExe === APP_EXE) return;
  const exe = APP_EXE;
  const caps = 'HKCU\\Software\\Clients\\Mail\\Postfach\\Capabilities';
  const prog = 'HKCU\\Software\\Classes\\Postfach.mailto';
  const cmds = [
    ['HKCU\\Software\\Clients\\Mail\\Postfach', '/ve', '/d', 'Postfach'],
    [caps, '/v', 'ApplicationName', '/d', 'Postfach'],
    [caps, '/v', 'ApplicationDescription', '/d', 'Gmail als Desktop-App'],
    [caps, '/v', 'ApplicationIcon', '/d', `${exe},0`],
    [`${caps}\\URLAssociations`, '/v', 'mailto', '/d', 'Postfach.mailto'],
    [prog, '/ve', '/d', 'URL:MailTo-Protokoll'],
    [prog, '/v', 'URL Protocol', '/d', ''],
    [`${prog}\\DefaultIcon`, '/ve', '/d', `${exe},0`],
    [`${prog}\\shell\\open\\command`, '/ve', '/d', `"${exe}" "%1"`],
    ['HKCU\\Software\\RegisteredApplications', '/v', 'Postfach', '/d', 'Software\\Clients\\Mail\\Postfach\\Capabilities'],
  ];
  let remaining = cmds.length;
  let ok = true;
  for (const c of cmds) {
    execFile('reg', ['add', c[0], ...c.slice(1), '/f'], { windowsHide: true }, (err) => {
      if (err) ok = false;
      if (--remaining === 0 && ok) { settings.registeredExe = exe; saveSettings(); }
    });
  }
}

function openDefaultAppsSettings() {
  shell.openExternal('ms-settings:defaultapps?registeredAppUser=Postfach');
}

module.exports = { installedBySetup, ensureShortcuts, registerAsMailClient, openDefaultAppsSettings };
