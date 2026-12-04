// Eine in sich geschlossene Funktion in der Hauptwelt der Seite ausführen – vor den
// Skripten der Seite (executeInMainWorld), sonst ersatzweise per executeJavaScript.
const { contextBridge, webFrame } = require('electron');

function runInPage(func) {
  try {
    if (typeof contextBridge.executeInMainWorld === 'function') {
      contextBridge.executeInMainWorld({ func });
      return;
    }
  } catch (e) { /* Ersatzweg unten */ }
  webFrame.executeJavaScript(`(${func.toString()})()`).catch(() => {});
}

module.exports = { runInPage };
