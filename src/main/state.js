// Gemeinsamer Laufzeit-Zustand, auf den mehrere Module zugreifen
module.exports = {
  /** @type {import('electron').BrowserWindow | null} */
  mainWindow: null,
  /** @type {import('electron').Tray | null} */
  tray: null,
  /** true, sobald die App wirklich beendet wird (nicht nur in den Infobereich) */
  isQuitting: false,
};
