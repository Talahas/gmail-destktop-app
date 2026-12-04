// Welche Google-Seiten sind eine aktive Anmeldung, und wo startet das Anmeldefenster?

const DEFAULT_LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?service=mail&continue=' +
  encodeURIComponent('https://mail.google.com/mail/u/0/');

// Seiten, auf denen man sich aktiv anmelden muss (nicht die stillen Hintergrund-Prüfungen)
function isInteractiveLogin(raw) {
  let u;
  try { u = new URL(raw); } catch (e) { return false; }
  if (u.hostname !== 'accounts.google.com') return false;
  if (u.searchParams.get('passive')) return false;
  return /^\/(v\d+\/signin|signin(?!\/oauth\/iframe)|ServiceLogin|AccountChooser|InteractiveLogin|AddSession|speedbump)/i
    .test(u.pathname);
}
function isLogout(raw) {
  try {
    const u = new URL(raw);
    return u.hostname === 'accounts.google.com' && /^\/logout/i.test(u.pathname);
  } catch (e) { return false; }
}

// Start-URL für das Anmeldefenster: das ursprüngliche Ziel behalten, wenn es zu Gmail führt
function loginStartUrl(raw) {
  try {
    const u = new URL(raw);
    const cont = u.searchParams.get('continue') || '';
    if (isInteractiveLogin(raw) && cont.startsWith('https://mail.google.com/')) return raw;
  } catch (e) { /* Standard verwenden */ }
  return DEFAULT_LOGIN_URL;
}

module.exports = { DEFAULT_LOGIN_URL, isInteractiveLogin, isLogout, loginStartUrl };
