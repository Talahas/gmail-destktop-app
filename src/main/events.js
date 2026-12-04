// Ereignis-Kanal zwischen den Modulen – vermeidet gegenseitige Abhängigkeiten.
//
//   'login:needed'   (url)     Gmail will eine Anmeldung → Anmeldefenster öffnen
//   'login:done'               Anmeldung übernommen
//   'mailto:open'    (mailto)  Neue Mail aus einem E-Mail-Link
//   'window:created'           Hauptfenster neu erstellt
const { EventEmitter } = require('events');

module.exports = new EventEmitter();
