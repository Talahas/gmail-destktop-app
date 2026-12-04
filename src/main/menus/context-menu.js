// Eigenes Rechtsklick-Menü (ersetzt das Browser-Menü)
const { Menu, shell, clipboard } = require('electron');
const { HOME_URL } = require('../config');
const { unwrapGoogleRedirect, isGoogleApp, openExternal } = require('../navigation/urls');
const { openAppWindow } = require('../window/app-window');
const events = require('../events');

function buildContextMenu(wc, p) {
  const t = [];
  const sep = () => { if (t.length && t[t.length - 1].type !== 'separator') t.push({ type: 'separator' }); };

  if (p.misspelledWord) {
    for (const s of p.dictionarySuggestions.slice(0, 5)) {
      t.push({ label: s, click: () => wc.replaceMisspelling(s) });
    }
    if (!p.dictionarySuggestions.length) t.push({ label: 'Keine Vorschläge', enabled: false });
    t.push({
      label: 'Zum Wörterbuch hinzufügen',
      click: () => wc.session.addWordToSpellCheckerDictionary(p.misspelledWord),
    });
    sep();
  }

  if (p.linkURL) {
    const link = unwrapGoogleRedirect(p.linkURL);
    if (link.startsWith('mailto:')) {
      const addr = decodeURIComponent(link.slice(7).split('?')[0]);
      t.push({ label: 'E-Mail-Adresse kopieren', click: () => clipboard.writeText(addr) });
      t.push({ label: 'Neue E-Mail an diese Adresse', click: () => events.emit('mailto:open', link) });
    } else {
      if (isGoogleApp(link)) t.push({ label: 'In neuem Fenster öffnen', click: () => openAppWindow(link) });
      t.push({ label: 'Link im Browser öffnen', click: () => openExternal(link) });
      t.push({ label: 'Link-Adresse kopieren', click: () => clipboard.writeText(link) });
    }
    sep();
  }

  if (p.mediaType === 'image' && p.srcURL) {
    t.push({ label: 'Bild kopieren', click: () => wc.copyImageAt(p.x, p.y) });
    t.push({ label: 'Bild speichern unter …', click: () => wc.downloadURL(p.srcURL) });
    t.push({ label: 'Bildadresse kopieren', click: () => clipboard.writeText(p.srcURL) });
    sep();
  }

  const f = p.editFlags;
  if (p.isEditable) {
    t.push({ label: 'Rückgängig', role: 'undo', enabled: f.canUndo, accelerator: 'CmdOrCtrl+Z' });
    t.push({ label: 'Wiederholen', role: 'redo', enabled: f.canRedo, accelerator: 'CmdOrCtrl+Y' });
    sep();
    t.push({ label: 'Ausschneiden', role: 'cut', enabled: f.canCut, accelerator: 'CmdOrCtrl+X' });
    t.push({ label: 'Kopieren', role: 'copy', enabled: f.canCopy, accelerator: 'CmdOrCtrl+C' });
    t.push({ label: 'Einfügen', role: 'paste', enabled: f.canPaste, accelerator: 'CmdOrCtrl+V' });
    t.push({ label: 'Als reinen Text einfügen', role: 'pasteAndMatchStyle', enabled: f.canPaste, accelerator: 'CmdOrCtrl+Shift+V' });
    t.push({ label: 'Alles auswählen', role: 'selectAll', accelerator: 'CmdOrCtrl+A' });
  } else if (p.selectionText && p.selectionText.trim()) {
    const text = p.selectionText.trim();
    t.push({ label: 'Kopieren', role: 'copy', accelerator: 'CmdOrCtrl+C' });
    const short = text.length > 24 ? text.slice(0, 24) + '…' : text;
    t.push({
      label: `In Gmail nach „${short}“ suchen`,
      click: () => wc.loadURL(`${HOME_URL}#search/${encodeURIComponent(text)}`),
    });
    t.push({
      label: 'Im Web suchen',
      click: () => shell.openExternal(`https://www.google.com/search?q=${encodeURIComponent(text)}`),
    });
  }

  if (!t.length || t[t.length - 1].type === 'separator') {
    if (t.length) t.pop();
    if (!t.length) {
      t.push({ label: 'Zurück', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() });
      t.push({ label: 'Neu laden', click: () => wc.reload() });
    }
  }
  return Menu.buildFromTemplate(t);
}

module.exports = { buildContextMenu };
