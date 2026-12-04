// Hilfsfunktionen, die in der Gmail-Seite laufen (window.__postfachCompose).
// Werden vor jedem Ausfüllen eines Entwurfs neu eingeschleust; die Funktion muss deshalb
// in sich geschlossen sein (keine Verweise auf andere Module).
function installComposeHelpers() {
  const vis = (el) => !!el && el.getClientRects().length > 0;
  const root = document.documentElement;
  const pf = window.__postfachCompose = window.__postfachCompose || {};
  pf.vis = vis;
  pf.subjects = () => Array.from(document.querySelectorAll('input[name="subjectbox"]'));
  pf.reveal = () => {
    root.removeAttribute('data-postfach-composing');
    document.querySelectorAll('[data-postfach-keep-compose]').forEach((e) => e.removeAttribute('data-postfach-keep-compose'));
    // Adressvorschläge erst wieder zulassen, wenn sie sich geschlossen haben
    const top = pf.sugTop;
    if (top) {
      pf.sugTop = null;
      setTimeout(() => {
        if (pf.sugPrev) top.style.setProperty('visibility', pf.sugPrev); else top.style.removeProperty('visibility');
      }, 400);
    }
  };
  // Gmails Adressvorschläge (eigene Liste außerhalb des Entwurfs) während des Ausfüllens verstecken
  pf.hideSuggest = () => {
    if (pf.sugTop) return;
    const f = pf.toInput && pf.toInput();
    const ul = (f && document.getElementById(f.getAttribute('aria-owns') || '')) ||
      document.querySelector('ul[peoplekit-id="rymPhb"]');
    if (!ul) return;
    let top = ul;
    while (top.parentElement && top.parentElement !== document.body) top = top.parentElement;
    if (!top.parentElement || (pf.box() && top.contains(pf.box()))) return; // nie den Entwurf selbst
    pf.sugTop = top;
    pf.sugPrev = top.style.getPropertyValue('visibility');
    top.style.setProperty('visibility', 'hidden', 'important');
  };
  pf.box = () => {
    const s = pf.subj;
    return s ? (s.closest('[role="dialog"]') || s.closest('.AD') || s.closest('table') || s.form || document.body) : null;
  };
  pf.lower = (t) => String(t || '').toLowerCase();
  pf.has = (addr) => {
    const box = pf.box();
    if (!box) return false;
    const a = pf.lower(addr);
    if (Array.from(box.querySelectorAll('[email], [data-hovercard-id]')).some((e) => pf.lower(e.getAttribute('email') || e.getAttribute('data-hovercard-id')) === a)) return true;
    return Array.from(box.querySelectorAll('input, textarea')).some((i) => i !== pf.subj && pf.lower(i.value).includes(a)) ||
      pf.lower(box.innerText).includes(a);
  };
  // „An“-Feld (in Gmail eingeklappt hinter der Zeile „Empfänger“, solange es nicht aktiv ist)
  pf.toInput = () => {
    const box = pf.box();
    return box && (box.querySelector('input[peoplekit-id="BbVjBd"]') ||
      box.querySelector('[name="to"] input') ||
      box.querySelector('input[aria-label*="„An“"], input[aria-label*="To recipients"], textarea[name="to"]'));
  };
  pf.recipientField = pf.toInput;
  const center = (el, maxX) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + (maxX ? Math.min(maxX, r.width / 2) : r.width / 2), y: r.top + r.height / 2 };
  };
  pf.toState = () => {
    const f = pf.toInput();
    const box = pf.box();
    const sum = box && box.querySelector('.aoD.hl');
    const target = f && f.getClientRects().length && f.getBoundingClientRect().width >= 8
      ? f : (f && (f.closest('td') || f.closest('[name="to"]')));
    const br = box ? box.getBoundingClientRect() : null;
    const a = document.activeElement;
    return {
      found: !!f,
      focused: !!f && a === f,
      visible: !!f && f.getClientRects().length > 0,
      summary: sum && sum.getClientRects().length ? center(sum, 80) : null,
      cell: target && target.getClientRects().length ? center(target, 40) : null,
      boxRect: br ? [Math.round(br.left), Math.round(br.top), Math.round(br.width), Math.round(br.height)].join(',') : '',
      active: a ? (a.tagName + '.' + (a.getAttribute('aria-label') || a.className || '')).slice(0, 60) : '',
    };
  };
  pf.body = () => { const box = pf.box(); return box && (box.querySelector('[g_editable="true"]') || box.querySelector('div[contenteditable="true"][role="textbox"]')); };
  pf.focusIs = (el) => document.activeElement === el;
  pf.inRecipients = () => {
    const a = document.activeElement; const box = pf.box();
    return !!a && !!box && box.contains(a) && a !== pf.subj && a !== pf.body() && /INPUT|TEXTAREA/.test(a.tagName);
  };
  return true;
}

module.exports = { COMPOSE_HELPERS: `(${installComposeHelpers.toString()})()` };
