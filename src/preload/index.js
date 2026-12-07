// Preload: läuft vor den Seitenskripten in jedem Gmail-Fenster (und auf den eigenen Seiten).
// Wird mit esbuild zu out/preload.js gebündelt (npm run build), weil ein Preload im
// Sandbox-Modus keine weiteren lokalen Dateien laden darf.
//
// - Brücke window.postfachApp: Fenster zeigen, Windows-Menüs, Knöpfe der Anmeldeseite, Tab-Leiste
// - page/: Code, der direkt in der Gmail-Seite läuft
const { contextBridge, ipcRenderer, webFrame } = require('electron');
const { runInPage } = require('./run-in-page');
const { patchNotifications } = require('./page/notifications');
const { installMenuDom } = require('./page/menu-dom');
const { installMenuBridge } = require('./page/menu-bridge');
const { installMenuTriggers } = require('./page/menu-triggers');
const { hideSidebarDots } = require('./page/sidebar-dots');

contextBridge.exposeInMainWorld('postfachApp', {
  showMenu: (items, x, y) => {
    const z = webFrame.getZoomFactor();
    return ipcRenderer.invoke('postfach:menu', { items, x: x * z, y: y * z });
  },
  show: () => ipcRenderer.send('postfach:show'),
  startLogin: () => ipcRenderer.send('postfach:start-login'),
  cancelLogin: () => ipcRenderer.send('postfach:cancel-login'),
  finishLogin: () => ipcRenderer.send('postfach:finish-login'),
  // Tab-Leiste (src/pages/tabs.html) – der Hauptprozess nimmt das nur vom Hauptfenster an
  onTabs: (cb) => {
    ipcRenderer.on('postfach:tabs', (_e, data) => cb(data));
    ipcRenderer.send('postfach:tabs-ready');
  },
  selectTab: (id) => ipcRenderer.send('postfach:select-tab', String(id)),
  tabMenu: (id) => ipcRenderer.send('postfach:tab-menu', String(id)),
  addAccount: () => ipcRenderer.send('postfach:add-account'),
});

runInPage(patchNotifications);

if (location.hostname === 'mail.google.com') {
  // Reihenfolge wichtig: Bausteine → Brücke → Auslöser
  runInPage(installMenuDom);
  runInPage(installMenuBridge);
  runInPage(installMenuTriggers);
  runInPage(hideSidebarDots);
}
