// Fensterposition: Liegt die gespeicherte Position auf keinem angeschlossenen Bildschirm
// mehr (z. B. zweiter Monitor abgesteckt), mittig auf dem Hauptbildschirm öffnen.
const { screen } = require('electron');

const DEFAULT_SIZE = { width: 1280, height: 860 };

function isVisibleOnSomeDisplay(b) {
  return screen.getAllDisplays().some(({ workArea: w }) => {
    const ix = Math.min(b.x + b.width, w.x + w.width) - Math.max(b.x, w.x);
    const iy = Math.min(b.y + b.height, w.y + w.height) - Math.max(b.y, w.y);
    return ix >= 200 && iy >= 100; // ein gutes Stück des Fensters muss sichtbar sein
  });
}

function visibleBounds(b) {
  const width = (b && b.width) || DEFAULT_SIZE.width;
  const height = (b && b.height) || DEFAULT_SIZE.height;
  if (b && Number.isFinite(b.x) && Number.isFinite(b.y) && isVisibleOnSomeDisplay({ ...b, width, height })) {
    return { x: b.x, y: b.y, width, height };
  }
  const wa = screen.getPrimaryDisplay().workArea;
  const w = Math.min(width, wa.width);
  const h = Math.min(height, wa.height);
  return { x: wa.x + Math.round((wa.width - w) / 2), y: wa.y + Math.round((wa.height - h) / 2), width: w, height: h };
}

// Fenster auf einen sichtbaren Bildschirm zurückholen (auch maximierte Fenster)
function bringOnScreen(win) {
  if (!win || win.isDestroyed() || isVisibleOnSomeDisplay(win.getBounds())) return;
  const wasMaximized = win.isMaximized();
  if (wasMaximized) win.unmaximize();
  win.setBounds(visibleBounds(win.getNormalBounds ? win.getNormalBounds() : win.getBounds()));
  if (wasMaximized) win.maximize();
}

// Monitor abgesteckt oder Auflösung geändert → Fenster zurück auf den Bildschirm
function watchDisplays(getWindow) {
  screen.on('display-removed', () => bringOnScreen(getWindow()));
  screen.on('display-metrics-changed', () => bringOnScreen(getWindow()));
}

module.exports = { visibleBounds, bringOnScreen, watchDisplays };
