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
const { DEFAULT_LOGIN_URL, loginStartUrl } = require('./login-urls');
const { runExternalLogin } = require('./external-login');
const { setLogFile } = require('./log');

let loginRun = null;
const userData = (...p) => path.join(app.getPath('userData'), ...p);

function showLoginPage(pageState, extra = {}) {
  if (!state.mainWindow) createMainWindow(false);
  const query = { state: pageState };
  for (const [k, v] of Object.entries(extra)) query[k] = String(v);
  state.mainWindow.webContents.loadFile(path.join(paths.pages, 'login.html'), { query });
}

// Nach der Anmeldung dorthin, wohin Gmail ursprünglich wollte (z. B. zweites Konto)
function targetAfterLogin(startUrl) {
  try {
    const cont = new URL(startUrl).searchParams.get('continue') || '';
    if (cont.startsWith('https://mail.google.com/')) return cont;
  } catch (e) { /* Standard */ }
  return HOME_URL;
}

async function startLogin(fromUrl) {
  if (loginRun) return; // läuft schon
  const startUrl = loginStartUrl(fromUrl || DEFAULT_LOGIN_URL);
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
  state.mainWindow?.webContents.loadURL(target);
  showWindow();
  events.emit('login:done');
}

const isLoginRunning = () => !!loginRun;
const finishLogin = () => loginRun?.finish();
const cancelLogin = () => loginRun?.cancel();

module.exports = { startLogin, finishLogin, cancelLogin, isLoginRunning };
