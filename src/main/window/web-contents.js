// Verhalten aller Fenster (Hauptfenster, Google-Apps und Pop-ups wie „Entwurf in neuem Fenster“):
// Anmeldung abfangen, eigenes Rechtsklick-Menü, Google-Apps, Links nach außen, Downloads, CSS
const { BrowserWindow } = require('electron');
const state = require('../state');
const events = require('../events');
const injectedCss = require('./injected-css');
const { windowIcon } = require('./icon');
const { gmailWebPreferences } = require('./web-preferences');
const { buildContextMenu } = require('../menus/context-menu');
const { isInteractiveLogin } = require('../login/login-urls');
const {
  parseUrl, hostIs, unwrapGoogleRedirect, isInternal, isGoogleApp, openExternal,
} = require('../navigation/urls');
const { openAppWindow } = require('./app-window');
const { watchLauncher } = require('./apps-launcher');
const { watchDarkApps } = require('./dark-apps');

// accounts.js lädt dieses Modul selbst – deshalb erst beim Aufruf holen
const isAccountView = (wc) => require('./accounts').isAccountContents(wc);

// Mittelklick, Strg+Klick (Hintergrund-Tab), Umschalt+Klick (neues Fenster) und Pop-ups
// mit eigener Fenstergröße → neues Fenster; normaler Klick → im selben Fenster
const NEW_WINDOW_DISPOSITIONS = new Set(['background-tab', 'new-window', 'new-popup']);
const isGmail = (raw) => { const u = parseUrl(raw); return !!u && u.protocol === 'https:' && u.hostname === 'mail.google.com'; };
const isLauncher = (raw) => { const u = parseUrl(raw); return !!u && u.hostname === 'ogs.google.com'; };

function wireWebContents(wc) {
  // Anmeldeseiten abfangen und stattdessen das Anmeldefenster (Edge) öffnen
  const interceptLogin = (url) => {
    if (!isInteractiveLogin(url)) return false;
    const win = BrowserWindow.fromWebContents(wc);
    if (win && win !== state.mainWindow && !isAccountView(wc)) setImmediate(() => { if (!win.isDestroyed()) win.close(); });
    events.emit('login:needed', url, wc);
    return true;
  };
  wc.on('will-redirect', (e, url, _inPlace, isMainFrame) => {
    const main = e.isMainFrame !== undefined ? e.isMainFrame : isMainFrame;
    if (main && interceptLogin(url)) e.preventDefault();
  });
  wc.on('did-navigate', (_e, url) => {
    if (isInteractiveLogin(url)) interceptLogin(url);
  });
  wc.on('will-navigate', (e, url) => {
    if (interceptLogin(url)) { e.preventDefault(); return; }
    const target = unwrapGoogleRedirect(url);
    if (isGoogleApp(target)) {
      // Normaler Klick auf eine Google-App: im selben Fenster dorthin wechseln
      if (target !== url) { e.preventDefault(); wc.loadURL(target); }
      return;
    }
    if (!isInternal(url)) {
      e.preventDefault();
      openExternal(url);
    }
  });

  // Google-Apps-Menü auf die ausgewählten Apps beschränken
  watchLauncher(wc);
  // Google Kontakte hat kein eigenes dunkles Design
  watchDarkApps(wc);

  wc.on('dom-ready', () => {
    if (!wc.getURL().startsWith('https://mail.google.com/')) return;
    wc.insertCSS(injectedCss, { cssOrigin: 'user' }).catch(() => {});
  });

  wc.on('context-menu', (_e, params) => {
    const win = BrowserWindow.fromWebContents(wc);
    buildContextMenu(wc, params).popup({ window: win });
  });

  wc.setWindowOpenHandler(({ url, disposition, referrer }) => handleWindowOpen(wc, url, disposition, referrer));
  wc.on('did-create-window', (child) => {
    child.setMenuBarVisibility(false);
    wireWebContents(child.webContents);
  });
}

// Neue Fenster: Gmail-Pop-ups bleiben in der App, Google-Apps öffnen bei normalem Klick im
// selben Fenster und bei Mittelklick in einem neuen Fenster, Anhänge werden geladen,
// alles andere öffnet im Standardbrowser
function handleWindowOpen(wc, url, disposition, referrer) {
  const target = unwrapGoogleRedirect(url);
  const u = parseUrl(target);
  if (isInteractiveLogin(target)) {
    events.emit('login:needed', target, wc);
    return { action: 'deny' };
  }
  if (u && hostIs(u, 'googleusercontent.com') && /disp=attd|download|attachment/i.test(target)) {
    wc.downloadURL(target);
    return { action: 'deny' };
  }
  // Gmail eines anderen Kontos (Kontowechsel oben rechts in Gmail): zu dessen Tab wechseln
  if (isGmail(target) && require('./accounts').openInMatchingTab(wc, target)) return { action: 'deny' };
  // Normaler Klick auf Gmail aus einer anderen Google-App oder aus dem Apps-Menü: im selben
  // Fenster zurück zu Gmail. Gmails eigene Fenster (Original anzeigen, Entwurf-Pop-up …)
  // öffnen weiter als Pop-up.
  if (isGmail(target) && !NEW_WINDOW_DISPOSITIONS.has(disposition) &&
      (!isGmail(wc.getURL()) || isLauncher(referrer && referrer.url))) {
    wc.loadURL(target);
    return { action: 'deny' };
  }
  if (isGoogleApp(target)) {
    if (NEW_WINDOW_DISPOSITIONS.has(disposition)) openAppWindow(target);
    else wc.loadURL(target);
    return { action: 'deny' };
  }
  if (isInternal(target) || url === 'about:blank' || url === '') {
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 960,
        height: 760,
        autoHideMenuBar: true,
        icon: windowIcon(),
        backgroundColor: '#ffffff',
        webPreferences: gmailWebPreferences(),
      },
    };
  }
  openExternal(target);
  return { action: 'deny' };
}

module.exports = { wireWebContents };
