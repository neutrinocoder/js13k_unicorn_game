// Keyboard and mouse state. Keys are tracked by KeyboardEvent.code.
import { G } from './state.js';
export const keys = Object.create(null);
export const pressed = Object.create(null);
export const mouse = { x: 0, y: 0, down: false, pressed: false, rdown: false, rpressed: false, wheel: 0, inside: false, used: false };

// What a key is called on this keyboard: on a French AZERTY keyboard the key where W sits on an
// English one says Z, and so on. Keys are read by position (KeyboardEvent.code), so the controls
// always fall under the same fingers; only the names shown change. Where the browser can't say,
// the English name is used.
const layout = Object.create(null);
// settles once the names are known (or known to be unknowable)
export const layoutReady = new Promise(done => {
  try {
    if (!navigator.keyboard || !navigator.keyboard.getLayoutMap) { done(); return; }
    navigator.keyboard.getLayoutMap().then(m => {
      m.forEach((v, k) => { if (/^Key[A-Z]$/.test(k) && v && /^[a-z]$/i.test(v)) layout[k] = v.toUpperCase(); });
      done();
    }, done);
  } catch (e) { done(); }
});
const NAMES = { Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Shift', Escape: 'Esc', Enter: 'Enter', Tab: 'Tab', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Backquote: '`' };
export function keyName(code) {
  if (layout[code]) return layout[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return NAMES[code] || code;
}

const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

export function initInput(canvas, onKey) {
  addEventListener('keydown', e => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    // keep the arrow keys, Space and Tab from scrolling or moving focus on the page around the game
    if (PREVENT.has(e.code) && !(e.target && e.target.tagName === 'BUTTON' && e.code === 'Space')) e.preventDefault();
    if (e.repeat) return;
    keys[e.code] = true;
    pressed[e.code] = true;
    onKey && onKey(e.code, e);
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  addEventListener('blur', () => {
    for (const k in keys) keys[k] = false;
    mouse.down = mouse.rdown = false;
  });
  const pos = e => {
    const r = canvas.getBoundingClientRect();
    mouse.x = e.clientX - r.left;
    mouse.y = e.clientY - r.top;
  };
  // a finger is not a mouse: touches are handled by the on-screen controls (touch.js)
  canvas.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; pos(e); mouse.inside = true; mouse.used = true; });
  canvas.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  canvas.addEventListener('pointerleave', () => { mouse.inside = false; });
  // Clicks are read from the whole window (not just the canvas), and from both pointer and
  // mouse events, so a click counts whatever keys are held and whatever is drawn on top.
  const onGame = t => t === canvas || t === document.body || t === document.documentElement || (t && t.id === 'ui');
  const down = e => {
    if (e.pointerType === 'touch' || (G.touch && e.type === 'mousedown')) return;
    if (!onGame(e.target)) return;
    pos(e);
    mouse.inside = true;
    mouse.used = true;
    if (e.button === 0) { mouse.down = true; mouse.pressed = true; }
    if (e.button === 2) { mouse.rdown = true; mouse.rpressed = true; }
  };
  const up = e => {
    if (e.button === 0) mouse.down = false;
    if (e.button === 2) mouse.rdown = false;
  };
  addEventListener('pointerdown', down);
  addEventListener('mousedown', down);
  addEventListener('pointerup', up);
  addEventListener('mouseup', up);
  addEventListener('pointercancel', () => { mouse.down = mouse.rdown = false; });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { mouse.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
}

export const held = (...codes) => codes.some(k => keys[k]);
export const tapped = (...codes) => codes.some(k => pressed[k]);

// Forget that a key was just pressed, so that the press which closed a window is not also taken
// as a press in the game (E to end a conversation would otherwise start it again at once).
export function swallow(code) { delete pressed[code]; }

export function endFrame() {
  for (const k in pressed) delete pressed[k];
  mouse.pressed = mouse.rpressed = false;
  mouse.wheel = 0;
}
