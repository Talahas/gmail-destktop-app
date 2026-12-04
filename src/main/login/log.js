// Protokoll des Anmeldevorgangs (%APPDATA%\Postfach\anmeldung.log) für die Fehlersuche
const fs = require('fs');

let logFile = null;
function setLogFile(file) {
  logFile = file;
  try { fs.writeFileSync(file, ''); } catch (e) { /* egal */ }
}
function log(...parts) {
  const line = `${new Date().toISOString()} ${parts.join(' ')}\n`;
  if (logFile) { try { fs.appendFileSync(logFile, line); } catch (e) { /* egal */ } }
}

module.exports = { setLogFile, log };
