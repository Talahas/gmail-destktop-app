// Windows-Integration: Anmeldung als Mailprogramm (damit Postfach unter
// Standard-Apps → MAILTO auswählbar ist). Verknüpfungen: siehe shortcuts.js
const { shell } = require('electron');
const { execFile } = require('child_process');
const { APP_EXE } = require('./config');
const { settings, save: saveSettings } = require('./settings');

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

module.exports = { registerAsMailClient, openDefaultAppsSettings };
