// Schritt 2 der Anmeldung: Das Edge-Profil unsichtbar öffnen (ohne Google-Seite) und die
// Anmelde-Cookies übernehmen – erst per Pipe, sonst per WebSocket, mehrere Versuche.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CdpPipe, CdpSocket } = require('./cdp');
const { copyCookies } = require('./cookies');
const { BROWSER_FLAGS, extraArgsFromEnv, sleep, waitForExit } = require('./browser');
const { ensureProfileFree } = require('./profile-lock');
const { log } = require('./log');

async function harvestOnce(exe, profileDir, ses, mode) {
  const common = [`--user-data-dir=${profileDir}`, ...BROWSER_FLAGS, '--headless=new', '--disable-gpu', ...extraArgsFromEnv()];
  let child;
  let cdp;
  try {
    if (mode === 'pipe') {
      child = spawn(exe, ['--remote-debugging-pipe', ...common, 'about:blank'],
        { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
      cdp = new CdpPipe(child);
    } else {
      const portFile = path.join(profileDir, 'DevToolsActivePort');
      try { fs.rmSync(portFile, { force: true }); } catch (e) { /* egal */ }
      child = spawn(exe, ['--remote-debugging-port=0', ...common, 'about:blank'], { stdio: 'ignore', windowsHide: true });
      let info = null;
      for (let i = 0; i < 40 && !info && child.exitCode === null; i++) {
        await sleep(500);
        try {
          const [port, p] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
          if (port && p) info = `ws://127.0.0.1:${port}${p}`;
        } catch (e) { /* noch nicht da */ }
      }
      if (!info) throw new Error(child.exitCode !== null ? `Browser beendete sich sofort (Code ${child.exitCode})` : 'Kein DevTools-Port');
      cdp = await CdpSocket.connect(info);
    }
    child.on('error', (e) => cdp && cdp.failAll(`Startfehler: ${e.message}`));
    child.on('exit', (code) => cdp && cdp.failAll(`Browser beendete sich (Code ${code})`));

    const version = await cdp.send('Browser.getVersion', {}, 20000);
    log(`[${mode}] verbunden:`, version.product);
    const n = await copyCookies(cdp, ses);
    log(`[${mode}] ${n} Cookies übernommen`);
    const ua = (version.userAgent || '').replace('HeadlessChrome/', 'Chrome/');
    return { ok: true, userAgent: /Chrome\/\d+/.test(ua) ? ua : null };
  } finally {
    if (cdp) { cdp.send('Browser.close', {}, 3000).catch(() => {}); }
    if (child && !(await waitForExit(child, 5000))) { try { child.kill(); } catch (e) { /* egal */ } }
    if (cdp) cdp.close();
  }
}

async function harvestCookies(exe, profileDir, ses) {
  let lastError = 'unbekannt';
  for (const mode of (process.env.POSTFACH_HARVEST_MODES || 'pipe,port,port').split(',')) {
    if (!(await ensureProfileFree(profileDir))) {
      lastError = 'Das Edge-Anmeldeprofil ist noch geöffnet. Bitte alle Edge-Fenster von Postfach schließen.';
    }
    try {
      return await harvestOnce(exe, profileDir, ses, mode);
    } catch (e) {
      log(`[${mode}] Fehler:`, e.message);
      if (/Keine Anmelde-Cookies/.test(e.message)) return { ok: false, reason: 'notsignedin' };
      lastError = e.message;
      await sleep(1500);
    }
  }
  return { ok: false, reason: 'error', message: lastError };
}

module.exports = { harvestCookies };
