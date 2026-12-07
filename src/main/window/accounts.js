// Mehrere Google-Konten: je Konto eine eigene Gmail-Ansicht (WebContentsView) im Hauptfenster,
// darüber eine Tab-Leiste (src/pages/tabs.html) zum Wechseln.
//
// Alle Konten teilen sich die Sitzung persist:postfach – so wie im Browser, wo man unter einem
// Google-Profil mehrere Konten angemeldet hat (mail/u/0, mail/u/1 …). Die Anmeldung über Edge
// übernimmt alle im Edge-Anmeldeprofil angemeldeten Konten auf einmal.
// Jedes Konto wird über seine Adresse geöffnet (?authuser=…), damit die Reihenfolge bei Google
// keine Rolle spielt. Die Adresse liest Postfach aus dem Gmail-Titel („… - name@gmail.com - Gmail“).
//
// Gespeichert in settings.accounts = [{ id, email, index }] und settings.activeAccount.
const { BrowserWindow, Menu, WebContentsView, dialog } = require('electron');
const path = require('path');
const { paths } = require('../config');
const events = require('../events');
const { settings, save: saveSettings } = require('../settings');
const { gmailWebPreferences } = require('./web-preferences');
const { unreadFromTitle, updateUnread } = require('./unread');
const { isGoogleApp } = require('../navigation/urls');

const BAR_HEIGHT = 36; // Höhe der Tab-Leiste (muss zu tabs.html passen)
const ADD_LOGIN_URL = 'https://accounts.google.com/AddSession?service=mail&continue=' +
  encodeURIComponent('https://mail.google.com/mail/');

/** @type {Map<string, { acc: any, view: import('electron').WebContentsView, unread: number, liveEmail: string|null, index: number|null }>} */
const tabs = new Map();
let order = []; // IDs in Tab-Reihenfolge
let activeId = null;
let win = null;

const newId = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const EMAIL_IN_TITLE = /\s[-–]\s([^\s()]+@[^\s()]+\.[a-z]{2,})\s[-–]\s/i;

// Startadresse eines Kontos
function accountUrl(acc) {
  if (acc.email) return `https://mail.google.com/mail/?authuser=${encodeURIComponent(acc.email)}`;
  return `https://mail.google.com/mail/u/${acc.index || 0}/`;
}
// Grundadresse von Gmail für eine Ansicht (…/mail/u/N/), sonst die Startadresse des Kontos
function gmailBaseFor(wc) {
  const m = /^https:\/\/mail\.google\.com\/mail\/u\/[^/?#]+\//.exec(wc?.getURL() || '');
  if (m) return m[0];
  const t = tabForContents(wc);
  return t ? `https://mail.google.com/mail/u/${t.index ?? t.acc.index ?? 0}/` : 'https://mail.google.com/mail/u/0/';
}
// Kennung fürs Kalender-/Kontakte-Öffnen (?authuser=)
function authUserFor(wc) {
  const t = tabForContents(wc) || tabs.get(activeId);
  if (!t) return '0';
  return t.acc.email || String(t.index ?? t.acc.index ?? 0);
}

function tabForContents(wc) {
  if (!wc) return null;
  for (const t of tabs.values()) if (t.view.webContents === wc) return t;
  return null;
}
const isAccountContents = (wc) => !!tabForContents(wc);
const activeTab = () => tabs.get(activeId) || null;
const activeContents = () => activeTab()?.view.webContents || null;
const allAccountContents = () => order.map((id) => tabs.get(id).view.webContents);

// Fenster mit Fokus → bei Hauptfenster die sichtbare Gmail-Ansicht
function focusedContents() {
  const w = BrowserWindow.getFocusedWindow();
  if (!w) return null;
  if (w === win) return activeContents();
  return w.webContents;
}

// Position einer Ansicht im Fenster (für native Menüs an der richtigen Stelle)
function contentsOffset(wc) {
  const t = tabForContents(wc);
  if (!t) return { x: 0, y: 0 };
  const b = t.view.getBounds();
  return { x: b.x, y: b.y };
}

// --- Speichern --------------------------------------------------------------------------

function persist() {
  settings.accounts = order.map((id) => tabs.get(id).acc)
    .filter((a) => !a.pending)
    .map(({ id, email, index }) => ({ id, email: email || null, index: index || 0 }));
  if (activeId && !tabs.get(activeId)?.acc.pending) settings.activeAccount = activeId;
  saveSettings();
}

function storedAccounts() {
  const list = Array.isArray(settings.accounts) ? settings.accounts.filter((a) => a && a.id) : [];
  return list.length ? list : [{ id: newId(), email: null, index: 0 }];
}

// --- Tab-Leiste --------------------------------------------------------------------------

function label(t) {
  if (t.acc.pending) return 'Konto hinzufügen …';
  return t.liveEmail || t.acc.email || `Konto ${order.indexOf(t.acc.id) + 1}`;
}

function sendTabs() {
  if (!win || win.isDestroyed()) return;
  const data = {
    active: activeId,
    tabs: order.map((id) => {
      const t = tabs.get(id);
      return { id, label: label(t), unread: t.unread, pending: !!t.acc.pending };
    }),
  };
  win.webContents.send('postfach:tabs', data);
}

// Ungelesen gesamt: Taskleiste, Tray, Fenstertitel
function refreshUnread() {
  let total = 0;
  for (const t of tabs.values()) total += t.unread || 0;
  if (win && !win.isDestroyed()) {
    win.setTitle(total ? `Postfach (${total})` : 'Postfach');
    updateUnread(total);
  }
}

// --- Ansichten ------------------------------------------------------------------------------

function layout() {
  if (!win || win.isDestroyed()) return;
  const [width, height] = win.getContentSize();
  for (const t of tabs.values()) {
    t.view.setBounds({ x: 0, y: BAR_HEIGHT, width, height: Math.max(0, height - BAR_HEIGHT) });
  }
}

function createTab(acc) {
  const view = new WebContentsView({
    // Gmail prüft auch im Hintergrund (versteckter Tab) auf neue Mails
    webPreferences: gmailWebPreferences({ backgroundThrottling: false }),
  });
  view.setBackgroundColor('#ffffff');
  const t = { acc, view, unread: 0, liveEmail: null, index: null };
  tabs.set(acc.id, t);
  view.setVisible(false);
  win.contentView.addChildView(view);

  const wc = view.webContents;
  // erst hier laden, sonst Ringabhängigkeit web-contents ↔ accounts
  require('./web-contents').wireWebContents(wc);

  wc.on('did-finish-load', () => wc.setZoomFactor(settings.zoom || 1));
  wc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
    // -3 = abgebrochen (normal bei Weiterleitungen)
    if (isMainFrame && code !== -3 && !url.startsWith('file:')) {
      const ziel = isGoogleApp(url) ? url : accountUrl(t.acc);
      wc.loadFile(path.join(paths.pages, 'offline.html'), { query: { ziel } });
    }
  });
  wc.on('did-navigate', (_e, url) => {
    const m = /^https:\/\/mail\.google\.com\/mail\/u\/(\d+)\//.exec(url);
    if (!m) return;
    t.index = parseInt(m[1], 10);
    // Nummer merken (Ersatz, falls die Adresse noch unbekannt ist)
    if (!t.acc.pending && t.acc.index !== t.index) { t.acc.index = t.index; persist(); }
  });
  wc.on('page-title-updated', (_e, title) => {
    // Nur Gmail liefert die Ungelesen-Zahl; in anderen Google-Apps den letzten Stand behalten
    if (!wc.getURL().startsWith('https://mail.google.com/')) return;
    t.unread = unreadFromTitle(title);
    const m = EMAIL_IN_TITLE.exec(title);
    if (m) {
      t.liveEmail = m[1];
      if (!t.acc.email && !t.acc.pending) { t.acc.email = m[1]; persist(); }
    }
    sendTabs();
    refreshUnread();
  });
  return t;
}

function selectAccount(id, { focus = true } = {}) {
  const t = tabs.get(id);
  if (!t) return;
  activeId = id;
  for (const [tid, x] of tabs) x.view.setVisible(tid === id);
  if (focus && win && win.isFocused()) t.view.webContents.focus();
  persist();
  sendTabs();
}

function selectRelative(step) {
  if (order.length < 2) return;
  const i = order.indexOf(activeId);
  selectAccount(order[(i + step + order.length) % order.length]);
}
function selectNumber(n) {
  if (order[n - 1]) selectAccount(order[n - 1]);
}

function addTab(acc, { select = true, load = true } = {}) {
  const t = createTab(acc);
  order.push(acc.id);
  layout();
  if (load) t.view.webContents.loadURL(accountUrl(acc));
  if (select) selectAccount(acc.id); else persist();
  sendTabs();
  return t;
}

function removeTab(id) {
  const t = tabs.get(id);
  if (!t || order.length < 2) return;
  const i = order.indexOf(id);
  order = order.filter((x) => x !== id);
  tabs.delete(id);
  try { win.contentView.removeChildView(t.view); } catch (e) { /* egal */ }
  try { t.view.webContents.close(); } catch (e) { /* egal */ }
  if (activeId === id) selectAccount(order[Math.min(i, order.length - 1)]);
  persist();
  sendTabs();
  refreshUnread();
}

function moveTab(id, step) {
  const i = order.indexOf(id);
  const j = i + step;
  if (i < 0 || j < 0 || j >= order.length) return;
  [order[i], order[j]] = [order[j], order[i]];
  persist();
  sendTabs();
}

// --- Konto hinzufügen / entfernen -----------------------------------------------------------

// Neuer Tab, darin die Anmeldeseite; die Anmeldung läuft wie gewohnt über Edge
function beginAddAccount() {
  const running = [...tabs.values()].find((t) => t.acc.pending);
  if (running) { selectAccount(running.acc.id); return; }
  const t = addTab({ id: newId(), email: null, index: order.length, pending: true }, { load: false });
  events.emit('login:needed', ADD_LOGIN_URL, t.view.webContents, { add: true });
}

// Nach erfolgreicher Anmeldung im neuen Tab: welches Konto ist neu dazugekommen?
async function completeAddAccount(wc) {
  const t = tabForContents(wc);
  if (!t || !t.acc.pending) return false;
  const { listSignedInAccounts } = require('../login/accounts-list');
  const list = await listSignedInAccounts(wc.session);
  const known = new Set([...tabs.values()].filter((x) => x !== t)
    .map((x) => (x.acc.email || x.liveEmail || '').toLowerCase()).filter(Boolean));
  const fresh = list && list.find((a) => !known.has(a.email.toLowerCase()));
  delete t.acc.pending;
  if (fresh) { t.acc.email = fresh.email; t.acc.index = fresh.index; }
  // Liste nicht lesbar: neuestes Konto hat bei Google meist die höchste Nummer
  else if (list && list.length) t.acc.index = list.length - 1;
  wc.loadURL(accountUrl(t.acc));
  persist();
  sendTabs();
  return true;
}

// Fehlgeschlagene/abgebrochene Anmeldung in einem neuen Tab: Tab bleibt mit der Anmeldeseite stehen
const isPendingContents = (wc) => !!tabForContents(wc)?.acc.pending;

async function confirmRemove(id) {
  const t = tabs.get(id);
  if (!t) return;
  if (t.acc.pending) { removeTab(id); return; }
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Entfernen', 'Abbrechen'],
    defaultId: 1,
    cancelId: 1,
    title: 'Konto entfernen',
    message: `${label(t)} aus Postfach entfernen?`,
    detail: 'Der Tab wird geschlossen. Bei Google bleibt das Konto angemeldet – über „+“ lässt es sich jederzeit wieder öffnen.',
  });
  if (response === 0) removeTab(id);
}

// „+“: schon angemeldete, aber nicht geöffnete Konten anbieten, sonst neu anmelden
async function showAddMenu() {
  const { listSignedInAccounts } = require('../login/accounts-list');
  const wc = activeContents();
  const list = (wc && await listSignedInAccounts(wc.session)) || [];
  const shown = new Set([...tabs.values()].map((x) => (x.acc.email || x.liveEmail || '').toLowerCase()).filter(Boolean));
  const extra = list.filter((a) => !shown.has(a.email.toLowerCase()));
  const tpl = extra.map((a) => ({
    label: a.email.replace(/&/g, '&&'),
    click: () => addTab({ id: newId(), email: a.email, index: a.index }),
  }));
  if (tpl.length) tpl.push({ type: 'separator' });
  tpl.push({ label: 'Weiteres Google-Konto anmelden …', click: beginAddAccount });
  Menu.buildFromTemplate(tpl).popup({ window: win });
}

function showTabMenu(id) {
  const t = tabs.get(id);
  if (!t) return;
  const i = order.indexOf(id);
  Menu.buildFromTemplate([
    { label: 'Neu laden', click: () => t.view.webContents.loadURL(t.acc.pending ? t.view.webContents.getURL() : accountUrl(t.acc)) },
    { type: 'separator' },
    { label: 'Nach links verschieben', enabled: i > 0, click: () => moveTab(id, -1) },
    { label: 'Nach rechts verschieben', enabled: i < order.length - 1, click: () => moveTab(id, 1) },
    { type: 'separator' },
    { label: 'Konto aus Postfach entfernen …', enabled: order.length > 1, click: () => confirmRemove(id) },
  ]).popup({ window: win });
}

// Tray-Menü: Liste der Konten mit Ungelesen-Zahl
function accountsMenuTemplate(onSelect) {
  if (order.length < 2) return [];
  return order.map((id) => {
    const t = tabs.get(id);
    return {
      label: `${label(t).replace(/&/g, '&&')}${t.unread ? ` (${t.unread})` : ''}`,
      type: 'checkbox',
      checked: id === activeId,
      click: () => { selectAccount(id); onSelect?.(); },
    };
  });
}

// Link auf Gmail eines anderen Kontos (Kontowechsel oben rechts in Gmail):
// Gibt es dafür schon einen Tab, dorthin wechseln. Rückgabe true = erledigt.
function openInMatchingTab(fromWc, url) {
  let u;
  try { u = new URL(url); } catch (e) { return false; }
  if (u.hostname !== 'mail.google.com') return false;
  const m = /^\/mail\/u\/(\d+)\//.exec(u.pathname);
  const authuser = u.searchParams.get('authuser');
  const from = tabForContents(fromWc);
  for (const t of tabs.values()) {
    if (t === from || t.acc.pending) continue;
    const hit = (m && (t.index ?? t.acc.index) === parseInt(m[1], 10)) ||
      (authuser && [t.acc.email, t.liveEmail].some((e) => e && e.toLowerCase() === authuser.toLowerCase()));
    if (!hit) continue;
    selectAccount(t.acc.id);
    return true;
  }
  return false;
}

// Nach einer neuen Anmeldung: alle Konten neu laden (die Cookies wurden ersetzt)
function reloadAll(exceptWc) {
  for (const t of tabs.values()) {
    const wc = t.view.webContents;
    if (wc === exceptWc || t.acc.pending) continue;
    wc.loadURL(accountUrl(t.acc));
  }
}

// --- Aufbau im Hauptfenster -----------------------------------------------------------------

function attach(window) {
  win = window;
  tabs.clear();
  order = [];
  activeId = null;
  for (const acc of storedAccounts()) {
    const a = { id: acc.id, email: acc.email || null, index: acc.index || 0 };
    createTab(a);
    order.push(a.id);
  }
  layout();
  for (const id of order) tabs.get(id).view.webContents.loadURL(accountUrl(tabs.get(id).acc));
  selectAccount(order.includes(settings.activeAccount) ? settings.activeAccount : order[0], { focus: false });

  for (const ev of ['resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) {
    win.on(ev, layout);
  }
  // Fokus gehört in die Gmail-Ansicht, nicht in die Tab-Leiste
  win.on('focus', () => activeContents()?.focus());
  win.webContents.on('did-finish-load', sendTabs);
  win.on('closed', () => {
    for (const t of tabs.values()) { try { t.view.webContents.close(); } catch (e) { /* egal */ } }
    tabs.clear();
    order = [];
    win = null;
  });
}

module.exports = {
  BAR_HEIGHT,
  ADD_LOGIN_URL,
  attach,
  accountUrl,
  gmailBaseFor,
  authUserFor,
  tabForContents,
  isAccountContents,
  isPendingContents,
  activeContents,
  focusedContents,
  allAccountContents,
  contentsOffset,
  selectAccount,
  selectRelative,
  selectNumber,
  beginAddAccount,
  completeAddAccount,
  showAddMenu,
  showTabMenu,
  accountsMenuTemplate,
  openInMatchingTab,
  reloadAll,
  sendTabs,
  homeUrlFor: (wc) => { const t = tabForContents(wc) || activeTab(); return t ? accountUrl(t.acc) : 'https://mail.google.com/mail/u/0/'; },
  selectContents: (wc) => { const t = tabForContents(wc); if (t) selectAccount(t.acc.id); },
};
