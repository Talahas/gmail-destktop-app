// Feste Werte und Pfade der App
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const IS_WIN = process.platform === 'win32';

module.exports = {
  APP_ID: 'de.postfach.gmail',
  HOME_URL: 'https://mail.google.com/mail/u/0/',
  COMPOSE_URL: 'https://mail.google.com/mail/u/0/#inbox?compose=new',
  PARTITION: 'persist:postfach',
  ACCEPT_LANGUAGES: 'de-DE,de;q=0.9,en;q=0.8',
  IS_WIN,
  // Die portable Einzeldatei entpackt sich bei jedem Start in einen Temp-Ordner.
  // Verknüpfungen, Mailprogramm-Eintrag und Autostart müssen auf die echte .exe zeigen.
  APP_EXE: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath,
  paths: {
    assets: path.join(ROOT, 'assets'),
    pages: path.join(ROOT, 'src', 'pages'),
    // wird von esbuild aus src/preload/ gebündelt (npm run build)
    preload: path.join(ROOT, 'out', 'preload.js'),
  },
};
