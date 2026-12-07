// Anmeldung steuern: Anmeldeseite in Postfach zeigen, Edge-Anmeldung starten,
// Ergebnis übernehmen. Wird über events ('login:needed') und IPC ausgelöst.
const { app } = require('electron');
const path = require('path');
const { HOME_URL, paths } = require('../config');
const state = require('../state');
const events = require('../events');
const { settings, save: saveSettings } = require('../settings');
const { gmailSession, useUserAgent } = require('../session');
const { createMainWindow, showWindow } = require('../window/main-window');
const accounts = require('../window/accounts');
const { DEFAULT_LOGIN_URL, loginStartUrl } = require('./login-urls');
const { runExternalLogin } = require('./external-login');
const { setLogFile } = require('./log');

let loginRun = null;
let loginContents = null; // Gmail-Ansicht (Konto-Tab), in der die Anmeldeseite steht
const userData = (...p) => path.join(app.getPath('userData'), ...p);

// Anmeldeseite im Tab des betroffenen Kontos zeigen (sonst im sichtbaren Tab)
function loginTarget(wc) {
  if (wc && !wc.isDestroyed() && accounts.isAccountContents(wc)) return wc;
  return accounts.activeContents();
}

function showLoginPage(pageState, extra = {}) {
  if (!state.mainWindow) createMainWindow(false);
  const wc = loginTarget(loginContents);
  if (!wc) return;
  loginContents = wc;
  accounts.selectContents(wc);
  const query = { state: pageState };
  if (accounts.isPendingContents(wc)) query.add = '1';
  for (const [k, v] of Object.entries(extra)) query[k] = String(v);
  wc.loadFile(path.join(paths.pages, 'login.html'), { query });
}

// Nach der Anmeldung dorthin, wohin Gmail ursprünglich wollte (z. B. zweites Konto)
function targetAfterLogin(startUrl) {
  try {
    const cont = new URL(startUrl).searchParams.get('continue') || '';
    if (cont.startsWith('https://mail.google.com/')) return cont;
  } catch (e) { /* Standard */ }
  return HOME_URL;
}

// fromUrl: Anmeldeseite, die Gmail öffnen wollte; wc: Ansicht, aus der die Anmeldung kam
async function startLogin(fromUrl, wc) {
  if (loginRun) { // läuft schon
    if (!state.mainWindow) createMainWindow(false);
    if (loginContents && !loginContents.isDestroyed()) accounts.selectContents(loginContents);
    return;
  }
  if (!state.mainWindow) createMainWindow(false);
  loginContents = loginTarget(wc);
  // „Erneut anmelden“ im Tab eines neuen Kontos: wieder ein weiteres Konto hinzufügen
  const adding = accounts.isPendingContents(loginContents);
  const startUrl = loginStartUrl(adding ? accounts.ADD_LOGIN_URL : (fromUrl || DEFAULT_LOGIN_URL));
  const target = targetAfterLogin(startUrl);

  showWindow();
  showLoginPage('waiting');
  setLogFile(userData('anmeldung.log'));
  loginRun = runExternalLogin({
    startUrl,
    profileDir: userData('Anmeldung'),
    ses: gmailSession(),
    onHarvest: () => showLoginPage('harvesting'),
    onSaving: (secs) => showLoginPage('saving', { secs }),
  });
  const result = await loginRun.promise;
  loginRun = null;

  if (!result.ok) {
    showLoginPage(result.reason || 'error', { msg: result.message || '', log: userData('anmeldung.log') });
    return;
  }
  // Postfach gibt sich als derselbe Browser aus, in dem die Anmeldung stattfand
  if (result.userAgent) {
    settings.userAgent = result.userAgent;
    saveSettings();
    useUserAgent(result.userAgent);
    app.userAgentFallback = result.userAgent;
  }
  const wcDone = loginTarget(loginContents);
  loginContents = null;
  // Die Anmelde-Cookies wurden ersetzt → alle Konten neu laden
  accounts.reloadAll(wcDone);
  if (wcDone && !(await accounts.completeAddAccount(wcDone))) {
    // Konto-Tab: wieder sein eigenes Konto anzeigen
    wcDone.loadURL(accounts.isAccountContents(wcDone) ? accounts.homeUrlFor(wcDone) : target);
  }
  showWindow();
  events.emit('login:done');
}

const isLoginRunning = () => !!loginRun;
const finishLogin = () => loginRun?.finish();
const cancelLogin = () => loginRun?.cancel();

module.exports = { startLogin, finishLogin, cancelLogin, isLoginRunning };
