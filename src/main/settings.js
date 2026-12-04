// Einstellungen (Fenstergröße, Zoom, Verhalten) in %APPDATA%\Postfach\settings.json
const { app } = require('electron');
const path = require('path');
const fs = require('fs');

const defaults = {
  bounds: { width: 1280, height: 860 },
  maximized: false,
  appWindowBounds: { width: 1200, height: 820 },
  appWindowMaximized: false,
  zoom: 1,
  closeToTray: true,
  trayHintShown: false,
};

// Ein festes Objekt, das beim Laden befüllt wird – andere Module halten die Referenz
const settings = { ...defaults };
const file = () => path.join(app.getPath('userData'), 'settings.json');

function load() {
  let stored = {};
  try { stored = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch (e) { /* noch keine Datei */ }
  for (const k of Object.keys(settings)) delete settings[k];
  Object.assign(settings, defaults, stored);
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.writeFileSync(file(), JSON.stringify(settings, null, 2)); } catch (e) { /* egal */ }
  }, 300);
}

module.exports = { settings, load, save };
