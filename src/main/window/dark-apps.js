// Dunkles Design für Google-Apps.
// 1) Systemdesign der App auf „dunkel“ (nativeTheme.themeSource): Seiten, die sich nach dem
//    Gerätedesign richten (Gemini-Seitenleiste, Kalender mit „Gerätestandard“ …), werden dunkel,
//    auch wenn Windows hell eingestellt ist. Tray: „Dunkles Design“ (settings.darkMode).
// 2) Google Kontakte hat kein eigenes dunkles Design: Farben werden umgekehrt, Bilder/Videos
//    wieder zurückgedreht. Gilt fürs Fenster selbst und für eingebettete Ansichten (Kontakte in
//    der Gmail-Seitenleiste). Nur wenn die Seite noch hell ist, damit nichts doppelt umkehrt.
//    Tray: „Kontakte dunkel darstellen“ (settings.darkContacts).
// 3) Die Gemini-Seitenleiste in Gmail folgt dem nicht: Alle hellen, sichtbaren eingebetteten
//    Ansichten in Gmail werden ebenso umgefärbt (gehört zu „Dunkles Design“).
const { app, nativeTheme, webFrameMain } = require('electron');
const fs = require('fs');
const path = require('path');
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

// Läuft in der Seite: nur einmal, nur wenn der Hintergrund hell ist und (bei eingebetteten
// Ansichten) erst, wenn sie sichtbar groß sind – Seitenleisten werden oft verborgen vorgeladen.
const INVERT_JS = `(() => {
  if (window.__postfachDark || !document.body) return;
  window.__postfachDark = true;
  const opaque = (el) => {
    const m = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g);
    return m && (m.length < 4 || +m[3] > 0) ? m.slice(0, 3).map(Number) : null;
  };
  // Hintergrundfarbe dort, wo man hinschaut: Seitenmitte, nach oben bis zur ersten Deckfarbe
  const bg = () => {
    for (let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2); el; el = el.parentElement) {
      const c = opaque(el);
      if (c) return c;
    }
    // Mitte trifft nur <html> (z. B. kurze Seite): Body-Farbe füllt dann die ganze Fläche
    return opaque(document.body) || [255, 255, 255];
  };
  const tryApply = () => {
    if (document.getElementById('postfach-dark')) return true;
    if (window !== window.top && (innerWidth < 200 || innerHeight < 200)) return false;
    const c = bg();
    if ((0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 128) return true; // schon dunkel
    const s = document.createElement('style');
    s.id = 'postfach-dark';
    s.textContent = ${JSON.stringify(DARK_CSS)};
    (document.head || document.documentElement).appendChild(s);
    return true;
  };
  if (!tryApply()) {
    const onResize = () => { if (tryApply()) removeEventListener('resize', onResize); };
    addEventListener('resize', onResize);
  }
})()`;

const host = (raw) => { try { return new URL(raw).hostname; } catch (e) { return ''; } };
const isContacts = (raw) => host(raw) === 'contacts.google.com';

// Kurzes Protokoll (%APPDATA%\\Postfach\\design.log): welche eingebetteten Ansichten es gab
let logFile = null;
function logFrame(text) {
  try {
    if (!logFile) {
      logFile = path.join(app.getPath('userData'), 'design.log');
      fs.writeFileSync(logFile, '');
    }
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${text}\n`);
  } catch (e) { /* egal */ }
}

function invert(frame) {
  frame.executeJavaScript(INVERT_JS).catch(() => {});
}

// Eingebettete Ansicht direkt in Gmail (Gemini-Seitenleiste, Kontakte, …): dunkel, wenn hell.
// Nur direkte Kinder der Gmail-Seite – innere Iframes werden durch den Filter des äußeren
// mit umgefärbt und dürfen nicht noch einmal umgekehrt werden.
function onSubframe(wc, frame) {
  if (!frame || !frame.url || !frame.url.startsWith('https://')) return;
  const inGmail = host(wc.getURL()) === 'mail.google.com';
  const direct = frame.parent === wc.mainFrame;
  if (!direct || host(frame.url) === 'mail.google.com') return;
  const u = frame.url.split(/[?#]/)[0];
  if (isContacts(frame.url) ? settings.darkContacts !== false : (inGmail && settings.darkMode !== false)) {
    logFrame(`dunkel geprüft: ${u}`);
    invert(frame);
  } else {
    logFrame(`unverändert: ${u}`);
  }
}

function watchDarkApps(wc) {
  // Kontakte als eigene Seite
  const main = () => {
    if (settings.darkContacts !== false && isContacts(wc.getURL())) invert(wc.mainFrame);
  };
  wc.on('dom-ready', main);
  wc.on('did-finish-load', main); // falls die Seite beim dom-ready noch ungestylt war
  wc.on('did-frame-finish-load', (_e, isMainFrame, processId, routingId) => {
    if (!isMainFrame) onSubframe(wc, webFrameMain.fromId(processId, routingId));
  });
}

module.exports = { watchDarkApps, applyThemeSource };
