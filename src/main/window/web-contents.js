// Verhalten aller Gmail-Fenster (Hauptfenster, Kalender und Pop-ups wie „Entwurf in neuem Fenster“):
// Anmeldung abfangen, eigenes Rechtsklick-Menü, Links nach außen, Kalender, Downloads, CSS
const { BrowserWindow } = require('electron');
const state = require('../state');
const events = require('../events');
const injectedCss = require('./injected-css');
const { windowIcon } = require('./icon');
const { gmailWebPreferences } = require('./web-preferences');
const { buildContextMenu } = require('../menus/context-menu');
const { isInteractiveLogin } = require('../login/login-urls');
const {
  parseUrl, hostIs, unwrapGoogleRedirect, isInternal, isCalendar, openExternal,
} = require('../navigation/urls');
const { openCalendar, isCalendarWindow } = require('./calendar-window');

const isGmail = (url) => {
  const u = parseUrl(url);
  return !!u && u.protocol === 'https:' && hostIs(u, 'mail.google.com');
};

function wireWebContents(wc) {
  // Anmeldeseiten abfangen und stattdessen das Anmeldefenster (Edge) öffnen
  const interceptLogin = (url) => {
    if (!isInteractiveLogin(url)) return false;
    const win = BrowserWindow.fromWebContents(wc);
    if (win && win !== state.mainWindow) setImmediate(() => { if (!win.isDestroyed()) win.close(); });
    events.emit('login:needed', url);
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
    if (isCalendar(target)) {
      // Im Kalender-Fenster normal weiter, sonst Kalender-Fenster öffnen
      if (isCalendarWindow(wc) && target === url) return;
      e.preventDefault();
      openCalendar(target);
      return;
    }
    if (isCalendarWindow(wc) && isGmail(url)) {
      // Gmail-Link im Kalender → im Hauptfenster öffnen, Kalender bleibt Kalender
      e.preventDefault();
      require('./main-window').showWindow();
      state.mainWindow?.webContents.loadURL(url);
      return;
    }
    if (!isInternal(url)) {
      e.preventDefault();
      openExternal(url);
    }
  });

  wc.on('dom-ready', () => {
    if (!wc.getURL().startsWith('https://mail.google.com/')) return;
    wc.insertCSS(injectedCss, { cssOrigin: 'user' }).catch(() => {});
  });

  wc.on('context-menu', (_e, params) => {
    const win = BrowserWindow.fromWebContents(wc);
    buildContextMenu(wc, params).popup({ window: win });
  });

  wc.setWindowOpenHandler(({ url }) => handleWindowOpen(wc, url));
  wc.on('did-create-window', (child) => {
    child.setMenuBarVisibility(false);
    wireWebContents(child.webContents);
  });
}

// Neue Fenster: Gmail-Pop-ups bleiben in der App, Google Kalender öffnet im Kalender-Fenster,
// Anhänge werden geladen, alles andere öffnet im Standardbrowser
function handleWindowOpen(wc, url) {
  const target = unwrapGoogleRedirect(url);
  const u = parseUrl(target);
  if (isInteractiveLogin(target)) {
    events.emit('login:needed', target);
    return { action: 'deny' };
  }
  if (u && hostIs(u, 'googleusercontent.com') && /disp=attd|download|attachment/i.test(target)) {
    wc.downloadURL(target);
    return { action: 'deny' };
  }
  if (isCalendar(target)) {
    openCalendar(target);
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
