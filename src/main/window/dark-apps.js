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
const { app, nativeTheme, webContents, webFrameMain } = require('electron');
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

// Läuft in der Seite: nur wenn der Hintergrund hell ist und (bei eingebetteten Ansichten) erst,
// wenn sie sichtbar groß sind – Seitenleisten werden oft verborgen vorgeladen. Danach alle 2 s
// erneut prüfen (wie bei der Gemini-Leiste): ist die Seite in Wahrheit dunkel – z. B. weil sie
// erst nach dem Laden ihr dunkles Design bekommt –, wird die Umkehrung wieder entfernt, sonst
// würde sie die Seite hell machen.
const INVERT_JS = `(() => {
  if (window.__postfachDark) return 'schon bearbeitet (' + window.__postfachState + ')';
  if (!document.body) return 'noch leer';
  window.__postfachDark = true;
  window.__postfachState = 'noch nicht geprüft';
  const rgb = (s) => (s.match(/[\\d.]+/g) || []).map(Number);
  const lum = (c) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const opaque = (el) => {
    const m = rgb(getComputedStyle(el).backgroundColor);
    return m.length >= 3 && (m.length < 4 || m[3] > 0) ? m.slice(0, 3) : null;
  };
  // Ist die Seite hell? Hintergrundfarbe dort, wo man hinschaut: Seitenmitte, nach oben bis zur
  // ersten Deckfarbe (unabhängig vom CSS-Filter, zeigt also die echte Farbe). Ist alles
  // durchsichtig (z. B. Google Tasks in der Gmail-Seitenleiste: die Fläche dahinter malt Gmail),
  // entscheidet die Schriftfarbe – helle Schrift = dunkle Seite. Früher galt „durchsichtig =
  // weiß“: Tasks im dunklen Design wurde umgekehrt, Kopfzeile und Aufgaben wurden hell
  // (Fehler vom 18.12.). null = noch nicht zu erkennen (Seite leer).
  const pageLight = () => {
    const mid = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
    for (let el = mid; el; el = el.parentElement) {
      const c = opaque(el);
      if (c) return { light: lum(c) >= 128, why: 'Hintergrund ' + c.join(',') };
    }
    // Mitte trifft nur <html> (z. B. kurze Seite): Body-Farbe füllt dann die ganze Fläche
    const b = opaque(document.body);
    if (b) return { light: lum(b) >= 128, why: 'Body ' + b.join(',') };
    if (!(document.body.innerText || '').trim()) return null;
    const el = mid && mid !== document.documentElement ? mid : document.body;
    const t = rgb(getComputedStyle(el).color);
    return { light: lum(t) < 128, why: 'durchsichtig, Schrift ' + t.slice(0, 3).join(',') };
  };
  const check = () => {
    if (window !== window.top && (innerWidth < 200 || innerHeight < 200)) return;
    // eigene Umkehrung beim Messen kurz abschalten: sie setzt selbst einen hellen Hintergrund
    let s = document.getElementById('postfach-dark');
    if (s) s.disabled = true;
    const p = pageLight();
    if (s) s.disabled = false;
    if (!p) return;
    if (p.light && !s) {
      s = document.createElement('style');
      s.id = 'postfach-dark';
      s.textContent = ${JSON.stringify(DARK_CSS)};
      (document.head || document.documentElement).appendChild(s);
    } else if (!p.light && s) {
      s.remove();
    }
    window.__postfachState = (p.light ? 'umgefärbt (' : 'schon dunkel (') + p.why + ')';
  };
  check();
  setInterval(check, 2000);
  return window.__postfachState + ' ' + innerWidth + 'x' + innerHeight;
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
  wc.mainFrame.executeJavaScript('window.__postfachPanelState').then((st) => {
    const line = `Gemini-Leiste: ${st || 'unbekannt'}`;
    if (!probed.has(line)) { probed.add(line); logFrame(line); }
  }).catch(() => {});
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
// Umgefärbt wird nur, solange die Fläche selbst HELL ist (data-postfach-dark-panel). Ist sie
// dunkel – z. B. weil das Konto in Gmail das dunkle Design nutzt oder es nachträglich
// umgestellt wurde –, wird die Markierung wieder entfernt; sonst würde Umkehren sie hell machen.
// Der Lese-/Schreibbereich (Mails, Entwürfe) wird nie umgefärbt.
const PANEL_CSS = [
  'html:not([data-postfach-no-dark]) [data-postfach-dark-panel] {',
  '  filter: invert(0.9) hue-rotate(180deg) !important; }',
  'html:not([data-postfach-no-dark]) [data-postfach-dark-panel] :is(img, video, picture, canvas, [style*="background-image"]) {',
  '  filter: invert(1) hue-rotate(180deg) !important; }',
  // Geöffnete Mail (weiße Mail-Ansicht in dunklem Gmail): dunkelgrau statt weiß (#1f1f1f)
  'html:not([data-postfach-no-dark]) [data-postfach-dark-mail] {',
  '  filter: invert(0.88) hue-rotate(180deg) !important; }',
  'html:not([data-postfach-no-dark]) [data-postfach-dark-mail] :is(img, video, picture, canvas, [style*="background-image"]) {',
  '  filter: invert(1) hue-rotate(180deg) !important; }',
].join('\n');
const PANEL_JS = `(() => {
  if (window.__postfachPanel) return;
  window.__postfachPanel = true;
  // Hintergrundfarbe ist unabhängig vom CSS-Filter → zeigt die echte Farbe der Fläche
  const light = (el) => {
    const m = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g);
    if (!m || (m.length >= 4 && +m[3] === 0)) return false;
    return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] >= 200;
  };
  // Mail-Ansicht, Mailliste oder Entwurf: nie umfärben. Achtung: Die Gemini-Leiste hat selbst
  // ein Eingabefeld (contenteditable/role=textbox) – allgemeine Eingabefelder dürfen deshalb NICHT
  // als Mailbereich zählen, sonst wird die Leiste nie umgefärbt (Fehler vom 11.12.).
  const MAIL = '[role="main"], [data-message-id], .adn, h2.hP, input[name="subjectbox"], [g_editable="true"], .Am.Al';
  const isMailArea = (el) => !!(el.closest(MAIL) || el.querySelector(MAIL));
  // Ist die Fläche hell? Eigene Hintergrundfarbe, oder – falls durchsichtig – die Farbe in ihrer
  // Mitte (erste deckende Fläche innerhalb). Die Farbe ist unabhängig vom CSS-Filter.
  const panelLight = (el) => {
    if (light(el)) return true;
    const m = el && getComputedStyle(el).backgroundColor.match(/[\\d.]+/g);
    if (m && (m.length < 4 || +m[3] > 0)) return false; // eigene Farbe deckend und nicht hell
    const r = el.getBoundingClientRect();
    if (r.width < 50 || r.height < 50) return false;
    for (let x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      x && x !== el && el.contains(x); x = x.parentElement) {
      const c = getComputedStyle(x).backgroundColor.match(/[\\d.]+/g);
      if (c && (c.length < 4 || +c[3] > 0)) return light(x);
    }
    return false;
  };
  const mark = (el) => { if (!el.hasAttribute('data-postfach-dark-panel')) el.setAttribute('data-postfach-dark-panel', ''); };
  const unmark = (el) => el.removeAttribute('data-postfach-dark-panel');
  const scan = () => {
    // Bestehende Markierungen prüfen: nur helle Flächen ohne Mails bleiben markiert
    for (const el of document.querySelectorAll('[data-postfach-dark-panel]')) {
      if (!panelLight(el) || isMailArea(el)) unmark(el);
    }
    // Bekannte Klasse der Gemini-Leiste
    let found = false;
    for (const el of document.querySelectorAll('.aHij0b-aLs')) {
      if (panelLight(el) && !isMailArea(el)) { mark(el); found = true; }
    }
    if (found || document.querySelector('[data-postfach-dark-panel]')) { window.__postfachPanelState = 'umgefärbt'; return; }
    for (const el of document.querySelectorAll('body div')) {
      const r = el.getBoundingClientRect();
      if (r.width < 250 || r.width > 800 || r.height < 300 || r.left < innerWidth / 2) continue;
      if (!light(el) || (el.parentElement && light(el.parentElement))) continue;
      if (!/Gemini/.test((el.textContent || '').slice(0, 300))) continue;
      if (isMailArea(el)) continue; // nie den Lese-/Schreibbereich
      mark(el);
      window.__postfachPanelState = 'umgefärbt (erkannt am Text)';
      return;
    }
    const known = document.querySelector('.aHij0b-aLs');
    window.__postfachPanelState = !known ? 'nicht gefunden'
      : isMailArea(known) ? 'enthält Mailbereich' : known.getBoundingClientRect().width ? 'nicht hell' : 'verborgen';
  };
  // Geöffnete Mail: Gmail im dunklen Design zeigt manche Mails (bzw. die ganze Lese-Ansicht)
  // weiß. Dann die äußerste helle Fläche im Lesebereich dunkelgrau umfärben – nur wenn
  // Gmail selbst dunkel ist, und nur solange die Fläche hell ist.
  const dark = (el) => {
    const m = el && getComputedStyle(el).backgroundColor.match(/[\\d.]+/g);
    if (!m || (m.length >= 4 && +m[3] === 0)) return false;
    return 0.299 * m[0] + 0.587 * m[1] + 0.114 * m[2] < 100;
  };
  const gmailIsDark = () => dark(document.body) || dark(document.querySelector('header, [role="banner"]'));
  const scanMail = () => {
    const on = gmailIsDark();
    for (const el of document.querySelectorAll('[data-postfach-dark-mail]')) {
      if (!on || !light(el) || !el.closest('[role="main"]')) el.removeAttribute('data-postfach-dark-mail');
    }
    if (!on) return;
    for (const main of document.querySelectorAll('[role="main"]')) {
      if (main.getBoundingClientRect().width === 0) continue;
      const stack = [main];
      while (stack.length) {
        const el = stack.pop();
        if (el.hasAttribute('data-postfach-dark-mail')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 200 || r.height < 60) continue;
        if (light(el)) { el.setAttribute('data-postfach-dark-mail', ''); continue; } // äußerste helle Fläche
        for (const c of el.children) stack.push(c);
      }
    }
  };
  const all = () => { scan(); scanMail(); };
  all();
  setInterval(all, 1500);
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
  for (const wc of webContents.getAllWebContents()) {
    if (!wc.isDestroyed() && host(wc.getURL()) === 'mail.google.com') {
      setDarkPanels(wc, settings.darkMode !== false);
    }
  }
}

module.exports = { watchDarkApps, applyThemeSource, refreshDarkPanels };
