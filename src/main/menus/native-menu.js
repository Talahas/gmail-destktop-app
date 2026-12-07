// Gmails Web-Menüs als native Windows-Menüs anzeigen.
// Die Einträge liest die Menü-Brücke in der Seite aus (src/preload/page/) und schickt sie
// per IPC ('postfach:menu'); zurück geht der Index des gewählten Eintrags oder null.
const { BrowserWindow, Menu } = require('electron');

function showBridgedMenu(event, payload) {
  return new Promise((resolve) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    // Gmail läuft in einer Ansicht unterhalb der Tab-Leiste → deren Position dazurechnen
    const off = require('../window/accounts').contentsOffset(event.sender);
    const items = Array.isArray(payload && payload.items) ? payload.items.slice(0, 80) : [];
    const esc = (t) => String(t || '').slice(0, 80).replace(/&/g, '&&');

    // Nur für automatische Tests: Auswahl per Umgebungsvariable statt echtem Menü
    if (process.env.POSTFACH_TEST_MENU) {
      const queue = (global.__testPicks = global.__testPicks || JSON.parse(process.env.POSTFACH_TEST_MENU));
      const want = queue.shift();
      console.log('MENU', JSON.stringify(items.map((i) => (i.type === 'separator' ? '---' : i.type === 'header' ? `[${i.label}]` : `${i.checked ? '✓' : ''}${i.label}${i.submenu ? ' …' : ''}`))), '→', want);
      const hit = items.find((i) => i.label === want && i.idx !== undefined);
      resolve(hit ? hit.idx : null);
      return;
    }

    const tpl = [];
    for (const it of items) {
      if (it.type === 'separator') {
        if (tpl.length && tpl[tpl.length - 1].type !== 'separator') tpl.push({ type: 'separator' });
        continue;
      }
      if (it.type === 'header') {
        if (tpl.length && tpl[tpl.length - 1].type !== 'separator') tpl.push({ type: 'separator' });
        tpl.push({ label: esc(it.label), enabled: false });
        continue;
      }
      if (typeof it.idx !== 'number') continue;
      const entry = {
        label: esc(it.label) + (it.submenu ? ' …' : ''),
        enabled: !it.disabled,
        click: () => { chosen = it.idx; finish(it.idx); },
      };
      if (it.type === 'checkbox' || it.type === 'radio') {
        entry.type = 'checkbox'; // Radio-Gruppen von Electron würden sich gegenseitig umschalten
        entry.checked = !!it.checked;
      }
      tpl.push(entry);
    }
    while (tpl.length && tpl[tpl.length - 1].type === 'separator') tpl.pop();
    while (tpl.length && tpl[0].type === 'separator') tpl.shift();
    let chosen = null;
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    if (!tpl.length || !win) { finish(null); return; }
    Menu.buildFromTemplate(tpl).popup({
      window: win,
      x: Math.max(0, Math.round((payload.x || 0) + off.x)),
      y: Math.max(0, Math.round((payload.y || 0) + off.y)),
      callback: () => setTimeout(() => finish(chosen), 150),
    });
  });
}

module.exports = { showBridgedMenu };
