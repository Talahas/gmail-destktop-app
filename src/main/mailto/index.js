// E-Mail-Links (mailto:) entgegennehmen – vom Start-Aufruf, einer zweiten Instanz oder
// dem Rechtsklick-Menü – und zur richtigen Zeit einen Entwurf öffnen.
const { app } = require('electron');
const state = require('../state');
const events = require('../events');
const { showWindow } = require('../window/main-window');
const accounts = require('../window/accounts');
const { isLoginRunning } = require('../login');
const { composeFromMailto } = require('./compose');
const { findMailto } = require('./parse');

let pending = null; // wartet auf das Hauptfenster oder auf das Ende der Anmeldung

function compose(mailto) {
  if (!state.mainWindow) { pending = mailto; return; }
  if (isLoginRunning()) { pending = mailto; return; } // erst nach der Anmeldung
  // im gerade sichtbaren Konto
  const wc = accounts.activeContents();
  if (!wc) { pending = mailto; return; }
  composeFromMailto(wc, mailto, accounts.homeUrlFor(wc), accounts.gmailBaseFor(wc));
}

function openMailto(mailto) {
  if (!app.isReady() || !state.mainWindow) {
    pending = mailto;
    if (app.isReady()) showWindow();
    return;
  }
  showWindow();
  compose(mailto);
}

function flushPending() {
  if (!pending) return;
  const m = pending;
  pending = null;
  compose(m);
}

// Wartende Links abarbeiten, sobald Fenster bzw. Anmeldung bereit sind
events.on('window:created', flushPending);
events.on('login:done', flushPending);
events.on('mailto:open', openMailto);

module.exports = { openMailto, findMailto, hasPending: () => !!pending, setPending: (m) => { pending = m; } };
