// Google-Anmeldung über einen echten Browser (Microsoft Edge, sonst Chrome).
// Google lässt die Anmeldung weder in eingebetteten App-Fenstern noch in ferngesteuerten
// Browsern zu. Deshalb öffnet Postfach ein ganz normales Edge-Fenster mit eigenem Profil.
// Erst wenn es geschlossen ist, wird das Profil unsichtbar geöffnet und die Anmeldung
// (Cookies) in die App übernommen. Dabei wird keine Google-Seite geladen.
// Die Verbindung läuft über eine lokale Pipe (kein offener Netzwerk-Port).
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const DEFAULT_LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?service=mail&continue=' +
  encodeURIComponent('https://mail.google.com/mail/u/0/');

// Seiten, auf denen man sich aktiv anmelden muss (nicht die stillen Hintergrund-Prüfungen)
function isInteractiveLogin(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return false; }
  if (u.hostname !== 'accounts.google.com') return false;
  if (u.searchParams.get('passive')) return false;
  return /^\/(v\d+\/signin|signin(?!\/oauth\/iframe)|ServiceLogin|AccountChooser|InteractiveLogin|AddSession|speedbump)/i
    .test(u.pathname);
}
function isLogout(raw) {
  try {
    const u = new URL(raw);
    return u.hostname === 'accounts.google.com' && /^\/logout/i.test(u.pathname);
  } catch (e) { return false; }
}

// Start-URL für das Anmeldefenster: das ursprüngliche Ziel behalten, wenn es zu Gmail führt
function loginStartUrl(raw) {
  try {
    const u = new URL(raw);
    const cont = u.searchParams.get('continue') || '';
    if (isInteractiveLogin(raw) && cont.startsWith('https://mail.google.com/')) return raw;
  } catch (e) { /* Standard verwenden */ }
  return DEFAULT_LOGIN_URL;
}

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

// Minimaler DevTools-Client über --remote-debugging-pipe (Nachrichten mit \0 getrennt)
// --- Protokoll (Anmeldevorgang) für die Fehlersuche ---------------------------
let logFile = null;
function setLogFile(file) {
  logFile = file;
  try { fs.writeFileSync(file, ''); } catch (e) { /* egal */ }
}
function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.join(' ')}\n`;
  if (logFile) { try { fs.appendFileSync(logFile, line); } catch (e) { /* egal */ } }
}

// --- DevTools-Verbindung: per Pipe oder per WebSocket ----------------------
class CdpBase {
  constructor() { this.nextId = 0; this.pending = new Map(); this.closedReason = null; }
  handle(raw) {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    const p = m.id && this.pending.get(m.id);
    if (p) {
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
    }
  }
  failAll(reason) {
    this.closedReason = this.closedReason || reason;
    for (const [, p] of this.pending) p.reject(new Error(reason));
    this.pending.clear();
  }
  send(method, params = {}, timeoutMs = 15000) {
    if (this.closedReason) return Promise.reject(new Error(this.closedReason));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try { this.write(JSON.stringify({ id, method, params })); } catch (e) {
        this.pending.delete(id); reject(e); return;
      }
      setTimeout(() => {
        if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`Zeitüberschreitung bei ${method}`)); }
      }, timeoutMs);
    });
  }
}

class CdpPipe extends CdpBase {
  constructor(child) {
    super();
    this.w = child.stdio[3];
    this.r = child.stdio[4];
    this.buf = Buffer.alloc(0);
    this.r.on('data', (d) => {
      this.buf = Buffer.concat([this.buf, d]);
      let i;
      while ((i = this.buf.indexOf(0)) >= 0) {
        const raw = this.buf.subarray(0, i).toString('utf8');
        this.buf = this.buf.subarray(i + 1);
        this.handle(raw);
      }
    });
    this.r.on('error', () => {});
    this.w.on('error', () => {});
  }
  write(text) { this.w.write(text + '\0'); }
  close() {}
}

class CdpSocket extends CdpBase {
  static connect(url, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      const c = new CdpSocket();
      const ws = new WebSocket(url);
      const t = setTimeout(() => { try { ws.close(); } catch (e) { /* egal */ } reject(new Error('WebSocket-Zeitüberschreitung')); }, timeoutMs);
      ws.onopen = () => { clearTimeout(t); c.ws = ws; resolve(c); };
      ws.onerror = () => { clearTimeout(t); reject(new Error('WebSocket-Fehler')); };
      ws.onmessage = (ev) => c.handle(String(ev.data));
      ws.onclose = () => c.failAll('Verbindung geschlossen');
    });
  }
  write(text) { this.ws.send(text); }
  close() { try { this.ws.close(); } catch (e) { /* egal */ } }
}

const isGoogleDomain = (d) => /(^|\.)(google\.[a-z.]+|youtube\.com|googleusercontent\.com)$/i.test(d.replace(/^\./, ''));

function toElectronCookie(c) {
  if (c.partitionKey) return null; // partitionierte Drittanbieter-Cookies auslassen
  const host = c.domain.replace(/^\./, '');
  const out = {
    url: `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`,
    name: c.name,
    value: c.value,
    path: c.path || '/',
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: { Strict: 'strict', Lax: 'lax', None: 'no_restriction' }[c.sameSite] || 'unspecified',
  };
  if (c.domain.startsWith('.')) out.domain = c.domain; // ohne Punkt = nur dieser Host
  if (!c.session && c.expires > 0) out.expirationDate = c.expires;
  return out;
}

async function copyCookies(cdp, ses) {
  const { cookies } = await cdp.send('Storage.getCookies');
  const google = cookies.filter((c) => isGoogleDomain(c.domain));
  if (!google.some((c) => /^(__Secure-\dPSID|SID)$/.test(c.name))) {
    throw new Error('Keine Anmelde-Cookies gefunden');
  }
  // alte Google-Cookies der App entfernen, damit nichts Veraltetes übrig bleibt
  for (const c of await ses.cookies.get({})) {
    if (isGoogleDomain(c.domain || '')) {
      const host = (c.domain || '').replace(/^\./, '');
      await ses.cookies.remove(`${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`, c.name).catch(() => {});
    }
  }
  let ok = 0;
  for (const c of google) {
    const e = toElectronCookie(c);
    if (!e) continue;
    try { await ses.cookies.set(e); ok++; } catch (err) { /* einzelne Cookies dürfen fehlen */ }
  }
  await ses.cookies.flushStore();
  return ok;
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

// --- Ist das Profil noch von einem laufenden Edge belegt? -------------------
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

// --- Schritt 2: Profil unsichtbar öffnen (ohne Google-Seite) und Cookies übernehmen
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

// Edge soll nach dem Schließen nicht im Hintergrund weiterlaufen
function disableBackgroundMode(profileDir) {
  const file = path.join(profileDir, 'Local State');
  let ls = {};
  try { ls = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* neu */ }
  ls.background_mode = { ...(ls.background_mode || {}), enabled: false };
  try { fs.writeFileSync(file, JSON.stringify(ls)); } catch (e) { /* egal */ }
}

// Browser speichern neue Cookies spätestens nach 30 Sekunden auf die Festplatte.
// So lange wird nach „Weiter“ gewartet, bevor das Fenster geschlossen wird.
const SAVE_WAIT_MS = 32000;

// Schritt 1: ganz normales Browserfenster mit eigenem Profil – nicht ferngesteuert,
// deshalb lässt Google die Anmeldung zu. Fertig ist es, wenn das Fenster zugeht
// oder in Postfach auf „Weiter“ geklickt wird.
// Rückgabe: { promise, finish, cancel }
// promise → { ok: true, userAgent } | { ok: false, reason: 'nobrowser'|'closed'|'notsignedin'|'error'|'timeout' }
function runExternalLogin({ startUrl, profileDir, ses, onHarvest = () => {}, onSaving = () => {} }) {
  const exe = findBrowser();
  if (!exe) {
    return { promise: Promise.resolve({ ok: false, reason: 'nobrowser' }), finish() {}, cancel() {} };
  }
  fs.mkdirSync(profileDir, { recursive: true });
  disableBackgroundMode(profileDir);

  log('Browser:', exe);
  log('Profil:', profileDir);
  const started = Date.now();
  const child = spawn(exe, [
    `--user-data-dir=${profileDir}`, ...BROWSER_FLAGS, '--new-window', ...extraArgsFromEnv(), startUrl,
  ], { stdio: 'ignore' });

  let state = 'running'; // running → (saving) → harvesting → done
  let resolveFn;
  const promise = new Promise((r) => { resolveFn = r; });
  const done = (result) => { if (state !== 'done') { state = 'done'; clearTimeout(timeout); resolveFn(result); } };

  const harvest = async () => {
    if (state !== 'running' && state !== 'saving') return;
    state = 'harvesting';
    log('Übernehme Anmeldung …');
    try { onHarvest(); } catch (e) { /* egal */ }
    await waitForExit(child, 10000) || (() => { try { child.kill(); } catch (e) { /* egal */ } })();
    await sleep(800); // Profil-Sperre freigeben lassen
    const result = await harvestCookies(exe, profileDir, ses);
    log('Ergebnis:', JSON.stringify(result));
    done(result);
  };

  child.on('error', (err) => { log('Startfehler:', err.message); done({ ok: false, reason: 'error', message: err.message }); });
  child.on('exit', (code) => {
    log('Edge-Fenster beendet, Code', code, 'nach', Math.round((Date.now() - started) / 1000), 's, Status', state);
    if (state === 'saving') { harvest(); return; }
    if (state !== 'running') return;
    // Sofort beendet = Fenster wurde an einen schon laufenden Edge übergeben → auf „Weiter“ warten
    if (Date.now() - started < 4000) return;
    harvest();
  });
  const timeout = setTimeout(() => { closeGracefully(child); done({ ok: false, reason: 'timeout' }); }, 30 * 60 * 1000);

  return {
    promise,
    finish: async () => {
      if (state !== 'running') return;
      if (child.exitCode !== null) { harvest(); return; }
      state = 'saving';
      try { onSaving(Math.round(SAVE_WAIT_MS / 1000)); } catch (e) { /* egal */ }
      await sleep(SAVE_WAIT_MS);
      if (state !== 'saving') return; // Fenster wurde in der Zwischenzeit geschlossen
      closeGracefully(child);
      harvest();
    },
    cancel: () => {
      if (state === 'running' || state === 'saving') { closeGracefully(child); done({ ok: false, reason: 'closed' }); }
    },
  };
}

module.exports = { setLogFile, runExternalLogin, isInteractiveLogin, isLogout, loginStartUrl, DEFAULT_LOGIN_URL };
