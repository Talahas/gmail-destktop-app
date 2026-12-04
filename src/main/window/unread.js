// Ungelesen-Zähler: Zahl auf dem Taskleistensymbol, Tray-Symbol, Blinken.
// Gmail schreibt die Anzahl in den Fenstertitel: "Posteingang (12) - …"
const { app, nativeImage } = require('electron');
const path = require('path');
const { IS_WIN, paths } = require('../config');
const state = require('../state');

let lastUnread = 0;

function unreadFromTitle(title) {
  const m = title.match(/\((\d[\d.,]*)\)/);
  return m ? parseInt(m[1].replace(/[.,]/g, ''), 10) : 0;
}

function badgeImage(n) {
  const name = n > 9 ? '9plus' : String(n);
  return nativeImage.createFromPath(path.join(paths.assets, 'badges', `${name}.png`));
}

function updateUnread(n) {
  const win = state.mainWindow;
  if (!win) return;
  if (IS_WIN) {
    win.setOverlayIcon(n ? badgeImage(n) : null, n ? `${n} ungelesen` : '');
  } else if (app.setBadgeCount) {
    app.setBadgeCount(n);
  }
  if (state.tray) {
    state.tray.setImage(path.join(paths.assets, n ? 'tray-unread.png' : 'tray.png'));
    state.tray.setToolTip(n ? `Postfach – ${n} ungelesen` : 'Postfach');
  }
  if (n > lastUnread && !win.isFocused()) win.flashFrame(true);
  lastUnread = n;
}

module.exports = { unreadFromTitle, updateUnread };
