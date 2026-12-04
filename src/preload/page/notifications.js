// Läuft in der Gmail-Seite (Hauptwelt). Wird per contextBridge.executeInMainWorld
// eingeschleust – die Funktion muss in sich geschlossen sein (keine Verweise nach außen).
// Klick auf eine Gmail-Benachrichtigung holt Postfach aus dem Infobereich nach vorne.
function patchNotifications() {
  if (window.__postfachPatched || typeof window.Notification !== 'function') return;
  window.__postfachPatched = true;
  const Native = window.Notification;
  function PostfachNotification(title, options) {
    const n = new Native(title, options);
    n.addEventListener('click', () => {
      try { window.postfachApp && window.postfachApp.show(); } catch (e) { /* egal */ }
    });
    return n;
  }
  PostfachNotification.prototype = Native.prototype;
  Object.defineProperty(PostfachNotification, 'permission', { get: () => Native.permission });
  PostfachNotification.requestPermission = Native.requestPermission.bind(Native);
  if ('maxActions' in Native) {
    Object.defineProperty(PostfachNotification, 'maxActions', { get: () => Native.maxActions });
  }
  window.Notification = PostfachNotification;
}

module.exports = { patchNotifications };
