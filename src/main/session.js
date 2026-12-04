// Browser-Sitzung von Gmail: Kennung, Rechtschreibung, Berechtigungen, Downloads
const { session, shell, Notification } = require('electron');
const path = require('path');
const { PARTITION, ACCEPT_LANGUAGES, paths } = require('./config');
const { currentUserAgent } = require('./user-agent');

const ALLOWED_PERMISSIONS = new Set([
  'notifications', 'clipboard-read', 'clipboard-sanitized-write',
  'media', 'fullscreen', 'display-capture', 'idle-detection',
]);

const gmailSession = () => session.fromPartition(PARTITION);

function setupSession() {
  const ses = gmailSession();
  ses.setUserAgent(currentUserAgent(), ACCEPT_LANGUAGES);
  try { ses.setSpellCheckerLanguages(['de-DE', 'en-US']); } catch (e) { /* Windows nutzt eigene Rechtschreibprüfung */ }

  ses.setPermissionRequestHandler((_wc, permission, cb) => cb(ALLOWED_PERMISSIONS.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));

  ses.on('will-download', (_e, item) => {
    item.once('done', (_ev, state) => {
      if (state !== 'completed' || !Notification.isSupported()) return;
      const file = item.getSavePath();
      const n = new Notification({
        title: 'Download abgeschlossen',
        body: path.basename(file),
        icon: path.join(paths.assets, 'icon.png'),
      });
      n.on('click', () => shell.showItemInFolder(file));
      n.show();
    });
  });
}

// Nach der Anmeldung über Edge: als derselbe Browser auftreten
function useUserAgent(ua) {
  gmailSession().setUserAgent(ua, ACCEPT_LANGUAGES);
}

module.exports = { setupSession, gmailSession, useUserAgent };
