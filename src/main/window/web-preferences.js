// Gemeinsame Einstellungen für alle Fenster, in denen Gmail läuft
const { PARTITION, paths } = require('../config');

function gmailWebPreferences(extra = {}) {
  return {
    partition: PARTITION,
    preload: paths.preload,
    contextIsolation: true,
    sandbox: true,
    spellcheck: true,
    ...extra,
  };
}

module.exports = { gmailWebPreferences };
