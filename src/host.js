// The game's link to the site that hosts it: Poki or CrazyGames, whichever SDK the page loaded
// before the game. Anywhere else (the game's own website, a computer) every call here quietly
// does nothing and saves go to the browser's own storage.
const poki = () => window.PokiSDK || null;
// CrazyGames' SDK may only be used once it has started, and never when it says it is 'disabled'
// (then every call throws).
let cgOn = false;
const cg = () => (cgOn ? window.CrazyGames.SDK : null);
let playing = false, inBreak = false;
const listeners = { mute: null };

// Start the host's SDK. Resolves either way, so a failure never blocks the game.
export function hostInit() {
  const s = poki();
  if (s) { try { return s.init().catch(() => {}); } catch (e) { return Promise.resolve(); } }
  const C = window.CrazyGames && window.CrazyGames.SDK;
  if (!C) return Promise.resolve();
  try {
    return Promise.resolve(C.init()).then(() => {
      cgOn = C.environment === 'crazygames' || C.environment === 'local';
      if (!cgOn) return;
      // the site's own mute setting wins over the game's
      try {
        C.game.addSettingsChangeListener(st => listeners.mute && listeners.mute(!!st.muteAudio));
        if (listeners.mute) listeners.mute(!!(C.game.settings && C.game.settings.muteAudio));
      } catch (e) {}
    }, () => {});
  } catch (e) { return Promise.resolve(); }
}

// The host can mute the game (CrazyGames' sound setting). `fn(on)` is told now and on every change.
export function onHostMute(fn) {
  listeners.mute = fn;
  try { const C = cg(); if (C && C.game.settings) fn(!!C.game.settings.muteAudio); } catch (e) {}
}

// What kind of device the host says this is ('mobile', 'tablet' or 'desktop'), or null if it
// doesn't say. CrazyGames asks games to go by this, not by touch alone.
export function hostDevice() {
  try { const C = cg(), d = C && C.user && C.user.systemInfo && C.user.systemInfo.device; return (d && d.type) || null; } catch (e) { return null; }
}

// Everything is loaded.
export function hostLoaded() {
  try { const s = poki(); if (s) s.gameLoadingFinished(); } catch (e) {}
}

// Tell the host whether the player is playing. Poki hears it from the first input in play;
// CrazyGames as soon as the game can be played (so it can measure how long that took to load).
// Repeats are ignored, and nothing is sent while an advert is showing.
export function hostPlaying(playable, acted) {
  const on = cg() ? playable : playable && acted;
  if (inBreak || on === playing) return;
  playing = on;
  try {
    const s = poki(), C = cg();
    if (s) on ? s.gameplayStart() : s.gameplayStop();
    else if (C) on ? C.game.gameplayStart() : C.game.gameplayStop();
  } catch (e) {}
}

// A moment worth celebrating (a boss beaten): CrazyGames shows it off. Used sparingly.
export function hostHappy() {
  try { const C = cg(); if (C) C.game.happytime(); } catch (e) {}
}

export const inAdBreak = () => inBreak;

// A natural pause on the way back into play (a new game, a continue, rising after a fall). The
// host may show an advert here. Sound is hushed and input ignored until it is over, then `then` runs.
export function adBreak(hush, then) {
  const s = poki(), C = cg();
  if (!s && !C) { then(); return; }
  if (inBreak) return;
  hostPlaying(false, false);
  inBreak = true;
  let done = false, started = false;
  const go = () => {
    if (done) return;
    done = true;
    inBreak = false;
    hush(false);
    then();
  };
  if (s) {
    hush(true);
    try { s.commercialBreak(() => {}).then(go, go); } catch (e) { go(); }
    return;
  }
  try {
    C.ad.requestAd('midgame', {
      adStarted: () => { started = true; hush(true); },
      adFinished: go,
      adError: go,
    });
    // no advert to show and no word from the site: carry on rather than wait for ever
    setTimeout(() => { if (!started) go(); }, 5000);
  } catch (e) { go(); }
}

// ---------- Saves ----------
// On CrazyGames progress is kept by the site (it follows a signed-in player to other devices);
// anywhere else, in this browser.
export function store(key, value) {
  try { const C = cg(); if (C) { C.data.setItem(key, value); return; } } catch (e) {}
  try { localStorage.setItem(key, value); } catch (e) {}
}
export function fetchStored(key) {
  try { const C = cg(); if (C) return C.data.getItem(key); } catch (e) {}
  try { return localStorage.getItem(key); } catch (e) { return null; }
}
