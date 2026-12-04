// Gmail bedienen wie ein Mensch: echte Mausklicks und Tastatureingaben an die Seite
// schicken, Zustände abfragen, auf Animationen warten. Grundlage für compose.js.
const { COMPOSE_HELPERS } = require('./page-helpers');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createPageDriver(wc) {
  const js = (code) => wc.executeJavaScript(code, true);

  // Protokoll in der Entwicklerkonsole (Ansicht → Entwicklertools), hilft bei der Fehlersuche
  const log = (m) => { wc.executeJavaScript(`console.log(${JSON.stringify('[Postfach] ' + m)})`).catch(() => {}); };

  const key = async (keyCode, modifiers = []) => {
    wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
    if (keyCode.length === 1) wc.sendInputEvent({ type: 'char', keyCode, modifiers });
    wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
    await sleep(30);
  };

  // Echter Mausklick an Seitenkoordinaten (CSS-Pixel → Fensterkoordinaten)
  const click = async (pt, pause = 80) => {
    const zf = wc.getZoomFactor();
    const x = Math.round(pt.x * zf);
    const y = Math.round(pt.y * zf);
    wc.sendInputEvent({ type: 'mouseMove', x, y });
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    await sleep(pause);
  };

  const installHelpers = () => js(COMPOSE_HELPERS);
  const toState = () => js('window.__postfachCompose.toState()');

  // Gmail lässt das Entwurfsfenster hineingleiten – erst klicken, wenn es stillsteht
  const waitStill = async () => {
    let last = '';
    let same = 0;
    for (let i = 0; i < 40 && same < 2; i++) {
      const st = await toState();
      if (st.boxRect && st.boxRect === last) same++; else same = 0;
      last = st.boxRect;
      if (same < 2) await sleep(40);
    }
  };

  // Cursor ins „An“-Feld bringen. Gmail zeigt das Feld oft eingeklappt als Zeile
  // „Empfänger“; nur ein echter Klick klappt es auf, per Skript lässt es sich nicht aktivieren.
  const focusTo = async () => {
    let st = await toState();
    // Gmail setzt den Cursor oft selbst ins „An“-Feld – kurz darauf warten
    for (let i = 0; i < 6 && st.found && !st.focused; i++) { await sleep(50); st = await toState(); }
    if (st.focused) { log('An-Feld von Gmail aktiviert'); return true; }
    for (let attempt = 1; attempt <= 3 && !st.focused; attempt++) {
      await waitStill();
      st = await toState();
      if (!st.visible && st.summary) {
        log(`Klick auf „Empfänger“-Zeile (Versuch ${attempt})`);
        await click(st.summary);
        await sleep(100);
        st = await toState();
      }
      if (!st.focused && st.cell) {
        log(`Klick ins An-Feld (Versuch ${attempt}) bei ${Math.round(st.cell.x)},${Math.round(st.cell.y)}`);
        await click(st.cell);
        await sleep(80);
        st = await toState();
      }
      log(`Fokus nach Versuch ${attempt}: ${st.focused ? 'An-Feld' : st.active}`);
    }
    if (!st.focused) {
      await js('(() => { const f = window.__postfachCompose.toInput(); if (f) f.focus(); })()');
      st = await toState();
      log(`Fokus per Skript: ${st.focused ? 'An-Feld' : st.active}`);
    }
    return st.focused;
  };

  return { js, log, key, click, sleep, installHelpers, toState, waitStill, focusTo };
}

module.exports = { createPageDriver };
