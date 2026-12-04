// Game loop, world streaming, interactions, saving and screens.
import { G, SAVE_KEY, newSave } from './state.js';
import { T, CS, CPX, getChunk, biomeAt, BIOMES, BIOME_LIST, SITES, LANDMARKS, GODS, WARDENS, GOD_ORDER, ZS, OLY, sealOf } from './world.js';
import { playCutscene, cutsceneKey, drawCutscene } from './cutscene.js';
import { initInput, endFrame, tapped, held, mouse, keys, swallow, keyName, layoutReady } from './input.js';
import { initAudio, sfx, setTheme, setMuted, muted, setHeat, hush, setSiteMuted } from './audio.js';
import { hostInit, hostLoaded, hostPlaying, hostHappy, hostDevice, onHostMute, adBreak, inAdBreak, store, fetchStored } from './host.js';
import { initTouch, updateTouch } from './touch.js';
import { makePlayer, updatePlayer, updateBubbles, updateTail } from './player.js';
import { updateTutorial, resetTutorial } from './tutorial.js';
import { makeEnemy, updateEnemy } from './enemies.js';
import { spawnBoss, updateBoss, updateGates } from './bosses.js';
import { updateProjs, updatePickups, dropGems, dropWeapon, updateAfflictions } from './combat.js';
import { fixArsenal, rollWeapon } from './weapons.js';
import { updateFx, part, burst, ring, floater, shake } from './fx.js';
import { render, drawMap, mapToScreen, shrinePos } from './render.js';
import { stats, grantReward, SHOP, ARMOURS } from './items.js';
import { rand, clamp, mix, pick, RAINBOW } from './util.js';
import { initDev, devOpen, DEV_TOOLS } from './dev.js';
import { show, hide, isShown, toast as uiToast, openShop, closeShop, openDialog, advanceDialog, openArsenal, closeArsenal } from './ui.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);

export const toast = uiToast;

// ---------- Setup ----------
// How finely the picture is drawn. A sharp screen is drawn at up to twice its size in each
// direction, but never with more than about three million pixels: the picture is built from many
// screen-wide layers, and past that point it costs far more than it shows. `fine` is then lowered
// by watchSpeed, below, on a computer that still cannot keep up.
let fine = 1;
function resize() {
  G.W = window.innerWidth;
  G.H = window.innerHeight;
  const dpr = Math.max(0.5, Math.min(2, window.devicePixelRatio || 1, Math.sqrt(3.2e6 / Math.max(1, G.W * G.H))) * fine);
  G.dpr = dpr;
  canvas.width = Math.floor(G.W * dpr);
  canvas.height = Math.floor(G.H * dpr);
  canvas.style.width = G.W + 'px';
  canvas.style.height = G.H + 'px';
  G.scale = Math.max(G.H / 720, G.W / 1600);
  // the HUD shrinks with the screen, but never so far that its words can't be read on a phone
  G.hud = clamp(Math.min(G.W / 1100, G.H / 620), 0.88, 1);
}
addEventListener('resize', resize);
resize();

function bgTarget(b) {
  const B = BIOMES[BIOME_LIST[b]];
  return { sky0: B.sky[0], sky1: B.sky[1], far: B.far, mid: B.mid, fog: B.fog, accent: B.accent, dark: B.dark, heaven: B.heaven ? 1 : 0, sun: B.sun || 0, storm: b === 7 ? 1 : 0, mist: B.mist || 0, moon: B.moon || 0 };
}
G.bg = bgTarget(0);

// ---------- Save / load ----------
function loadSave() {
  try {
    const s = JSON.parse(fetchStored(SAVE_KEY));
    if (s && s.v === 1) {
      const base = newSave();
      const out = { ...base, ...s, up: { ...base.up, ...s.up }, stats: { ...base.stats, ...s.stats } };
      if (out.mapV !== base.mapV) {
        out.mapV = base.mapV;
        out.mods = {};
        out.explored = {};
        const l = LANDMARKS.find(x => x.id === out.spawn.id) || LANDMARKS.find(x => x.id === (out.oly ? 'oly_hub' : 'town'));
        out.spawn = l ? { x: l.x, y: l.y, id: l.id } : base.spawn;
      }
      // saves from before weapons were found in the field get an arsenal made from what they owned
      if (!s.arms) delete out.arms;
      fixArsenal(out);
      if (!DEV_TOOLS) delete out.dev;
      return out;
    }
  } catch (e) {}
  return null;
}
export function saveGame() {
  if (!G.save || !G.player) return;
  G.save.hp = Math.max(1, G.player.hp);
  try { store(SAVE_KEY, JSON.stringify(G.save)); } catch (e) {}
}

function resetWorld() {
  G.chunks.clear();
  G.enemies.length = 0;
  G.projs.length = 0;
  G.parts.length = 0;
  G.pickups.length = 0;
  G.floaters.length = 0;
  G.effects.length = 0;
  G.bubbles.length = 0;
  G.boss = null;
  G.windForce = 0;
}

function startGame(save) {
  resetWorld();
  G.save = save;
  for (const id in save.bosses) if (save.bosses[id]) grantReward(id);
  const sp = save.spawn;
  G.player = makePlayer(sp.x - 15, sp.y - 40);
  G.player.hp = clamp(save.hp || 5, 1, stats().maxHp);
  G.player.armour = stats().armour;
  save.armours = save.armours || {};
  ward.ok = ward.inside = false;
  G.cam.x = G.player.x - G.W / G.scale / 2;
  G.cam.y = G.player.y - G.H / G.scale / 2;
  G.biome = biomeAt(Math.floor(G.player.x / T), Math.floor(G.player.y / T));
  G.bg = bgTarget(G.biome);
  G.scene = 'play';
  G.intro = null;
  resetTutorial();
  G.fade = 1;
  setTheme(BIOME_LIST[G.biome]);
  hide('title');
  announce(BIOMES[BIOME_LIST[G.biome]].name, BIOMES[BIOME_LIST[G.biome]].sub, 3);
}

// ---------- Announcements ----------
export function announce(title, sub, dur = 3) {
  G.announce = { title, sub, t: dur, dur };
}

// ---------- Objectives ----------
export const sealCount = () => (G.save ? SITES.slice(0, 4).filter(s => G.save.bosses[s.id]).length : 0);
export const sigilCount = () => (G.save ? GODS.filter(s => G.save.bosses[s.id]).length : 0);
export const SEAL_COL = { cerberus: '#b6ff6b', storm: '#ff8ad8', heretic: '#ffb347', titan: '#a8ecff', ares: '#ff5a3a', apollo: '#ffd34a', athena: '#9fd0ff', poseidon: '#3ad8ff', zeus: '#fff27a' };

// Where a Warden or god is to be found, in words: "in Gluttony, to the west".
const landOf = site => BIOMES[site.land || site.biome].name.replace(/^The /, 'the ');
const whereIs = site => `in ${landOf(site)}, ${site.way}`;
// The first in the list (which is in the order they are meant to be fought) still standing.
const nextOf = list => list.find(site => !G.save.bosses[site.id]);
function nextSite(list) {
  const best = nextOf(list);
  return best && { tx: best.tx, ty: best.ty, label: `${best.n}. ${best.name}`, color: SEAL_COL[best.id] };
}

export function objective() {
  const s = G.save, p = G.player;
  if (!s || !p) return null;
  if (s.bosses.zeus) return null;
  if (s.bosses.hades) {
    if (!s.oly) return { tx: SITES[4].tx, ty: SITES[4].ty + SITES[4].h / 2 - 1, label: 'Ascend to Olympus', color: '#ffe14a' };
    if (!s.irisTalked) return { tx: 2, ty: OLY.hub - 1, label: 'Talk to Iris', color: '#ffe14a' };
    if (sigilCount() >= 4) return { tx: 28, ty: OLY.hub - 2, label: 'Gate of the Thunderer', color: '#fff27a' };
    return nextSite(GOD_ORDER);
  }
  if (!s.talked) return { tx: 8, ty: -1, label: 'Talk to Virgil', color: '#ffe14a' };
  if (sealCount() >= 4) return { tx: -32, ty: -2, label: 'The Gate', color: '#ff4a5a' };
  return nextSite(WARDENS);
}

export function interactLabel(o) {
  const s = G.save;
  switch (o.type) {
    case 'chest': return s.chests[o.id] ? null : 'Open';
    case 'shrine': return s.shrines[o.id] ? (s.spawn.id === o.id ? 'Rest' : 'Bind to shrine') : 'Awaken shrine';
    case 'shop': return 'Trade';
    case 'armourer': return 'Armour';
    case 'npc': return 'Talk';
    case 'gate':
      if (o.oly) return sigilCount() >= 4 ? (s.bosses.zeus ? 'The throne is empty' : 'Face Zeus') : `Sealed  ${sigilCount()}/4 Sigils`;
      return sealCount() >= 4 ? (s.bosses.hades ? 'The way is open' : 'Descend to Hades') : `Sealed  ${sealCount()}/4`;
    case 'fountain': return 'Drink';
    case 'portal':
      if (o.id === 'portal_down') return 'Descend to Limbo';
      if (o.id === 'portal_zeus') return s.bosses.zeus ? 'Return to Olympus' : null;
      return s.bosses.hades ? 'Ascend to Olympus' : null;
  }
  return null;
}

function findNear() {
  const p = G.player, px = p.x + p.w / 2, py = p.y + p.h;
  const cx = Math.floor(px / CPX), cy = Math.floor(py / CPX);
  let best = null, bd = Infinity;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    for (const o of getChunk(cx + i, cy + j).objects) {
      if (!interactLabel(o)) continue;
      const rx = o.type === 'shop' && o.main ? 110 : o.type === 'gate' ? 110 : o.type === 'armourer' ? 90 : 46;
      const dx = Math.abs(o.x - px), dy = Math.abs(o.y - py);
      if (dx < rx && dy < 70 && dx < bd) { bd = dx; best = o; }
    }
  }
  return best;
}

// ---------- Interactions ----------
function virgilLines() {
  const s = G.save, n = sealCount();
  if (!s.talked) {
    return [
      'A fallen angel, wings burnt black. So that thunder was Zeus casting you down. I am Virgil, and I will guide you.',
      'Four Wardens hold the Seals of the Gate to Hades. Each circle is sealed until the Warden before it falls: first Gluttony to the west, then Lust to the east, Treachery far below, and Heresy far above.',
      'You have only the fire in your fist: click, and it will blast. The first foe you fell will leave you a weapon. Go well, little star.',
    ];
  }
  if (s.bosses.zeus) return ['A new light burns on the summit of Olympus. I knew it would be you.'];
  if (s.bosses.hades) return ['Hades is broken. Step into the light in his throne room, and climb.'];
  if (n >= 4) return ['All four Seals! Step through the Gate, and face Hades.'];
  const next = nextOf(WARDENS);
  return [`${n} of 4 Seals. Next is ${next.name}, ${whereIs(next)}.`];
}

const GOD_TIPS = {
  athena: 'She rains spears from the sky: never stand still.',
  apollo: 'He calls down the sun: watch for the light on the floor and step away.',
  poseidon: 'His waves roll along the floor: jump them.',
  ares: 'He charges like a bull: get above him and let him hit his own walls.',
};
function irisLines() {
  const s = G.save, n = sigilCount();
  if (!s.irisTalked) {
    return [
      'Welcome home, little star. I am Iris. Zeus hides behind the Gate of the Thunderer, and four gods hold the Sigils that open it.',
      'Each realm is sealed until the god before it falls: first Athena in the Citadel above, then Apollo in the Golden Fields to the east, Poseidon in the Cloudlands below, and Ares in the Silver Peaks to the west.',
    ];
  }
  if (s.bosses.zeus) return ['Olympus has a new light now, and it is yours.'];
  if (n >= 4) return ['All four Sigils! The Gate of the Thunderer is open.'];
  const next = nextOf(GOD_ORDER);
  return [`${n} of 4 Sigils. Next is ${next.name}, ${whereIs(next)}. ${GOD_TIPS[next.id]}`];
}

// Arriving in Olympus after the ascent: bind the hub shrine so death brings you back here.
function arriveOlympus() {
  const s = G.save;
  s.oly = 1;
  s.shrines.oly_hub = 1;
  const hub = LANDMARKS.find(l => l.id === 'oly_hub');
  s.spawn = { x: hub.x, y: hub.y, id: hub.id };
  teleport(hub.x - 60, hub.y - 4);
  G.scene = 'play';
  setTheme('olympus');
  G.biome = 6;
  G.bg = bgTarget(6);
  announce('Olympus', 'The Halls of the Gods', 4);
  G.player.hp = stats().maxHp; G.player.armour = stats().armour;
  saveGame();
}

function interact(o) {
  const s = G.save, p = G.player;
  switch (o.type) {
    case 'chest': {
      if (s.chests[o.id]) return;
      s.chests[o.id] = 1;
      const gems = Math.round((16 + o.level * 9) * (o.big ? 3 : 1) * rand(0.85, 1.2));
      dropGems(o.x, o.y - 20, gems);
      if (Math.random() < (o.big ? 0.8 : 0.22) && s.potions < 3) { s.potions++; floater(o.x, o.y - 50, '+1 Ambrosia', '#ffe28a', 18); }
      // some chests hold a weapon, a little finer than the land around them
      if (Math.random() < (o.big ? 1 : 0.3)) dropWeapon(o.x, o.y - 30, rollWeapon(biomeAt(Math.floor(o.x / T), Math.floor(o.y / T)), o.level + (o.big ? 5 : 2) + stats().fortune).id);
      burst(o.x, o.y - 20, 30, ['#ffd34a', '#fff6c4', ...RAINBOW], 320, { add: true });
      ring(o.x, o.y - 20, 80, '#ffd34a');
      sfx('chest');
      saveGame();
      break;
    }
    case 'shrine': {
      s.shrines[o.id] = 1;
      s.spawn = { x: o.x, y: o.y, id: o.id };
      p.hp = stats().maxHp; p.armour = stats().armour;
      sfx('shrine');
      ring(o.x, o.y - 70, 200, '#8fe8ff', 0.8, 8);
      burst(o.x, o.y - 70, 40, ['#8fe8ff', '#ffffff'], 300, { add: true, g: -60 });
      toast('Shrine bound. Health restored and progress saved.');
      saveGame();
      break;
    }
    case 'shop': case 'armourer': openShop(o, saveGame); break;
    case 'npc':
      if (o.id === 'iris') openDialog('Iris', irisLines(), () => { if (!s.irisTalked) { s.irisTalked = 1; saveGame(); toast('Follow the arrow on your minimap to a god.'); } });
      else openDialog('Virgil', virgilLines(), () => { if (!s.talked) { s.talked = 1; saveGame(); toast('Follow the arrow on your minimap to a Warden.'); } });
      break;
    case 'fountain':
      p.hp = stats().maxHp; p.armour = stats().armour;
      sfx('heal');
      burst(p.x + p.w / 2, p.y, 20, RAINBOW, 160, { add: true, g: -100 });
      toast(o.oly ? 'Nectar of the gods. Health restored.' : 'The water of Lethe is sweet here. Health restored.');
      break;
    case 'gate':
      if (o.oly) {
        if (sigilCount() < 4) { sfx('deny'); toast('The Gate of the Thunderer needs four Sigils. You have ' + sigilCount() + '.'); return; }
        if (s.bosses.zeus) { toast('The summit is quiet now.'); return; }
        teleport((ZS.tx - 34) * T, (ZS.ty + ZS.h / 2) * T - 60);
        sfx('portal');
        return;
      }
      if (sealCount() < 4) { sfx('deny'); toast('The Gate needs four Seals. You have ' + sealCount() + '.'); return; }
      if (s.bosses.hades) { toast('Hades is defeated. The way home is open.'); return; }
      teleport((SITES[4].tx - 34) * T, (SITES[4].ty + SITES[4].h / 2) * T - 60);
      sfx('portal');
      break;
    case 'portal':
      sfx('portal');
      if (o.id === 'portal_down') { teleport(18 * T, -60); toast('Back in Limbo Market. Your Olympus shrines will bring you home.'); }
      else if (o.id === 'portal_zeus') { const hub = LANDMARKS.find(l => l.id === 'oly_hub'); teleport(hub.x - 60, hub.y - 4); }
      else if (!s.oly) playCutscene('ascent', arriveOlympus);
      else { const hub = LANDMARKS.find(l => l.id === 'oly_hub'); teleport(hub.x - 60, hub.y - 4); }
      break;
  }
}

// Where the player last stood outside every sealed land (see update).
const ward = { x: 0, y: 0, ok: false, inside: false, hit: -9, said: -9 };

export function teleport(x, y) {
  const p = G.player;
  ward.ok = ward.inside = false;
  burst(p.x + p.w / 2, p.y + p.h / 2, 30, RAINBOW, 300, { add: true });
  G.fade = 1.2;
  p.x = x - p.w / 2;
  p.y = y - p.h;
  p.vx = p.vy = 0;
  for (const t of p.tail) { t.x = t.px = p.x; t.y = t.py = p.y + 10; }
  // every foe goes back to its post: free the spawn point, or it would think its foe still lives and never make another
  for (const e of G.enemies) if (e.spawn) e.spawn.ent = null;
  G.enemies.length = 0;
  G.projs.length = 0;
  // gems and hearts are swept away, but a weapon that dropped stays where it lies
  G.pickups = G.pickups.filter(g => g.kind === 'weapon');
  G.boss = null;
  G.effects.length = 0;
  G.cam.x = p.x - G.W / G.scale / 2;
  G.cam.y = p.y - G.H / G.scale / 2;
}

// ---------- Death ----------
export function onPlayerDeath() {
  const p = G.player;
  p.dead = true;
  p.hp = 0;
  G.save.stats.deaths++;
  burst(p.x + p.w / 2, p.y + p.h / 2, 60, RAINBOW, 420, { add: true });
  shake(20);
  sfx('roar');
  G.windForce = 0;
  const toll = Math.floor(G.save.gems * 0.1);
  G.save.gems -= toll;
  setTimeout(() => {
    $('death-text').textContent = toll ? `Charon takes his toll: ${toll} gems. You wake at your shrine.` : 'You wake at your shrine.';
    G.scene = 'dead';
    show('death');
  }, 1300);
}

// Rising after a fall is a natural pause: the host may show an advert first.
function respawn() {
  if (!inAdBreak()) adBreak(hush, rise);
}
function rise() {
  hide('death');
  const sp = G.save.spawn, p = G.player;
  G.boss = null;
  G.effects.length = 0;
  G.projs.length = 0;
  teleport(sp.x, sp.y - 6);
  p.dead = false;
  p.hp = stats().maxHp; p.armour = stats().armour;
  p.inv = 2;
  G.scene = 'play';
  // a weapon left on the ground waits a full four minutes more, time enough to walk back for it
  for (const g of G.pickups) g.t = 1;
  if (G.pickups.length) toast(G.pickups.length > 1 ? 'The weapons you left behind still lie where they dropped.' : 'The weapon you left behind still lies where it dropped.', 3600);
  saveGame();
}

// ---------- Bosses ----------
// Every boss leaves a powerup. It is shown on a card once play is calm again (no map or pause open).
function rewardCard(id, then) {
  const r = grantReward(id);
  if (!r) { then && then(); return; }
  // tell the player which new wares the shopkeepers now sell
  const wares = SHOP.filter(it => it.unlock === id).map(it => it.icon + ' ' + it.name);
  const lines = wares.length ? [r.text, 'New wares at every shop: ' + wares.join(', ') + '.'] : [r.text];
  // and which armour the armourers can now forge
  const arm = ARMOURS.find(a => a.boss === id);
  if (arm) lines.push(`The armourers can now forge the ${arm.icon} ${arm.name}: ${arm.pips} armour. ${arm.perk}`);
  if (r.loot) lines.push(r.loot);
  // the seal on the next land breaks
  const order = WARDENS.some(x => x.id === id) ? WARDENS : GOD_ORDER, at = order.findIndex(x => x.id === id), opened = at >= 0 && order[at + 1];
  if (opened) lines.push(`The seal on ${landOf(opened)} is broken. ${opened.name} waits there, ${opened.way}.`);
  if (r.up === 'fly' && G.player) G.player.wing = stats().flyMax;
  saveGame();
  const show = () => {
    if (G.scene !== 'play') { setTimeout(show, 400); return; }
    sfx('chest');
    const p = G.player;
    ring(p.x + p.w / 2, p.y + p.h / 2, 160, '#ffe14a', 0.6, 8);
    burst(p.x + p.w / 2, p.y + p.h / 2, 40, ['#ffe14a', '#ffffff', ...RAINBOW], 320, { add: true, g: -80 });
    openDialog('Powerup: ' + r.name, lines, then, r.icon);
  };
  setTimeout(show, 1500);
}

export function onBossDefeated(b) {
  const s = G.save;
  hostHappy();
  s.bosses[b.id] = 1;
  setTheme(BIOME_LIST[G.biome]);
  if (b.id === 'hades') {
    s.won = 1;
    setTheme('victory');
    saveGame();
    rewardCard('hades', () => {
      $('ending-title').textContent = 'The Way Up';
      $('ending-text').innerHTML = `Hades falls, and his crown of blue fire gutters out. Far above, a crack of daylight splits the rock, and a stair of light pours down into the throne room.<br><br>` +
        `Zeus cast you out for shining too brightly. Now you are brighter still. Climb back to Olympus, take the Sigils from his gods, and face the King of the Gods himself.`;
      $('btn-ending').textContent = 'Ascend';
      endingNext = () => playCutscene('ascent', arriveOlympus);
      G.scene = 'ending';
      show('ending');
    });
    return;
  }
  if (b.id === 'zeus') {
    s.won2 = 1;
    const zr = grantReward('zeus');
    setTheme('victory');
    saveGame();
    setTimeout(() => playCutscene('finale', () => {
      const st = s.stats;
      $('ending-title').textContent = 'The Brightest Star';
      $('ending-text').innerHTML = `The King of the Gods falls, and his thunder rolls away into silence. The clouds part, and all of Olympus is bathed in your light.<br><br>` +
        `<b>Time:</b> ${Math.floor(st.time / 60)} min · <b>Foes defeated:</b> ${st.kills} · <b>Gems found:</b> ${st.gemsEarned.toLocaleString()} · <b>Falls:</b> ${st.deaths}<br><br>` +
        (zr ? `<b>Powerup: ${zr.icon} ${zr.name}.</b> ${zr.text} ${zr.loot || ''}<br><br>` : '') +
        `You have conquered the underworld and the heavens. Both are still yours to explore.`;
      $('btn-ending').textContent = 'Keep exploring';
      endingNext = null;
      G.scene = 'ending';
      show('ending');
    }), 2200);
    return;
  }
  if (b.site.god) {
    sfx('seal');
    announce('Sigil of ' + b.name, b.name + ', ' + b.title + ', is defeated', 4);
    const n = sigilCount();
    toast(n >= 4 ? 'All four Sigils! The Gate of the Thunderer in the hub is open.' : `${n} of 4 Sigils claimed.`, 4000);
    G.player.hp = stats().maxHp; G.player.armour = stats().armour;
    saveGame();
    rewardCard(b.id);
    return;
  }
  sfx('seal');
  announce('Seal of ' + BIOMES[b.site.biome].name, b.name + ' is defeated', 4);
  const n = sealCount();
  toast(n >= 4 ? 'All four Seals! Return to the Gate in Limbo Market.' : `${n} of 4 Seals claimed.`, 4000);
  G.player.hp = stats().maxHp; G.player.armour = stats().armour;
  saveGame();
  rewardCard(b.id);
}

// ---------- Update ----------
let spawnT = 0, exploreT = 0, saveT = 0, ambT = 0, lastBiome = -1, lastBiomeT = 0, heatT = 0;

// ---------- The fall ----------
// A new journey opens in play, not on a menu: a streak of shadow-fire drops out of the dark and
// the angel lands where the journey begins. It lasts FALL seconds; any key or tap lands at once.
const FALL = 1.5;
function beginFall() {
  G.intro = { t: 0 };
  G.player.ground = false;
}
function fallUpdate(dt) {
  const p = G.player, I = G.intro;
  I.t += dt;
  p.vy = 1400;
  p.ground = false;
  updateTail(p, dt);
  const k = clamp(I.t / FALL, 0, 1), oy = -900 * (1 - k * k), x = p.x + p.w / 2, y = p.y + p.h / 2 + oy;
  // the camera rides down with the angel and arrives where it lands
  G.cam.x = x - G.W / G.scale / 2;
  G.cam.y = y - G.H / G.scale / 2 - 40 * (1 - k);
  for (let i = 0; i < 3; i++) part({ x: x + rand(-10, 10), y: y - rand(0, 40), vx: rand(-40, 40), vy: rand(-140, -40), life: rand(0.3, 0.7), size: rand(2, 5), color: pick(['#b78cff', '#6b3cff', '#2a1050', '#ffd27a']), add: true });
  updateFx(dt);
  if (I.t >= FALL) land();
}
function land() {
  const p = G.player, x = p.x + p.w / 2, y = p.y + p.h;
  G.intro = null;
  p.vy = 0;
  shake(14);
  G.flash = 0.25;
  sfx('boom');
  ring(x, y - 10, 120, '#b78cff', 0.5, 6);
  burst(x, y - 4, 30, ['#b78cff', '#6b3cff', '#ffd27a', '#ffffff'], 380, { add: true });
  burst(x, y - 2, 18, ['#5a4a6e', '#3a2f48'], 260, { shape: 'sq', g: 900 });
  announce('Angel Ascent', 'Cast out of heaven. Fight your way back.', 3);
}

function update(dt) {
  if (G.intro) { fallUpdate(dt); return; }
  const p = G.player;
  G.save.stats.time += dt;
  updatePlayer(dt);
  updateTutorial(dt);
  for (const e of G.enemies) if (!e.dead) updateEnemy(e, dt);
  G.enemies = G.enemies.filter(e => !e.dead);
  updateBoss(dt);
  updateAfflictions(dt);
  // the music plays harder while foes are hunting you, and hardest against a boss
  heatT -= dt;
  if (heatT < 0) {
    heatT = 0.4;
    let hunting = 0;
    for (const e of G.enemies) if (!e.dead && e.alerted) hunting++;
    setHeat(G.boss && !G.boss.dead ? 1 : hunting / 3);
  }
  updateProjs(dt);
  updatePickups(dt);
  updateBubbles(dt);
  updateFx(dt);

  const ptx = Math.floor((p.x + p.w / 2) / T), pty = Math.floor((p.y + p.h / 2) / T);

  // Sealed lands. Walking (or falling, or flying) into a land whose seal still holds throws you
  // back the way you came, wherever along its edge you try. Someone who is already inside one,
  // having woken there or been carried there, may stay until they leave.
  const b0 = biomeAt(ptx, pty), need = G.boss ? null : sealOf(b0);
  let turned = false;
  if (!need) { ward.x = p.x; ward.y = p.y; ward.ok = true; ward.inside = false; }
  else if (ward.ok && !ward.inside) {
    turned = true;
    const hx = p.x + p.w / 2, hy = p.y + p.h / 2, v = Math.hypot(p.vx, p.vy) || 1, col = SEAL_COL[need.id];
    p.x = ward.x; p.y = ward.y;
    [p.vx, p.vy] = [(-p.vx / v) * 340, (-p.vy / v) * 420 - 60];
    p.dashT = 0;
    if (G.t - ward.hit > 0.3) {
      ward.hit = G.t;
      ring(hx, hy, 50, col, 0.35, 4);
      burst(hx, hy, 14, [col, '#ffffff'], 240, { add: true });
      sfx('clang');
      shake(4);
    }
    if (G.t - ward.said > 3.5) {
      ward.said = G.t;
      const name = BIOMES[BIOME_LIST[b0]].name;
      toast(`${name} ${/s$/.test(name) ? 'are' : 'is'} sealed. Defeat ${need.name}, ${whereIs(need)}, to open the way.`, 4200);
    }
  } else ward.inside = true;

  // Region changes
  const b = turned ? G.biome : b0;
  if (b !== G.biome) {
    G.biome = b;
    if (b !== lastBiome && G.t - lastBiomeT > 4) {
      const B = BIOMES[BIOME_LIST[b]];
      announce(B.name, B.sub, 3.2);
      lastBiomeT = G.t;
      // a land further along than the one whose Warden or god still stands: say which comes first
      const next = B.rank && nextOf(B.heaven ? GOD_ORDER : WARDENS);
      if (next && B.rank > next.n && !G.boss) toast(`${B.name} ${/s$/.test(B.name) ? 'are' : 'is'} far too dangerous yet. First comes ${next.name}, ${whereIs(next)}.`, 5200);
    }
    lastBiome = b;
    if (!G.boss) setTheme(BIOME_LIST[b]);
  }
  // Blend background colours
  const tgt = bgTarget(G.biome), k = Math.min(1, dt * 1.2);
  const nearTown = Math.hypot(ptx, pty) < 70 ? 0.55 : 1;
  for (const key of ['sky0', 'sky1', 'far', 'mid', 'fog', 'accent']) G.bg[key] = mix(G.bg[key], tgt[key], k);
  G.bg.dark += (tgt.dark * nearTown - G.bg.dark) * k;
  for (const key of ['heaven', 'sun', 'storm', 'mist', 'moon']) G.bg[key] += (tgt[key] - (G.bg[key] || 0)) * k;

  // Wind gusts in Lust
  const B = BIOMES[BIOME_LIST[G.biome]];
  if (B.wind && !G.boss) {
    const g = Math.sin(G.t * 0.45);
    G.windForce = g > 0.55 ? Math.sign(Math.sin(G.t * 0.11) || 1) * 1100 * ((g - 0.55) / 0.45) : 0;
  } else if (!G.boss) G.windForce = 0;

  // Ambient particles
  ambT -= dt;
  if (ambT < 0) {
    ambT = 0.03;
    const vx0 = G.cam.x, vy0 = G.cam.y, vw = G.W / G.scale, vh = G.H / G.scale;
    const x = vx0 + rand(0, vw), y = vy0 + rand(0, vh);
    switch (B.part) {
      case 'mote': part({ x, y, vx: rand(-10, 10), vy: rand(-20, -5), life: 3, size: rand(1, 2.2), color: B.accent, add: true }); break;
      case 'petal': part({ x: x - 200, y: vy0 - 10, vx: rand(60, 140) + G.windForce * 0.3, vy: rand(30, 70), life: 6, size: rand(2, 3.5), color: pick(['#ff8ad8', '#ffd1f0', '#c45cff']), shape: 'petal', vr: rand(-3, 3) }); break;
      case 'rain': for (let i = 0; i < 2; i++) part({ x: vx0 + rand(0, vw), y: vy0 - 10, vx: -40, vy: 900, life: 1, size: 2.2, color: 'rgba(170,255,120,.55)', shape: 'streak' }); break;
      case 'ember': part({ x, y: vy0 + vh + 10, vx: rand(-20, 20), vy: rand(-120, -50), life: 4, size: rand(1.2, 2.6), color: pick(['#ffb347', '#ff6a1a', '#ffe36b']), add: true }); break;
      case 'snow': part({ x, y: vy0 - 10, vx: rand(-30, 10), vy: rand(40, 90), life: 8, size: rand(1.5, 3), color: '#eaf8ff' }); break;
      case 'feather':
        part({ x, y, vx: rand(-12, 12), vy: rand(-18, -4), life: 3, size: rand(1, 2.4), color: pick(B.pcol || ['#ffe28a', '#fff6d0', '#ffffff']), add: true });
        if (Math.random() < 0.08) part({ x, y: vy0 - 10, vx: rand(-20, 20), vy: rand(25, 50), life: 9, size: rand(3, 4.5), color: '#ffffff', shape: 'petal', vr: rand(-2, 2) });
        break;
      case 'glint':
        // golden motes and the odd slow-spinning star
        part({ x, y, vx: rand(-10, 10), vy: rand(-26, -8), life: 3, size: rand(1.2, 2.6), color: pick(B.pcol), add: true });
        if (Math.random() < 0.12) part({ x, y, vx: rand(-8, 8), vy: rand(-20, -6), life: 2.2, size: rand(2.5, 4), color: '#fff3b0', add: true, shape: 'star', vr: rand(-2, 2) });
        break;
      case 'mist':
        // banks of fog rolling past
        if (Math.random() < 0.35) part({ x: vx0 - 60, y, vx: rand(30, 70), vy: rand(-4, 4), life: 9, size: rand(26, 48), grow: 0.6, color: 'rgba(235,242,250,.07)' });
        if (Math.random() < 0.3) part({ x, y, vx: rand(-8, 8), vy: rand(-10, 4), life: 3, size: rand(1, 2), color: pick(B.pcol), add: true });
        break;
    }
    if (G.windForce) part({ x: G.windForce > 0 ? vx0 : vx0 + vw, y: vy0 + rand(0, vh), vx: G.windForce * 0.9, vy: 0, life: 1.2, size: 2.5, color: 'rgba(255,200,240,.35)', shape: 'streak' });
  }

  // Exploration and spawning
  exploreT -= dt;
  if (exploreT < 0) {
    exploreT = 0.25;
    const pcx = Math.floor((p.x + p.w / 2) / CPX), pcy = Math.floor((p.y + p.h / 2) / CPX);
    for (let j = -1; j <= 1; j++) for (let i = -2; i <= 2; i++) G.save.explored[pcx + i + ',' + (pcy + j)] = 1;
  }
  spawnT -= dt;
  if (spawnT < 0) {
    spawnT = 0.4;
    const pcx = Math.floor((p.x + p.w / 2) / CPX), pcy = Math.floor((p.y + p.h / 2) / CPX), px = p.x + p.w / 2, py = p.y + p.h / 2;
    // Foes wake at their posts when the player comes within reach (but not right on top of one),
    // nearest first, and no more than 32 are awake at once.
    const posts = [];
    for (let j = -2; j <= 2; j++) for (let i = -3; i <= 3; i++) {
      for (const sp of getChunk(pcx + i, pcy + j).spawns) {
        if (sp.ent || G.t - sp.deadAt < 90) continue;
        const d = Math.hypot(sp.x - px, sp.y - py);
        if (d >= 560 && d <= 1600) posts.push([d, sp]);
      }
    }
    if (posts.length && G.enemies.length < 32) {
      posts.sort((a, b) => a[0] - b[0]);
      for (const [, sp] of posts) {
        if (G.enemies.length >= 32) break;
        const e = makeEnemy(sp.type, sp.x, sp.y, sp.level, sp.biome, sp.hang, sp.guest);
        e.spawn = sp;
        sp.ent = e;
        G.enemies.push(e);
      }
    }
    for (const e of G.enemies) {
      if (e.summoned) continue;
      if (Math.hypot(e.x - px, e.y - py) > 2200) { e.dead = true; if (e.spawn) e.spawn.ent = null; }
    }
  }

  // Boss arenas
  if (!G.boss && !p.dead) {
    for (const site of SITES) {
      if (G.save.bosses[site.id]) continue;
      if (Math.abs(ptx - site.tx) <= site.w / 2 - 3 && Math.abs(pty - site.ty) <= site.h / 2) { spawnBoss(site); break; }
    }
  }
  updateGates();

  G.near = p.dead ? null : findNear();
  if (G.near && tapped('KeyE', 'Enter')) interact(G.near);

  // T: warp back to the plaza of this realm (the town square below, the marble plaza in Olympus)
  if (tapped('KeyT') && !p.dead) {
    if (G.boss) toast('No warping out of a boss fight!');
    else {
      const l = LANDMARKS.find(x => x.id === (BIOMES[BIOME_LIST[G.biome]].heaven ? 'oly_hub' : 'town'));
      teleport(l.x - 60, l.y - 4);
      sfx('shrine');
    }
  }

  saveT -= dt;
  if (saveT < 0) { saveT = 15; saveGame(); }

  // Camera
  const tx = p.x + p.w / 2 + p.vx * 0.25 - G.W / G.scale / 2, ty = p.y + p.h / 2 - 30 + Math.max(0, p.vy) * 0.12 - G.H / G.scale / 2;
  G.cam.x += (tx - G.cam.x) * Math.min(1, dt * 6);
  G.cam.y += (ty - G.cam.y) * Math.min(1, dt * 6);
}

// ---------- Main loop ----------
// A computer that cannot keep up gets a coarser picture, one step at a time, until it can. If a
// step makes no real difference the slowness is not the picture's doing (a screen that refreshes
// slowly, say, or a busy computer): that step is undone and the picture is left alone from then on.
const speed = { avg: 16, t: 0, before: 0, tried: false, done: false };
function watchSpeed(ms) {
  if (speed.done || G.scene !== 'play' || document.hidden || ms > 250 || ms <= 0) return;
  speed.avg += (ms - speed.avg) * 0.04;
  speed.t += ms;
  if (speed.t < 2500) return;
  speed.t = 0;
  if (speed.tried && speed.avg > speed.before * 0.9) { fine /= 0.8; speed.done = true; resize(); return; }
  speed.tried = false;
  // slower than about 45 frames a second, and room left to go coarser
  if (speed.avg > 22 && fine > 0.45) { speed.before = speed.avg; speed.tried = true; fine *= 0.8; resize(); }
}

let last = null, acc = 0;
// The game moves in fixed steps of 1/60 s, however fast the screen refreshes: on a 144 Hz or
// 165 Hz monitor it is drawn more often but plays exactly as it does at 60 Hz (jumps, knockback,
// spawns, everything). A slow frame runs up to four steps to catch up, then lets the rest go.
const STEP = 1 / 60;
function frame(now) {
  requestAnimationFrame(frame);
  // Time only between animation frames, and never negative.
  if (last === null) last = now;
  watchSpeed(now - last);
  const real = clamp((now - last) / 1000, 0, 0.25);
  last = now;
  updateTouch();
  acc += real;
  let n = 0;
  while (acc >= STEP && n < 4) {
    acc -= STEP;
    n++;
    let frozen = false;
    try { frozen = tick(STEP); } catch (e) { console.error(e && e.stack ? e.stack : e); }
    // During a hit freeze-frame, keep this step's presses so they act once play resumes.
    if (!frozen) endFrame();
  }
  if (n === 4) acc = 0;
  try { draw(real); } catch (e) { console.error(e && e.stack ? e.stack : e); }
  // the host hears "playing" from the player's first input in play until play is interrupted
  const playable = G.scene === 'play' && !!G.player && !G.player.dead && !G.intro;
  if (!playable) acted = false;
  hostPlaying(playable, acted);
}

// One fixed step of the game. Returns true during a hit freeze-frame.
function tick(dt) {
  if (!G.save) G.save = newSave();
  G.t += dt;
  G.cam.shake = Math.max(0, G.cam.shake - dt * 40);
  G.flash = Math.max(0, G.flash - dt);
  G.fade = Math.max(0, G.fade - dt * 1.5);
  if (G.announce.t > 0) G.announce.t -= dt;

  let frozen = false;
  if (G.scene === 'play') {
    if (G.hitstop > 0) { G.hitstop -= dt; updateFx(dt * 0.2); frozen = true; }
    else update(dt);
  } else if (G.scene === 'title') {
    titleUpdate(dt);
  } else if (G.scene === 'dead' || G.scene === 'ending') {
    updateFx(dt);
  }
  return frozen;
}

// Draw what the steps left behind. Cutscenes run on screen time, so they keep their own clock.
function draw(real) {
  if (!G.save) G.save = newSave();
  ctx.setTransform(G.dpr, 0, 0, G.dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (G.scene === 'cutscene') { drawCutscene(ctx, Math.min(real, 0.05)); return; }
  render(ctx);
  if (G.scene === 'map') drawMap(ctx);
}

// A slow drift over Limbo Market behind the title screen.
function titleUpdate(dt) {
  if (!G.save) G.save = newSave();
  if (!G.player) {
    G.player = makePlayer(-4 * T, -34);
    G.player.ground = true;
  }
  const p = G.player;
  p.runPhase += dt * 4;
  G.cam.x = -G.W / G.scale / 2 + Math.sin(G.t * 0.08) * 500;
  G.cam.y = -G.H / G.scale / 2 - 160 + Math.sin(G.t * 0.11) * 60;
  if (Math.random() < 0.4) part({ x: G.cam.x + rand(0, G.W / G.scale), y: G.cam.y + rand(0, G.H / G.scale), vx: rand(-10, 10), vy: rand(-20, -5), life: 3, size: rand(1, 2.2), color: '#c9baff', add: true });
  updateFx(dt);
}

// ---------- Input wiring ----------
let acted = false;   // has the player done anything since play last began?
// A key that closes a conversation, a shop or a menu does nothing more than that: without this,
// the E that ended a conversation was also taken as E to talk, and started it again.
function onKey(code) {
  const was = G.scene;
  handleKey(code);
  if (was !== 'play' && G.scene === 'play') swallow(code);
}
function handleKey(code) {
  if (inAdBreak()) return;
  initAudio();
  if (devOpen()) return;
  if (G.scene === 'play') acted = true;
  if (code === 'KeyN') { setMuted(!muted); $('btn-mute').textContent = 'Sound: ' + (muted ? 'Off' : 'On'); toast(muted ? 'Sound off' : 'Sound on', 1200); return; }
  switch (G.scene) {
    case 'cutscene': cutsceneKey(code); break;
    case 'play':
      if (G.intro) { G.intro.t = Math.max(G.intro.t, FALL - 0.12); break; }
      if (code === 'Escape' || code === 'KeyP') pause();
      else if (code === 'KeyM' || code === 'Tab') openMap();
      else if (code === 'KeyR' && !G.player.dead) openArsenal(saveGame);
      break;
    case 'arsenal':
      if (code === 'Escape' || code === 'KeyR') closeArsenal();
      break;
    case 'map':
      if (code === 'Escape' || code === 'KeyM' || code === 'Tab') closeMap();
      break;
    case 'shop':
      if (code === 'Escape' || code === 'KeyE') closeShop();
      break;
    case 'dialog':
      if (code === 'KeyE' || code === 'Enter' || code === 'Space' || code === 'Escape') advanceDialog();
      break;
    case 'pause':
      if (code === 'Escape' || code === 'KeyP') resume();
      break;
    case 'dead':
      if (code === 'Enter' || code === 'Space') respawn();
      break;
  }
}

function pause() { G.scene = 'pause'; show('pause'); saveGame(); }
function resume() { hide('pause'); hide('controls'); G.scene = 'play'; }

function openMap() {
  const p = G.player;
  G.map.x = (p.x + p.w / 2) / T;
  G.map.y = (p.y + p.h / 2) / T;
  G.scene = 'map';
  sfx('ui');
}
function closeMap() { G.scene = 'play'; }

canvas.addEventListener('pointerdown', e => {
  initAudio();
  if (G.scene === 'play') acted = true;
  if (G.scene !== 'map') return;
  const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  // shrine travel
  if (!G.boss) {
    for (const id in G.save.shrines) {
      const s = shrinePos(id);
      if (!s) continue;
      const [sx, sy] = mapToScreen(s.x / T, s.y / T - 1);
      if (Math.hypot(sx - x, sy - y) < 12) {
        closeMap();
        teleport(s.x, s.y - 6);
        sfx('portal');
        toast('Travelled to ' + (s.name || 'shrine') + '.');
        return;
      }
    }
  }
  G.map.drag = { x, y, mx: G.map.x, my: G.map.y };
});
canvas.addEventListener('pointermove', e => {
  const r = canvas.getBoundingClientRect();
  G.mouseX = e.clientX - r.left;
  G.mouseY = e.clientY - r.top;
  if (G.scene === 'map' && G.map.drag && e.buttons) {
    G.map.x = G.map.drag.mx - (G.mouseX - G.map.drag.x) / G.map.zoom;
    G.map.y = G.map.drag.my - (G.mouseY - G.map.drag.y) / G.map.zoom;
  }
});
addEventListener('pointerup', () => { G.map.drag = null; });
canvas.addEventListener('wheel', e => {
  if (G.scene !== 'map') return;
  G.map.zoom = clamp(G.map.zoom * (e.deltaY > 0 ? 0.85 : 1.18), 0.25, 8);
});

$('dialog').addEventListener('click', () => advanceDialog());
$('shop').querySelector('[data-close]').onclick = () => closeShop();
$('arsenal').querySelector('[data-close]').onclick = () => closeArsenal();
// A new journey: straight into play, with the fall. The first one on a new device starts by
// itself, with no menu, no advert and no click; one started later from the title may be preceded
// by an advert, as returning to play always may.
function newJourney(first) {
  const go = () => {
    hide('title');
    G.player = null;
    startGame(newSave());
    G.announce.t = 0;
    beginFall();
  };
  if (first) go(); else adBreak(hush, go);
}
let confirmNew = 0;
$('btn-new').onclick = () => {
  initAudio();
  if (inAdBreak()) return;
  if (loadSave() && performance.now() - confirmNew > 3000) {
    confirmNew = performance.now();
    $('btn-new').textContent = 'Click again to overwrite your save';
    setTimeout(() => { $('btn-new').textContent = 'New Journey'; }, 3000);
    return;
  }
  sfx('ui');
  newJourney(false);
};
// The story of the fall, told in full, for anyone who wants it. Back to the title afterwards.
$('btn-story').onclick = () => {
  initAudio();
  sfx('ui');
  hide('title');
  playCutscene('prelude', () => {
    G.scene = 'title';
    setTheme('title');
    refreshTitle();
    show('title');
  });
};
$('btn-continue').onclick = () => {
  initAudio();
  const s = loadSave();
  if (!s || inAdBreak()) return;
  adBreak(hush, () => {
    G.player = null;
    startGame(s);
  });
};
const openControls = () => { show('controls'); sfx('ui'); };
$('btn-controls').onclick = openControls;
$('btn-pause-controls').onclick = openControls;
document.querySelectorAll('#controls [data-close]').forEach(b => (b.onclick = () => hide('controls')));
$('btn-resume').onclick = resume;
$('btn-pause-map').onclick = () => { hide('pause'); openMap(); };
$('btn-pause-weapons').onclick = () => { hide('pause'); openArsenal(saveGame); };
$('btn-mute').onclick = () => { setMuted(!muted); $('btn-mute').textContent = 'Sound: ' + (muted ? 'Off' : 'On'); };
$('btn-mute').textContent = 'Sound: ' + (muted ? 'Off' : 'On');
$('btn-quit').onclick = () => {
  saveGame();
  hide('pause');
  G.scene = 'title';
  G.player = null;
  G.save = null;
  resetWorld();
  setTheme('title');
  refreshTitle();
  show('title');
};
$('btn-respawn').onclick = respawn;
let endingNext = null;
$('btn-ending').onclick = () => {
  hide('ending');
  const next = endingNext;
  endingNext = null;
  if (next) { next(); return; }
  G.scene = 'play';
  setTheme(BIOME_LIST[G.biome]);
};

function refreshTitle() {
  const s = loadSave();
  $('btn-continue').style.display = s ? '' : 'none';
  if (s) $('btn-continue').textContent = s.bosses.zeus ? 'Continue  ·  Olympus conquered' : s.bosses.hades ? `Continue  ·  ${GODS.filter(x => s.bosses[x.id]).length}/4 Sigils` : `Continue  ·  ${SITES.slice(0, 4).filter(x => s.bosses[x.id]).length}/4 Seals`;
}

initInput(canvas, onKey);
initTouch({ onKey, label: () => (G.scene === 'play' && G.near && interactLabel(G.near)) || '', bombs: () => !!G.save && stats().hasBombs });
initDev();
onHostMute(setSiteMuted);
// leaving the tab or putting the phone down pauses the game
document.addEventListener('visibilitychange', () => { if (document.hidden && G.scene === 'play' && G.player && !G.player.dead) pause(); });
refreshTitle();
// Sound can only start, or restart after the phone has put it to sleep, inside a tap, click or key.
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) document.addEventListener(ev, () => initAudio(), { passive: true });
// clicking away from the game (to another tab, window or part of the page) pauses it too
addEventListener('blur', () => { if (G.scene === 'play' && G.player && !G.player.dead && !G.intro) pause(); });
// Key names on the screen follow this keyboard: Q and Z on a French one where an English one
// has A and W. Single capital letters in the controls list and the menu footers are renamed.
layoutReady.then(() => {
  document.querySelectorAll('#controls .for-keys kbd, #shop footer, #arsenal footer').forEach(el => {
    el.textContent = el.textContent.replace(/\b([A-Z])\b/g, (m, L) => keyName('Key' + L));
  });
});
setTheme('title');
requestAnimationFrame(frame);
addEventListener('beforeunload', saveGame);
window.__gameReady = 1;
// Tell the host the game is ready once its own code and its fonts are in.
const FONTS = ['900 20px "Cinzel Decorative"', '700 20px "Cinzel Decorative"', '700 16px Cinzel', '500 16px Cinzel', '400 16px Nunito', '800 16px Nunito', '900 16px Nunito'];
const fonts = document.fonts && document.fonts.load ? Promise.all(FONTS.map(f => document.fonts.load(f).catch(() => {}))) : Promise.resolve();
// Someone new goes straight into play; someone with a journey under way gets the title, with
// Continue first.
// The title stays hidden until the host is up: on CrazyGames the save lives on the site, so
// whether this is someone new can only be known then.
hide('title');
const boot = () => {
  hostLoaded();
  // a phone or tablet, by the host's own reckoning, gets the touch controls from the start
  if (/^(mobile|tablet)$/.test(hostDevice() || '')) G.touch = true;
  if (G.scene !== 'title') return;
  if (!loadSave()) { newJourney(true); return; }
  refreshTitle();
  show('title');
};
Promise.all([hostInit(), fonts]).then(boot, boot);
