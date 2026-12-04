// Verknüpfungen (Startmenü, Desktop, Taskleiste)
//
// - Portable Version: legt Startmenü- und Desktop-Verknüpfung selbst an.
// - Installierte Version (Setup): Die Verknüpfungen legt der Installer an. Postfach räumt nur
//   eigene alte Verknüpfungen aus der portablen Zeit weg und stellt an die Taskleiste
//   angeheftete Symbole auf die installierte .exe um – sonst startet über sie weiter die
//   langsame portable Datei.
const { app, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { APP_ID, APP_EXE } = require('./config');
const { settings, save: saveSettings } = require('./settings');

const appData = (...p) => path.join(app.getPath('appData'), ...p);
const startMenuLink = () => appData('Microsoft', 'Windows', 'Start Menu', 'Programs', 'Postfach.lnk');
const desktopLink = () => path.join(app.getPath('desktop'), 'Postfach.lnk');
const pinnedDir = () => appData('Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar');

const shortcutOptions = () => ({
  target: APP_EXE,
  appUserModelId: APP_ID, // ohne Verknüpfung mit dieser ID zeigt Windows keine Benachrichtigungen
  description: 'Postfach – Gmail als Desktop-App',
  icon: APP_EXE,
  iconIndex: 0,
});

const sameFile = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const readLink = (lnk) => { try { return shell.readShortcutLink(lnk); } catch (e) { return null; } };

// Mit dem Installer installiert? Dann liegt das Deinstallationsprogramm neben der .exe.
function installedBySetup() {
  return fs.existsSync(path.join(path.dirname(APP_EXE), 'Uninstall Postfach.exe'));
}

// Verknüpfungen der portablen Version selbst anlegen ('create' überschreibt, so zeigen sie
// immer auf die zuletzt gestartete Datei)
function createOwnShortcuts() {
  try { shell.writeShortcutLink(startMenuLink(), 'create', shortcutOptions()); } catch (e) { /* egal */ }
  const desktop = desktopLink();
  if (!settings.desktopShortcutCreated || fs.existsSync(desktop)) {
    try { shell.writeShortcutLink(desktop, 'create', shortcutOptions()); } catch (e) { /* egal */ }
    settings.desktopShortcutCreated = true;
    saveSettings();
  }
}

// Installierte Version: alte eigene Verknüpfungen entfernen (der Installer hat eigene)
function removeOldOwnShortcuts() {
  for (const lnk of [startMenuLink(), desktopLink()]) {
    const info = readLink(lnk);
    if (info && /postfach/i.test(path.basename(info.target || '')) && !sameFile(info.target, APP_EXE)) {
      try { fs.rmSync(lnk); } catch (e) { /* egal */ }
    }
  }
}

// An die Taskleiste angeheftete Postfach-Symbole auf diese .exe umstellen
function retargetPinnedShortcuts() {
  let changed = false;
  let files = [];
  try { files = fs.readdirSync(pinnedDir()).filter((f) => f.toLowerCase().endsWith('.lnk')); } catch (e) { return; }
  for (const f of files) {
    const lnk = path.join(pinnedDir(), f);
    const info = readLink(lnk);
    if (!info || !/postfach/i.test(path.basename(info.target || '')) || sameFile(info.target, APP_EXE)) continue;
    try { changed = shell.writeShortcutLink(lnk, 'replace', shortcutOptions()) || changed; } catch (e) { /* egal */ }
  }
  // Windows merkt sich Symbole im Icon-Cache – ohne Auffrischen bleibt das alte (leere) Symbol stehen
  if (changed) refreshIconCache();
}

function refreshIconCache() {
  const exe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'ie4uinit.exe');
  execFile(exe, ['-show'], { windowsHide: true }, () => {});
}

function ensureShortcuts() {
  if (installedBySetup()) {
    removeOldOwnShortcuts();
    retargetPinnedShortcuts();
  } else {
    createOwnShortcuts();
  }
}

module.exports = { ensureShortcuts, installedBySetup };
