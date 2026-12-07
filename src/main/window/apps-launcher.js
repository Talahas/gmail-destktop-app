// Google-Apps-Menü (die neun Punkte oben rechts) auf ausgewählte Apps beschränken.
// Das Menü ist ein Iframe von ogs.google.com/…/widget/app. Der Hauptprozess schleust dort
// ein kleines Skript ein, das alle Einträge ausblendet, die nicht ausgewählt sind.
// Auswahl: settings.launcherApps (Liste von IDs, null = alle anzeigen), änderbar im Tray-Menü.
const { webContents, webFrameMain } = require('electron');
const { settings, save: saveSettings } = require('../settings');

// Bekannte Apps: Muster wird gegen die vollständige Link-Adresse im Menü geprüft
const APPS = [
  { id: 'mail', label: 'Gmail', pattern: '^https://mail\\.google\\.com/' },
  { id: 'calendar', label: 'Kalender', pattern: '^https://calendar\\.google\\.com/' },
  { id: 'contacts', label: 'Kontakte', pattern: '^https://contacts\\.google\\.com/' },
  { id: 'drive', label: 'Drive', pattern: '^https://drive\\.google\\.com/' },
  { id: 'docs', label: 'Docs', pattern: '^https://docs\\.google\\.com/document' },
  { id: 'sheets', label: 'Tabellen', pattern: '^https://docs\\.google\\.com/spreadsheets' },
  { id: 'slides', label: 'Präsentationen', pattern: '^https://docs\\.google\\.com/presentation' },
  { id: 'keep', label: 'Notizen (Keep)', pattern: '^https://keep\\.google\\.com/' },
  { id: 'photos', label: 'Fotos', pattern: '^https://photos\\.google\\.com/' },
  { id: 'maps', label: 'Maps', pattern: '^https://(maps\\.google\\.[a-z.]+/|www\\.google\\.[a-z.]+/maps)' },
  { id: 'meet', label: 'Meet', pattern: '^https://meet\\.google\\.com/' },
  { id: 'chat', label: 'Chat', pattern: '^https://chat\\.google\\.com/' },
  { id: 'gemini', label: 'Gemini', pattern: '^https://gemini\\.google\\.com/' },
  { id: 'youtube', label: 'YouTube', pattern: '^https://(www\\.|m\\.)?youtube\\.com/' },
  { id: 'translate', label: 'Übersetzer', pattern: '^https://translate\\.google\\.[a-z.]+/' },
  { id: 'news', label: 'News', pattern: '^https://news\\.google\\.com/' },
  { id: 'search', label: 'Suche', pattern: '^https://www\\.google\\.[a-z.]+/(webhp)?(\\?|$)' },
  { id: 'account', label: 'Konto', pattern: '^https://myaccount\\.google\\.com/' },
];
const DEFAULT_APPS = ['mail', 'calendar', 'contacts'];

const isLauncherFrame = (url) => /^https:\/\/ogs\.google\.com\/.*\/widget\/app/.test(url || '');

function selectedIds() {
  const v = settings.launcherApps;
  if (v === undefined) return DEFAULT_APPS;
  return Array.isArray(v) ? v : null; // null = alle anzeigen
}

// Skript für den Iframe – muss in sich geschlossen sein, die Muster kommen als JSON hinein
function filterScript() {
  const ids = selectedIds();
  const patterns = ids ? APPS.filter((a) => ids.includes(a.id)).map((a) => a.pattern) : null;
  return `(() => {
    window.__postfachLauncher = ${JSON.stringify(patterns)};
    const apply = () => {
      const pats = window.__postfachLauncher;
      const res = pats ? pats.map((p) => new RegExp(p, 'i')) : null;
      for (const a of document.querySelectorAll('a[href]')) {
        const item = a.closest('li') || a;
        if (!res || res.some((r) => r.test(a.href))) {
          if (item.dataset.postfachHidden) { item.style.removeProperty('display'); delete item.dataset.postfachHidden; }
        } else if (!item.dataset.postfachHidden) {
          item.dataset.postfachHidden = '1';
          item.style.setProperty('display', 'none', 'important');
        }
      }
    };
    if (!window.__postfachLauncherObs) {
      let queued = false;
      window.__postfachLauncherObs = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => { queued = false; apply(); });
      });
      window.__postfachLauncherObs.observe(document.documentElement, { childList: true, subtree: true });
    }
    apply();
    return true;
  })()`;
}

function filterFrame(frame) {
  if (!frame || frame.isDestroyed?.() || !isLauncherFrame(frame.url)) return;
  frame.executeJavaScript(filterScript()).catch(() => {});
}

// Für jedes Fenster: geladene Iframes des Apps-Menüs filtern
function watchLauncher(wc) {
  wc.on('did-frame-finish-load', (_e, isMainFrame, processId, routingId) => {
    if (isMainFrame) return;
    filterFrame(webFrameMain.fromId(processId, routingId));
  });
}

// Nach einer Änderung der Auswahl: bereits geladene Menüs sofort anpassen
function refreshAll() {
  for (const wc of webContents.getAllWebContents()) {
    if (wc.isDestroyed() || !wc.mainFrame) continue;
    for (const f of wc.mainFrame.framesInSubtree) filterFrame(f);
  }
}

function setSelection(ids) {
  settings.launcherApps = ids;
  saveSettings();
  refreshAll();
}

// Untermenü fürs Tray: Häkchen je App und „Alle anzeigen“
function launcherMenuTemplate() {
  const ids = selectedIds();
  return [
    {
      label: 'Alle anzeigen',
      type: 'checkbox',
      checked: !ids,
      click: () => setSelection(ids ? null : DEFAULT_APPS),
    },
    { type: 'separator' },
    ...APPS.map((app) => ({
      label: app.label,
      type: 'checkbox',
      checked: !ids || ids.includes(app.id),
      click: () => {
        const cur = ids || APPS.map((a) => a.id);
        setSelection(cur.includes(app.id) ? cur.filter((i) => i !== app.id) : [...cur, app.id]);
      },
    })),
  ];
}

module.exports = { watchLauncher, launcherMenuTemplate, APPS, DEFAULT_APPS };
