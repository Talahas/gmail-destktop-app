// Dunkles Design für Google-Apps, die selbst keins haben (Google Kontakte).
// Farben werden umgekehrt, Bilder/Videos wieder zurückgedreht, damit Fotos normal aussehen.
// Gilt fürs Fenster selbst (insertCSS) und für eingebettete Ansichten, z. B. Kontakte in
// der Gmail-Seitenleiste (Iframe, per webFrameMain.executeJavaScript).
// Abschaltbar im Tray: „Kontakte dunkel darstellen“ (settings.darkContacts).
const { webFrameMain } = require('electron');
const { settings } = require('../settings');

const DARK_CSS = [
  'html { filter: invert(1) hue-rotate(180deg) !important; background: #e1e1e1 !important; }',
  'body { background: #e1e1e1 !important; }',
  'img, video, picture, canvas, svg image, [style*="background-image"] {',
  '  filter: invert(1) hue-rotate(180deg) !important; }',
].join('\n');

const isDarkTarget = (raw) => {
  try { return new URL(raw).hostname === 'contacts.google.com'; } catch (e) { return false; }
};
const enabled = () => settings.darkContacts !== false;

function injectIntoFrame(frame) {
  if (!frame || !isDarkTarget(frame.url)) return;
  const js = `(() => {
    if (document.getElementById('postfach-dark')) return;
    const s = document.createElement('style');
    s.id = 'postfach-dark';
    s.textContent = ${JSON.stringify(DARK_CSS)};
    (document.head || document.documentElement).appendChild(s);
  })()`;
  frame.executeJavaScript(js).catch(() => {});
}

function watchDarkApps(wc) {
  wc.on('dom-ready', () => {
    if (enabled() && isDarkTarget(wc.getURL())) wc.insertCSS(DARK_CSS, { cssOrigin: 'user' }).catch(() => {});
  });
  wc.on('did-frame-finish-load', (_e, isMainFrame, processId, routingId) => {
    if (isMainFrame || !enabled()) return;
    injectIntoFrame(webFrameMain.fromId(processId, routingId));
  });
}

module.exports = { watchDarkApps };
