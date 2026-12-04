// Läuft in der Gmail-Seite (Hauptwelt). Wird per contextBridge.executeInMainWorld
// eingeschleust – die Funktion muss in sich geschlossen sein (keine Verweise nach außen).
function hideSidebarDots() {
  if (window.__postfachDots) return;
  window.__postfachDots = true;
  const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();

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
}

module.exports = { hideSidebarDots };
