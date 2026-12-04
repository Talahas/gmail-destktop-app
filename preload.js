// Läuft vor den Seitenskripten. Stellt eine kleine Brücke zur App bereit:
// - Klick auf eine Gmail-Benachrichtigung holt das Fenster aus dem Infobereich
// - Knöpfe auf der Anmeldeseite (login.html)
const { contextBridge, ipcRenderer, webFrame } = require('electron');

contextBridge.exposeInMainWorld('postfachApp', {
  showMenu: (items, x, y) => {
    const z = webFrame.getZoomFactor();
    return ipcRenderer.invoke('postfach:menu', { items, x: x * z, y: y * z });
  },
  show: () => ipcRenderer.send('postfach:show'),
  startLogin: () => ipcRenderer.send('postfach:start-login'),
  cancelLogin: () => ipcRenderer.send('postfach:cancel-login'),
  finishLogin: () => ipcRenderer.send('postfach:finish-login'),
});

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

try {
  if (typeof contextBridge.executeInMainWorld === 'function') {
    contextBridge.executeInMainWorld({ func: patchNotifications });
  } else {
    webFrame.executeJavaScript(`(${patchNotifications.toString()})()`).catch(() => {});
  }
} catch (e) {
  webFrame.executeJavaScript(`(${patchNotifications.toString()})()`).catch(() => {});
}

// Menü-Brücke: Läuft in der Gmail-Seite und zeigt Gmails eigene Web-Menüs als echte
// Windows-Menüs an. Außerdem öffnet ein Rechtsklick auf Einträge, die nur einen
// ⋮-Knopf haben (z. B. Labels in der Seitenleiste), direkt deren Menü.
function postfachMenuBridge() {
  if (window.__postfachMenuBridge) return;
  window.__postfachMenuBridge = true;

  const ITEM_ROLES = ['menuitem', 'menuitemcheckbox', 'menuitemradio'];
  const hiddenMenus = new Map(); // Menü → ursprüngliche Stilwerte
  let busy = false;

  const isShown = (el) => {
    if (!el || !el.isConnected) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const visibleMenus = () => Array.from(document.querySelectorAll('[role="menu"]')).filter(isShown);
  const isPlain = (menu) =>
    !menu.querySelector('input, textarea, select, table, [contenteditable="true"], [role="grid"], [role="listbox"], [role="textbox"], [role="slider"]') &&
    !!menu.querySelector('[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]');

  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const isChecked = (el) => el.getAttribute('aria-checked') === 'true' ||
    el.getAttribute('aria-selected') === 'true' ||
    Array.from(el.classList).some((c) => /-KO$/.test(c)); // Gmail-Klasse für ausgewählte Einträge

  // Einträge eines Menüs in Reihenfolge auslesen (Einträge, Trenner, Überschriften)
  function collect(menu) {
    const items = [];
    const elements = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (!isShown(ch)) continue;
        const role = ch.getAttribute('role');
        if (ITEM_ROLES.includes(role)) {
          const label = clean(ch.innerText || ch.textContent);
          if (!label) continue;
          items.push({
            type: role === 'menuitemcheckbox' ? 'checkbox' : role === 'menuitemradio' ? 'radio' : 'normal',
            label,
            checked: isChecked(ch),
            disabled: ch.getAttribute('aria-disabled') === 'true',
            submenu: /^(true|menu)$/.test(ch.getAttribute('aria-haspopup') || ''),
            idx: elements.length,
          });
          elements.push(ch);
        } else if (role === 'separator') {
          items.push({ type: 'separator' });
        } else if (role === 'menu') {
          // verschachteltes Untermenü – wird separat behandelt
        } else if (!ch.querySelector('[role^="menuitem"]')) {
          const text = clean(ch.innerText);
          if (text && text.length < 60) items.push({ type: 'header', label: text });
          else if (!text && ch.getBoundingClientRect().height <= 12) items.push({ type: 'separator' });
        } else {
          walk(ch);
        }
      }
    };
    walk(menu);
    // Haken-Einträge ohne Rolle (normal + markiert) als Checkbox anzeigen
    for (const it of items) if (it.type === 'normal' && it.checked) it.type = 'checkbox';
    return { items, elements };
  }

  function hide(menu) {
    if (hiddenMenus.has(menu)) return;
    hiddenMenus.set(menu, [menu.style.getPropertyValue('opacity'), menu.style.getPropertyPriority('opacity'),
      menu.style.getPropertyValue('pointer-events'), menu.style.getPropertyPriority('pointer-events')]);
    menu.style.setProperty('opacity', '0', 'important');
    menu.style.setProperty('pointer-events', 'none', 'important');
  }
  function restore(menu) {
    const prev = hiddenMenus.get(menu);
    if (!prev) return;
    hiddenMenus.delete(menu);
    if (prev[0]) menu.style.setProperty('opacity', prev[0], prev[1]); else menu.style.removeProperty('opacity');
    if (prev[2]) menu.style.setProperty('pointer-events', prev[2], prev[3]); else menu.style.removeProperty('pointer-events');
  }
  // Versteckte Menüs wieder normal machen, sobald Gmail sie geschlossen hat
  setInterval(() => { for (const m of Array.from(hiddenMenus.keys())) if (!isShown(m)) restore(m); }, 400);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitForNewMenu(before, timeout = 800) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const m = visibleMenus().find((x) => !before.has(x));
      if (m) return m;
      await sleep(25);
    }
    return null;
  }

  function fire(el, types, x, y, button = 0) {
    const r = el.getBoundingClientRect();
    const cx = x !== undefined ? x : r.left + r.width / 2;
    const cy = y !== undefined ? y : r.top + r.height / 2;
    for (const t of types) {
      const init = {
        bubbles: !/enter|leave/.test(t), cancelable: true, view: window, clientX: cx, clientY: cy,
        button, buttons: /down/.test(t) ? (button === 2 ? 2 : 1) : 0,
      };
      const Ctor = t.startsWith('pointer') ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ctor(t, init));
    }
  }
  const activate = (el) => fire(el, ['pointerover', 'mouseover', 'pointerenter', 'mouseenter', 'mousemove',
    'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);

  function closeWebMenu(menu) {
    const esc = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
    Object.defineProperty(esc, 'keyCode', { get: () => 27 });
    Object.defineProperty(esc, 'which', { get: () => 27 });
    (document.activeElement || document.body).dispatchEvent(esc);
    setTimeout(() => {
      if (isShown(menu)) fire(document.documentElement, ['mousedown', 'mouseup'], 1, 1);
    }, 120);
  }

  // Während auf ein Menü gewartet wird, blendet ein CSS-Regel (von main.js eingefügt)
  // neu erscheinende Gmail-Menüs sofort unsichtbar aus – so flackert nichts auf.
  let expectTimer = null;
  function beginExpect() {
    for (const m of visibleMenus()) m.setAttribute('data-postfach-keep', '');
    document.documentElement.setAttribute('data-postfach-expect', '');
    clearTimeout(expectTimer);
    expectTimer = setTimeout(endExpect, 1500); // Sicherheitsnetz
  }
  function endExpect() {
    clearTimeout(expectTimer);
    document.documentElement.removeAttribute('data-postfach-expect');
    for (const m of document.querySelectorAll('[data-postfach-keep]')) m.removeAttribute('data-postfach-keep');
  }

  // Zeigt ein (bereits geöffnetes) Gmail-Menü als natives Menü an
  async function bridge(menu, x, y, reopen) {
    if (!isPlain(menu)) { endExpect(); return false; } // Suchfeld/Farbauswahl o. Ä. → Web-Menü zeigen
    const { items, elements } = collect(menu);
    if (!items.some((i) => i.idx !== undefined)) { endExpect(); return false; }
    hide(menu);
    endExpect();
    let choice = null;
    try {
      choice = await window.postfachApp.showMenu(items, x, y);
    } catch (e) {
      restore(menu);
      return false;
    }
    if (choice === null || choice === undefined || !elements[choice]) {
      closeWebMenu(menu);
      return true;
    }
    const picked = items.find((i) => i.idx === choice);
    let target = elements[choice];
    // Hat Gmail das Menü in der Zwischenzeit geschlossen? Dann neu öffnen und Eintrag per Text suchen
    if (!isShown(menu) || !target.isConnected) {
      const before = new Set(visibleMenus());
      beginExpect();
      reopen && reopen();
      const again = await waitForNewMenu(before);
      if (!again) { endExpect(); return true; }
      hide(again);
      endExpect();
      menu = again;
      target = collect(again).elements.find((el) => clean(el.innerText || el.textContent) === picked.label);
      if (!target) { closeWebMenu(again); return true; }
    }
    const before = new Set(visibleMenus());
    if (picked.submenu) beginExpect();
    activate(target);
    if (picked.submenu) {
      const sub = await waitForNewMenu(before, 600);
      if (sub) {
        const bridged = await bridge(sub, x + 12, y + 12, null);
        if (!bridged) restore(menu); // Web-Untermenü (z. B. Farbauswahl) sichtbar lassen
      } else {
        endExpect();
      }
    }
    return true;
  }

  // ---- ⋮-Knöpfe in der Seitenleiste ausblenden (geht jetzt per Rechtsklick) -----
  // Unsichtbar und nicht anklickbar, aber im Layout belassen, damit Gmail seine Menüs
  // weiterhin richtig positioniert, wenn sie per Rechtsklick geöffnet werden.
  function rowHasSingleButton(btn, nav) {
    let n = btn.parentElement;
    for (let i = 0; i < 6 && n && n !== nav; i++, n = n.parentElement) {
      const btns = n.querySelectorAll('[aria-haspopup="true"], [aria-haspopup="menu"]');
      if (btns.length > 1) return false;
      if (n.querySelector('a[href]')) return true;
    }
    return false;
  }
  function hideOptionDots() {
    for (const nav of document.querySelectorAll('[role="navigation"]')) {
      for (const b of nav.querySelectorAll('[aria-haspopup="true"], [aria-haspopup="menu"]')) {
        if (b.dataset.postfachDots) continue;
        if (b.matches('a[href]') || /[\p{L}\p{N}]/u.test(clean(b.innerText))) continue; // Knöpfe mit Text bleiben
        const r = b.getBoundingClientRect();
        if (r.width > 48 || r.height > 48) continue;
        if (!rowHasSingleButton(b, nav)) continue;
        b.dataset.postfachDots = '1';
        b.style.setProperty('opacity', '0', 'important');
        b.style.setProperty('pointer-events', 'none', 'important');
      }
    }
  }
  hideOptionDots();
  setInterval(hideOptionDots, 1500);

  // ---- Rechtsklick ----------------------------------------------------------
  // ⋮-Knopf zum angeklickten Eintrag finden (nur in der Seitenleiste)
  function findOptionsButton(target) {
    const nav = target.closest && target.closest('[role="navigation"]');
    if (!nav) return null;
    let n = target;
    for (let i = 0; i < 8 && n && n !== nav; i++, n = n.parentElement) {
      const btns = n.querySelectorAll('[aria-haspopup="true"], [aria-haspopup="menu"]');
      if (btns.length === 1) return btns[0];
      if (btns.length > 1) return null; // zu weit nach oben gelaufen
    }
    return null;
  }

  window.addEventListener('contextmenu', (e) => {
    if (busy || !e.isTrusted) return;
    const x = e.clientX;
    const y = e.clientY;
    const before = new Set(visibleMenus());
    const btn = findOptionsButton(e.target);
    if (btn) {
      // Seitenleiste: Rechtsklick öffnet das Menü des ⋮-Knopfs
      e.preventDefault();
      busy = true;
      beginExpect();
      const open = () => activate(btn);
      open();
      waitForNewMenu(before, 600)
        .then(async (menu) => { if (menu) await bridge(menu, x, y, open); })
        .finally(() => { endExpect(); busy = false; });
      return;
    }
    // Gmail zeigt eventuell ein eigenes Kontextmenü (z. B. auf einer Mail) → als natives Menü
    const target = e.target;
    beginExpect(); // vor Gmails eigenem Handler, damit dessen Menü gar nicht erst sichtbar wird
    setTimeout(() => {
      if (!e.defaultPrevented || busy) { endExpect(); return; }
      busy = true;
      waitForNewMenu(before, 500)
        .then(async (menu) => { if (menu) await bridge(menu, x, y, () => fire(target, ['contextmenu'], x, y, 2)); })
        .finally(() => { endExpect(); busy = false; });
    }, 0);
  }, true);

  // ---- Linksklick auf Menü-Knöpfe (⋮, „Mehr“ …) -----------------------------
  let pressBefore = null;
  let pressButton = null;
  window.addEventListener('pointerdown', (e) => {
    if (busy || !e.isTrusted || e.button !== 0) { pressButton = null; return; }
    pressButton = e.target.closest && e.target.closest('[aria-haspopup="true"], [aria-haspopup="menu"]');
    if (pressButton && pressButton.closest('[role="menu"]')) pressButton = null; // Untermenü-Einträge nicht
    pressBefore = new Set(visibleMenus());
    if (pressButton) beginExpect();
  }, true);
  window.addEventListener('click', (e) => {
    if (busy || !e.isTrusted || !pressButton) return;
    const btn = pressButton;
    const before = pressBefore || new Set();
    pressButton = null;
    busy = true;
    waitForNewMenu(before, 600).then(async (menu) => {
      if (menu) {
        const r = btn.getBoundingClientRect();
        await bridge(menu, r.left, r.bottom + 2, () => activate(btn));
      }
    }).finally(() => { endExpect(); busy = false; });
  }, true);
}

if (location.hostname === 'mail.google.com') {
  try {
    if (typeof contextBridge.executeInMainWorld === 'function') {
      contextBridge.executeInMainWorld({ func: postfachMenuBridge });
    } else {
      webFrame.executeJavaScript(`(${postfachMenuBridge.toString()})()`).catch(() => {});
    }
  } catch (e) {
    webFrame.executeJavaScript(`(${postfachMenuBridge.toString()})()`).catch(() => {});
  }
}
