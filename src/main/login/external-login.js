// Google-Anmeldung über einen echten Browser (Microsoft Edge, sonst Chrome).
// Google lässt die Anmeldung weder in eingebetteten App-Fenstern noch in ferngesteuerten
// Browsern zu. Deshalb öffnet Postfach ein ganz normales Edge-Fenster mit eigenem Profil.
// Erst wenn es geschlossen ist, wird das Profil unsichtbar geöffnet und die Anmeldung
// (Cookies) in die App übernommen. Dabei wird keine Google-Seite geladen.
// Ablauf: runExternalLogin() startet Edge (Schritt 1), harvest.js übernimmt danach (Schritt 2).
const { spawn } = require('child_process');
const fs = require('fs');
const {
  findBrowser, extraArgsFromEnv, sleep, BROWSER_FLAGS, closeGracefully, waitForExit, disableBackgroundMode,
} = require('./browser');
const { harvestCookies } = require('./harvest');
const { log } = require('./log');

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


module.exports = { runExternalLogin };
