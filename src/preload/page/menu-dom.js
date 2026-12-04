// Läuft in der Gmail-Seite (Hauptwelt). Wird per contextBridge.executeInMainWorld
// eingeschleust – die Funktion muss in sich geschlossen sein (keine Verweise nach außen).
// Bausteine der Menü-Brücke: Gmail-Menüs finden, auslesen, verstecken, Klicks auslösen.
// Stellt sie unter window.__postfachMenu für menu-bridge.js und menu-triggers.js bereit.
function installMenuDom() {
  if (window.__postfachMenu) return;
  const ITEM_ROLES = ['menuitem', 'menuitemcheckbox', 'menuitemradio'];
  const hiddenMenus = new Map(); // Menü → ursprüngliche Stilwerte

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

  window.__postfachMenu = {
    isShown, visibleMenus, isPlain, clean, collect, hide, restore,
    sleep, waitForNewMenu, fire, activate, closeWebMenu,
  };
}

module.exports = { installMenuDom };
