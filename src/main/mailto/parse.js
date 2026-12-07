// mailto:-Links auswerten

// base: Gmail des gewünschten Kontos, z. B. https://mail.google.com/mail/u/1/
function mailtoToGmail(mailto, base = 'https://mail.google.com/mail/') {
  return `${base}?extsrc=mailto&url=${encodeURIComponent(mailto)}`;
}

// mailto:-Link zerlegen (Empfänger, Betreff, Text, Cc, Bcc)
function parseMailto(mailto) {
  const out = { to: [], cc: [], bcc: [], subject: '', body: '' };
  const raw = String(mailto).replace(/^mailto:/i, '');
  const q = raw.indexOf('?');
  const dec = (t) => { try { return decodeURIComponent(t.replace(/\+/g, '%2B')); } catch (e) { return t; } };
  const addrs = (t) => dec(t).split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  out.to.push(...addrs(q >= 0 ? raw.slice(0, q) : raw));
  if (q >= 0) {
    for (const part of raw.slice(q + 1).split('&')) {
      const [k, ...v] = part.split('=');
      const val = v.join('=');
      const key = dec(k).toLowerCase();
      if (key === 'to' || key === 'cc' || key === 'bcc') out[key].push(...addrs(val));
      else if (key === 'subject') out.subject = dec(val);
      else if (key === 'body') out.body = dec(val);
    }
  }
  return out;
}

function findMailto(argv) {
  return argv.find((a) => typeof a === 'string' && a.toLowerCase().startsWith('mailto:'));
}

module.exports = { mailtoToGmail, parseMailto, findMailto };
