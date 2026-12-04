// Dunkles Design für Google-Apps.
// 1) Systemdesign der App auf „dunkel“ (nativeTheme.themeSource): Seiten, die sich nach dem
//    Gerätedesign richten (Gemini-Seitenleiste, Kalender mit „Gerätestandard“ …), werden dunkel,
//    auch wenn Windows hell eingestellt ist. Tray: „Dunkles Design“ (settings.darkMode).
// 2) Google Kontakte hat kein eigenes dunkles Design: Farben werden umgekehrt, Bilder/Videos
//    wieder zurückgedreht. Gilt fürs Fenster selbst und für eingebettete Ansichten (Kontakte in
//    der Gmail-Seitenleiste). Nur wenn die Seite noch hell ist, damit nichts doppelt umkehrt.
//    Tray: „Kontakte dunkel darstellen“ (settings.darkContacts).
// 3) Die Gemini-Seitenleiste in Gmail folgt dem nicht. Sie ist Teil der Gmail-Seite und wird
//    per CSS umgefärbt (PANEL_CSS). Helle, sichtbare eingebettete Ansichten (Iframes) in Gmail
//    werden ebenso umgefärbt. Gehört beides zu „Dunkles Design“.
const { app, BrowserWindow, nativeTheme, webFrameMain } = require('electron');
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
  if (window.__postfachDark) return 'schon bearbeitet';
  if (!document.body) return 'noch leer';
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
    if ((0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 128) { window.__postfachState = 'schon dunkel'; return true; }
    const s = document.createElement('style');
    s.id = 'postfach-dark';
    s.textContent = ${JSON.stringify(DARK_CSS)};
    (document.head || document.documentElement).appendChild(s);
    window.__postfachState = 'umgefärbt';
    return true;
  };
  if (!tryApply()) {
    const onResize = () => { if (tryApply()) removeEventListener('resize', onResize); };
    addEventListener('resize', onResize);
    return 'wartet, zu klein (' + innerWidth + 'x' + innerHeight + ')';
  }
  return window.__postfachState;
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

function invert(frame, label) {
  frame.executeJavaScript(INVERT_JS)
    .then((r) => { if (label) logFrame(`${label}: ${r}`); })
    .catch((e) => { if (label) logFrame(`${label}: Fehler ${e && e.message}`); });
}

// Eingebettete Ansicht direkt in Gmail (Gemini-Seitenleiste, Kontakte, …): dunkel, wenn hell.
// Nur direkte Kinder der Gmail-Seite – innere Iframes werden durch den Filter des äußeren
// mit umgefärbt und dürfen nicht noch einmal umgekehrt werden.
function onSubframe(wc, frame) {
  if (!frame || !frame.url || !frame.url.startsWith('https://')) return;
  const inGmail = host(wc.getURL()) === 'mail.google.com';
  const direct = frame.parent === wc.mainFrame;
  const u = frame.url.split(/[?#]/)[0];
  if (!direct) { logFrame(`innen (nicht umgefärbt): ${u}`); return; }
  if (isContacts(frame.url) ? settings.darkContacts !== false : (inGmail && settings.darkMode !== false)) {
    invert(frame, u);
  } else {
    logFrame(`unverändert: ${u}`);
  }
}

// Fehlersuche: große helle Flächen direkt in der Gmail-Seite (nicht in Iframes) protokollieren,
// z. B. falls eine Seitenleiste Teil von Gmail selbst ist. Färbt nichts um.
const PROBE_JS = `(() => {
  const out = [];
  const light = (el) => {
    const m = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g);
    if (!m || (m.length >= 4 && +m[3] === 0)) return false;
    return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] >= 200;
  };
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect();
    if (r.width < 250 || r.height < 300 || !light(el)) continue;
    if (el.parentElement && light(el.parentElement)) continue; // nur die äußerste helle Fläche
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).slice(0, 4).join('.') : '';
    out.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '') +
      (el.getAttribute('role') ? ' role=' + el.getAttribute('role') : '') +
      (el.getAttribute('aria-label') ? ' aria-label="' + el.getAttribute('aria-label') + '"' : '') +
      ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' @' + Math.round(r.left) + ',' + Math.round(r.top) +
      ' iframes=' + el.querySelectorAll('iframe').length);
    if (out.length >= 8) break;
  }
  return out;
})()`;
const probed = new Set();
function probeGmail(wc) {
  wc.mainFrame.executeJavaScript(PROBE_JS).then((list) => {
    for (const line of list || []) {
      if (probed.has(line)) continue;
      probed.add(line);
      logFrame(`helle Fläche in Gmail: ${line}`);
    }
  }).catch(() => {});
}

// Gemini-Seitenleiste: Teil der Gmail-Seite selbst (kein Iframe), laut design.log
// div.aHij0b-aLs (412x929, rechts). Die Klasse ist von Google verschleiert und kann sich ändern,
// deshalb zusätzlich: große helle Fläche in der rechten Hälfte mit „Gemini“ im Text.
// Markierte Flächen werden per CSS umgefärbt (etwas weicher als ganz schwarz).
const PANEL_CSS = [
  'html:not([data-postfach-no-dark]) :is(.aHij0b-aLs, [data-postfach-dark-panel]) {',
  '  filter: invert(0.9) hue-rotate(180deg) !important; }',
  'html:not([data-postfach-no-dark]) :is(.aHij0b-aLs, [data-postfach-dark-panel]) :is(img, video, picture, canvas, [style*="background-image"]) {',
  '  filter: invert(1) hue-rotate(180deg) !important; }',
].join('\n');
const PANEL_JS = `(() => {
  if (window.__postfachPanel) return;
  window.__postfachPanel = true;
  const light = (el) => {
    const m = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g);
    if (!m || (m.length >= 4 && +m[3] === 0)) return false;
    return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] >= 200;
  };
  const scan = () => {
    const known = document.querySelector('.aHij0b-aLs, [data-postfach-dark-panel]');
    if (known && known.isConnected && known.getBoundingClientRect().width > 0) return;
    for (const el of document.querySelectorAll('body div')) {
      const r = el.getBoundingClientRect();
      if (r.width < 250 || r.width > 800 || r.height < 300 || r.left < innerWidth / 2) continue;
      if (!light(el) || (el.parentElement && light(el.parentElement))) continue;
      if (el.closest('[role="main"]')) continue; // nie den Lesebereich (Mails)
      if (!/Gemini/.test((el.textContent || '').slice(0, 300))) continue;
      el.setAttribute('data-postfach-dark-panel', '');
      return;
    }
  };
  scan();
  setInterval(scan, 3000);
})()`;

function watchDarkApps(wc) {
  // Gemini-Seitenleiste in Gmail
  wc.on('dom-ready', () => {
    if (host(wc.getURL()) !== 'mail.google.com') return;
    wc.insertCSS(PANEL_CSS, { cssOrigin: 'user' }).catch(() => {});
    wc.mainFrame.executeJavaScript(PANEL_JS).catch(() => {});
    if (settings.darkMode === false) setDarkPanels(wc, false);
  });
  // Kontakte als eigene Seite
  const main = () => {
    if (settings.darkContacts !== false && isContacts(wc.getURL())) invert(wc.mainFrame);
  };
  wc.on('dom-ready', main);
  wc.on('did-finish-load', main); // falls die Seite beim dom-ready noch ungestylt war
  // Fehlersuche: in den ersten 3 Minuten alle 10 s nach hellen Flächen in Gmail schauen
  wc.on('did-finish-load', () => {
    if (host(wc.getURL()) !== 'mail.google.com' || settings.darkMode === false) return;
    let n = 0;
    const t = setInterval(() => {
      if (wc.isDestroyed() || ++n > 18) { clearInterval(t); return; }
      probeGmail(wc);
    }, 10000);
  });
  wc.on('did-frame-finish-load', (_e, isMainFrame, processId, routingId) => {
    if (!isMainFrame) onSubframe(wc, webFrameMain.fromId(processId, routingId));
  });
}

// Tray-Schalter „Dunkles Design“: Gemini-Leiste sofort umschalten (ohne Neuladen)
function setDarkPanels(wc, on) {
  const js = on ? "document.documentElement.removeAttribute('data-postfach-no-dark')"
    : "document.documentElement.setAttribute('data-postfach-no-dark', '')";
  wc.mainFrame.executeJavaScript(js).catch(() => {});
}
function refreshDarkPanels() {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed() && host(win.webContents.getURL()) === 'mail.google.com') {
      setDarkPanels(win.webContents, settings.darkMode !== false);
    }
  }
}

module.exports = { watchDarkApps, applyThemeSource, refreshDarkPanels };
