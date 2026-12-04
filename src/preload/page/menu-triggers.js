// Läuft in der Gmail-Seite (Hauptwelt). Wird per contextBridge.executeInMainWorld
// eingeschleust – die Funktion muss in sich geschlossen sein (keine Verweise nach außen).
// Wann wird ein Gmail-Menü zum Windows-Menü? Bei Rechtsklick (auch auf Labels in der
// Seitenleiste, die sonst nur einen ⋮-Knopf haben) und bei Klick auf Menü-Knöpfe.
// Braucht window.__postfachMenu aus menu-dom.js und menu-bridge.js.
function installMenuTriggers() {
  const ns = window.__postfachMenu;
  if (!ns || ns.triggersInstalled) return;
  ns.triggersInstalled = true;
  const { visibleMenus, waitForNewMenu, fire, activate, beginExpect, endExpect, bridge } = ns;
  let busy = false;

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

module.exports = { installMenuTriggers };
