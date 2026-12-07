// Neue Mail aus einem E-Mail-Link: im normalen Gmail-Posteingang das Entwurfsfenster
// öffnen und ausfüllen – mit echten Maus- und Tastatureingaben, so wie von Hand.
// Der Entwurf bleibt dabei unsichtbar (CSS in window/injected-css.js) und erscheint erst fertig.
const { parseMailto, mailtoToGmail } = require('./parse');
const { createPageDriver } = require('./page-driver');

const isGmail = (url) => url.startsWith('https://mail.google.com/mail/');

// Warten, bis Gmail (Posteingang) geladen ist
function waitForGmail(wc, homeUrl) {
  if (isGmail(wc.getURL())) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, 30000);
    const check = () => {
      if (isGmail(wc.getURL())) { clearTimeout(t); wc.off('did-navigate', check); resolve(); }
    };
    wc.on('did-navigate', check);
    check();
    if (!wc.isLoading() && !wc.getURL().startsWith('https://mail.google.com/')) wc.loadURL(homeUrl);
  });
}

// „Schreiben“-Knopf finden (bis zu 30 s, Gmail lädt evtl. noch)
async function findComposeButton(page) {
  for (let i = 0; i < 150; i++) {
    const btn = await page.js(`(() => {
      const b = Array.from(document.querySelectorAll('[gh="cm"]')).find(window.__postfachCompose.vis);
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (btn) return btn;
    await page.sleep(200);
  }
  return null;
}

// Neues Entwurfsfenster unsichtbar vorbereiten, „Schreiben“ einmal echt anklicken
async function openNewDraft(page, btn) {
  await page.js(`(() => {
    const pf = window.__postfachCompose;
    pf.before = new Set(pf.subjects());
    pf.subj = null;
    document.querySelectorAll('[role="dialog"], .AD').forEach((e) => e.setAttribute('data-postfach-keep-compose', ''));
    document.documentElement.setAttribute('data-postfach-composing', '');
    clearTimeout(pf.safety); pf.safety = setTimeout(pf.reveal, 10000);
  })()`);
  await page.click(btn, 0);
  for (let i = 0; i < 80; i++) { // bis zu 4 s
    const opened = await page.js(`(() => {
      const pf = window.__postfachCompose;
      pf.subj = pf.subjects().find((e) => !pf.before.has(e) && pf.vis(e)) || null;
      return !!pf.subj;
    })()`);
    if (opened) return true;
    await page.sleep(50);
  }
  return false;
}

// Empfänger: ins „An“-Feld, tippen, Tab – bei Bedarf bis zu dreimal
async function fillRecipients(wc, page, to) {
  const missingTo = () => page.js(`(${JSON.stringify(to)}).filter((a) => !window.__postfachCompose.has(a))`);
  for (let attempt = 0; attempt < 3; attempt++) {
    const missing = attempt === 0 ? to : await missingTo();
    if (!missing.length) break;
    if (!(await page.focusTo())) continue;
    await page.js('window.__postfachCompose.hideSuggest()');
    await wc.insertText(missing.join(', '));
    await page.sleep(120);
    await page.key('Tab'); // Adresse übernehmen, Cursor geht weiter zum Betreff
    await page.sleep(250);
    page.log(`Empfänger getippt (Durchgang ${attempt + 1}), fehlt noch: ${JSON.stringify(await missingTo())}`);
  }
}

async function fillSubjectAndBody(wc, page, d) {
  if (d.subject) {
    await page.js('window.__postfachCompose.subj.focus()');
    await wc.insertText(d.subject);
  }
  if (!d.body) return;
  const hasBody = await page.js('(() => { const b = window.__postfachCompose.body(); if (b) b.focus(); return !!b; })()');
  if (!hasBody) return;
  const lines = d.body.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (i) await page.js("document.execCommand('insertLineBreak')");
    if (lines[i]) await wc.insertText(lines[i]);
  }
}

// Cursor dorthin, wo man als Nächstes schreibt (nicht ins „An“-Feld → keine Vorschläge)
async function placeCursor(page, d) {
  const toSubject = JSON.stringify(!d.subject);
  const next = `((${toSubject} || !pf.body()) ? pf.subj : pf.body())`;
  await page.js(`(() => { const pf = window.__postfachCompose; ${next}.focus(); })()`);
  await page.sleep(120);
  await page.js(`(() => { const pf = window.__postfachCompose; if (pf.inRecipients()) ${next}.focus(); })()`);
}

// homeUrl: Posteingang des Kontos, base: …/mail/u/N/ (für Gmails eigene Entwurfsansicht)
async function composeFromMailto(wc, mailto, homeUrl, base) {
  const d = parseMailto(mailto);
  // Cc/Bcc kann das Ausfüllen nicht zuverlässig → Gmails eigene Entwurfsansicht
  if (d.cc.length || d.bcc.length) { wc.loadURL(mailtoToGmail(mailto, base)); return; }

  const page = createPageDriver(wc);
  let revealed = false;
  const reveal = async () => {
    if (revealed) return;
    revealed = true;
    await page.js('window.__postfachCompose && window.__postfachCompose.reveal()').catch(() => {});
  };

  try {
    await waitForGmail(wc, homeUrl);
    await page.installHelpers();
    const btn = await findComposeButton(page);
    if (!btn) { wc.loadURL(mailtoToGmail(mailto, base)); return; }

    if (!(await openNewDraft(page, btn))) { page.log('Kein neues Entwurfsfenster gefunden'); return; }
    page.log(`Entwurfsfenster offen, Empfänger: ${d.to.join(', ')}`);

    if (d.to.length) await fillRecipients(wc, page, d.to);
    await fillSubjectAndBody(wc, page, d);
    await placeCursor(page, d);
  } catch (e) {
    // Notlösung: Gmails eigene Entwurfsansicht
    if (!revealed && !wc.isDestroyed()) wc.loadURL(mailtoToGmail(mailto, base));
  } finally {
    await reveal();
  }
}

module.exports = { composeFromMailto };
