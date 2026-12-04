// Läuft in der Gmail-Seite (Hauptwelt). Wird per contextBridge.executeInMainWorld
// eingeschleust – die Funktion muss in sich geschlossen sein (keine Verweise nach außen).
// Ein geöffnetes Gmail-Menü als natives Windows-Menü anzeigen und die Auswahl in Gmail
// ausführen. Braucht window.__postfachMenu aus menu-dom.js.
function installMenuBridge() {
  const ns = window.__postfachMenu;
  if (!ns || ns.bridge) return;
  const {
    isShown, visibleMenus, isPlain, clean, collect, hide, restore, waitForNewMenu, activate, closeWebMenu,
  } = ns;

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

  Object.assign(ns, { beginExpect, endExpect, bridge });
}

module.exports = { installMenuBridge };
