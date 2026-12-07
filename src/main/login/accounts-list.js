// Welche Google-Konten sind in der Sitzung von Postfach angemeldet?
// Dieselbe Abfrage nutzt Chrome selbst für seine Kontoliste (accounts.google.com/ListAccounts).
// Antwort: ["gaia.l.a.r", [["gaia.l.a", 1, Name, E-Mail, Bild, …], …]] – Position = authuser-Nummer.
const { net } = require('electron');

const LIST_URL = 'https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard';

function parseListAccounts(text) {
  try {
    const data = JSON.parse(String(text).replace(/^\)\]\}'\s*/, ''));
    if (!Array.isArray(data) || data[0] !== 'gaia.l.a.r' || !Array.isArray(data[1])) return null;
    return data[1]
      .map((a, index) => ({ email: Array.isArray(a) ? a[3] : null, index, signedOut: Array.isArray(a) && !!a[14] }))
      .filter((a) => typeof a.email === 'string' && a.email.includes('@') && !a.signedOut);
  } catch (e) {
    return null;
  }
}

// Liste der angemeldeten Konten oder null, wenn die Abfrage nicht klappt
function listSignedInAccounts(ses) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => finish(null), 10000);
    try {
      const req = net.request({ url: LIST_URL, session: ses, useSessionCookies: true });
      let body = '';
      req.on('response', (res) => {
        res.on('data', (d) => { body += d.toString('utf8'); });
        res.on('end', () => finish(res.statusCode === 200 ? parseListAccounts(body) : null));
        res.on('error', () => finish(null));
      });
      req.on('error', () => finish(null));
      req.end();
    } catch (e) {
      finish(null);
    }
  });
}

module.exports = { listSignedInAccounts, parseListAccounts };
