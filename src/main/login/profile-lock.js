// Ist das Edge-Anmeldeprofil noch von einem laufenden Edge belegt? Wenn ja: Edge schließen.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { sleep } = require('./browser');
const { log } = require('./log');

function profileInUse(profileDir) {
  if (process.platform === 'win32') {
    const lock = path.join(profileDir, 'lockfile');
    if (!fs.existsSync(lock)) return false;
    try { fs.rmSync(lock); return false; } catch (e) { return true; } // gesperrt = läuft noch
  }
  try {
    const target = fs.readlinkSync(path.join(profileDir, 'SingletonLock'));
    process.kill(parseInt(target.split('-').pop(), 10), 0);
    return true;
  } catch (e) { return false; }
}

function findProfileProcesses(profileDir) {
  if (process.platform !== 'win32') return Promise.resolve([]);
  const dir = profileDir.replace(/'/g, "''");
  const ps = "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe' OR Name='chrome.exe'\" | " +
    `Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${dir}') -and -not $_.CommandLine.Contains('--type=') } | ` +
    'ForEach-Object { $_.ProcessId }';
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 20000 },
      (err, stdout) => resolve(String(stdout || '').split(/\s+/).filter((x) => /^\d+$/.test(x))));
  });
}
function taskkill(pids, force) {
  return Promise.all(pids.map((pid) => new Promise((resolve) => {
    execFile('taskkill', ['/PID', pid, '/T', ...(force ? ['/F'] : [])], { windowsHide: true }, () => resolve());
  })));
}

async function waitProfileFree(profileDir, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!profileInUse(profileDir)) return true;
    await sleep(500);
  }
  return !profileInUse(profileDir);
}

async function ensureProfileFree(profileDir) {
  if (await waitProfileFree(profileDir, 15000)) return true;
  const pids = await findProfileProcesses(profileDir);
  log('Profil noch belegt, schließe Edge-Prozesse:', pids.join(',') || '(keine gefunden)');
  if (pids.length) {
    await taskkill(pids, false);
    if (await waitProfileFree(profileDir, 10000)) return true;
    await taskkill(pids, true);
    if (await waitProfileFree(profileDir, 5000)) return true;
  }
  log('Profil weiterhin belegt');
  return false;
}

module.exports = { ensureProfileFree };
