// Den Anmelde-Browser (Edge, sonst Chrome) finden, starten und wieder schließen
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

function findBrowser() {
  if (process.env.POSTFACH_LOGIN_BROWSER) return process.env.POSTFACH_LOGIN_BROWSER;
  const c = [];
  if (process.platform === 'win32') {
    const bases = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
    for (const b of bases) c.push(path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    for (const b of bases) c.push(path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  } else if (process.platform === 'darwin') {
    c.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    c.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  } else {
    c.push('/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  return c.find((p) => { try { return fs.statSync(p).isFile(); } catch (e) { return false; } }) || null;
}

// Nur für Tests: zusätzliche Startparameter als JSON-Liste
function extraArgsFromEnv() {
  try { return JSON.parse(process.env.POSTFACH_LOGIN_EXTRA_ARGS || '[]'); } catch (e) { return []; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSER_FLAGS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-default-apps',
  '--disable-features=EnableBoundSessionCredentials,DeviceBoundSessions,msImplicitSignin,msEdgeWelcomePage',
];

// Browser freundlich schließen (wie Klick auf X), damit er seine Cookies speichert
function closeGracefully(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(child.pid), '/T'], { windowsHide: true }, () => {});
  } else {
    try { child.kill('SIGTERM'); } catch (e) { /* egal */ }
  }
}
function waitForExit(child, ms) {
  if (!child || child.exitCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    child.once('exit', () => { clearTimeout(t); resolve(true); });
  });
}

// Edge soll nach dem Schließen nicht im Hintergrund weiterlaufen
function disableBackgroundMode(profileDir) {
  const file = path.join(profileDir, 'Local State');
  let ls = {};
  try { ls = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* neu */ }
  ls.background_mode = { ...(ls.background_mode || {}), enabled: false };
  try { fs.writeFileSync(file, JSON.stringify(ls)); } catch (e) { /* egal */ }
}

module.exports = {
  findBrowser, extraArgsFromEnv, sleep, BROWSER_FLAGS, closeGracefully, waitForExit, disableBackgroundMode,
};
