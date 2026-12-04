// The first lesson: three prompts drawn over the angel's head, one at a time, for moving,
// jumping and attacking. Each goes as soon as it has been done, with a tick, and none of them
// ever stops play, so anyone who knows the controls just plays through them. Done once per save.
import { G } from './state.js';
import { pressed, keyName } from './input.js';
import { sfx } from './audio.js';

const STEPS = [
  { label: 'Move', keys: () => [keyName('KeyA'), keyName('KeyD')], touch: 'Move with your left thumb', done: s => s.dist > 170 },
  { label: 'Jump', keys: () => [keyName('Space')], touch: '▲  Jump', done: s => s.jumped },
  { label: 'Attack', mouse: true, keys: () => [], touch: '⚔  Attack', done: s => s.attacked },
];
const IN = 0.35, OUT = 0.5;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
const st = { i: 0, t: 0, out: 0, dist: 0, lastX: null, jumped: false, attacked: false };

export function resetTutorial() {
  Object.assign(st, { i: 0, t: 0, out: 0, dist: 0, lastX: null, jumped: false, attacked: false });
}

const active = () => {
  const s = G.save;
  if (!s || !G.player || G.player.dead) return false;
  // saves from before the lesson existed have long since learnt the controls
  if (s.tut === undefined) s.tut = s.stats && s.stats.time > 30 ? STEPS.length : 0;
  return s.tut < STEPS.length;
};

// Not while a land's name is up on the screen: the two would cross on a small screen.
const waiting = () => G.intro || (G.announce && G.announce.t > 0.5);

export function updateTutorial(dt) {
  if (G.intro || !active()) return;
  const p = G.player;
  // everything done since landing counts, whether or not its prompt was up yet
  if (st.lastX !== null) st.dist += Math.abs(p.x - st.lastX);
  st.lastX = p.x;
  if (pressed.Space || pressed.KeyW || pressed.ArrowUp) st.jumped = true;
  if (p.atkBuf > 0.2 || p.blastCd > 0 || p.whipT > 0) st.attacked = true;
  if (st.out > 0) {
    st.out -= dt;
    if (st.out <= 0) { G.save.tut++; st.t = 0; }
    return;
  }
  // a lesson already learnt before its prompt could show is passed over without a word
  if (waiting()) {
    if (STEPS[G.save.tut].done(st)) { G.save.tut++; st.t = 0; }
    return;
  }
  st.t += dt;
  // a moment to read it before it can be ticked off
  if (st.t > 0.4 && STEPS[G.save.tut].done(st)) { st.out = OUT; sfx('ui'); }
}

function keycap(ctx, x, y, label) {
  const w = Math.max(30, 14 + label.length * 9);
  roundRect(ctx, x, y, w, 30, 6);
  ctx.fillStyle = '#f4ecff';
  ctx.fill();
  ctx.fillStyle = 'rgba(40,20,70,.35)';
  ctx.fillRect(x + 3, y + 25, w - 6, 3);
  ctx.fillStyle = '#2a1650';
  ctx.font = '900 15px Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + 20);
  return w;
}

function mouseIcon(ctx, x, y) {
  roundRect(ctx, x, y, 24, 34, 12);
  ctx.fillStyle = '#f4ecff';
  ctx.fill();
  // the left button, lit
  ctx.beginPath();
  ctx.moveTo(x + 12, y + 1);
  ctx.lineTo(x + 12, y + 14);
  ctx.lineTo(x + 1, y + 14);
  ctx.arcTo(x + 1, y + 1, x + 12, y + 1, 11);
  ctx.closePath();
  ctx.fillStyle = '#ffd27a';
  ctx.fill();
  ctx.strokeStyle = '#2a1650';
  ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.moveTo(x + 12, y + 2); ctx.lineTo(x + 12, y + 14); ctx.moveTo(x + 2, y + 14); ctx.lineTo(x + 22, y + 14); ctx.stroke();
  return 24;
}

// Drawn in the world, just over the angel's head.
export function drawTutorial(ctx) {
  if (waiting() || !active()) return;
  const step = STEPS[G.save.tut], p = G.player;
  if (!step) return;
  const a = st.out > 0 ? st.out / OUT : Math.min(1, st.t / IN);
  if (a <= 0) return;
  // above the label of anything close enough to talk to or use, if there is one
  // drawn larger on a small screen, so it reads as well on a phone as on a monitor
  const f = Math.max(1, 0.95 / G.scale);
  const cx = p.x + p.w / 2, top = p.y - 66 - (G.near ? 52 : 0) - (st.out > 0 ? (1 - a) * 14 : (1 - a) * -8);
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(cx, p.y);
  ctx.scale(f, f);
  ctx.translate(-cx, -p.y);
  ctx.font = '800 14px Nunito, sans-serif';
  if (G.touch) {
    const w = ctx.measureText(step.touch).width + 26;
    roundRect(ctx, cx - w / 2, top, w, 32, 16);
    ctx.fillStyle = 'rgba(14,8,30,.82)';
    ctx.fill();
    ctx.fillStyle = '#ffe9b0';
    ctx.textAlign = 'center';
    ctx.fillText(step.touch, cx, top + 21);
  } else {
    const keys = step.keys(), lw = ctx.measureText(step.label).width;
    let w = 16 + lw + 10;
    for (const k of keys) w += Math.max(30, 14 + k.length * 9) + 6;
    if (step.mouse) w += 30;
    roundRect(ctx, cx - w / 2, top - 6, w, 44, 12);
    ctx.fillStyle = 'rgba(14,8,30,.82)';
    ctx.fill();
    let x = cx - w / 2 + 10;
    for (const k of keys) x += keycap(ctx, x, top + 1, k) + 6;
    if (step.mouse) x += mouseIcon(ctx, x, top - 1) + 6;
    ctx.font = '800 14px Nunito, sans-serif';
    ctx.fillStyle = '#ffe9b0';
    ctx.textAlign = 'left';
    ctx.fillText(step.label, x + 2, top + 21);
  }
  // a tick as it goes
  if (st.out > 0) {
    ctx.strokeStyle = '#9dffb0';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 9, top - 18); ctx.lineTo(cx - 2, top - 11); ctx.lineTo(cx + 11, top - 26);
    ctx.stroke();
  }
  ctx.restore();
}
