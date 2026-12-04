// Welche Adressen bleiben in der App, welche gehen in den normalen Browser?
const { shell } = require('electron');

function parseUrl(u) {
  try { return new URL(u); } catch (e) { return null; }
}
function hostIs(url, ...domains) {
  return domains.some((d) => url.hostname === d || url.hostname.endsWith('.' + d));
}
// Google leitet Links in Mails über google.com/url?q=… – das echte Ziel herausziehen
function unwrapGoogleRedirect(raw) {
  const u = parseUrl(raw);
  if (u && hostIs(u, 'google.com', 'google.de') && u.pathname === '/url') {
    return u.searchParams.get('q') || u.searchParams.get('url') || raw;
  }
  return raw;
}
// Seiten, die zum Anmelden/Benutzen von Gmail im App-Fenster bleiben dürfen
function isInternal(raw) {
  const u = parseUrl(raw);
  if (!u) return false;
  if (u.protocol === 'file:' || u.protocol === 'about:') return true;
  if (u.protocol !== 'https:') return false;
  if (hostIs(u, 'mail.google.com', 'accounts.google.com', 'accounts.youtube.com',
    'myaccount.google.com', 'gds.google.com', 'ogs.google.com', 'contacts.google.com')) return true;
  // Anmelde- und Einwilligungsseiten auf google.com / google.de
  if (hostIs(u, 'google.com', 'google.de') &&
      /^\/(accounts|signin|ServiceLogin|sorry|setgmail|intl)/i.test(u.pathname)) return true;
  return false;
}
// Google Kalender (auch die alte Adresse google.com/calendar) öffnet im Kalender-Fenster
function isCalendar(raw) {
  const u = parseUrl(raw);
  if (!u || u.protocol !== 'https:') return false;
  if (hostIs(u, 'calendar.google.com')) return true;
  return hostIs(u, 'google.com') && /^\/calendar(\/|$)/i.test(u.pathname);
}
function openExternal(raw) {
  const target = unwrapGoogleRedirect(raw);
  const u = parseUrl(target);
  if (u && ['http:', 'https:', 'mailto:', 'tel:'].includes(u.protocol)) {
    shell.openExternal(target);
  }
}

module.exports = {
  parseUrl, hostIs, unwrapGoogleRedirect, isInternal, isCalendar, openExternal,
};
