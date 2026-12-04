// Anmelde-Cookies aus dem Edge-Profil in die Sitzung von Postfach übernehmen

const isGoogleDomain = (d) => /(^|\.)(google\.[a-z.]+|youtube\.com|googleusercontent\.com)$/i.test(d.replace(/^\./, ''));

function toElectronCookie(c) {
  if (c.partitionKey) return null; // partitionierte Drittanbieter-Cookies auslassen
  const host = c.domain.replace(/^\./, '');
  const out = {
    url: `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`,
    name: c.name,
    value: c.value,
    path: c.path || '/',
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    sameSite: { Strict: 'strict', Lax: 'lax', None: 'no_restriction' }[c.sameSite] || 'unspecified',
  };
  if (c.domain.startsWith('.')) out.domain = c.domain; // ohne Punkt = nur dieser Host
  if (!c.session && c.expires > 0) out.expirationDate = c.expires;
  return out;
}

async function copyCookies(cdp, ses) {
  const { cookies } = await cdp.send('Storage.getCookies');
  const google = cookies.filter((c) => isGoogleDomain(c.domain));
  if (!google.some((c) => /^(__Secure-\dPSID|SID)$/.test(c.name))) {
    throw new Error('Keine Anmelde-Cookies gefunden');
  }
  // alte Google-Cookies der App entfernen, damit nichts Veraltetes übrig bleibt
  for (const c of await ses.cookies.get({})) {
    if (isGoogleDomain(c.domain || '')) {
      const host = (c.domain || '').replace(/^\./, '');
      await ses.cookies.remove(`${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`, c.name).catch(() => {});
    }
  }
  let ok = 0;
  for (const c of google) {
    const e = toElectronCookie(c);
    if (!e) continue;
    try { await ses.cookies.set(e); ok++; } catch (err) { /* einzelne Cookies dürfen fehlen */ }
  }
  await ses.cookies.flushStore();
  return ok;
}

module.exports = { copyCookies, isGoogleDomain };
