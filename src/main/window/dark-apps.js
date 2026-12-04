// Dunkles Design für Google-Apps.
// 1) Systemdesign der App auf „dunkel“ (nativeTheme.themeSource): Seiten, die sich nach dem
//    Gerätedesign richten (Gemini-Seitenleiste, Kalender mit „Gerätestandard“ …), werden dunkel,
//    auch wenn Windows hell eingestellt ist. Tray: „Dunkles Design“ (settings.darkMode).
// 2) Google Kontakte hat kein eigenes dunkles Design: Farben werden umgekehrt, Bilder/Videos
//    wieder zurückgedreht. Gilt fürs Fenster selbst und für eingebettete Ansichten (Kontakte in
//    der Gmail-Seitenleiste). Nur wenn die Seite noch hell ist, damit nichts doppelt umkehrt.
//    Tray: „Kontakte dunkel darstellen“ (settings.darkContacts).
const { nativeTheme, webFrameMain } = require('electron');
const { settings } = require('../settings');

function applyThemeSource() {
  nativeTheme.themeSource = settings.darkMode === false ? 'system' : 'dark';
}

const DARK_CSS = [
  'html { filter: invert(1) hue-rotate(180deg) !important; background: #e1e1e1 !important; }',
  'body { background: #e1e1e1 !important; }',
  'img, video, picture, canvas, svg image, [style*="background-image"] {',
  '  filter: invert(1) hue-rotate(180deg) !important; }',
].join('\n');

// Läuft in der Seite: nur einmal und nur, wenn der Hintergrund hell ist
const INVERT_JS = `(() => {
  if (document.getElementById('postfach-dark') || !document.body) return false;
  const rgb = (el) => {
    const m = el && getComputedStyle(el).backgroundColor.match(/[\\d.]+/g);
    return m && (m.length < 4 || +m[3] > 0) ? m.slice(0, 3).map(Number) : null;
  };
  const c = rgb(document.body) || rgb(document.documentElement) || [255, 255, 255];
  if ((0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 128) return false; // schon dunkel
  const s = document.createElement('style');
  s.id = 'postfach-dark';
  s.textContent = ${JSON.stringify(DARK_CSS)};
  (document.head || document.documentElement).appendChild(s);
  return true;
})()`;

const isDarkTarget = (raw) => {
  try { return new URL(raw).hostname === 'contacts.google.com'; } catch (e) { return false; }
};
const enabled = () => settings.darkContacts !== false;

function invertFrame(frame) {
  if (!frame || !enabled() || !isDarkTarget(frame.url)) return;
  frame.executeJavaScript(INVERT_JS).catch(() => {});
}

function watchDarkApps(wc) {
  const main = () => invertFrame(wc.mainFrame);
  wc.on('dom-ready', main);
  wc.on('did-finish-load', main); // falls die Seite beim dom-ready noch ungestylt war
  wc.on('did-frame-finish-load', (_e, isMainFrame, processId, routingId) => {
    if (!isMainFrame) invertFrame(webFrameMain.fromId(processId, routingId));
  });
}

module.exports = { watchDarkApps, applyThemeSource };
