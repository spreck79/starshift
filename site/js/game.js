/* Starshift: one board, six shapes. Copyright (c) 2026 spreck79, MIT License. */
(function () {
  'use strict';

  var COLS = 10, ROWS = 16;
  var MORPH_MS = 1100;
  var ORDER = ['snake', 'bricks', 'blocks', 'mines', 'shooter', 'runner'];
  var NAMES = { snake: 'Snake', bricks: 'Brick breaker', blocks: 'Falling blocks', mines: 'Mine sweeper', shooter: 'Shooter', runner: 'Runner' };
  var BEST_KEY = 'starshift-best', NAME_KEY = 'starshift-name', SOUND_KEY = 'starshift-sound';
  var LB_URL = (window.MORPH_CONFIG && window.MORPH_CONFIG.leaderboardUrl) || '';

  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var stage = document.getElementById('stage');
  var overlay = document.getElementById('overlay');
  var toastEl = document.getElementById('toast');
  var padEl = document.getElementById('pad');
  var soundBtn = document.getElementById('sound');
  var el = {
    score: document.getElementById('score'), combo: document.getElementById('combo'),
    best: document.getElementById('best'), lives: document.getElementById('lives'),
    loop: document.getElementById('loop'), goal: document.getElementById('goal'),
    prog: document.getElementById('prog'), track: document.querySelectorAll('#track li')
  };

  var cell = 28;
  var DEBUG = /[?&]debug\b/.test(location.search);
  var reduced = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var coarse = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  var sidewaysQ = window.matchMedia && matchMedia('(pointer: coarse) and (orientation: landscape) and (max-height: 500px)');

  /* ---------- colors from the spreck79 tokens (both themes) ---------- */
  var C = {};
  function readColors() {
    var s = getComputedStyle(document.documentElement);
    ['surface', 'surface-alt', 'ink', 'ink-muted', 'line', 'primary', 'on-primary', 'secondary', 'accent', 'pop', 'focus']
      .forEach(function (k) { C[k] = s.getPropertyValue('--' + k).trim(); });
  }
  readColors();
  new MutationObserver(readColors).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  /* ---------- helpers ---------- */
  function rnd(n) { return Math.floor(Math.random() * n); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function same(a, b) { return !!(a && b && a.c === b.c && a.r === b.r); }
  function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = rnd(i + 1), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function inside(c, r) { return c >= 0 && c < COLS && r >= 0 && r < ROWS; }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return '&#' + ch.charCodeAt(0) + ';'; }); }
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function load(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }

  /* ---------- game state ---------- */
  var G = {
    state: 'title', mode: 'snake', score: 0, lives: 3, loop: 0, best: 0, comfort: false,
    carry: [], m: null, morphT: 0, nextMode: null, swapped: false, modeT: 0,
    combo: 1, comboN: 0, comboT: 0, freeze: 0, flash: 0, flashCol: 'primary', shake: 0,
    held: {}, pointerX: null, lastMsg: '', overAt: 0, lostThisLoop: false,
    twist: null, rush: null, visited: [], newLoop: false, mfx: null, clock: 0
  };
  G.best = parseInt(load(BEST_KEY), 10) || 0;

  /* ---------- loop twists: from loop 2, each loop gets one surprise rule ---------- */
  var TWISTS = {
    mirror: { name: 'Mirror', help: 'Left and right are swapped!' },
    turbo:  { name: 'Turbo', help: 'Everything is faster!' },
    golden: { name: 'Golden', help: 'Double points all loop!' }
  };
  var TWIST_MS = 15000;
  function pickTwist() {
    var keys = Object.keys(TWISTS).filter(function (k) { return k !== G.lastTwist; });
    G.twist = G.lastTwist = keys[rnd(keys.length)];
    G.twistT = TWIST_MS;
  }
  /* a twist is a short surprise: it ends after 15 seconds of play */
  function tickTwist(dt) {
    if (!G.twist) return;
    G.twistT -= dt;
    if (G.twistT <= 0) { toast(TWISTS[G.twist].name + ' twist is over'); G.twist = null; }
  }
  /* how fast things run: the loop number, or in free play a step up with every star */
  function pace() { return G.free ? (G.freeStars || 0) * 0.7 : G.loop; }
  function slower() { return G.twist === 'turbo' ? 0.8 : 1; }   /* multiply step times */
  function faster() { return G.twist === 'turbo' ? 1.2 : 1; }   /* multiply speeds */
  function mirrorKey(k) {
    if (G.twist !== 'mirror') return k;
    return k === 'left' ? 'right' : k === 'right' ? 'left' : k;
  }

  /* ---------- star rush: a bonus that shrinks once the star is in play ----------
     In Mine sweeper it is a fuse: when it burns out, a mine goes off. */
  function startRush(seconds, fuse, noBonus) {
    G.rush = { left: seconds * 1000, total: seconds * 1000, max: noBonus ? 0 : 300 * (G.loop + 1), fuse: !!fuse, over: false };
  }
  function rushBonus() {
    var r = G.rush;
    return r && !r.over && r.max ? Math.round(r.max * r.left / r.total) : 0;
  }
  function tickRush(dt) {
    var r = G.rush;
    if (!r || r.over) return;
    var before = Math.ceil(r.left / 1000);
    r.left -= dt;
    var after = Math.ceil(r.left / 1000);
    if (after < before && after > 0 && after <= (r.fuse ? 8 : 5)) sfx(r.fuse ? 'warn' : 'tick');   /* tick down the last seconds */
    if (r.left > 0) return;
    r.left = 0; r.over = true;
    if (r.fuse && G.mode === 'mines') Mines.fuseOut(G.m);
    else if (r.max) toast('Star rush over. Still grab the star!');
  }

  /* plain points (bonuses) */
  function addScore(n, x, y) {
    if (!n) return;
    if (G.twist === 'golden') n *= 2;
    G.score += n;
    if (!G.comfort && !G.free && G.score > G.best) { G.best = G.score; store(BEST_KEY, String(G.best)); }
    if (x !== undefined && n >= 10) popText('+' + n, x, y, n >= 200 ? 'primary' : 'ink');
  }
  /* points from playing: builds the combo (x1 to x4), which fades after 2.5 seconds */
  function gain(base, x, y) {
    G.comboN++;
    var was = G.combo;
    G.combo = Math.min(4, 1 + Math.floor(G.comboN / 3));
    if (G.combo > was) { bigText('COMBO \u00d7' + G.combo, G.combo >= 4 ? 'primary' : 'pop'); sfx('combo' + G.combo); }
    G.comboT = 2500;
    addScore(base * G.combo, x, y);
  }

  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 1700);
  }

  /* ---------- sound (tiny square-wave blips, no files) ---------- */
  /* sound setting: 'all' = music and effects, 'fx' = effects only, 'off' = muted */
  var soundMode = load(SOUND_KEY);
  if (soundMode === 'on' || !soundMode) soundMode = 'all';
  if (['all', 'fx', 'off'].indexOf(soundMode) < 0) soundMode = 'all';
  var AC = null, soundOn = soundMode !== 'off';
  function audio() {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') {
      var p = AC.resume();
      if (p && p.catch) p.catch(function () {});
    }
    return AC;
  }
  /* chiptune pulse waves (thin 12.5% and hollow 25% duty), built once; plain types pass through */
  var WAVES = {};
  function setWave(o, type) {
    if (type !== 'pulse12' && type !== 'pulse25') { o.type = type; return; }
    try {
      if (!WAVES[type]) {
        var d = type === 'pulse12' ? 0.125 : 0.25, N = 28, re = new Float32Array(N), im = new Float32Array(N);
        for (var k = 1; k < N; k++) re[k] = 2 / (k * Math.PI) * Math.sin(k * Math.PI * d);
        WAVES[type] = AC.createPeriodicWave(re, im);
      }
      o.setPeriodicWave(WAVES[type]);
    } catch (e) { o.type = 'square'; }
  }
  /* effects bus: every effect goes through a soft limiter (clean below 0.4, never above 0.6),
     so a pile-up of booms can't clip, and a count of live effect voices caps CPU */
  var FXBUS = null, NOISE = null, ENDS = [], LIVE_MAX = 48;
  function fxOut() {
    if (FXBUS) return FXBUS;
    try {
      var ws = AC.createWaveShaper(), N = 2048, curve = new Float32Array(N);
      for (var i = 0; i < N; i++) {
        var x = i / (N - 1) * 2 - 1, a = Math.abs(x);
        curve[i] = (x < 0 ? -1 : 1) * (a <= 0.4 ? a : 0.4 + 0.2 * Math.tanh((a - 0.4) / 0.2));
      }
      ws.curve = curve;
      ws.connect(AC.destination);
      FXBUS = ws;
    } catch (e) { FXBUS = AC.destination; }
    return FXBUS;
  }
  function noiseBuf() {
    if (!NOISE) {
      var len = Math.floor(AC.sampleRate), buf = AC.createBuffer(1, len, AC.sampleRate), d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      NOISE = buf;
    }
    return NOISE;
  }
  function track(end) { ENDS.push(end); }
  /* shared click-free envelope: rise from 0.0001 (4 ms, or a slower swell), then fade out */
  function env(g, t, dur, vol, att) {
    att = Math.min(att || 0.004, dur * 0.6);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  /* one short note with a click-free envelope and an optional pitch slide */
  function blip(f, t, dur, type, slide, vol, dest, att) {
    var o = AC.createOscillator(), g = AC.createGain();
    setWave(o, type);
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    env(g, t, dur, vol, att);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.03);
    track(t + dur);
  }
  /* a burst of filtered noise: 'noise-lp' (thumps), 'noise-bp' (whooshes), 'noise-hp' (sparkle).
     f is the filter frequency, slide sweeps it */
  function hiss(f, t, dur, type, slide, vol, dest, att) {
    var s = AC.createBufferSource(), fl = AC.createBiquadFilter(), g = AC.createGain();
    s.buffer = noiseBuf();
    fl.type = type === 'noise-bp' ? 'bandpass' : type === 'noise-hp' ? 'highpass' : 'lowpass';
    fl.Q.value = type === 'noise-bp' ? 1.1 : 0.7;
    fl.frequency.setValueAtTime(f, t);
    if (slide) fl.frequency.exponentialRampToValueAtTime(slide, t + dur);
    env(g, t, dur, vol, att);
    s.connect(fl); fl.connect(g); g.connect(dest);
    s.start(t, Math.random() * 0.4); s.stop(t + dur + 0.03);
    track(t + dur);
  }
  /* effects, all in C major so they sit on the tune.
     each note: [frequency (or a list to pick one from), seconds, wave, slide-to frequency, volume, gap to next note, attack]
     default volume: pulse 0.045, triangle 0.07, noise 0.2. Music leads play around 0.02, so effects sit on top. */
  var SFX = {
    eat:   [[784, 0.06, 'pulse25', 1175]],
    hit:   [[[1047, 1175, 1319, 1568, 1760], 0.045, 'pulse12']],
    bonk:  [[330, 0.07, 'triangle', 196]],
    star:  [[1319, 0.05, 'pulse25'], [1568, 0.05, 'pulse25'], [2093, 0.18, 'triangle', 0, 0.06]],
    lose:  [[440, 0.14, 'triangle', 0, 0.06], [349, 0.14, 'triangle', 0, 0.06], [294, 0.45, 'triangle', 262, 0.06]],
    line:  [[784, 0.05, 'pulse25'], [1047, 0.05, 'pulse25'], [1319, 0.05, 'pulse25'], [1568, 0.15, 'pulse25', 0, 0.045]],
    open:  [[1760, 0.03, 'triangle', 1568, 0.045]],
    flag:  [[587, 0.035, 'pulse25'], [784, 0.06, 'pulse25']],
    drop:  [[392, 0.02, 'pulse12', 0, 0.02, 0], [196, 0.08, 'triangle', 92, 0.09]],
    morph: [[392, 0.06, 'pulse25'], [523, 0.06, 'pulse25'], [659, 0.06, 'pulse25'], [784, 0.06, 'pulse25'],
            [1047, 0.34, 'triangle', 0, 0.06, 0], [784, 0.34, 'pulse25', 0, 0.022]],
    life:  [[523, 0.05, 'pulse25'], [659, 0.05, 'pulse25'], [784, 0.05, 'pulse25'], [1047, 0.05, 'pulse25'], [1319, 0.05, 'pulse25'],
            [1568, 0.22, 'triangle', 0, 0.06, 0], [2093, 0.22, 'pulse12', 0, 0.018]],
    /* combos: "ta-ta-TING", the landing note climbs the C chord: E, then G, then high C with a sparkle */
    combo2: [[880, 0.035, 'pulse25', 0, 0.04, 0.05], [880, 0.035, 'pulse25', 0, 0.04, 0.05],
             [1319, 0.13, 'triangle', 0, 0.065, 0], [659, 0.1, 'pulse25', 0, 0.02]],
    combo3: [[988, 0.035, 'pulse25', 0, 0.042, 0.05], [988, 0.035, 'pulse25', 0, 0.042, 0.05],
             [1568, 0.16, 'triangle', 0, 0.07, 0], [784, 0.12, 'pulse25', 0, 0.022, 0], [1175, 0.12, 'pulse12', 0, 0.014]],
    combo4: [[1047, 0.035, 'pulse25', 0, 0.045, 0.05], [1047, 0.035, 'pulse25', 0, 0.045, 0.05], [1319, 0.035, 'pulse25', 0, 0.045, 0.045],
             [2093, 0.26, 'triangle', 0, 0.07, 0], [1047, 0.22, 'pulse25', 0, 0.026, 0], [1568, 0.22, 'pulse12', 0, 0.016, 0],
             [6000, 0.2, 'noise-hp', 9000, 0.05]],
    /* explosion: low-passed noise closing down plus a falling sub thump */
    boom:  [[2200, 0.28, 'noise-lp', 160, 0.3, 0], [140, 0.22, 'triangle', 42, 0.11]],
    /* laser: tiny soft downward "pew" */
    zap:   [[[1568, 1760], 0.04, 'triangle', 784, 0.032]],
    /* hard drop: short dark thud and a low knock */
    slam:  [[1300, 0.12, 'noise-lp', 120, 0.24, 0], [98, 0.16, 'triangle', 41, 0.12, 0], [196, 0.05, 'pulse25', 98, 0.028]],
    /* power-up: a G-major run up two octaves, landing on a bright held G */
    powerup: [[587, 0.04, 'pulse25', 0, 0.04, 0.035], [784, 0.04, 'pulse25', 0, 0.04, 0.035], [988, 0.04, 'pulse25', 0, 0.04, 0.035],
              [1175, 0.04, 'pulse25', 0, 0.04, 0.035], [1568, 0.2, 'triangle', 0, 0.07, 0], [2349, 0.14, 'pulse12', 0, 0.015]],
    /* board transforms: band-passed noise swelling up and sweeping high */
    whoosh: [[350, 0.5, 'noise-bp', 4200, 0.2, 0.5, 0.22]],
    /* run begins: "da-da-DA-DAAA" G G C E */
    start: [[784, 0.06, 'pulse25', 0, 0.045, 0.09], [784, 0.06, 'pulse25', 0, 0.045, 0.1], [1047, 0.1, 'pulse25', 0, 0.045, 0.13],
            [1319, 0.3, 'triangle', 0, 0.07, 0], [1047, 0.26, 'pulse12', 0, 0.018]],
    /* run over: soft G E D, settling on C (waits for 'lose' to finish first) */
    gameover: [[784, 0.17, 'triangle', 0, 0.055, 0.16], [659, 0.17, 'triangle', 0, 0.055, 0.16], [587, 0.17, 'triangle', 0, 0.055, 0.17],
               [523, 0.6, 'triangle', 0, 0.06, 0], [262, 0.55, 'pulse25', 0, 0.018]],
    /* new best: G G C E, D E, high C held over a C chord */
    newbest: [[784, 0.06, 'pulse25', 0, 0.045, 0.08], [784, 0.06, 'pulse25', 0, 0.045, 0.08], [1047, 0.06, 'pulse25', 0, 0.045, 0.08],
              [1319, 0.1, 'pulse25', 0, 0.045, 0.14], [1175, 0.06, 'pulse25', 0, 0.045, 0.08], [1319, 0.06, 'pulse25', 0, 0.045, 0.09],
              [2093, 0.45, 'triangle', 0, 0.07, 0], [1047, 0.4, 'pulse25', 0, 0.025, 0], [1568, 0.4, 'pulse12', 0, 0.016, 0],
              [7000, 0.3, 'noise-hp', 10000, 0.04]],
    /* 1UP appeared: two bell pings, G then high C */
    oneupspawn: [[1568, 0.14, 'triangle', 0, 0.065, 0], [784, 0.1, 'pulse12', 0, 0.016, 0.12],
                 [2093, 0.18, 'triangle', 0, 0.065, 0], [1047, 0.14, 'pulse12', 0, 0.016]],
    /* 1UP grabbed: a zig-zag staircase up (up a 5th, down a 3rd...), then a held C chord with sparkle */
    oneup: [[523, 0.05, 'pulse25', 0, 0.045, 0.05], [784, 0.05, 'pulse25', 0, 0.045, 0.05], [659, 0.05, 'pulse25', 0, 0.045, 0.05],
            [1047, 0.05, 'pulse25', 0, 0.045, 0.05], [880, 0.05, 'pulse25', 0, 0.045, 0.05], [1319, 0.05, 'pulse25', 0, 0.045, 0.05],
            [1175, 0.05, 'pulse25', 0, 0.045, 0.05], [1568, 0.05, 'pulse25', 0, 0.045, 0.06],
            [2093, 0.42, 'triangle', 0, 0.07, 0], [1047, 0.4, 'pulse25', 0, 0.026, 0], [1568, 0.4, 'pulse12', 0, 0.016, 0],
            [6500, 0.35, 'noise-hp', 11000, 0.045]],
    /* mode returns at a higher level: E A D, sweeping up to G */
    levelup: [[659, 0.035, 'pulse25', 0, 0.04, 0.035], [880, 0.035, 'pulse25', 0, 0.04, 0.035], [1175, 0.04, 'pulse25', 1568, 0.04, 0.04],
              [1568, 0.15, 'triangle', 0, 0.065, 0], [3136, 0.1, 'pulse12', 0, 0.01]],
    /* timers: a tiny tick, and a tenser double beep on the leading note B */
    tick:  [[2093, 0.022, 'triangle', 0, 0.05]],
    warn:  [[988, 0.04, 'pulse25', 0, 0.04, 0.07], [988, 0.05, 'pulse25', 932, 0.04]]
  };
  /* fast-repeat effects skip if the same one started very recently; long ones can wait a beat */
  var SFX_GAP = { zap: 0.06, boom: 0.05, tick: 0.05, hit: 0.035, open: 0.035, eat: 0.035, bonk: 0.035, flag: 0.035, slam: 0.06, warn: 0.2 };
  var SFX_DELAY = { gameover: 0.6, newbest: 0.7 };
  var SFX_LAST = {};
  function sfx(name) {
    if (!soundOn || !Object.prototype.hasOwnProperty.call(SFX, name)) return;
    try {
      audio();
      var now = AC.currentTime;
      if (SFX_GAP[name] && SFX_LAST[name] !== undefined && now - SFX_LAST[name] < SFX_GAP[name] && now >= SFX_LAST[name]) return;
      ENDS = ENDS.filter(function (e) { return e > now; });
      if (ENDS.length >= LIVE_MAX) return;
      SFX_LAST[name] = now;
      var t = now + 0.005 + (SFX_DELAY[name] || 0), out = fxOut();
      SFX[name].forEach(function (n) {
        var f = typeof n[0] === 'number' ? n[0] : n[0][Math.floor(Math.random() * n[0].length)];
        var noise = n[2].indexOf('noise') === 0;
        var vol = n[4] || (noise ? 0.2 : n[2] === 'triangle' ? 0.07 : 0.045);
        (noise ? hiss : blip)(f, t, n[1], n[2], n[3], vol, out, n[6]);
        t += n.length > 5 ? n[5] : n[1] * 0.9;
      });
    } catch (e) {}
  }
  function tone(freq, dur) {
    if (!soundOn) return;
    try { audio(); blip(freq, AC.currentTime + 0.005, dur, 'triangle', 0, 0.06, fxOut()); } catch (e) {}
  }
  /* ---------- music: six original chiptune songs, one per mode, played live ----------
     All songs share one tempo, the key of C major and one bar grid, so they can change on the beat.
     Lead notes are "step:note:length" in 16th notes (# = sharp, so A#5 is B flat).
     Snake     16 bars  C Am F G | C Am F-G C | F G Em Am | Dm Em F G7   bouncy, shuffled
     Bricks     8 bars  C G Am F | C G F-G C                             punchy, staccato hits
     Blocks     8 bars  Am F C G | Am F Dm Em                            driving 8th-note runs
     Mines      8 bars  F C Dm G | F Em Dm G                             calm, long notes, music box
     Shooter    8 bars  C G Am F-G | C Bb Ab-Bb C                        heroic fanfare, gallop bass
     Runner     8 bars  C Dm Em F | Am Dm F-G C                          on the road: buzzy octave bass, syncopated hook */
  var HOOK1 = '0:G5:2 2:E5:1 3:G5:3 6:C6:2 8:A5:3 11:G5:5';
  var HOOK2 = '0:E5:2 2:C5:1 3:E5:3 6:A5:2 8:G5:3 11:E5:5';
  var CHORDS = { C: [60, 64, 67], Am: [57, 60, 64], F: [57, 60, 65], G: [55, 59, 62], Dm: [57, 62, 65], Em: [55, 59, 64],
                 G7: [55, 59, 65], Bb: [58, 62, 65], Ab: [56, 60, 63] };
  var ROOTS = { C: 48, Am: 45, F: 41, G: 43, Dm: 38, Em: 40, G7: 43, Bb: 46, Ab: 44 };
  /* when a transition lands on a chord, the riser plays this chord just before it (if the song itself doesn't lead in) */
  var LEAD_IN = { C: 'G7', Am: 'Em', F: 'C', G: 'Dm', G7: 'Dm', Dm: 'Am', Em: 'Am', Bb: 'F', Ab: 'Bb' };
  /* bass patterns: 16th step -> semitones above the chord root */
  var BASS = {
    bounce: { 0: 0, 4: 7, 6: 12, 8: 0, 12: 7, 14: 12 },
    punch:  { 0: 0, 3: 0, 6: 12, 8: 0, 11: 7, 14: 12 },
    drive:  { 0: 0, 2: 12, 4: 0, 6: 12, 8: 0, 10: 12, 12: 0, 14: 12 },
    calm:   { 0: 0, 8: 7 },
    gallop: { 0: 0, 3: 0, 4: 12, 8: 0, 11: 0, 12: 7, 14: 12 },
    road:   { 0: 0, 2: 12, 4: 0, 6: 12, 8: 0, 10: 12, 12: 7, 14: 12 }
  };
  var ALL16 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  var EIGHTHS = [0, 2, 4, 6, 8, 10, 12, 14];
  var SONGS = {
    snake: {
      chords: [['C'], ['Am'], ['F'], ['G'], ['C'], ['Am'], ['F', 'G'], ['C'], ['F'], ['G'], ['Em'], ['Am'], ['Dm'], ['Em'], ['F'], ['G7']],
      lead: [HOOK1, HOOK2,
        '0:F5:2 2:A5:1 3:C6:3 6:A5:2 8:G5:2 10:F5:2 12:A5:4',
        '0:B5:2 2:A5:1 3:G5:3 6:D5:2 8:G5:6',
        HOOK1, HOOK2,
        '0:F5:2 2:A5:1 3:C6:3 6:A5:2 8:B5:3 11:A5:2 13:B5:3',
        '0:C6:4 4:G5:2 6:E5:2 8:C5:4',
        '0:C6:3 3:A5:3 6:F5:2 8:A5:4 12:G5:2 14:A5:2',
        '0:B5:3 3:G5:3 6:D5:2 8:G5:4 12:A5:2 14:B5:2',
        '0:B5:6 6:G5:2 8:E5:2 10:G5:2 12:B5:4',
        '0:C6:6 6:B5:2 8:A5:4 12:E5:4',
        '0:D5:2 2:F5:2 4:A5:2 6:F5:2 8:A5:4 12:C6:2 14:A5:2',
        '0:E5:2 2:G5:2 4:B5:2 6:G5:2 8:B5:4 12:G5:2 14:B5:2',
        '0:C6:4 4:A5:2 6:C6:2 8:A5:2 10:F5:2 12:A5:4',
        '0:B5:4 4:G5:2 6:A5:2 8:B5:4'],
      groove: [0, 0.2, 0.3, 0.15],
      leadType: 'pulse25', lead2: 'pulse25', leadVol: 0.022, arp: 2, arpType: 'pulse12', arpVol: 0.011,
      bass: BASS.bounce, bassType: 'triangle', bassVol: 0.075, bassLen: 1.7,
      kick: [0, 8], snare: [4, 12], snareVol: 0.03, hat: [2, 6, 10, 14], hatVol: 0.02
    },
    bricks: {
      chords: [['C'], ['G'], ['Am'], ['F'], ['C'], ['G'], ['F', 'G'], ['C']],
      lead: [
        '0:G5:1 3:G5:1 6:E5:2 8:C5:1 10:E5:1 12:G5:2 14:A5:2',
        '0:B5:1 3:B5:1 6:G5:2 8:D5:1 10:G5:1 12:B5:4',
        '0:C6:1 3:C6:1 6:A5:2 8:E5:1 10:A5:1 12:C6:2 14:B5:2',
        '0:A5:2 2:G5:1 3:F5:3 6:C5:2 8:F5:2 10:G5:2 12:A5:4',
        '0:G5:1 3:G5:1 6:E5:2 8:C5:1 10:E5:1 12:G5:2 14:C6:2',
        '0:D6:1 3:D6:1 6:B5:2 8:G5:1 10:B5:1 12:D6:2 14:C6:2',
        '0:A5:2 3:C6:3 6:A5:2 8:B5:2 10:D6:2 12:B5:2 14:G5:2',
        '0:C6:3 3:G5:1 4:E5:2 6:G5:2 8:C6:4'],
      groove: [0, 0.06, 0, 0.06],
      leadType: 'square', lead2: null, leadVol: 0.019, arp: 2, arpType: 'pulse25', arpVol: 0.009,
      bass: BASS.punch, bassType: 'pulse25', bassVol: 0.032, bassLen: 1.4,
      kick: [0, 3, 8, 11], snare: [4, 12], snareVol: 0.05, hat: EIGHTHS, hatVol: 0.016
    },
    blocks: {
      chords: [['Am'], ['F'], ['C'], ['G'], ['Am'], ['F'], ['Dm'], ['Em']],
      lead: [
        '0:A5:1 1:B5:1 2:C6:2 4:A5:2 6:E5:2 8:A5:2 10:C6:2 12:C6:2 14:B5:2',
        '0:A5:2 2:F5:2 4:C6:2 6:A5:2 8:F5:2 10:A5:2 12:C6:2 14:D6:2',
        '0:C6:2 2:G5:2 4:E5:2 6:G5:2 8:C6:2 10:D6:2 12:E6:2 14:D6:2',
        '0:B5:2 2:A5:1 3:G5:1 4:D5:2 6:G5:2 8:B5:2 10:D6:2 12:B5:1 13:A5:1 14:G5:2',
        '0:A5:1 1:B5:1 2:C6:2 4:A5:2 6:E5:2 8:A5:2 10:C6:2 12:E6:2 14:D6:2',
        '0:C6:2 2:A5:2 4:F5:2 6:A5:2 8:C6:2 10:A5:2 12:F5:2 14:G5:2',
        '0:A5:2 2:F5:2 4:D5:2 6:F5:2 8:A5:2 10:D6:2 12:C6:2 14:A5:2',
        '0:B5:2 2:G5:2 4:E5:2 6:G5:2 8:B5:4 12:G5:2 14:B5:2'],
      groove: [0, 0, 0, 0],
      leadType: 'pulse25', lead2: null, leadVol: 0.021, arp: 1, arpType: 'pulse12', arpVol: 0.007,
      bass: BASS.drive, bassType: 'triangle', bassVol: 0.075, bassLen: 1.5,
      kick: [0, 4, 8, 12], snare: [4, 12], snareVol: 0.045, hat: ALL16, hatVol: 0.013
    },
    mines: {
      chords: [['F'], ['C'], ['Dm'], ['G'], ['F'], ['Em'], ['Dm'], ['G']],
      lead: [
        '0:C6:6 6:A5:2 8:E5:8',
        '0:G5:6 6:E5:2 8:G5:8',
        '0:F5:4 4:A5:4 8:D6:6 14:C6:2',
        '0:B5:8 8:D5:8',
        '0:A5:4 4:C6:4 8:G5:2 10:B5:2 12:A5:4',
        '0:G5:6 6:B5:2 8:E5:8',
        '0:F5:4 4:D5:4 8:A5:4 12:C6:4',
        '0:B5:4 4:D6:4 8:G5:8'],
      groove: [0, 0.1, 0.2, 0.1], calm: true, soft: 0.5,
      leadType: 'triangle', lead2: null, leadVol: 0.04, arp: 4, arpUp: 12, arpType: 'pulse12', arpVol: 0.006,
      bass: BASS.calm, bassType: 'triangle', bassVol: 0.06, bassLen: 7,
      kick: [0], kickVol: 0.045, snare: [], snareVol: 0, hat: [8], hatVol: 0.008
    },
    shooter: {
      chords: [['C'], ['G'], ['Am'], ['F', 'G'], ['C'], ['Bb'], ['Ab', 'Bb'], ['C']],
      lead: [
        '0:C5:2 2:G5:2 4:C6:6 10:B5:1 11:C6:1 12:G5:4',
        '0:D6:3 3:B5:1 4:G5:4 8:D5:2 10:G5:2 12:B5:4',
        '0:C6:3 3:B5:1 4:A5:4 8:E5:2 10:A5:2 12:C6:4',
        '0:A5:3 3:G5:1 4:F5:4 8:G5:2 10:B5:2 12:D6:4',
        '0:C5:2 2:G5:2 4:C6:6 10:D6:1 11:E6:1 12:C6:4',
        '0:D6:3 3:C6:1 4:A#5:4 8:F5:2 10:A#5:2 12:D6:4',
        '0:C6:3 3:A#5:1 4:G#5:4 8:A#5:3 11:C6:1 12:D6:4',
        '0:C6:6 6:G5:2 8:E5:2 10:G5:2 12:C6:4'],
      groove: [0, 0, 0, 0],
      leadType: 'square', lead2: 'pulse25', leadVol: 0.018, arp: 2, arpType: 'pulse12', arpVol: 0.009,
      bass: BASS.gallop, bassType: 'pulse25', bassVol: 0.034, bassLen: 1.3,
      kick: [0, 6, 8, 14], snare: [4, 12], snareVol: 0.05, hat: [2, 6, 10, 14], hatVol: 0.018
    },
    /* the hook climbs the scale chord by chord (C, Dm, Em, F), like miles going by */
    runner: {
      chords: [['C'], ['Dm'], ['Em'], ['F'], ['Am'], ['Dm'], ['F', 'G'], ['C']],
      lead: [
        '0:G5:1 1:C6:2 3:C6:1 4:D6:2 6:C6:2 8:G5:3 11:E5:1 12:G5:4',
        '0:A5:1 1:D6:2 3:D6:1 4:C6:2 6:A5:2 8:F5:3 11:A5:1 12:D6:4',
        '0:B5:2 2:G5:2 4:E5:2 6:G5:1 7:B5:1 8:G5:2 10:A5:2 12:B5:2 14:C6:2',
        '0:C6:3 3:A5:1 4:C6:2 6:D6:2 8:C6:4 12:A5:2 14:G5:2',
        '0:E5:1 1:A5:2 3:A5:1 4:B5:2 6:A5:2 8:E5:3 11:C5:1 12:E5:4',
        '0:F5:1 1:A5:2 3:A5:1 4:C6:2 6:A5:2 8:D6:3 11:C6:1 12:A5:4',
        '0:A5:2 2:C6:2 4:A5:2 6:F5:2 8:G5:2 10:B5:2 12:D6:2 14:B5:1 15:D6:1',
        '0:E6:3 3:D6:1 4:C6:2 6:G5:2 8:C6:4 12:G5:1 14:G5:2'],
      groove: [0, 0.04, 0, 0.04],
      leadType: 'pulse12', lead2: 'pulse25', leadVol: 0.022, arp: 4, arpType: 'pulse12', arpVol: 0.009,
      bass: BASS.road, bassType: 'pulse25', bassVol: 0.031, bassLen: 1.5,
      kick: [0, 7, 8], snare: [4, 12], snareVol: 0.045, hat: [2, 6, 10, 13, 14], hatVol: 0.017
    }
  };
  /* lead lookup tables per song, built once from the strings above */
  (function () {
    var PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
    Object.keys(SONGS).forEach(function (k) {
      var S = SONGS[k], n = S.chords.length * 16;
      S.bars = S.chords.length; S.note = []; S.len = [];
      for (var i = 0; i < n; i++) { S.note[i] = 0; S.len[i] = 0; }
      S.lead.forEach(function (bar, b) {
        bar.split(' ').forEach(function (tok) {
          var p = tok.split(':'), nm = p[1], at = b * 16 + Number(p[0]);
          S.note[at] = 12 * (Number(nm.slice(-1)) + 1) + PC[nm.charAt(0)] + (nm.charAt(1) === '#' ? 1 : 0);
          S.len[at] = Number(p[2]);
        });
      });
    });
  })();
  function chordAt(S, step) {
    var names = S.chords[Math.floor(step / 16) % S.bars];
    return names[step % 16 < 8 ? 0 : names.length - 1];
  }
  var MUSIC_VOL = 0.9;
  var BASE_BPM = 120, BPM_PER_LOOP = 3, BPM_CAP = 12;
  function hz(n) { return 440 * Math.pow(2, (n - 69) / 12); }
  var Music = {
    timer: null, abs: 0, next: 0, gain: null, noise: null, lead: null, echo: null,
    cur: 'snake', nxt: null, land: 0, t0: 0, R: 0, appr: 'G7',
    want: function () { return SONGS[G.mode] ? G.mode : 'snake'; },
    start: function () {
      if (soundMode !== 'all' || this.timer) return;
      try {
        var ac = audio(), now = ac.currentTime;
        if (!this.gain) {
          this.gain = ac.createGain(); this.gain.gain.value = 0.0001; this.gain.connect(ac.destination);
          /* the lead gets a soft dotted-8th echo for warmth (low feedback, darkened each repeat) */
          this.lead = ac.createGain(); this.lead.connect(this.gain);
          var d = ac.createDelay(1), fb = ac.createGain(), lp = ac.createBiquadFilter(), wet = ac.createGain();
          d.delayTime.value = 0.375; fb.gain.value = 0.28; lp.type = 'lowpass'; lp.frequency.value = 2400; wet.gain.value = 0.32;
          this.lead.connect(d); d.connect(lp); lp.connect(fb); fb.connect(d); lp.connect(wet); wet.connect(this.gain);
          this.echo = d;
        }
        if (!this.noise) {
          var len = Math.floor(ac.sampleRate * 0.5), buf = ac.createBuffer(1, len, ac.sampleRate), data = buf.getChannelData(0);
          for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
          this.noise = buf;
        }
        var g = this.gain.gain;
        g.cancelScheduledValues(now);
        g.setValueAtTime(Math.max(0.0001, g.value), now);
        g.exponentialRampToValueAtTime(MUSIC_VOL, now + 0.4);
        /* a fresh run starts at bar 1; a resume picks up at the next bar line */
        var fresh = !G.loop && !G.score && (!G.visited || G.visited.length <= 1);
        this.abs = fresh ? 0 : Math.ceil(this.abs / 16) * 16;
        this.cur = this.want(); this.nxt = null;
        this.next = now + 0.08;
        var self = this;
        this.timer = setInterval(function () { self.schedule(); }, 25);
      } catch (e) {}
    },
    stop: function () {
      if (!this.timer) return;
      clearInterval(this.timer); this.timer = null;
      try {
        var g = this.gain.gain;
        g.cancelScheduledValues(AC.currentTime);
        g.setTargetAtTime(0.0001, AC.currentTime, 0.08);
      } catch (e) {}
    },
    /* one shared tempo for every song, a little faster each loop, capped so it never gets frantic */
    bpm: function () {
      return BASE_BPM + Math.min(BPM_CAP, Math.max(0, pace() || 0) * BPM_PER_LOOP);
    },
    /* the mode changed: plan a transition that lands on a downbeat close to the end of the morph */
    begin: function (want, now, six) {
      if (want === this.cur) { this.nxt = null; return; }
      var left = G.state === 'morph' ? Math.max(0, (MORPH_MS - (Number(G.morphT) || 0)) / 1000) : 0;
      var nowStep = this.abs - Math.max(0, (this.next - now) / six);
      var endStep = nowStep + left / six;                       /* the step where the morph ends */
      var minLand = Math.max(this.abs + 4, endStep - 3);        /* may land up to 3 16ths early */
      var bar = Math.ceil(minLand / 16) * 16, half = Math.ceil(minLand / 8) * 8;
      this.land = bar - endStep <= 6 ? bar : half;              /* next bar line, or half-bar if that's too far */
      var span = this.land - this.abs;
      this.R = span >= 12 ? 8 : 4;                              /* length of the riser, in 16ths */
      this.t0 = this.abs; this.nxt = want;
      var S = SONGS[want], at = chordAt(S, this.land), before = chordAt(S, this.land - 1);
      this.appr = before !== at ? before : (LEAD_IN[at] || 'G7');
    },
    /* lookahead scheduler: plans notes ~0.12 s ahead. If the clock is frozen (suspended) the loop
       simply ends; if the tab was hidden and we fell behind, skip ahead instead of bursting. */
    schedule: function () {
      try {
        var now = AC.currentTime, n = 0, six = 60 / this.bpm() / 4;
        if (this.next < now - 0.05) this.next = now + 0.05;
        var want = this.want();
        if (want !== (this.nxt || this.cur)) this.begin(want, now, six);
        while (this.next < now + 0.12 && n++ < 16) {
          var inRiser = this.nxt && this.land - this.abs <= this.R;
          var gs = SONGS[inRiser ? this.nxt : this.cur];
          this.play(this.abs, this.next + gs.groove[this.abs % 4] * six, six);
          this.next += six;
          this.abs++;
        }
      } catch (e) { this.stop(); }
    },
    voice: function (f, t, dur, type, vol, dest, detune) {
      var o = AC.createOscillator(), g = AC.createGain();
      vol = Math.max(0.0002, vol);
      setWave(o, type);
      o.frequency.setValueAtTime(f, t);
      if (detune) o.detune.setValueAtTime(detune, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
      g.gain.exponentialRampToValueAtTime(vol * 0.55, t + Math.max(0.012, dur * 0.4));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(dest || this.gain); o.start(t); o.stop(t + dur + 0.02);
    },
    drum: function (kind, t, vol) {
      vol = Math.max(0.0002, vol);
      if (kind === 'kick') {
        var o = AC.createOscillator(), g = AC.createGain();
        o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
        o.connect(g); g.connect(this.gain); o.start(t); o.stop(t + 0.17);
        return;
      }
      var s = AC.createBufferSource(), f = AC.createBiquadFilter(), gn = AC.createGain();
      var d = kind === 'hat' ? 0.035 : kind === 'crash' ? 0.42 : 0.11;
      s.buffer = this.noise;
      f.type = kind === 'snare' ? 'bandpass' : 'highpass';
      f.frequency.value = kind === 'hat' ? 7000 : kind === 'crash' ? 4500 : 1800;
      gn.gain.setValueAtTime(0.0001, t); gn.gain.exponentialRampToValueAtTime(vol, t + 0.003);
      gn.gain.exponentialRampToValueAtTime(0.0001, t + d);
      s.connect(f); f.connect(gn); gn.connect(this.gain); s.start(t); s.stop(t + d + 0.02);
    },
    play: function (abs, t, six) {
      /* keep the echo locked to the tempo */
      if (abs % 16 === 0) this.echo.delayTime.setTargetAtTime(Math.min(0.9, six * 3), t, 0.05);
      if (!this.nxt) { this.layers(SONGS[this.cur], abs, t, six, true, 1, true); return; }
      var N = SONGS[this.nxt], soft = N.soft || 1, r = this.land - abs, s = abs % 16;
      if (r <= 0) {
        /* landing: the new song's full groove on the downbeat, with a crash */
        this.cur = this.nxt; this.nxt = null;
        this.drum('crash', t, 0.045 * soft);
        if (N.kick.indexOf(s) < 0) this.drum('kick', t, 0.09 * soft);
        this.layers(N, abs, t, six, true, 1, true);
        return;
      }
      if (r > this.R) {
        /* part 1: the old song keeps its groove and chords but drops its lead and thins out */
        var p = (abs - this.t0) / Math.max(1, this.land - this.R - this.t0);
        this.layers(SONGS[this.cur], abs, t, six, false, 1 - 0.45 * p, true);
        return;
      }
      /* part 2: the riser. The new song's bass and hats arrive on the chord that leads into its
         landing chord, a pulse arpeggio climbs two octaves, and a snare roll builds to the downbeat */
      var k = this.R - r, chord = CHORDS[this.appr], root = ROOTS[this.appr];
      var bi = N.bass[s];
      if (bi === undefined && s % 4 === 0) bi = 0;
      if (bi !== undefined) this.voice(hz(root + bi), t, six * Math.min(N.bassLen, 2), N.bassType, N.bassVol * (0.6 + 0.4 * k / this.R));
      var j = Math.floor(k * 7 / this.R);
      this.voice(hz(chord[j % 3] + 12 * Math.floor(j / 3)), t, six * 0.9, 'pulse25', (0.007 + 0.009 * k / this.R) * soft);
      if (N.hat.indexOf(s) >= 0) this.drum('hat', t, Math.max(0.01, N.hatVol) * (s % 2 ? 0.6 : 1));
      if (k === 0) this.drum('kick', t, 0.08 * soft);
      if (r <= 4) this.drum('snare', t, (0.022 + 0.01 * (4 - r)) * soft);
      else if (s % 2 === 0) this.drum('snare', t, 0.018 * soft);
    },
    /* one 16th of a song: bass, arpeggio, pad (calm songs), lead and drums */
    layers: function (S, abs, t, six, lead, harm, drums) {
      var bar = Math.floor(abs / 16) % S.bars, s = abs % 16, names = S.chords[bar];
      var name = names[s < 8 ? 0 : names.length - 1], chord = CHORDS[name], root = ROOTS[name];
      var bi = S.bass[s];
      if (bi !== undefined) this.voice(hz(root + bi), t, six * S.bassLen, S.bassType, S.bassVol * harm);
      /* bubbling arpeggio: chord tones climbing, then an octave up */
      if (S.arp && s % S.arp === 0) {
        var i = s / S.arp;
        this.voice(hz(chord[i % 3] + (S.arpUp || 0) + (Math.floor(i / 3) % 2 ? 12 : 0)), t, six * (S.calm ? 3 : 0.9), S.arpType, S.arpVol * harm);
      }
      /* calm songs: a soft held chord at each chord change */
      if (S.calm && (s === 0 || (s === 8 && names.length > 1))) {
        var pd = six * (names.length > 1 ? 8 : 16) * 1.05;
        for (var c = 0; c < 3; c++) this.voice(hz(chord[c]), t, pd, 'triangle', 0.012 * harm);
      }
      if (lead) {
        var li = abs % (S.bars * 16), note = S.note[li], len = S.len[li];
        if (note) {
          var dur = six * len * (S.calm ? 1.1 : 0.92);
          this.voice(hz(note), t, dur, S.leadType, S.leadVol, this.lead);
          if (S.lead2) this.voice(hz(note), t, dur, S.lead2, S.leadVol * 0.6, this.lead, 9);
        }
      }
      if (!drums) return;
      /* a snare roll at the end of every 8 bars */
      if (!S.calm && bar % 8 === 7 && s >= 12) {
        this.drum('snare', t, Math.max(0.035, S.snareVol) * (0.55 + (s - 12) * 0.15));
        if (s === 12) this.drum('kick', t, 0.09);
        return;
      }
      if (S.kick.indexOf(s) >= 0) this.drum('kick', t, S.kickVol || 0.09);
      if (S.snare.indexOf(s) >= 0) this.drum('snare', t, S.snareVol);
      if (S.hat.indexOf(s) >= 0) this.drum('hat', t, S.hatVol * (s % 2 ? 0.6 : 1));
    }
  };

  var SOUND_LABELS = { all: 'Music', fx: 'Sound', off: 'Muted' };
  var SOUND_HELP = { all: 'Sound: music and effects. Click for effects only.', fx: 'Sound: effects only. Click to mute.', off: 'Sound: muted. Click for music and effects.' };
  function soundLabel() {
    soundBtn.textContent = SOUND_LABELS[soundMode];
    soundBtn.setAttribute('aria-label', SOUND_HELP[soundMode]);
    soundBtn.title = SOUND_HELP[soundMode];
  }
  soundBtn.addEventListener('click', function () {
    soundMode = soundMode === 'all' ? 'fx' : soundMode === 'fx' ? 'off' : 'all';
    soundOn = soundMode !== 'off';
    store(SOUND_KEY, soundMode);
    soundLabel();
    if (soundMode === 'all' && (G.state === 'play' || G.state === 'morph')) Music.start(); else Music.stop();
    sfx('eat');
  });
  soundLabel();

  /* ---------- effects: square sparks, score pop-ups, flash, shake ---------- */
  var FX = [];
  function burst(x, y, col, n) {
    if (reduced) return;
    n = Math.round(n * (1 + 0.25 * (tier() - 1)));
    for (var i = 0; i < n && FX.length < 320; i++) {
      var a = Math.random() * 6.283, s = 2 + Math.random() * 4;
      FX.push({ x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.5, life: 1, sz: 0.1 + Math.random() * 0.12, col: col });
    }
  }
  function popText(txt, x, y, col) { FX.push({ txt: txt, x: x, y: y, vx: 0, vy: -1.6, life: 1, col: col || 'ink' }); }
  /* an expanding square ring, e.g. when a brick breaks or a drone explodes */
  function ring(x, y, col, size) { if (!reduced) FX.push({ kind: 'ring', x: x, y: y, r: 0.2, max: size || 1.4, life: 1, col: col || 'secondary' }); }
  /* big text that pops in at the centre of the board */
  function bigText(txt, col) {
    for (var i = FX.length - 1; i >= 0; i--) if (FX[i].kind === 'big') FX.splice(i, 1);
    FX.push({ kind: 'big', txt: txt, life: 1, col: col || 'primary', age: 0 });
  }
  /* a burst of flat rays, for the star */
  function starBurst(x, y) {
    if (reduced) return;
    FX.push({ kind: 'rays', x: x, y: y, life: 1, rot: Math.random() });
    ring(x, y, 'secondary', 3);
  }
  /* a full-width flash across a cleared row */
  function rowFlash(r) { FX.push({ kind: 'row', r: r, life: 1 }); }
  function shakeBig(n) { if (!reduced) G.shake = Math.max(G.shake, n || 9); }
  function hurt() {
    G.flash = 1; G.flashCol = 'primary';
    if (!reduced) G.shake = 7;
    G.freeze = 90;
    if (navigator.vibrate) { try { navigator.vibrate(40); } catch (e) {} }
  }
  function glow() { G.flash = 0.7; G.flashCol = 'secondary'; }
  function updateFX(dt) {
    var s = dt / 1000;
    for (var i = FX.length - 1; i >= 0; i--) {
      var p = FX[i];
      if (p.kind === 'ring') { p.r += (p.max - p.r) * Math.min(1, s * 9); p.life -= s / 0.45; }
      else if (p.kind === 'big') { p.age += s; p.life -= s / 1.1; }
      else if (p.kind === 'rays') { p.rot += s * 1.5; p.life -= s / 0.7; }
      else if (p.kind === 'row') { p.life -= s / 0.3; }
      else if (p.txt) { p.y += p.vy * s; p.life -= s / 0.9; }
      else if (p.rise) { p.y += p.vy * s; p.life -= s / 2.2; }
      else { p.vy += 14 * s; p.x += p.vx * s; p.y += p.vy * s; p.life -= s / 0.55; }
      if (p.life <= 0) FX.splice(i, 1);
    }
    if (G.flash > 0) G.flash = Math.max(0, G.flash - dt / 260);
    if (G.shake > 0) G.shake = Math.max(0, G.shake - dt / 35);
  }
  function drawFX() {
    FX.forEach(function (p) {
      ctx.globalAlpha = clamp(p.life, 0, 1);
      if (p.kind === 'ring') {
        var rs = p.r * cell;
        ctx.strokeStyle = C[p.col]; ctx.lineWidth = Math.max(2, cell * 0.12 * p.life);
        ctx.strokeRect(p.x * cell - rs, p.y * cell - rs, rs * 2, rs * 2);
      } else if (p.kind === 'big') {
        var sc = p.age < 0.15 ? 0.6 + p.age / 0.15 * 0.55 : 1.15 - Math.min(0.15, (p.age - 0.15) * 0.6);
        ctx.globalAlpha = clamp(p.life * 1.6, 0, 1);
        outlined(p.txt, COLS * cell / 2, ROWS * cell * 0.42, Math.round(cell * 0.95 * sc), C[p.col]);
      } else if (p.kind === 'rays') {
        ctx.fillStyle = C.secondary; ctx.globalAlpha = clamp(p.life, 0, 1) * 0.55;
        var cx = p.x * cell, cy = p.y * cell, L = cell * (2 + (1 - p.life) * 4);
        for (var k = 0; k < 12; k++) {
          var a = p.rot + k * Math.PI / 6;
          ctx.beginPath(); ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(a - 0.09) * L, cy + Math.sin(a - 0.09) * L);
          ctx.lineTo(cx + Math.cos(a + 0.09) * L, cy + Math.sin(a + 0.09) * L);
          ctx.closePath(); ctx.fill();
        }
      } else if (p.kind === 'row') {
        ctx.fillStyle = C.surface; ctx.fillRect(0, p.r * cell, COLS * cell, cell);
        ctx.fillStyle = C.secondary; ctx.globalAlpha *= 0.6; ctx.fillRect(0, p.r * cell + cell * 0.4, COLS * cell, cell * 0.2);
      } else if (p.txt) {
        outlined(p.txt, p.x * cell, p.y * cell, Math.round(cell * 0.55), C[p.col]);
      } else {
        var sz = p.sz * cell;
        ctx.fillStyle = C[p.col];
        ctx.fillRect(p.x * cell - sz / 2, p.y * cell - sz / 2, sz, sz);
      }
    });
    ctx.globalAlpha = 1;
  }

  /* ---------- drawing helpers ---------- */
  function rr(x, y, w, h, rad) {
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
  function box(c, r, color, inset) {
    inset = inset || 0;
    ctx.fillStyle = color;
    rr(c * cell + inset, r * cell + inset, cell - inset * 2, cell - inset * 2, 2);
    ctx.fill();
  }
  /* a tile with a flat darker edge on the bottom and right, so it reads as raised */
  function tile(c, r, color, inset) {
    box(c, r, color, inset);
    var x = c * cell + inset, y = r * cell + inset, s = cell - inset * 2, e = Math.max(2, Math.round(cell / 12));
    ctx.globalAlpha = 0.2; ctx.fillStyle = C.ink;
    ctx.fillRect(x + 1, y + s - e, s - 2, e);
    ctx.fillRect(x + s - e, y + 1, e, s - e - 1);
    ctx.globalAlpha = 1;
  }
  function star(cx, cy, R, fill, stroke) {
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var rad = i % 2 ? R * 0.45 : R, a = -Math.PI / 2 + i * Math.PI / 5;
      ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.lineWidth = Math.max(1.5, cell / 18); ctx.strokeStyle = stroke; ctx.lineJoin = 'round'; ctx.stroke(); }
  }
  function cellStar(c, r, t, fill, stroke) {
    var pulse = 1 + Math.sin(t / 160) * 0.08;
    star((c + 0.5) * cell, (r + 0.5) * cell, cell * 0.42 * pulse, fill, stroke);
  }
  function font(size, weight, serif) {
    return (weight || 700) + ' ' + size + 'px ' + (serif ? 'Georgia, "Times New Roman", serif' : '"Trebuchet MS", "Segoe UI", Verdana, sans-serif');
  }
  function text(str, x, y, size, color, weight) {
    ctx.fillStyle = color; ctx.font = font(size, weight);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(str, x, y);
  }
  /* text with a surface-coloured outline, readable over any tile */
  function outlined(str, x, y, size, color) {
    ctx.font = font(size); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.strokeStyle = C.surface;
    ctx.strokeText(str, x, y);
    ctx.fillStyle = color; ctx.fillText(str, x, y);
  }

  /* =====================================================================
     SNAKE
     ===================================================================== */
  var Snake = {
    init: function (carry) {
      var m = { body: [], dir: null, queue: [], acc: 0, food: null, star: null, starT: 0, eaten: 0, bonus: [], grow: 0, g: null,
        gold: null, goldT: 0, slowT: 0 };
      Snake.resetBody(m);
      var extra = 0;
      carry.forEach(function (p) {
        if (m.bonus.length < 14 && !Snake.occupied(m, p.c, p.r)) m.bonus.push({ c: p.c, r: p.r }); else extra++;
      });
      if (extra) addScore(25 * extra);
      m.landed = m.bonus.map(function (p) { return { c: p.c, r: p.r, col: 'accent' }; });
      m.food = Snake.freeCell(m);
      return m;
    },
    need: function () { return 5 + Math.min(G.loop, 3); },
    resetBody: function (m) {
      m.body = [{ c: 4, r: 10 }, { c: 4, r: 11 }, { c: 4, r: 12 }];
      m.dir = { c: 0, r: -1 }; m.queue = []; m.acc = -500; m.grow = 0;
    },
    occupied: function (m, c, r) {
      var p = { c: c, r: r };
      return m.body.some(function (b) { return same(b, p); }) || same(m.food, p) || same(m.star, p) || same(m.gold, p) || same(m.oneup, p) ||
        m.bonus.some(function (b) { return same(b, p); });
    },
    freeCell: function (m) {
      var free = [];
      for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) if (!Snake.occupied(m, c, r)) free.push({ c: c, r: r });
      return free.length ? free[rnd(free.length)] : null;
    },
    /* ms per step: eases in over the first 7 s of the mode, speeds up gently each loop, turbo is milder here */
    interval: function (m) {
      var base = Math.max(105, 150 - pace() * 8);
      var easeIn = 1 + 0.5 * Math.max(0, 1 - G.modeT / 7000);
      var turbo = G.twist === 'turbo' ? 0.88 : 1;
      return base * easeIn * turbo * (m && m.slowT > 0 ? 1.7 : 1);
    },
    update: function (m, dt) {
      if (m.slowT > 0) { m.slowT -= dt; if (m.slowT <= 0) toast('Back to full speed'); }
      if (m.gold) { m.goldT -= dt; if (m.goldT <= 0) m.gold = null; }
      if (m.star) {
        m.starT += dt;
        if (m.starT > 15000) { m.star = null; m.star = Snake.freeCell(m); m.starT = 0; toast('The star moved!'); }
      }
      m.acc += dt;
      var iv = Snake.interval(m);
      while (m.acc >= iv) {
        m.acc -= iv;
        Snake.step(m);
        if (G.state !== 'play' || G.m !== m || G.freeze > 0) return;
      }
    },
    step: function (m) {
      if (m.queue.length) m.dir = m.queue.shift();
      var h = m.body[0], n = { c: h.c + m.dir.c, r: h.r + m.dir.r };
      if (!inside(n.c, n.r)) { loseLife('Bonk!'); return; }
      var len = m.body.length - (m.grow > 0 ? 0 : 1);
      for (var i = 0; i < len; i++) if (same(m.body[i], n)) { loseLife('Tangled!'); return; }
      m.body.unshift(n);
      if (m.grow > 0) m.grow--; else m.body.pop();
      var cx = n.c + 0.5, cy = n.r + 0.5;

      if (same(m.food, n)) {
        m.eaten++; m.grow++; gain(10, cx, cy); sfx('eat'); burst(cx, cy, 'secondary', 5); ring(cx, cy, 'secondary', 0.8);
        m.food = null; m.food = Snake.freeCell(m);
        if (m.eaten >= Snake.need() && !m.star) { m.star = Snake.freeCell(m); m.starT = 0; startRush(15); toast('A star appeared! Star rush!'); }
        else if (!m.gold && m.eaten >= 2 && Math.random() < 0.3) { m.gold = Snake.freeCell(m); m.goldT = 7000; }
      }
      /* power-up: the golden snack gives a few seconds of slow motion */
      if (same(m.gold, n)) {
        m.gold = null; m.slowT = 5000; m.grow++; gain(40, cx, cy); sfx('star'); burst(cx, cy, 'secondary', 12);
        toast('Golden snack! Slow motion'); bigText('SLOW MOTION!', 'accent'); sfx('powerup'); ring(cx, cy, 'accent', 2.2);
      }
      if (same(m.oneup, n)) collectOneUp(cx, cy);
      for (var b = 0; b < m.bonus.length; b++) {
        if (same(m.bonus[b], n)) { m.bonus.splice(b, 1); m.grow++; gain(25, cx, cy); sfx('eat'); burst(cx, cy, 'accent', 5); break; }
      }
      if (same(m.star, n)) { gain(50, cx, cy); burst(cx, cy, 'secondary', 14); morph(); }
    },
    lifeLost: function (m) {
      var oldLen = m.body.length;
      Snake.resetBody(m);
      m.grow = Math.max(0, oldLen - 3);
      if (m.food && m.body.some(function (b) { return same(b, m.food); })) { m.food = null; m.food = Snake.freeCell(m); }
      if (m.star && m.body.some(function (b) { return same(b, m.star); })) { m.star = null; m.star = Snake.freeCell(m); }
      m.bonus = m.bonus.filter(function (p) { return !m.body.some(function (b) { return same(b, p); }); });
    },
    DIRS: { left: { c: -1, r: 0 }, right: { c: 1, r: 0 }, up: { c: 0, r: -1 }, down: { c: 0, r: 1 } },
    key: function (m, k) {
      var d = Snake.DIRS[k];
      if (!d) return;
      var last = m.queue.length ? m.queue[m.queue.length - 1] : m.dir;
      if ((d.c === -last.c && d.r === -last.r) || (d.c === last.c && d.r === last.r)) return;
      if (m.queue.length < 3) m.queue.push(d);
      if (m.acc < 0) m.acc = 0;
    },
    down: function (m, p) { m.g = { x: p.x, y: p.y }; },
    move: function (m, p) {
      if (!m.g) return;
      var dx = p.x - m.g.x, dy = p.y - m.g.y;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.6) return;
      Snake.key(m, mirrorKey(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')));
      m.g = { x: p.x, y: p.y };
    },
    up: function (m) { m.g = null; },
    carryOut: function (m) { return m.body.map(function (b) { return { c: b.c, r: b.r, col: 'pop' }; }); },
    focus: function (m) { var h = m.body[0]; return h ? { x: h.c + 0.5, y: h.r + 0.5 } : null; },
    progress: function (m) { return m.star ? 1 : m.eaten / Snake.need(); },
    goal: function (m) {
      return m.star ? 'Grab the star to morph! A longer snake means more bricks.'
        : (coarse ? 'Swipe anywhere, or tap where to turn. ' : '') + 'Eat snacks: ' + Math.min(m.eaten, Snake.need()) + ' of ' + Snake.need() + ', then a star appears';
    },
    draw: function (m, t) {
      m.bonus.forEach(function (p) { box(p.c, p.r, C.accent, cell * 0.3); });
      if (m.food) box(m.food.c, m.food.r, C.secondary, cell * 0.2);
      if (m.gold && (m.goldT > 2000 || Math.floor(t / 150) % 2)) {
        box(m.gold.c, m.gold.r, C.primary, cell * 0.12);
        box(m.gold.c, m.gold.r, C.secondary, cell * 0.26);
      }
      ctx.fillStyle = C.pop;
      for (var i = m.body.length - 1; i > 0; i--) {
        var a = m.body[i], b = m.body[i - 1];
        var x = Math.min(a.c, b.c), y = Math.min(a.r, b.r);
        var w = Math.abs(a.c - b.c) + 1, h = Math.abs(a.r - b.r) + 1;
        var ins = i === m.body.length - 1 ? 3 : 2;
        rr(x * cell + ins, y * cell + ins, w * cell - ins * 2, h * cell - ins * 2, 2); ctx.fill();
      }
      var hd = m.body[0];
      if (hd) {
        box(hd.c, hd.r, C.primary, 1);
        var ex = m.dir.c !== 0 ? 0 : 0.22, ey = m.dir.r !== 0 ? 0 : 0.22;
        var fx = (hd.c + 0.5 + m.dir.c * 0.15) * cell, fy = (hd.r + 0.5 + m.dir.r * 0.15) * cell;
        ctx.fillStyle = C['on-primary'];
        [-1, 1].forEach(function (s) {
          ctx.fillRect(fx + s * ex * cell - cell * 0.07, fy + s * ey * cell - cell * 0.07, cell * 0.14, cell * 0.14);
        });
      }
      if (m.star) cellStar(m.star.c, m.star.r, t, C.secondary, C.ink);
      if (m.oneup) drawOneUpAt(m.oneup.c + 0.5, m.oneup.r + 0.5, t);
    }
  };

  /* =====================================================================
     BRICK BREAKER
     ===================================================================== */
  var PY = ROWS - 1.3, PH = 0.35, BR = 0.28;
  var BRICK_COLS = ['primary', 'secondary', 'pop', 'accent'];
  var Bricks = {
    init: function (carry) {
      var main = { x: 0, y: 0, vx: 0, vy: 0, stuck: true, trail: [] };
      var m = { grid: [], paddle: { x: COLS / 2, w: Math.max(1.8, 2.6 - 0.2 * pace()), sq: 0 },
        ball: main, balls: [main], spd: 1, ghosts: [],
        capsule: null, pcap: null, power: null, launchT: 0, star: null, left: 0, total: 0, g: null };
      for (var r = 0; r < ROWS; r++) { m.grid.push([]); for (var c = 0; c < COLS; c++) m.grid[r].push(0); }
      /* each column gets as many bricks as snake cells were in it (up to 5) */
      var counts = []; for (c = 0; c < COLS; c++) counts.push(0);
      carry.forEach(function (p) { counts[p.c]++; });
      m.landed = [];
      for (c = 0; c < COLS; c++) for (var k = 0; k < Math.min(counts[c], 5); k++) { m.grid[1 + k][c] = 1; m.landed.push({ c: c, r: 1 + k, col: BRICK_COLS[(1 + k) % 4] }); }
      if (Bricks.count(m) < 12) for (c = 0; c < COLS; c++) m.grid[1][c] = 1;
      m.left = m.total = Bricks.count(m);
      m.star = Bricks.pickStar(m);
      /* power-up: one brick hides a multiball */
      var others = [];
      for (r = 0; r < ROWS; r++) for (c = 0; c < COLS; c++) if (m.grid[r][c] && !same(m.star, { c: c, r: r })) others.push({ c: c, r: r });
      if (others.length >= 6) m.power = others[rnd(others.length)];
      startRush(25);
      return m;
    },
    count: function (m) { var n = 0; m.grid.forEach(function (row) { row.forEach(function (v) { if (v) n++; }); }); return n; },
    /* the star prefers bricks near the back, so the ball has to work for it */
    pickStar: function (m) {
      var list = [], top = 99;
      for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) if (m.grid[r][c]) { list.push({ c: c, r: r }); top = Math.min(top, r); }
      if (!list.length) return null;
      var back = list.filter(function (p) { return p.r <= top + 1; });
      var pool = back.length ? back : list;
      return pool[rnd(pool.length)];
    },
    speed: function (m) { return Math.min(16, 9 + pace() * 1.0) * (m ? m.spd : 1) * faster(); },
    launch: function (m) {
      var S = Bricks.speed(m), a = (Math.random() - 0.5) * 0.8, b = m.ball;
      b.vx = S * Math.sin(a); b.vy = -S * Math.cos(a); b.stuck = false; sfx('bonk');
    },
    isBrick: function (m, c, r) { return inside(c, r) && m.grid[r][c]; },
    hit: function (m, c, r) {
      var col = BRICK_COLS[r % 4];
      m.grid[r][c] = 0; m.left--; gain(10, c + 0.5, r + 0.5); sfx('hit'); ring(c + 0.5, r + 0.5, col, 0.9);
      burst(c + 0.5, r + 0.5, col, 6);
      m.ghosts.push({ c: c, r: r, life: 1 });
      if (same(m.star, { c: c, r: r })) { m.capsule = { x: c + 0.5, y: r + 0.5 }; m.star = null; toast('Catch the star!'); sfx('star'); }
      if (same(m.power, { c: c, r: r })) { m.pcap = { x: c + 0.5, y: r + 0.5 }; m.power = null; toast('Catch it for multiball!'); }
      if (m.left <= 0 && !m.capsule && !m.star) morph();
    },
    /* circle against the bricks it overlaps; bounce off the side it hit */
    collide: function (m, b) {
      var best = null;
      for (var r = Math.floor(b.y - BR); r <= Math.floor(b.y + BR); r++) {
        for (var c = Math.floor(b.x - BR); c <= Math.floor(b.x + BR); c++) {
          if (!Bricks.isBrick(m, c, r)) continue;
          var nx = clamp(b.x, c, c + 1), ny = clamp(b.y, r, r + 1);
          var dx = b.x - nx, dy = b.y - ny, d2 = dx * dx + dy * dy;
          if (d2 < BR * BR && (!best || d2 < best.d2)) best = { c: c, r: r, dx: dx, dy: dy, d2: d2 };
        }
      }
      if (!best) return;
      if (best.d2 === 0) b.vy = -b.vy;
      else if (Math.abs(best.dx) > Math.abs(best.dy)) b.vx = (best.dx > 0 ? 1 : -1) * Math.abs(b.vx);
      else b.vy = (best.dy > 0 ? 1 : -1) * Math.abs(b.vy);
      Bricks.hit(m, best.c, best.r);
    },
    /* moves one ball for this frame; returns false if it fell off the bottom */
    stepBall: function (m, b, dt) {
      var p = m.paddle, S = Bricks.speed(m);
      b.trail.unshift({ x: b.x, y: b.y }); if (b.trail.length > 4) b.trail.pop();
      var n = Math.ceil(S * dt / 0.12);
      for (var i = 0; i < n; i++) {
        b.x += b.vx * dt / n; b.y += b.vy * dt / n;
        if (b.x < BR) { b.x = BR; b.vx = Math.abs(b.vx); }
        if (b.x > COLS - BR) { b.x = COLS - BR; b.vx = -Math.abs(b.vx); }
        if (b.y < BR) { b.y = BR; b.vy = Math.abs(b.vy); }
        if (b.vy > 0 && b.y + BR >= PY && b.y + BR <= PY + PH + 0.35 && Math.abs(b.x - p.x) <= p.w / 2 + BR) {
          m.spd = Math.min(1.4, m.spd * 1.015); S = Bricks.speed(m);
          var a = clamp((b.x - p.x) / (p.w / 2), -1, 1) * 1.0;
          b.vx = S * Math.sin(a); b.vy = -S * Math.cos(a); b.y = PY - BR;
          p.sq = 1; sfx('bonk');
        }
        Bricks.collide(m, b);
        if (G.state !== 'play') return true;
        /* never let the ball settle into a flat side-to-side bounce */
        if (Math.abs(b.vy) < 0.35 * S) {
          b.vy = (b.vy < 0 ? -1 : 1) * 0.35 * S;
          b.vx = (b.vx < 0 ? -1 : 1) * Math.sqrt(Math.max(0, S * S - b.vy * b.vy));
        }
        if (b.y - BR > ROWS) return false;
      }
      return true;
    },
    update: function (m, dtms) {
      var dt = dtms / 1000, p = m.paddle;
      var mv = (G.held.right ? 1 : 0) - (G.held.left ? 1 : 0);
      if (G.twist === 'mirror') mv = -mv;
      if (mv) { p.x += mv * 16 * dt; G.pointerX = null; }
      else if (G.pointerX !== null) p.x = G.pointerX;
      p.x = clamp(p.x, p.w / 2, COLS - p.w / 2);
      if (G.pointerX !== null) G.pointerX = p.x;
      p.sq = Math.max(0, p.sq - dt * 6);
      m.ghosts.forEach(function (g) { g.life -= dt / 0.12; });
      m.ghosts = m.ghosts.filter(function (g) { return g.life > 0; });

      if (m.ball.stuck) {
        var b = m.ball;
        b.x = p.x; b.y = PY - BR - 0.01; b.trail = [];
        m.launchT += dt;
        if (m.launchT > 2.5) Bricks.launch(m);
      } else {
        for (var i = m.balls.length - 1; i >= 0; i--) {
          var alive = Bricks.stepBall(m, m.balls[i], dt);
          if (G.state !== 'play') return;
          if (!alive) m.balls.splice(i, 1);
        }
        if (!m.balls.length) { loseLife('Missed!'); return; }
        m.ball = m.balls[0];
      }

      var cap = m.capsule;
      if (cap && !m.ball.stuck) {
        cap.y += 3.5 * dt;
        if (cap.y + 0.35 >= PY && cap.y - 0.35 <= PY + PH && Math.abs(cap.x - p.x) <= p.w / 2 + 0.35) {
          m.capsule = null; addScore(50, cap.x, cap.y); burst(cap.x, cap.y, 'secondary', 14); morph(); return;
        }
        if (cap.y > ROWS + 0.5) {
          m.capsule = null;
          m.star = Bricks.pickStar(m);
          if (!m.star) { morph(); return; }
          toast('The star hid in another brick');
        }
      }
      var pc = m.pcap;
      if (pc && !m.ball.stuck) {
        pc.y += 4 * dt;
        if (pc.y + 0.3 >= PY && pc.y - 0.3 <= PY + PH && Math.abs(pc.x - p.x) <= p.w / 2 + 0.3) {
          m.pcap = null; Bricks.multiball(m);
        } else if (pc.y > ROWS + 0.5) m.pcap = null;
      }
    },
    /* power-up: two more balls fly off the paddle */
    multiball: function (m) {
      var S = Bricks.speed(m), p = m.paddle;
      [-0.6, 0.6].forEach(function (a) {
        m.balls.push({ x: p.x, y: PY - BR - 0.05, vx: S * Math.sin(a), vy: -S * Math.cos(a), stuck: false, trail: [] });
      });
      toast('Multiball!'); bigText('MULTIBALL!', 'accent'); sfx('powerup'); burst(p.x, PY, 'accent', 12); ring(p.x, PY, 'accent', 2);
    },
    lifeLost: function (m) {
      var b = { x: 0, y: 0, vx: 0, vy: 0, stuck: true, trail: [] };
      m.ball = b; m.balls = [b]; m.launchT = 0; m.spd = 1; m.pcap = null;
    },
    key: function (m, k) { if (k === 'action' && m.ball.stuck) Bricks.launch(m); },
    /* touch drags the paddle relative to the finger, so the finger doesn't hide it */
    down: function (m, p, e) {
      m.g = { x: p.x, px: m.paddle.x, touch: e.pointerType !== 'mouse' };
      if (!m.g.touch) G.pointerX = p.x;
    },
    move: function (m, p, e) {
      if (m.g && m.g.touch) G.pointerX = m.g.px + (p.x - m.g.x) * 1.3;
      else if (e.pointerType === 'mouse') G.pointerX = p.x;
    },
    up: function (m) { if (m.g && m.ball.stuck) Bricks.launch(m); m.g = null; },
    carryOut: function (m) {
      var out = [];
      for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) if (m.grid[r][c]) out.push({ c: c, r: r, col: BRICK_COLS[r % 4] });
      return out;
    },
    focus: function (m) { return { x: m.ball.x, y: m.ball.y }; },
    progress: function (m) { return m.capsule ? 1 : m.total ? (m.total - m.left) / m.total : 0; },
    goal: function (m) { return m.capsule ? 'Catch the falling star!' : 'Break the star brick, then catch the star. The + brick holds multiball.'; },
    draw: function (m, t) {
      for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
        if (!m.grid[r][c]) continue;
        tile(c, r, C[BRICK_COLS[r % 4]], 1.5);
        if (same(m.star, { c: c, r: r })) cellStar(c, r, t, C.surface, null);
        if (same(m.power, { c: c, r: r })) {
          ctx.fillStyle = C.surface;
          var cx = (c + 0.5) * cell, cy = (r + 0.5) * cell, L = cell * 0.26, W = Math.max(2, cell * 0.09);
          ctx.fillRect(cx - L, cy - W / 2, L * 2, W); ctx.fillRect(cx - W / 2, cy - L, W, L * 2);
        }
      }
      m.ghosts.forEach(function (g) { ctx.globalAlpha = g.life; box(g.c, g.r, C.surface, 1.5); });
      ctx.globalAlpha = 1;
      var p = m.paddle, w = p.w * (1 - 0.12 * p.sq), h = PH * (1 + 0.5 * p.sq);
      ctx.fillStyle = C.pop;
      rr((p.x - w / 2) * cell, (PY + PH - h) * cell, w * cell, h * cell, 2); ctx.fill();
      m.balls.forEach(function (b) {
        ctx.fillStyle = C.ink;
        [0.35, 0.22, 0.12].forEach(function (a, i) {
          var tr = b.trail[i + 1]; if (!tr) return;
          var s = BR * cell * (1.4 - i * 0.3);
          ctx.globalAlpha = a; ctx.fillRect(tr.x * cell - s / 2, tr.y * cell - s / 2, s, s);
        });
        ctx.globalAlpha = 1;
        ctx.beginPath(); ctx.arc(b.x * cell, b.y * cell, BR * cell, 0, Math.PI * 2); ctx.fill();
      });
      if (m.capsule) star(m.capsule.x * cell, m.capsule.y * cell, cell * 0.45, C.secondary, C.ink);
      if (m.pcap) {
        ctx.fillStyle = C.accent;
        rr((m.pcap.x - 0.32) * cell, (m.pcap.y - 0.32) * cell, cell * 0.64, cell * 0.64, 2); ctx.fill();
        text('+', m.pcap.x * cell, m.pcap.y * cell, Math.round(cell * 0.6), C.surface);
      }
      if (m.ball.stuck) text(coarse ? 'Tap to launch' : 'Space or tap to launch', COLS * cell / 2, (PY - 1.2) * cell, Math.max(12, cell * 0.45), C['ink-muted'], 400);
    }
  };

  /* =====================================================================
     FALLING BLOCKS
     ===================================================================== */
  var SHAPES = {
    I: [[0, 0, 0, 0], [1, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0]],
    O: [[1, 1], [1, 1]],
    T: [[0, 1, 0], [1, 1, 1], [0, 0, 0]],
    S: [[0, 1, 1], [1, 1, 0], [0, 0, 0]],
    Z: [[1, 1, 0], [0, 1, 1], [0, 0, 0]],
    J: [[1, 0, 0], [1, 1, 1], [0, 0, 0]],
    L: [[0, 0, 1], [1, 1, 1], [0, 0, 0]]
  };
  var SHAPE_COL = { I: 'pop', O: 'secondary', T: 'primary', S: 'accent', Z: 'primary', J: 'pop', L: 'secondary' };
  var LINE_PTS = [0, 40, 100, 300, 800];
  var LOCK_MS = 400, LOCK_RESETS = 8;
  var Blocks = {
    init: function (carry) {
      var m = { grid: Blocks.emptyGrid(), bag: [], piece: null, next: null, acc: -300, lines: 0,
        starPending: false, starGiven: false, lockT: 0, resets: 0, softLock: false, g: null };
      var counts = []; for (var c = 0; c < COLS; c++) counts.push(0);
      carry.forEach(function (p) { counts[p.c]++; });
      m.landed = [];
      for (c = 0; c < COLS; c++) for (var k = 0; k < Math.min(counts[c], 6); k++) { m.grid[ROWS - 1 - k][c] = { col: 'junk' }; m.landed.push({ c: c, r: ROWS - 1 - k, col: 'ink-muted' }); }
      for (var r = 0; r < ROWS; r++) if (m.grid[r].every(function (x) { return x; })) m.grid[r][rnd(COLS)] = null;
      m.next = Blocks.nextType(m);
      Blocks.spawn(m);
      return m;
    },
    emptyGrid: function () { var g = []; for (var r = 0; r < ROWS; r++) g.push(Blocks.emptyRow()); return g; },
    emptyRow: function () { var row = []; for (var c = 0; c < COLS; c++) row.push(null); return row; },
    nextType: function (m) { if (!m.bag.length) m.bag = shuffle(Object.keys(SHAPES)); return m.bag.pop(); },
    spawn: function (m) {
      var t = m.next; m.next = Blocks.nextType(m);
      var sh = SHAPES[t].map(function (row) { return row.slice(); });
      if (m.starPending) {
        var cells = [];
        sh.forEach(function (row, i) { row.forEach(function (v, j) { if (v) cells.push([i, j]); }); });
        var pick = cells[rnd(cells.length)];
        sh[pick[0]][pick[1]] = 2;
        m.starPending = false; m.starGiven = true;
        startRush(30);
        toast('Star piece! Clear its row. Star rush!'); sfx('star');
      } else if (m.oneupPending) {
        var oc = [];
        sh.forEach(function (row, i) { row.forEach(function (v, j) { if (v) oc.push([i, j]); }); });
        var op = oc[rnd(oc.length)];
        sh[op[0]][op[1]] = 4;
        m.oneupPending = false; m.oneupLive = true;
      } else if (m.spawned >= 4 && Math.random() < 0.14) {
        /* power-up: a bomb cell that blasts a 3x3 area when the piece lands */
        var cs = [], low = -1;
        sh.forEach(function (row, i) { row.forEach(function (v) { if (v) low = i; }); });
        sh[low].forEach(function (v, j) { if (v) cs.push([low, j]); });
        var bp = cs[rnd(cs.length)];
        sh[bp[0]][bp[1]] = 3;
        toast('Bomb piece!');
      }
      m.spawned = (m.spawned || 0) + 1;
      m.piece = { t: t, sh: sh, c: Math.floor((COLS - sh.length) / 2), r: t === 'I' ? -1 : 0 };
      m.lockT = 0; m.resets = 0;
      if (Blocks.hits(m, sh, m.piece.c, m.piece.r)) { m.piece = null; loseLife('Stacked out!'); }
    },
    hits: function (m, sh, pc, pr) {
      for (var i = 0; i < sh.length; i++) for (var j = 0; j < sh.length; j++) {
        if (!sh[i][j]) continue;
        var x = pc + j, y = pr + i;
        if (x < 0 || x >= COLS || y >= ROWS) return true;
        if (y >= 0 && m.grid[y][x]) return true;
      }
      return false;
    },
    rotate: function (sh) {
      var n = sh.length, out = [];
      for (var i = 0; i < n; i++) { out.push([]); for (var j = 0; j < n; j++) out[i].push(0); }
      for (i = 0; i < n; i++) for (j = 0; j < n; j++) out[j][n - 1 - i] = sh[i][j];
      return out;
    },
    landed: function (m) { var p = m.piece; return p && Blocks.hits(m, p.sh, p.c, p.r + 1); },
    /* moving or turning a landed piece buys a little more time, up to 8 times */
    nudged: function (m) { if (Blocks.landed(m) && m.resets < LOCK_RESETS) { m.lockT = 0; m.resets++; } },
    tryMove: function (m, dc, dr) {
      var p = m.piece;
      if (!p || Blocks.hits(m, p.sh, p.c + dc, p.r + dr)) return false;
      p.c += dc; p.r += dr; return true;
    },
    tryRotate: function (m) {
      var p = m.piece; if (!p || p.t === 'O') return false;
      var s = Blocks.rotate(p.sh), kicks = [0, -1, 1, -2, 2];
      for (var i = 0; i < kicks.length; i++) {
        if (!Blocks.hits(m, s, p.c + kicks[i], p.r)) { p.sh = s; p.c += kicks[i]; return true; }
      }
      return false;
    },
    lock: function (m) {
      var p = m.piece, top = false, bombs = [];
      p.sh.forEach(function (row, i) {
        row.forEach(function (v, j) {
          if (!v) return;
          var y = p.r + i, x = p.c + j;
          if (y < 0) top = true; else m.grid[y][x] = { col: SHAPE_COL[p.t], star: v === 2 };
          if (v === 3 && y >= 0) bombs.push({ c: x, r: y });
          if (v === 4 && y >= 0) m.grid[y][x].oneup = true;
        });
      });
      m.piece = null; m.softLock = true; m.acc = 0;
      if (top) { Blocks.oneUpGone(m); loseLife('Stacked out!'); return; }
      sfx('drop');
      /* the bomb blasts a 3x3 area under it (its own row and two below), sparing star cells */
      bombs.forEach(function (bm) {
        var n = 0;
        for (var rr2 = bm.r; rr2 <= bm.r + 2; rr2++) for (var cc = bm.c - 1; cc <= bm.c + 1; cc++) {
          if (!inside(cc, rr2)) continue;
          var x = m.grid[rr2][cc];
          if (x && !x.star) { m.grid[rr2][cc] = null; n++; burst(cc + 0.5, rr2 + 0.5, x.col === 'junk' ? 'ink-muted' : x.col, 3); }
        }
        Blocks.oneUpGone(m);
        if (n) { gain(5 * n, bm.c + 0.5, bm.r + 0.5); G.flash = 0.8; G.flashCol = 'primary'; shakeBig(12); sfx('boom'); ring(bm.c + 0.5, bm.r + 1.5, 'primary', 2.5); bigText('BOOM!', 'primary'); }
      });
      var full = [];
      for (var r = 0; r < ROWS; r++) if (m.grid[r].every(function (x) { return x; })) full.push(r);
      var starHit = full.some(function (r2) { return m.grid[r2].some(function (x) { return x && x.star; }); });
      full.forEach(function (r2) { m.grid[r2].forEach(function (x, c2) { if (x && x.oneup) { x.oneup = false; m.oneupLive = false; collectOneUp(c2 + 0.5, r2 + 0.5); } }); });
      if (full.length) {
        full.forEach(function (r2) {
          rowFlash(r2);
          m.grid[r2].forEach(function (x, c2) { burst(c2 + 0.5, r2 + 0.5, x.col === 'junk' ? 'ink-muted' : x.col, 2); });
        });
        m.grid = m.grid.filter(function (row, i) { return full.indexOf(i) < 0; });
        while (m.grid.length < ROWS) m.grid.unshift(Blocks.emptyRow());
        gain(LINE_PTS[Math.min(full.length, 4)] * (G.loop + 1), COLS / 2, full[0] + 0.5);
        if (full.length >= 4) { toast('Four lines!'); bigText('FOUR LINES!', 'primary'); shakeBig(10); }
        else if (full.length >= 2) bigText(full.length === 3 ? 'TRIPLE!' : 'DOUBLE!', 'pop');
        sfx('line');
        m.lines += full.length;
        if (starHit) { morph(); return; }
        if (m.lines >= 2 && !m.starGiven && !m.starPending) m.starPending = true;
      }
      Blocks.spawn(m);
    },
    interval: function (m) { return G.held.down && !m.softLock ? 45 : Math.max(160, 650 - pace() * 55) * slower(); },
    update: function (m, dt) {
      if (!m.piece) return;
      if (Blocks.landed(m)) {
        m.lockT += dt;
        if (m.lockT >= LOCK_MS) Blocks.lock(m);
        return;
      }
      m.lockT = 0;
      m.acc += dt;
      var iv = Blocks.interval(m);
      while (m.acc >= iv) { m.acc -= iv; if (!Blocks.tryMove(m, 0, 1)) break; }
    },
    hardDrop: function (m) {
      if (!m.piece) return;
      var n = 0;
      while (Blocks.tryMove(m, 0, 1)) n++;
      addScore(n);
      if (n > 2) {
        shakeBig(4); sfx('slam');
        var pp = m.piece;
        pp.sh.forEach(function (row, i) { row.forEach(function (v, j) { if (v && (i === pp.sh.length - 1 || !pp.sh[i + 1][j])) burst(pp.c + j + 0.5, pp.r + i + 1, 'ink-muted', 2); }); });
      }
      Blocks.lock(m);
    },
    /* losing a life clears only the top of the stack; the rest stays to carry on */
    /* the 1UP square was blown up or lost: let the next 1UP come */
    oneUpGone: function (m) {
      if (!G.oneUp || G.oneUp.mode !== 'blocks' || m.oneupPending) return;
      var inPiece = m.piece && m.piece.sh.some(function (row) { return row.indexOf(4) >= 0; });
      var onBoard = m.grid.some(function (row) { return row.some(function (x) { return x && x.oneup; }); });
      if (!inPiece && !onBoard) missOneUp();
    },
    /* stuck at the top: the bottom half of the stack explodes and the rest drops down */
    lifeLost: function (m) {
      var used = [];
      m.grid.forEach(function (row, r) { if (row.some(Boolean)) used.push(r); });
      var blast = Math.max(6, Math.ceil(used.length / 2));
      var gone = m.grid.slice(ROWS - blast);
      gone.forEach(function (row, i) {
        row.forEach(function (x, c) { if (x && (c + i) % 2 === 0) burst(c + 0.5, ROWS - blast + i + 0.5, x.col === 'junk' ? 'ink-muted' : x.col, 3); });
      });
      m.grid.splice(ROWS - blast, blast);
      while (m.grid.length < ROWS) m.grid.unshift(Blocks.emptyRow());
      Blocks.oneUpGone(m);
      ring(COLS / 2, ROWS - blast / 2, 'primary', 4); shakeBig(10);
      setTimeout(function () { if (G.mode === 'blocks' && G.state === 'play') { bigText('BOOM!', 'primary'); sfx('boom'); } }, 250);
      var starLeft = m.grid.some(function (row) { return row.some(function (x) { return x && x.star; }); });
      if (!starLeft) { m.starGiven = false; m.starPending = m.lines >= 2; }
      m.acc = -400;
      Blocks.spawn(m);
    },
    key: function (m, k) {
      if (k === 'left') { if (Blocks.tryMove(m, -1, 0)) Blocks.nudged(m); }
      else if (k === 'right') { if (Blocks.tryMove(m, 1, 0)) Blocks.nudged(m); }
      else if (k === 'up') { if (Blocks.tryRotate(m)) Blocks.nudged(m); }
      else if (k === 'down') { if (!m.softLock && Blocks.tryMove(m, 0, 1)) m.acc = 0; }
      else if (k === 'action') Blocks.hardDrop(m);
    },
    release: function (m, k) { if (k === 'down') m.softLock = false; },
    down: function (m, p) { m.softLock = false; m.g = { x: p.x, y: p.y, y0: p.y, t: performance.now(), moved: false }; },
    move: function (m, p) {
      var g = m.g; if (!g) return;
      var dx = p.x - g.x;
      if (Math.abs(dx) >= 0.9) { if (Blocks.tryMove(m, (dx > 0 ? 1 : -1) * (G.twist === 'mirror' ? -1 : 1), 0)) Blocks.nudged(m); g.x = p.x; g.moved = true; }
      if (p.y - g.y >= 1.2) { if (Blocks.tryMove(m, 0, 1)) m.acc = 0; g.y = p.y; g.moved = true; }
    },
    up: function (m, p) {
      var g = m.g; m.g = null; if (!g || !p) return;
      var dt = performance.now() - g.t;
      if (p.y - g.y0 > 2.5 && dt < 300) Blocks.hardDrop(m);
      else if (!g.moved && dt < 300) { if (Blocks.tryRotate(m)) Blocks.nudged(m); }
    },
    carryOut: function (m) {
      var out = [];
      for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
        var x = m.grid[r][c]; if (x && !x.star) out.push({ c: c, r: r, col: x.col === 'junk' ? 'ink-muted' : x.col });
      }
      return out;
    },
    focus: function (m) {
      var p = m.piece;
      return p ? { x: p.c + p.sh.length / 2, y: Math.max(0, p.r) + p.sh.length / 2 } : { x: COLS / 2, y: ROWS / 2 };
    },
    progress: function (m) { return m.starGiven ? 1 : Math.min(1, m.lines / 2); },
    goal: function (m) {
      return m.starGiven ? 'Clear the row with the star in it. Your stack becomes safe tiles next.'
        : 'Clear lines: ' + Math.min(m.lines, 2) + ' of 2, then you get a star piece';
    },
    draw: function (m, t) {
      /* next piece, small, in the top-right corner */
      if (m.next) {
        var ns = SHAPES[m.next], s = cell * 0.32, ox = COLS * cell - ns.length * s - 6, oy = 6;
        ctx.globalAlpha = 0.6; ctx.fillStyle = C[SHAPE_COL[m.next]];
        ns.forEach(function (row, i) { row.forEach(function (v, j) { if (v) ctx.fillRect(ox + j * s, oy + i * s, s - 1, s - 1); }); });
        ctx.globalAlpha = 1;
        text('NEXT', ox - s * 1.6, oy + s * 0.9, Math.max(9, Math.round(cell * 0.3)), C['ink-muted']);
      }
      for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
        var x = m.grid[r][c]; if (!x) continue;
        tile(c, r, x.col === 'junk' ? C['ink-muted'] : C[x.col], 1);
        if (x.star) cellStar(c, r, t, C.surface, null);
        if (x.oneup) drawOneUpAt(c + 0.5, r + 0.5, t, 0.95);
      }
      var p = m.piece; if (!p) return;
      var gy = p.r; while (!Blocks.hits(m, p.sh, p.c, gy + 1)) gy++;
      ctx.strokeStyle = C['ink-muted']; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
      p.sh.forEach(function (row, i) {
        row.forEach(function (v, j) {
          if (!v || gy + i < 0) return;
          rr((p.c + j) * cell + 3, (gy + i) * cell + 3, cell - 6, cell - 6, 2); ctx.stroke();
        });
      });
      ctx.setLineDash([]);
      var landed = Blocks.landed(m);
      p.sh.forEach(function (row, i) {
        row.forEach(function (v, j) {
          if (!v || p.r + i < 0) return;
          tile(p.c + j, p.r + i, C[SHAPE_COL[p.t]], 1);
          if (v === 2) cellStar(p.c + j, p.r + i, t, C.surface, null);
          if (v === 4) drawOneUpAt(p.c + j + 0.5, p.r + i + 0.5, t, 0.95);
          if (v === 3) {
            ctx.fillStyle = C.ink;
            ctx.beginPath(); ctx.arc((p.c + j + 0.5) * cell, (p.r + i + 0.55) * cell, cell * 0.24, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = C.primary;
            ctx.fillRect((p.c + j + 0.62) * cell, (p.r + i + 0.12) * cell, cell * 0.12, cell * 0.18 * (1 + Math.sin(t / 80) * 0.4));
          }
          if (landed) { ctx.globalAlpha = 0.35 * (m.lockT / LOCK_MS); box(p.c + j, p.r + i, C.surface, 1); ctx.globalAlpha = 1; }
        });
      });
    }
  };

  /* =====================================================================
     MINE SWEEPER
     ===================================================================== */
  var Mines = {
    init: function (carry) {
      var m = { cells: [], flagMode: false, cur: { c: 4, r: 8 }, kb: false, first: true, hover: null,
        star: null, mines: 0, safe: 0, mercy: 2, hints: 2, g: null, lpTimer: null };
      for (var r = 0; r < ROWS; r++) {
        m.cells.push([]);
        for (var c = 0; c < COLS; c++) m.cells[r].push({ mine: false, n: 0, open: false, flag: false, boom: false });
      }
      var safe = {};
      carry.forEach(function (p) { safe[p.c + ',' + p.r] = true; });
      var cand = [];
      for (r = 0; r < ROWS; r++) for (c = 0; c < COLS; c++) if (!safe[c + ',' + r]) cand.push({ c: c, r: r });
      shuffle(cand);
      /* mine count follows the number of covered tiles, so a big stack isn't a guessing game */
      var density = Math.min(0.22, 0.13 + 0.012 * pace());
      m.mines = clamp(Math.round(cand.length * density), 6, Math.max(0, cand.length - 12));
      for (var i = 0; i < m.mines; i++) m.cells[cand[i].r][cand[i].c].mine = true;
      m.safe = COLS * ROWS - m.mines;
      Mines.counts(m);
      carry.forEach(function (p) { m.cells[p.r][p.c].open = true; });
      m.landed = carry.map(function (p) { return { c: p.c, r: p.r, col: 'line' }; });
      Mines.placeStar(m);
      /* power-up: a radar tile; opening it shows the area where the star hides */
      var rad = [];
      Mines.each(m, function (x, c, r) { if (!x.open && !x.mine && !same(m.star, { c: c, r: r }) && Mines.starDist(m, c, r) >= 4) rad.push({ c: c, r: r }); });
      if (rad.length) m.radar = rad[rnd(rad.length)];
      startRush(Math.max(25, 45 - pace() * 3), true);
      return m;
    },
    placeStar: function (m) {
      var hid = [];
      Mines.each(m, function (x, c, r) { if (!x.open && !x.mine) hid.push({ c: c, r: r }); });
      if (!hid.length) {
        Mines.each(m, function (x, c, r) { if (!x.mine) hid.push({ c: c, r: r }); });
        var pick = hid[rnd(hid.length)];
        m.cells[pick.r][pick.c].open = false;
        m.star = pick;
        return;
      }
      /* the star is visible, so put it a few tiles away from anything already open */
      var opens = [];
      Mines.each(m, function (x, c, r) { if (x.open) opens.push({ c: c, r: r }); });
      if (opens.length) {
        var dist = function (p) {
          var d = 99;
          opens.forEach(function (o) { d = Math.min(d, Math.max(Math.abs(o.c - p.c), Math.abs(o.r - p.r))); });
          return d;
        };
        var far = hid.filter(function (p) { var d = dist(p); return d >= 2 && d <= 5; });
        if (far.length) hid = far;
      } else {
        var mid = hid.filter(function (p) { return p.r >= 3 && p.r <= ROWS - 4 && p.c >= 2 && p.c <= COLS - 3; });
        if (mid.length) hid = mid;
      }
      m.star = hid[rnd(hid.length)];
    },
    starDist: function (m, c, r) { return m.star ? Math.max(Math.abs(c - m.star.c), Math.abs(r - m.star.r)) : 99; },
    HEAT: [0, 0.45, 0.3, 0.18, 0.08],
    /* the star can be opened once a tile touching it is open */
    starReachable: function (m) {
      var ok = false;
      Mines.around(m.star.c, m.star.r, function (a, b) { var y = m.cells[b][a]; if (y.open && !y.mine) ok = true; });
      return ok;
    },
    hint: function (m) {
      if (m.hints <= 0) { toast('No hints left this round'); return; }
      var near = [], any = [];
      Mines.each(m, function (x, c, r) {
        if (x.open || x.mine || x.flag || same(m.star, { c: c, r: r })) return;
        any.push({ c: c, r: r, n: x.n });
        var touch = false;
        Mines.around(c, r, function (a, b) { if (m.cells[b][a].open && !m.cells[b][a].mine) touch = true; });
        if (touch) near.push({ c: c, r: r, n: x.n });
      });
      var pool = near.length ? near : any.filter(function (p) { return p.n === 0; });
      if (!pool.length) pool = any;
      if (!pool.length) { toast('Nothing left to hint. Go get the star!'); return; }
      /* prefer tiles toward the star */
      pool.sort(function (a, b) {
        return (Math.abs(a.c - m.star.c) + Math.abs(a.r - m.star.r)) - (Math.abs(b.c - m.star.c) + Math.abs(b.r - m.star.r));
      });
      var p = pool[rnd(Math.min(3, pool.length))];
      m.hints--; m.first = false;
      Mines.flood(m, p.c, p.r);
      Mines.checkOneUp(m);
      Mines.checkRadar(m);
      burst(p.c + 0.5, p.r + 0.5, 'accent', 10); sfx('open');
      toast(m.hints ? 'Hint! ' + m.hints + ' left' : 'Hint! That was the last one');
    },
    each: function (m, fn) { for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) fn(m.cells[r][c], c, r); },
    around: function (c, r, fn) {
      for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
        if ((dr || dc) && inside(c + dc, r + dr)) fn(c + dc, r + dr);
      }
    },
    counts: function (m) {
      Mines.each(m, function (x, c, r) {
        var n = 0; Mines.around(c, r, function (a, b) { if (m.cells[b][a].mine) n++; }); x.n = n;
      });
    },
    flood: function (m, c, r) {
      var stack = [{ c: c, r: r }], opened = 0;
      while (stack.length) {
        var p = stack.pop(), x = m.cells[p.r][p.c];
        if (x.open || x.flag || x.mine || same(m.star, p)) continue;
        x.open = true; opened++; x.openAt = G.clock + opened * 14;
        if (opened <= 24) burst(p.c + 0.5, p.r + 0.5, 'line', 2);
        if (x.n === 0) Mines.around(p.c, p.r, function (a, b) { stack.push({ c: a, r: b }); });
      }
      return opened;
    },
    firstSafe: function (m, c, r) {
      var zone = function (a, b) { return Math.abs(a - c) <= 1 && Math.abs(b - r) <= 1; };
      var spots = [];
      Mines.each(m, function (x, a, b) { if (!x.mine && !x.open && !zone(a, b) && !same(m.star, { c: a, r: b })) spots.push({ c: a, r: b }); });
      shuffle(spots);
      Mines.each(m, function (x, a, b) {
        if (x.mine && zone(a, b) && spots.length) { x.mine = false; var s = spots.pop(); m.cells[s.r][s.c].mine = true; }
      });
      Mines.counts(m);
    },
    reveal: function (m, c, r) {
      var x = m.cells[r][c];
      if (x.flag) return;
      if (x.open) {
        if (x.boom || x.n === 0) return;
        var flags = 0; Mines.around(c, r, function (a, b) { if (m.cells[b][a].flag || m.cells[b][a].boom) flags++; });
        if (flags !== x.n) return;
        var targets = [];
        Mines.around(c, r, function (a, b) { var y = m.cells[b][a]; if (!y.open && !y.flag) targets.push({ c: a, r: b }); });
        for (var i = 0; i < targets.length; i++) {
          Mines.reveal(m, targets[i].c, targets[i].r);
          if (G.state !== 'play') return;
        }
        return;
      }
      if (m.first) { m.first = false; Mines.firstSafe(m, c, r); }
      if (same(m.star, { c: c, r: r })) {
        x.open = true; addScore(100, c + 0.5, r + 0.5); burst(c + 0.5, r + 0.5, 'secondary', 14); morph(); return;
      }
      if (x.mine) {
        burst(c + 0.5, r + 0.5, 'primary', 14);
        if (m.mercy > 0 && !G.comfort) {
          m.mercy--; x.flag = true; hurt(); sfx('flag');
          toast(m.mercy ? 'Lucky! That mine was free. One more free one.' : 'Lucky! That was your last free mine.');
          return;
        }
        x.open = true; x.boom = true; ring(c + 0.5, r + 0.5, 'primary', 2.2); sfx('boom'); loseLife('Boom!'); return;
      }
      if (same(m.oneup, { c: c, r: r }) && !x.mine) { Mines.flood(m, c, r); Mines.checkRadar(m); Mines.checkOneUp(m); return; }
      var opened = Mines.flood(m, c, r);
      Mines.checkOneUp(m);
      Mines.checkRadar(m);
      if (opened) {
        gain(opened, c + 0.5, r + 0.5);
        var dd = Mines.starDist(m, c, r);
        if (dd <= 4) tone(620 + (5 - dd) * 170, 0.08); else sfx('open');
      }
    },
    flag: function (m, c, r) {
      var x = m.cells[r][c];
      if (!x.open) { x.flag = !x.flag; sfx('flag'); }
    },
    update: function (m, dt) { if (m.ping) { m.ping.t -= dt; if (m.ping.t <= 0) m.ping = null; } },
    lifeLost: function () {},
    checkOneUp: function (m) {
      if (m.oneup && m.cells[m.oneup.r][m.oneup.c].open) collectOneUp(m.oneup.c + 0.5, m.oneup.r + 0.5);
    },
    checkRadar: function (m) {
      if (!m.radar || !m.cells[m.radar.r][m.radar.c].open) return;
      var s = m.star;
      m.ping = { c: clamp(s.c - rnd(3), 0, COLS - 3), r: clamp(s.r - rnd(3), 0, ROWS - 3), t: 4500 };
      burst(m.radar.c + 0.5, m.radar.r + 0.5, "accent", 12);
      m.radar = null; sfx("powerup"); toast("Radar ping! The star is in the box"); bigText("RADAR!", "accent");
    },
    /* star rush in Mine sweeper is a fuse: when it burns out, a mine goes off */
    fuseOut: function (m) {
      var live = [];
      Mines.each(m, function (x, c, r) { if (x.mine && !x.open && !x.flag) live.push({ c: c, r: r }); });
      startRush(25, true, true);
      if (!live.length) return;
      var p = live[rnd(live.length)], x = m.cells[p.r][p.c];
      x.open = true; x.boom = true; burst(p.c + 0.5, p.r + 0.5, "primary", 14);
      loseLife("The fuse ran out!");
    },
    focus: function (m) { return { x: m.cur.c + 0.5, y: m.cur.r + 0.5 }; },
    key: function (m, k) {
      var d = Snake.DIRS[k];
      if (d) { m.kb = true; m.cur.c = clamp(m.cur.c + d.c, 0, COLS - 1); m.cur.r = clamp(m.cur.r + d.r, 0, ROWS - 1); return; }
      if (k === 'action') { m.kb = true; Mines.reveal(m, m.cur.c, m.cur.r); }
      if (k === 'flag') { m.kb = true; Mines.flag(m, m.cur.c, m.cur.r); }
      if (k === 'flagmode') { m.flagMode = !m.flagMode; renderPad(); }
      if (k === 'hint') { Mines.hint(m); renderPad(); }
    },
    down: function (m, p, e) {
      var c = Math.floor(p.x), r = Math.floor(p.y);
      if (!inside(c, r)) return;
      m.kb = false; m.cur = { c: c, r: r };
      if (e.button === 2) { Mines.flag(m, c, r); m.g = null; return; }
      m.g = { c: c, r: r, done: false };
      clearTimeout(m.lpTimer);
      m.lpTimer = setTimeout(function () {
        if (m.g && !m.g.done && G.m === m && G.state === 'play') {
          m.g.done = true; Mines.flag(m, c, r);
          if (navigator.vibrate) { try { navigator.vibrate(20); } catch (x) {} }
        }
      }, 420);
    },
    move: function (m, p, e) {
      var c = Math.floor(p.x), r = Math.floor(p.y);
      m.hover = e.pointerType === 'mouse' && inside(c, r) ? { c: c, r: r } : null;
      if (m.g && (c !== m.g.c || r !== m.g.r)) { m.g.done = true; clearTimeout(m.lpTimer); }
    },
    up: function (m) {
      clearTimeout(m.lpTimer);
      var g = m.g; m.g = null;
      if (!g || g.done) return;
      if (m.flagMode) Mines.flag(m, g.c, g.r); else Mines.reveal(m, g.c, g.r);
    },
    carryOut: function (m) {
      var out = [];
      Mines.each(m, function (x, c, r) { if ((x.flag && x.mine) || x.boom) out.push({ c: c, r: r, col: 'primary' }); });
      return out;
    },
    progress: function (m) {
      var open = 0; Mines.each(m, function (x) { if (x.open && !x.mine) open++; });
      return m.safe ? open / m.safe : 0;
    },
    goal: function (m) {
      var flags = 0; Mines.each(m, function (x) { if (x.flag) flags++; });
      return 'Find the hidden star: open tiles glow warmer as you get close. Mines ' + m.mines + ', flags ' + flags + ', hints ' + m.hints + (coarse ? '.' : ' (H).');
    },
    NUM_COLS: [null, 'pop', 'accent', 'primary', 'ink', 'ink', 'ink', 'ink', 'ink'],
    draw: function (m, t) {
      var pops = [];
      Mines.each(m, function (x, c, r) {
        if (x.open && x.openAt && G.clock < x.openAt + 170) pops.push({ c: c, r: r, k: clamp((G.clock - x.openAt) / 170, 0, 1) });
        if (x.open) {
          if (x.boom) {
            box(c, r, C.primary, 1);
            ctx.fillStyle = C['on-primary'];
            ctx.beginPath(); ctx.arc((c + 0.5) * cell, (r + 0.5) * cell, cell * 0.2, 0, Math.PI * 2); ctx.fill();
            return;
          } else if (same(m.star, { c: c, r: r })) {
            cellStar(c, r, t, C.secondary, C.ink);
            return;
          }
          /* warmer, colder: open tiles glow ochre the closer they are to the star */
          var d = Mines.starDist(m, c, r);
          if (d <= 4) {
            ctx.globalAlpha = Mines.HEAT[d] * (0.85 + Math.sin(t / 260 - d) * 0.15);
            box(c, r, C.secondary, 1);
            ctx.globalAlpha = 1;
          }
          if (x.n) {
            text(String(x.n), (c + 0.5) * cell, (r + 0.54) * cell, Math.round(cell * 0.6), C[Mines.NUM_COLS[x.n]]);
          }
          return;
        }
        tile(c, r, same(m.hover, { c: c, r: r }) ? C.line : C['surface-alt'], 1);
        if (same(m.oneup, { c: c, r: r })) { drawOneUpAt(c + 0.5, r + 0.5, t, 0.8); return; }
        if (same(m.radar, { c: c, r: r })) {
          ctx.strokeStyle = C.accent; ctx.lineWidth = 2;
          [0.18, 0.32].forEach(function (k) { rr((c + k) * cell, (r + k) * cell, cell * (1 - 2 * k), cell * (1 - 2 * k), 2); ctx.stroke(); });
        }
        if (x.flag) {
          var px = c * cell, py = r * cell;
          ctx.fillStyle = C.ink;
          ctx.fillRect(px + cell * 0.36, py + cell * 0.2, Math.max(2, cell * 0.07), cell * 0.6);
          ctx.fillStyle = C.primary;
          ctx.beginPath();
          ctx.moveTo(px + cell * 0.42, py + cell * 0.2);
          ctx.lineTo(px + cell * 0.74, py + cell * 0.35);
          ctx.lineTo(px + cell * 0.42, py + cell * 0.5);
          ctx.closePath(); ctx.fill();
        }
      });
      pops.forEach(function (p) { tile(p.c, p.r, C['surface-alt'], 1 + (cell / 2 - 1) * p.k); });
      if (m.ping) {
        ctx.globalAlpha = Math.min(1, m.ping.t / 600) * (0.7 + Math.sin(t / 120) * 0.3);
        ctx.strokeStyle = C.secondary; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
        ctx.strokeRect(m.ping.c * cell + 2, m.ping.r * cell + 2, cell * 3 - 4, cell * 3 - 4);
        ctx.setLineDash([]); ctx.globalAlpha = 1;
      }
      if (m.kb) {
        ctx.strokeStyle = C.focus; ctx.lineWidth = 2;
        rr(m.cur.c * cell + 1, m.cur.r * cell + 1, cell - 2, cell - 2, 2); ctx.stroke();
      }
    }
  };

  /* =====================================================================
     SHOOTER
     ===================================================================== */
  var SY = ROWS - 1.25, SHIP_W = 1.0;
  var DRONE_COLS = ['pop', 'accent', 'primary', 'pop'];
  var Shooter = {
    init: function (carry) {
      var m = { ship: { x: COLS / 2 }, shots: [], bombs: [], drones: [], fx: 0, fdir: 1, drop: 0,
        fireT: 0, enemyT: 1500, spreadT: 0, invuln: 0, capsule: null, pcap: null, total: 0, g: null, landed: [] };
      var taken = {};
      function add(c, r, hp) {
        var k = c + ',' + r; if (taken[k]) return; taken[k] = true;
        m.drones.push({ c: c, r: r, hp: hp, max: hp, star: false, power: false });
        if (hp > 1) m.landed.push({ c: c, r: r, col: 'ink-muted' });
      }
      /* your flags from Mine sweeper come back as armored drones (two hits) */
      carry.slice(0, 10).forEach(function (p) { add(clamp(p.c, 1, COLS - 2), clamp(Math.floor(p.r / 4), 0, 3), 2); });
      var rows = G.loop >= 2 ? 3 : 2;
      for (var r = 1; r <= rows; r++) for (var c = 1; c <= COLS - 2; c++) add(c, r, 1);
      m.total = m.drones.length;
      var back = m.drones.filter(function (d) { return d.r <= 1; });
      (back.length ? back : m.drones)[rnd(back.length || m.drones.length)].star = true;
      var others = m.drones.filter(function (d) { return !d.star; });
      if (others.length) others[rnd(others.length)].power = true;
      startRush(30);
      return m;
    },
    /* where a drone is drawn right now (the whole formation drifts and creeps down) */
    pos: function (m, d) { return { x: d.c + m.fx + 0.1, y: d.r + m.drop + 0.15 }; },
    speed: function () { return Math.min(2.6, 0.9 + pace() * 0.15) * faster(); },
    update: function (m, dtms) {
      var dt = dtms / 1000, s = m.ship;
      var mv = (G.held.right ? 1 : 0) - (G.held.left ? 1 : 0);
      if (G.twist === 'mirror') mv = -mv;
      if (mv) { s.x += mv * 12 * dt; G.pointerX = null; }
      else if (G.pointerX !== null) s.x = G.pointerX;
      s.x = clamp(s.x, SHIP_W / 2, COLS - SHIP_W / 2);
      if (G.pointerX !== null) G.pointerX = s.x;
      if (m.invuln > 0) m.invuln -= dtms;
      if (m.spreadT > 0) { m.spreadT -= dtms; if (m.spreadT <= 0) toast('Spread shot is over'); }

      /* auto-fire */
      m.fireT -= dtms;
      if (m.fireT <= 0) {
        m.fireT = 280;
        var angles = m.spreadT > 0 ? [-3, 0, 3] : [0];
        angles.forEach(function (vx) { m.shots.push({ x: s.x, y: SY - 0.2, vx: vx }); });
        sfx('zap');
      }
      m.shots.forEach(function (b) { b.y -= 18 * dt; b.x += b.vx * dt; });
      m.shots = m.shots.filter(function (b) { return b.y > -0.5 && b.x > -0.5 && b.x < COLS + 0.5; });

      /* formation: drift side to side, creep down at each edge */
      var spd = Shooter.speed();
      m.fx += m.fdir * spd * dt;
      var minC = 99, maxC = -99;
      m.drones.forEach(function (d) { minC = Math.min(minC, d.c); maxC = Math.max(maxC, d.c); });
      if (m.drones.length && (m.fx + maxC > COLS - 1.05 || m.fx + minC < 0.05)) {
        m.fdir = -m.fdir; m.fx = clamp(m.fx, 0.05 - minC, COLS - 1.05 - maxC);
        m.drop += 0.35;
      }

      /* drones fire back */
      m.enemyT -= dtms * faster();
      if (m.enemyT <= 0 && m.drones.length) {
        m.enemyT = Math.max(450, 1300 - pace() * 120) * (0.7 + Math.random() * 0.6);
        var shooter = m.drones[rnd(m.drones.length)], sp = Shooter.pos(m, shooter);
        m.bombs.push({ x: sp.x + 0.4, y: sp.y + 0.8 });
      }
      m.bombs.forEach(function (b) { b.y += Math.min(11, 6 + pace() * 0.5) * dt; });
      m.bombs = m.bombs.filter(function (b) { return b.y < ROWS + 0.5; });

      /* your shots hit drones */
      for (var i = m.shots.length - 1; i >= 0; i--) {
        var b = m.shots[i];
        for (var j = m.drones.length - 1; j >= 0; j--) {
          var d = m.drones[j], p = Shooter.pos(m, d);
          if (b.x >= p.x && b.x <= p.x + 0.8 && b.y >= p.y && b.y <= p.y + 0.7) {
            m.shots.splice(i, 1);
            Shooter.hit(m, d, j);
            if (G.state !== 'play') return;
            break;
          }
        }
      }

      /* drone shots and drones reaching you */
      if (m.invuln <= 0) {
        for (var k = 0; k < m.bombs.length; k++) {
          var bb = m.bombs[k];
          if (Math.abs(bb.x - s.x) < SHIP_W / 2 + 0.05 && bb.y >= SY - 0.15 && bb.y <= SY + 0.5) { loseLife('Shot down!'); return; }
        }
        var lowest = 0;
        m.drones.forEach(function (d) { lowest = Math.max(lowest, Shooter.pos(m, d).y + 0.7); });
        if (m.drones.length && lowest >= SY - 0.2) { loseLife('Invaded!'); return; }
      }

      /* falling star and power-up */
      var cap = m.capsule;
      if (cap) {
        cap.y += 3.5 * dt;
        if (cap.y + 0.35 >= SY - 0.2 && cap.y - 0.35 <= SY + 0.5 && Math.abs(cap.x - s.x) <= SHIP_W / 2 + 0.35) {
          m.capsule = null; addScore(50, cap.x, cap.y); burst(cap.x, cap.y, 'secondary', 14); morph(); return;
        }
        if (cap.y > ROWS + 0.5) {
          m.capsule = null;
          if (!m.drones.length) { morph(); return; }
          m.drones[rnd(m.drones.length)].star = true;
          toast('The star jumped to another drone');
        }
      }
      var pc = m.pcap;
      if (pc) {
        pc.y += 4 * dt;
        if (pc.y + 0.3 >= SY - 0.2 && pc.y - 0.3 <= SY + 0.5 && Math.abs(pc.x - s.x) <= SHIP_W / 2 + 0.3) {
          m.pcap = null; m.spreadT = 7000; toast('Spread shot!'); bigText('SPREAD SHOT!', 'accent'); sfx('powerup'); burst(s.x, SY, 'accent', 12); ring(s.x, SY, 'accent', 2);
        } else if (pc.y > ROWS + 0.5) m.pcap = null;
      }
    },
    hit: function (m, d, j) {
      var p = Shooter.pos(m, d), cx = p.x + 0.4, cy = p.y + 0.35;
      d.hp--;
      if (d.hp > 0) { sfx('bonk'); burst(cx, cy, 'ink-muted', 4); return; }
      m.drones.splice(j, 1);
      gain(15, cx, cy); sfx('boom'); burst(cx, cy, DRONE_COLS[d.r % 4], 10); ring(cx, cy, DRONE_COLS[d.r % 4], 1.1);
      if (d.star) { m.capsule = { x: cx, y: cy }; toast('Catch the star!'); sfx('star'); }
      if (d.power) { m.pcap = { x: cx, y: cy }; toast('Catch it for spread shot!'); }
      if (!m.drones.length && !m.capsule) morph();
    },
    lifeLost: function (m) {
      m.bombs = []; m.invuln = 1800; m.ship.x = COLS / 2;
      m.drop = Math.max(0, m.drop - 3);
    },
    key: function () {},
    down: function (m, p, e) {
      m.g = { x: p.x, sx: m.ship.x, touch: e.pointerType !== 'mouse' };
      if (!m.g.touch) G.pointerX = p.x;
    },
    move: function (m, p, e) {
      if (m.g && m.g.touch) G.pointerX = m.g.sx + (p.x - m.g.x) * 1.3;
      else if (e.pointerType === 'mouse') G.pointerX = p.x;
    },
    up: function (m) { m.g = null; },
    /* drones you didn't shoot become bonus snacks in the next Snake */
    carryOut: function (m) {
      return m.drones.map(function (d) {
        var p = Shooter.pos(m, d);
        return { c: clamp(Math.round(p.x), 0, COLS - 1), r: clamp(Math.round(p.y), 0, ROWS - 1), col: DRONE_COLS[d.r % 4] };
      });
    },
    focus: function (m) { return { x: m.ship.x, y: SY }; },
    progress: function (m) { return m.capsule ? 1 : m.total ? (m.total - m.drones.length) / m.total : 0; },
    goal: function (m) {
      return m.capsule ? 'Catch the falling star!' : 'Shoot the star drone, then catch the star. The + drone gives spread shot.';
    },
    draw: function (m, t) {
      m.drones.forEach(function (d) {
        var p = Shooter.pos(m, d), x = p.x * cell, y = p.y * cell, w = 0.8 * cell, h = 0.7 * cell;
        ctx.fillStyle = d.hp < d.max || d.max === 1 ? C[DRONE_COLS[d.r % 4]] : C['ink-muted'];
        rr(x, y, w, h, 2); ctx.fill();
        /* little legs that flick, so the formation feels alive */
        var leg = Math.floor(t / 300) % 2 ? 0.12 : 0;
        ctx.fillRect(x + w * (0.1 + leg), y + h, w * 0.14, h * 0.22);
        ctx.fillRect(x + w * (0.76 - leg), y + h, w * 0.14, h * 0.22);
        if (d.star) star(x + w / 2, y + h / 2, cell * 0.28, C.surface, null);
        else if (d.power) {
          ctx.fillStyle = C.surface;
          var L = cell * 0.2, W = Math.max(2, cell * 0.08);
          ctx.fillRect(x + w / 2 - L, y + h / 2 - W / 2, L * 2, W); ctx.fillRect(x + w / 2 - W / 2, y + h / 2 - L, W, L * 2);
        } else {
          ctx.fillStyle = C.surface;
          ctx.fillRect(x + w * 0.22, y + h * 0.35, w * 0.16, h * 0.22);
          ctx.fillRect(x + w * 0.62, y + h * 0.35, w * 0.16, h * 0.22);
        }
      });
      ctx.fillStyle = C.secondary;
      m.shots.forEach(function (b) { ctx.fillRect((b.x - 0.05) * cell, b.y * cell, cell * 0.1, cell * 0.35); });
      ctx.fillStyle = C.ink;
      m.bombs.forEach(function (b) { ctx.fillRect((b.x - 0.08) * cell, b.y * cell, cell * 0.16, cell * 0.3); });
      if (!(m.invuln > 0 && Math.floor(t / 100) % 2)) {
        var sx = m.ship.x * cell, sy = SY * cell;
        ctx.fillStyle = C.secondary;
        var fl = cell * (0.12 + Math.random() * 0.14);
        ctx.fillRect(sx - cell * 0.12, sy + cell * 0.55, cell * 0.24, fl);
        ctx.fillStyle = C.pop;
        ctx.fillRect(sx - cell * 0.5, sy + cell * 0.25, cell, cell * 0.3);
        ctx.fillRect(sx - cell * 0.26, sy + cell * 0.02, cell * 0.52, cell * 0.25);
        ctx.fillStyle = C.primary;
        ctx.fillRect(sx - cell * 0.08, sy - cell * 0.2, cell * 0.16, cell * 0.24);
        if (m.spreadT > 0) { ctx.fillStyle = C.accent; ctx.fillRect(sx - cell * 0.5, sy + cell * 0.55, cell, cell * 0.08); }
      }
      if (m.capsule) star(m.capsule.x * cell, m.capsule.y * cell, cell * 0.45, C.secondary, C.ink);
      if (m.pcap) {
        ctx.fillStyle = C.accent;
        rr((m.pcap.x - 0.32) * cell, (m.pcap.y - 0.32) * cell, cell * 0.64, cell * 0.64, 2); ctx.fill();
        text('+', m.pcap.x * cell, m.pcap.y * cell, Math.round(cell * 0.6), C.surface);
      }
    }
  };

  /* =====================================================================
     RUNNER
     Five lanes, two cells wide. The track scrolls toward you: walls fill a lane
     (switch lanes to dodge), hurdles are low (jump them). Snacks give points;
     after a set distance the star appears ahead.
     ===================================================================== */
  var LANES = 5, RUN_Y = 13, JUMP_MS = 780;
  function laneX(l) { return l * 2 + 1; }   /* centre of a lane in cells */
  var Runner = {
    init: function (carry) {
      var m = { lane: 2, x: laneX(2), jumpT: 0, obs: [], snacks: [], pickups: [], dist: 0, next: 4,
        star: null, starShown: false, shieldT: 0, invuln: 0, spawned: 0, g: null, landed: [], oneup: null };
      /* leftover pieces become walls at the start of the track, but every row keeps a way through */
      var rows = {}, safe = rnd(LANES);
      carry.forEach(function (p) {
        var y = Math.floor(p.r / 2) - 2;   /* rows -2 .. 5, the top of the board */
        if (y > 6) return;
        (rows[y] = rows[y] || {})[clamp(Math.floor(p.c / 2), 0, LANES - 1)] = true;
      });
      Object.keys(rows).forEach(function (y) {
        var lanes = Object.keys(rows[y]).map(Number).filter(function (l) { return l !== safe; });
        lanes.forEach(function (l) {
          m.obs.push({ lane: l, y: +y, kind: 'wall' });
          if (+y >= 0) m.landed.push({ c: l * 2, r: +y, col: 'ink-muted' }, { c: l * 2 + 1, r: +y, col: 'ink-muted' });
        });
      });
      m.next = -3;
      return m;
    },
    need: function () { return 65 + Math.min(G.loop, 4) * 10; },   /* rows to run before the star shows */
    /* rows per second: eases in over 5 s, rises a little each loop */
    speed: function () {
      var base = Math.min(9.5, 5.2 + pace() * 0.6);
      return base * (0.6 + 0.4 * Math.min(1, G.modeT / 5000)) * faster();
    },
    /* a new row of trouble at the top: walls with at least one open lane, or a hurdle row to jump */
    spawnRow: function (m, y) {
      m.spawned++;
      var r = Math.random(), lanes = [0, 1, 2, 3, 4];
      if (m.spawned > 3 && r < 0.15) {
        var gap = G.loop >= 2 ? -1 : rnd(LANES);
        lanes.forEach(function (l) { if (l !== gap) m.obs.push({ lane: l, y: y, kind: 'low' }); });
      } else {
        shuffle(lanes);
        var walls = Math.min(3, 1 + rnd(2) + (G.loop >= 1 ? 1 : 0));   /* always at least 2 open lanes */
        lanes.slice(0, walls).forEach(function (l) { m.obs.push({ lane: l, y: y, kind: Math.random() < 0.1 ? 'low' : 'wall' }); });
        var open = lanes.slice(walls);
        if (Math.random() < 0.6) m.snacks.push({ lane: open[rnd(open.length)], y: y - 1.5 });
      }
      /* power-up now and then: a shield that smashes through anything */
      if (m.spawned > 5 && !m.pickups.length && m.shieldT <= 0 && Math.random() < 0.07) m.pickups.push({ lane: rnd(LANES), y: y - 2.5 });
    },
    update: function (m, dtms) {
      var dt = dtms / 1000, v = Runner.speed() * dt;
      m.x += (laneX(m.lane) - m.x) * Math.min(1, dt * 26);
      if (m.jumpT > 0) { m.jumpT -= dtms; if (m.jumpT <= 0) { sfx('drop'); burst(m.x, RUN_Y + 0.9, 'ink-muted', 3); } }
      if (m.shieldT > 0) { m.shieldT -= dtms; if (m.shieldT <= 0) toast('Shield is over'); }
      if (m.invuln > 0) m.invuln -= dtms;
      m.dist += v;
      if (!m.starShown && m.dist >= Runner.need()) {
        m.starShown = true; m.star = { lane: rnd(LANES), y: -1 };
        m.obs = m.obs.filter(function (o) { return o.y > 2 || o.lane !== m.star.lane; });
        startRush(15); toast('A star is coming! Star rush!'); sfx('star');
      }
      /* scroll everything down */
      [m.obs, m.snacks, m.pickups].forEach(function (list) { list.forEach(function (o) { o.y += v; }); });
      if (m.star) m.star.y += v;
      if (m.oneup) m.oneup.r += v;
      m.next += v;
      if (m.next >= -1 && !m.star) { Runner.spawnRow(m, m.next - 1); m.next -= 6.5 + Math.random() * 2;   /* rows between obstacles: plenty of room to react */ }
      m.obs = m.obs.filter(function (o) { return o.y < ROWS + 1; });
      m.snacks = m.snacks.filter(function (o) { return o.y < ROWS + 1; });
      m.pickups = m.pickups.filter(function (o) { return o.y < ROWS + 1; });

      if (!G.jumpTaught && m.obs.some(function (o) { return o.kind === 'low' && o.y > RUN_Y - 5 && o.y < RUN_Y - 3; })) {
        G.jumpTaught = true; bigText(coarse ? 'TAP TO JUMP!' : 'SPACE TO JUMP!', 'primary');
      }
      var lane = clamp(Math.round((m.x - 1) / 2), 0, LANES - 1), air = m.jumpT > 0;
      var hits = function (o) { return o.lane === lane && o.y + 1 > RUN_Y + 0.3 && o.y < RUN_Y + 0.7; };
      /* snacks, shield, 1UP and star */
      for (var i = m.snacks.length - 1; i >= 0; i--) if (hits(m.snacks[i])) {
        m.snacks.splice(i, 1); gain(10, m.x, RUN_Y); sfx('eat'); burst(m.x, RUN_Y, 'secondary', 5); ring(m.x, RUN_Y + 0.5, 'secondary', 0.8);
      }
      for (var k = m.pickups.length - 1; k >= 0; k--) if (hits(m.pickups[k])) {
        m.pickups.splice(k, 1); m.shieldT = 6000; toast('Shield! Smash through anything'); bigText('SHIELD!', 'accent');
        sfx('powerup'); ring(m.x, RUN_Y + 0.5, 'accent', 2.2);
      }
      if (m.oneup) {
        var ou = m.oneup;
        if (Math.abs(ou.c - m.x) < 1 && ou.r + 0.5 > RUN_Y && ou.r - 0.5 < RUN_Y + 1) { collectOneUp(m.x, RUN_Y); }
        else if (ou.r > ROWS + 0.5) missOneUp();
      }
      if (m.star && hits(m.star)) { gain(50, m.x, RUN_Y); burst(m.x, RUN_Y, 'secondary', 14); morph(); return; }
      if (m.star && m.star.y > ROWS + 0.5) { m.star = { lane: rnd(LANES), y: -1 }; toast('Missed it! Here comes another star'); }
      /* walls and hurdles */
      for (var j = m.obs.length - 1; j >= 0; j--) {
        var o = m.obs[j];
        if (!hits(o) || (o.kind === 'low' && air)) continue;
        if (m.shieldT > 0) {
          m.obs.splice(j, 1); gain(15, laneX(o.lane), o.y + 0.5); sfx('boom'); shakeBig(5);
          burst(laneX(o.lane), o.y + 0.5, 'ink-muted', 8); ring(laneX(o.lane), o.y + 0.5, 'accent', 1.2);
          continue;
        }
        if (m.invuln > 0) continue;
        loseLife(o.kind === 'low' ? (coarse ? 'Tripped! Tap or swipe up to jump the striped hurdles.' : 'Tripped! Space or ↑ jumps the striped hurdles.') : 'Crashed!');
        return;
      }
    },
    lifeLost: function (m) {
      m.obs = m.obs.filter(function (o) { return o.y < RUN_Y - 5; });
      m.invuln = 1500; m.jumpT = 0;
    },
    jump: function (m) { if (m.jumpT <= 0) { m.jumpT = JUMP_MS; sfx('bonk'); } },
    shift: function (m, d) { var to = clamp(m.lane + d, 0, LANES - 1); if (to !== m.lane) { m.lane = to; } },
    key: function (m, k) {
      if (k === 'left') Runner.shift(m, -1);
      else if (k === 'right') Runner.shift(m, 1);
      else if (k === 'up' || k === 'action') Runner.jump(m);
    },
    /* touch: swipe left/right anywhere on the board to change lane; tap or swipe up to jump */
    down: function (m, p) { m.g = { x: p.x, y: p.y, t: Date.now(), moved: false }; },
    move: function (m, p) {
      var g = m.g; if (!g) return;
      var dx = p.x - g.x, dy = p.y - g.y;
      if (Math.abs(dx) >= 1.1 && Math.abs(dx) > Math.abs(dy)) {
        Runner.shift(m, (dx > 0 ? 1 : -1) * (G.twist === 'mirror' ? -1 : 1));
        g.x = p.x; g.y = p.y; g.moved = true;
      } else if (dy <= -1.1 && Math.abs(dy) > Math.abs(dx)) { Runner.jump(m); g.x = p.x; g.y = p.y; g.moved = true; }
    },
    up: function (m) { var g = m.g; m.g = null; if (g && !g.moved && Date.now() - g.t < 300) Runner.jump(m); },
    /* walls still on the board become the next game's pieces */
    carryOut: function (m) {
      var out = [];
      m.obs.forEach(function (o) {
        var r = Math.round(o.y); if (r < 0 || r >= ROWS) return;
        out.push({ c: o.lane * 2, r: r, col: 'ink-muted' }, { c: o.lane * 2 + 1, r: r, col: 'ink-muted' });
      });
      return out;
    },
    focus: function (m) { return { x: m.x, y: RUN_Y }; },
    progress: function (m) { return m.star ? 1 : Math.min(1, m.dist / Runner.need()); },
    goal: function (m) {
      if (m.star) return 'Grab the star!';
      return (coarse ? 'Swipe to change lane, tap to jump. ' : '← → change lane, ↑ or Space jump. ') +
        'Run ' + Math.min(Math.floor(m.dist), Runner.need()) + ' of ' + Runner.need() + ', then a star appears';
    },
    draw: function (m, t) {
      var W = COLS * cell;
      /* lane lines rushing past, so it feels fast */
      ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.setLineDash([cell * 0.6, cell * 0.9]);
      ctx.lineDashOffset = -(m.dist * cell) % (cell * 1.5);
      for (var l = 1; l < LANES; l++) { ctx.beginPath(); ctx.moveTo(l * 2 * cell, 0); ctx.lineTo(l * 2 * cell, ROWS * cell); ctx.stroke(); }
      ctx.setLineDash([]); ctx.lineDashOffset = 0;
      m.snacks.forEach(function (s) { box(s.lane * 2 + 0.5, s.y, C.secondary, cell * 0.22); });
      m.pickups.forEach(function (p) {
        var x = laneX(p.lane);
        ctx.fillStyle = C.accent; rr((x - 0.4) * cell, (p.y + 0.1) * cell, cell * 0.8, cell * 0.8, 2); ctx.fill();
        ctx.strokeStyle = C.surface; ctx.lineWidth = Math.max(2, cell * 0.09);
        ctx.beginPath(); ctx.arc(x * cell, (p.y + 0.5) * cell, cell * 0.24, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      });
      m.obs.forEach(function (o) {
        var x0 = o.lane * 2 * cell;
        if (o.kind === 'low') {
          var by = (o.y + 0.4) * cell, bh = cell * 0.42, bw = cell * 2 - 6;
          ctx.fillStyle = C.secondary; ctx.fillRect(x0 + 3, by, bw, bh);
          ctx.save(); ctx.beginPath(); ctx.rect(x0 + 3, by, bw, bh); ctx.clip();
          ctx.fillStyle = '#2e2620';
          for (var sx = -bh; sx < bw; sx += bh * 1.4) {
            ctx.beginPath(); ctx.moveTo(x0 + 3 + sx, by + bh); ctx.lineTo(x0 + 3 + sx + bh * 0.7, by + bh);
            ctx.lineTo(x0 + 3 + sx + bh * 1.4, by); ctx.lineTo(x0 + 3 + sx + bh * 0.7, by); ctx.closePath(); ctx.fill();
          }
          ctx.restore();
          ctx.fillStyle = C.ink; ctx.fillRect(x0 + 5, by + bh, 3, cell * 0.25); ctx.fillRect(x0 + cell * 2 - 8, by + bh, 3, cell * 0.25);
          /* little up-arrow above the bar: jump me */
          ctx.fillStyle = C.secondary;
          var ax = x0 + cell, ay = (o.y + 0.12) * cell;
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + cell * 0.18, ay + cell * 0.2); ctx.lineTo(ax - cell * 0.18, ay + cell * 0.2); ctx.closePath(); ctx.fill();
        } else {
          tile(o.lane * 2, o.y, C.pop, 1); tile(o.lane * 2 + 1, o.y, C.pop, 1);
        }
      });
      if (m.star) cellStar(m.star.lane * 2 + 0.5, m.star.y, t, C.secondary, C.ink);
      if (m.oneup) drawOneUpAt(m.oneup.c, m.oneup.r, t, 0.9);
      /* the runner: lifts and grows while jumping, with a shadow left on the ground */
      var air = m.jumpT > 0 ? Math.sin((1 - m.jumpT / JUMP_MS) * Math.PI) : 0;
      if (!(m.invuln > 0 && Math.floor(t / 100) % 2)) {
        var sz = cell * (0.9 + 0.35 * air), cx = m.x * cell, cy = (RUN_Y + 0.5 - air * 0.9) * cell;
        if (air) { ctx.globalAlpha = 0.25; ctx.fillStyle = C.ink; ctx.fillRect(cx - cell * 0.35, (RUN_Y + 0.75) * cell, cell * 0.7, cell * 0.18); ctx.globalAlpha = 1; }
        if (m.shieldT > 0) { ctx.strokeStyle = C.accent; ctx.lineWidth = 3; rr(cx - sz * 0.7, cy - sz * 0.7, sz * 1.4, sz * 1.4, 4); ctx.stroke(); }
        ctx.fillStyle = C.primary; rr(cx - sz / 2, cy - sz / 2, sz, sz, 2); ctx.fill();
        ctx.fillStyle = C['on-primary'];
        ctx.fillRect(cx - sz * 0.25, cy - sz * 0.2, sz * 0.14, sz * 0.14); ctx.fillRect(cx + sz * 0.11, cy - sz * 0.2, sz * 0.14, sz * 0.14);
      }
    }
  };

  var MODES = { snake: Snake, bricks: Bricks, blocks: Blocks, mines: Mines, shooter: Shooter, runner: Runner };

  /* ---------- flow ---------- */
  function startMode(mode) {
    G.mode = mode;
    G.held = {};
    G.pointerX = null;
    G.modeT = 0;
    G.rush = null;
    G.oneUp = null;
    G.visits[mode] = (G.visits[mode] || 0) + 1;
    /* free play: rounds of the same game must never pile up and trap you.
       Snake keeps half its length; the tail half bursts into snacks. Falling blocks: the bottom half of the stack explodes.
       Mine sweeper starts over. */
    var keepGrow = 0, blasted = [];
    if (G.free && mode === 'mines') G.carry = [];
    if (G.free && mode === 'snake') {
      var body = G.carry || [], half = Math.floor(body.length / 2);
      keepGrow = Math.max(0, Math.min(half, 8) - 3);   /* keep half the snake, at most 8 long */
      G.carry = body.slice(body.length - Math.min(half, 6));   /* tail becomes up to 6 snacks */
    }
    if (G.free && mode === 'blocks' && G.carry && G.carry.length) {
      var rows = G.carry.map(function (p) { return p.r; }).sort(function (a, b) { return a - b; });
      var cut = rows[Math.floor(rows.length / 2)];
      blasted = G.carry.filter(function (p) { return p.r >= cut; });
      G.carry = G.carry.filter(function (p) { return p.r < cut; });
    }
    G.m = MODES[mode].init(G.carry || []);
    if (keepGrow) G.m.grow = keepGrow;
    G.pendingBlast = null;
    if (blasted.length) G.pendingBlast = function () {
      blasted.forEach(function (p, i) { if (i % 2 === 0) burst(p.c + 0.5, p.r + 0.5, p.col || 'ink-muted', 3); });
      ring(COLS / 2, ROWS - 2, 'primary', 4); shakeBig(10); G.flash = 0.6; G.flashCol = 'primary';
      bigText('BOOM!', 'primary'); sfx('boom');
    };
    G.carry = [];
    renderPad();
  }

  function newGame(comfort, free) {
    G.comfort = !!comfort;
    G.free = free && MODES[free] ? free : null;
    G.bestAtStart = G.best;
    G.freeStars = 0;
    G.score = 0; G.lives = 3; G.loop = 0; G.carry = []; G.lostThisLoop = false;
    G.combo = 1; G.comboN = 0; G.comboT = 0; G.lastMsg = ''; G.twist = null; G.lastTwist = null; G.twistT = 0; G.mfx = null; G.visits = {}; G.jumpTaught = false;
    FX.length = 0;
    var first = G.free || ORDER[rnd(ORDER.length)];
    G.visited = [first];
    startMode(first);
    G.state = 'play';
    hideOverlay();
    last = performance.now();
    sfx('start');
    Music.stop(); Music.start();
  }

  function morph() {
    if (G.state !== 'play') return;
    var from = MODES[G.mode].carryOut(G.m);
    G.carry = from;
    var rush = rushBonus();
    addScore(100 * (G.loop + 1));
    if (rush > 0) { addScore(rush); toast('Star rush +' + rush); }
    G.rush = null;

    /* the next game is random; a loop is done once all six have been played */
    var next, pool;
    G.newLoop = false;
    if (G.free) G.freeStars++;
    if (G.free ? G.freeStars % 3 === 0 : G.visited.length >= ORDER.length) {
      G.loop++;
      var clean = !G.lostThisLoop;
      if (!G.comfort) {
        if (clean) addScore(500 * G.loop);
        if (G.lives < MAX_LIVES) { G.lives++; setTimeout(function () { toast(clean ? 'Clean loop! +1 life and bonus' : 'Loop done! +1 life'); sfx('life'); }, MORPH_MS + 900); }
      }
      G.lostThisLoop = false;
      pickTwist();
      G.newLoop = true;
      pool = ORDER.filter(function (k) { return k !== G.mode; });
      next = G.free || pool[rnd(pool.length)];
      G.visited = [next];
    } else if (G.free) {
      next = G.free;
    } else {
      pool = ORDER.filter(function (k) { return G.visited.indexOf(k) < 0; });
      next = pool[rnd(pool.length)];
      G.visited.push(next);
    }

    /* keep a picture of the board as it is now, so it can fade out under the flying pieces */
    var snap = null;
    try {
      snap = document.createElement('canvas');
      snap.width = canvas.width; snap.height = canvas.height;
      snap.getContext('2d').drawImage(canvas, 0, 0);
    } catch (e) { snap = null; }

    glow(); sfx('morph'); sfx('whoosh');
    starBurst(COLS / 2, ROWS / 2); shakeBig(6);
    G.nextMode = next;
    G.state = 'morph'; G.morphT = 0;
    startMode(next);

    /* pair each carried piece with the spot it lands on in the new game */
    var key = function (p) { return p.c * 100 + p.r; };
    var a = from.slice().sort(function (x, y) { return key(x) - key(y); });
    var b = (G.m.landed || []).slice().sort(function (x, y) { return key(x) - key(y); });
    var pairs = [];
    a.slice(0, 160).forEach(function (p, i) {
      var q = b.length ? b[Math.floor(i * b.length / a.length)] : null;
      pairs.push({ fc: p.c, fr: p.r, tc: q ? q.c : p.c, tr: q ? q.r : p.r, c0: p.col || 'pop', c1: q ? (q.col || 'pop') : (p.col || 'pop'),
        vanish: !q, d: Math.random() * 0.12, hit: false });
    });
    G.mfx = { snap: snap, pairs: pairs };
  }

  function loseLife(msg) {
    hurt(); sfx('lose');
    G.combo = 1; G.comboN = 0; G.comboT = 0;
    G.lastMsg = msg;
    if (G.comfort) {
      toast(msg + ' No harm done.');
      MODES[G.mode].lifeLost(G.m);
      return;
    }
    G.lives--; G.lostThisLoop = true;
    if (G.lives <= 0) { G.lives = 0; gameOver(); return; }
    toast(msg + ' ' + G.lives + (G.lives === 1 ? ' life' : ' lives') + ' left');
    MODES[G.mode].lifeLost(G.m);
  }

  function gameOver() {
    G.state = 'over';
    sfx('gameover');
    if (!G.comfort && !G.free && G.score > 0 && G.score > G.bestAtStart) setTimeout(function () { sfx('newbest'); }, 900);
    Music.stop();
    G.overAt = performance.now();
    setTimeout(function () { if (G.state === 'over') showOverlay('over'); }, 450);
  }

  var pauseBtn = document.getElementById('pause');
  if (pauseBtn) pauseBtn.addEventListener('click', function () { togglePause(); });
  function togglePause() {
    if (G.state === 'play') { G.state = 'pause'; G.held = {}; Music.stop(); showOverlay('pause'); }
    else if (G.state === 'pause') { G.state = 'play'; hideOverlay(); last = performance.now(); Music.start(); }
  }

  /* ---------- online high scores (Google Sheets via Apps Script) ---------- */
  function lbFetch() {
    return fetch(LB_URL, { method: 'GET' }).then(function (r) { return r.json(); });
  }
  function lbSubmit(name) {
    return fetch(LB_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ name: name, score: G.score, loop: G.loop + 1 })
    }).then(function (r) { return r.json(); });
  }
  function lbList(top, mine) {
    if (!top || !top.length) return '<p>No scores yet. Be the first!</p>';
    return '<ol class="board">' + top.map(function (row) {
      var me = mine && row.name.toLowerCase() === mine.toLowerCase();
      return '<li' + (me ? ' class="me"' : '') + '><span>' + esc(row.name) + '</span><b>' + esc(row.score) + '</b></li>';
    }).join('') + '</ol>';
  }
  function msg(node, kind, textStr) {
    node.className = 'msg ' + kind; node.textContent = textStr; node.hidden = false;
  }

  /* ---------- overlay screens ---------- */
  function showOverlay(kind) {
    G.overlayKind = kind;
    var h = '';
    if (kind === 'title') {
      h = '<h2>One game. Six shapes.</h2>' +
        '<p>Every ★ morphs the board into a surprise next game. What you leave behind turns into the new pieces.</p>' +
        '<details class="how"><summary>How it works</summary><ol class="steps">' +
        '<li><b>Snake.</b> Eat snacks, then grab the star.</li>' +
        '<li><b>Brick breaker.</b> Your snake turns into bricks.</li>' +
        '<li><b>Falling blocks.</b> Leftover bricks drop as junk rows.</li>' +
        '<li><b>Mine sweeper.</b> Your stack becomes safe tiles. Follow the warm glow to the hidden star.</li>' +
        '<li><b>Shooter.</b> Your flags become armored drones.</li>' +
        '<li><b>Runner.</b> Leftovers become walls on the track.</li>' +
        '</ol><p>Chain points for a combo up to ×4. Grab the star fast for a star rush bonus. Look out for power-ups and 1UPs. Each game levels up every time it comes back, and each loop brings a short surprise twist.</p></details>' +
        '<div class="btns"><button class="btn" type="button" data-act="play">Play</button>' +
        '<button class="btn ghost" type="button" data-act="comfort">Comfort mode</button>' +
        '<button class="btn ghost" type="button" data-act="free">Free play</button></div>' +
        '<p class="note">Comfort: you can’t lose. Free play: pick one game. Neither counts for scores.</p>' +
        (isIOS && !installed ? '<p class="note">On iPhone: tap Share, then Add to Home Screen, to play full screen.</p>' : '') +
        (LB_URL ? '<button class="btn ghost" type="button" data-act="scores">High scores</button>' : '');
    } else if (kind === 'pause') {
      h = '<h2>Paused</h2><div class="btns">' +
        '<button class="btn" type="button" data-act="resume">Resume</button>' +
        (G.comfort ? '<button class="btn ghost" type="button" data-act="end">End run</button>' : '') +
        '<button class="btn ghost" type="button" data-act="menu">Menu</button></div>';
    } else if (kind === 'over') {
      var newBest = !G.comfort && !G.free && G.score > 0 && G.score > G.bestAtStart;
      var canPost = LB_URL && !G.comfort && !G.free && G.score > 0 && !DEBUG;   /* test mode never posts scores */
      h = '<h2>' + (G.comfort ? 'Nice run' : 'Game over') + '</h2>' +
        (G.lastMsg && !G.comfort ? '<p class="cause">' + esc(G.lastMsg) + '</p>' : '') +
        (newBest ? '<p class="badge">New best</p>' : '') +
        '<dl class="summary">' +
        '<div><dt class="label">Score</dt><dd>' + G.score + '</dd></div>' +
        '<div><dt class="label">Best</dt><dd>' + G.best + '</dd></div>' +
        '<div><dt class="label">Reached</dt><dd>Loop ' + (G.loop + 1) + '</dd></div>' +
        '</dl>' +
        (G.comfort ? '<p class="note">Comfort runs don’t count for Best or the high scores.</p>' : '') +
        (G.free ? '<p class="note">Free play: ' + NAMES[G.free] + '. Free play scores don’t count for Best or the high scores.</p>' : '') +
        (!G.comfort && !G.free && !newBest && G.best > G.score ? '<p class="note">' + (G.best - G.score) + ' points from your best.</p>' : '') +
        (canPost ? '<form class="namebox" id="lbForm" novalidate>' +
          '<label class="label" for="lbName">Nickname for the high scores</label>' +
          '<div class="row"><input id="lbName" maxlength="12" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="3 to 12 letters">' +
          '<button class="btn" type="submit">Submit</button></div>' +
          '<p class="fine">Your nickname and score will be public. Don’t use your real name. <a href="privacy.html" target="_blank" rel="noopener">Privacy</a></p>' +
          '<p class="msg" id="lbMsg" hidden></p></form><div id="lbBoard"></div>' : '') +
        '<div class="btns"><button class="btn' + (canPost ? ' ghost' : '') + '" type="button" data-act="again">Play again</button>' +
        '<button class="btn ghost" type="button" data-act="menu">Menu</button></div>';
    } else if (kind === 'pick') {
      h = '<h2>Free play</h2><p>Pick a game. Each star starts a new round of it, and it levels up as you go. Scores don’t count.</p>' +
        '<button class="btn ghost comfort-toggle" type="button" data-act="pickcomfort" aria-pressed="' + (G.pickComfort ? 'true' : 'false') + '">' + (G.pickComfort ? '✓ ' : '') + 'Comfort: can’t lose</button>' +
        '<div class="btns pick">' + ORDER.map(function (k) { return '<button class="btn ghost" type="button" data-act="pick" data-mode="' + k + '">' + NAMES[k] + '</button>'; }).join('') + '</div>' +
        '<div class="btns"><button class="btn" type="button" data-act="menu">Back</button></div>';
    } else if (kind === 'scores') {
      h = '<h2>High scores</h2><div id="lbBoard"><p>Loading…</p></div>' +
        '<div class="btns"><button class="btn" type="button" data-act="menu">Back</button></div>';
    }
    overlay.innerHTML = h;
    overlay.hidden = false;

    if (kind === 'scores') {
      lbFetch().then(function (d) { document.getElementById('lbBoard').innerHTML = lbList(d.top); })
        .catch(function () { var b = document.getElementById('lbBoard'); b.innerHTML = '<p class="msg err"></p>'; msg(b.firstChild, 'err', 'Couldn’t reach the high scores. Try again later.'); });
    }
    var form = document.getElementById('lbForm');
    if (form) {
      var input = document.getElementById('lbName'), out = document.getElementById('lbMsg');
      input.value = load(NAME_KEY) || '';
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var check = MorphNames.check(input.value);
        if (!check.ok) { msg(out, 'err', check.reason); input.focus(); return; }
        var btn = form.querySelector('button'); btn.disabled = true;
        msg(out, 'info', 'Sending…');
        lbSubmit(check.name).then(function (d) {
          if (!d.ok) { msg(out, 'err', d.reason || 'That didn’t work.'); btn.disabled = false; return; }
          store(NAME_KEY, check.name);
          msg(out, 'ok', 'Saved! You’re on the board.');
          input.disabled = true;
          document.getElementById('lbBoard').innerHTML = lbList(d.top, check.name);
        }).catch(function () {
          msg(out, 'err', 'Couldn’t reach the high scores. Try again.');
          btn.disabled = false;
        });
      });
      setTimeout(function () { input.focus({ preventScroll: true }); }, 50);
    } else {
      var b = overlay.querySelector('button');
      if (b) b.focus({ preventScroll: true });
    }
  }
  function hideOverlay() { overlay.hidden = true; overlay.innerHTML = ''; }
  overlay.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !b.getAttribute('data-act')) return;
    var act = b.getAttribute('data-act');
    if (act === 'play' || act === 'comfort' || act === 'again' || act === 'pick') phoneFullscreen();
    if (act === 'play') newGame(false);
    else if (act === 'comfort') newGame(true);
    else if (act === 'free') showOverlay('pick');
    else if (act === 'pickcomfort') { G.pickComfort = !G.pickComfort; showOverlay('pick'); }
    else if (act === 'pick') newGame(!!G.pickComfort, b.getAttribute('data-mode'));
    else if (act === 'again') newGame(G.comfort, G.free);
    else if (act === 'resume') togglePause();
    else if (act === 'scores') showOverlay('scores');
    else if (act === 'end') { G.state = 'over'; Music.stop(); showOverlay('over'); }
    else if (act === 'menu') { Music.stop(); G.free = null; G.comfort = false; G.twist = null; G.oneUp = null; G.rush = null; G.state = 'title'; G.m = Snake.init([]); G.mode = 'snake'; renderPad(); showOverlay('title'); }
  });

  /* ---------- touch buttons ---------- */
  var PADS = {
    /* touch players swipe, drag and tap, so only Mine sweeper needs buttons (shown beside the goal line) */
    mines: [['flagmode', 'Flag', 'Flag mode', 'wide'], ['hint', 'Hint', 'Hint: safely open a tile', 'wide']]
  };
  function renderPad() {
    var list = PADS[G.mode] || [];
    padEl.innerHTML = '';
    list.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = it[0] === 'hint' && G.m && G.m.hints !== undefined ? 'Hint (' + G.m.hints + ')' : it[1];
      b.setAttribute('aria-label', it[2]);
      if (it[3]) b.className = it[3];
      if (it[0] === 'flagmode') b.setAttribute('aria-pressed', G.m && G.m.flagMode ? 'true' : 'false');
      b.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        if (G.state !== 'play') return;
        G.held[it[0]] = true;
        press(it[0]);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
        b.addEventListener(ev, function () { if (G.held[it[0]]) { G.held[it[0]] = false; release(it[0]); } });
      });
      padEl.appendChild(b);
    });
    refit();
  }

  function press(k) { var md = MODES[G.mode]; if (md.key) md.key(G.m, mirrorKey(k)); }
  function release(k) { var md = MODES[G.mode]; if (md.release && G.m) md.release(G.m, k); }

  /* ---------- no zooming while playing ----------
     Pinch zoom (Safari ignores the page setting, so block the gesture too) and Ctrl + plus/minus/wheel. */
  document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
  document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });
  document.addEventListener('wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  /* iPhone Safari ignores the no-zoom setting for double taps, so stop them here.
     On the board: touches never zoom (the game reads them as pointer events anyway).
     Elsewhere: a quick second tap doesn't zoom; if it was on a button, the button is still pressed. */
  canvas.addEventListener('touchstart', function (e) { e.preventDefault(); }, { passive: false });
  canvas.addEventListener('touchend', function (e) { e.preventDefault(); }, { passive: false });
  var lastTapAt = 0;
  document.addEventListener('touchend', function (e) {
    var now = Date.now(), t = e.target;
    var typing = t && t.closest && t.closest('input, textarea, select');
    if (now - lastTapAt < 380 && !typing) {
      e.preventDefault();
      var btn = t && t.closest && t.closest('button, a, summary');
      if (btn) btn.click();
    }
    lastTapAt = now;
  }, { passive: false });
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0', '_'].indexOf(e.key) >= 0) e.preventDefault();
  });

  /* ---------- full screen ----------
     Android and computers: the button, and phones go full screen when you press Play.
     iPhone: websites can't go full screen, but Add to Home Screen opens it full screen. */
  var fsBtn = document.getElementById('fullscreen'), docEl = document.documentElement;
  var canFS = !!((docEl.requestFullscreen || docEl.webkitRequestFullscreen) && (document.fullscreenEnabled || document.webkitFullscreenEnabled));
  var isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var installed = !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches));
  function isFS() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function enterFS() {
    try {
      var req = docEl.requestFullscreen || docEl.webkitRequestFullscreen;
      var pr = req.call(docEl, { navigationUI: 'hide' });
      if (pr && pr.catch) pr.catch(function () {});
    } catch (e) {}
  }
  function exitFS() { try { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch (e) {} }
  if (canFS && fsBtn) {
    fsBtn.hidden = false;
    fsBtn.addEventListener('click', function () { if (isFS()) exitFS(); else enterFS(); });
  }
  function fsChanged() {
    if (fsBtn) { fsBtn.textContent = isFS() ? '⤣' : '⤢'; fsBtn.title = isFS() ? 'Leave full screen' : 'Full screen'; }
    setTimeout(resize, 120);
  }
  document.addEventListener('fullscreenchange', fsChanged);
  document.addEventListener('webkitfullscreenchange', fsChanged);
  function phoneFullscreen() { if (coarse && canFS && !isFS() && !installed) enterFS(); }

  /* ---------- keyboard ---------- */
  var KEYMAP = {
    ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right',
    ArrowUp: 'up', w: 'up', W: 'up', x: 'up', X: 'up', ArrowDown: 'down', s: 'down', S: 'down',
    ' ': 'action', Enter: 'action', f: 'flag', F: 'flag', h: 'hint', H: 'hint'
  };
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') { togglePause(); return; }
    var k = KEYMAP[e.key];
    if (!k) return;
    var onButton = tag === 'BUTTON' || tag === 'SUMMARY';
    if (G.state === 'title' || G.state === 'over') {
      if (k === 'action' && !onButton && G.state === 'title' && G.overlayKind === 'title') { e.preventDefault(); newGame(false); }
      return;
    }
    if (G.state !== 'play') { if (!onButton) e.preventDefault(); return; }
    if (onButton && k === 'action') e.target.blur();
    e.preventDefault();
    G.held[k] = true;
    press(k);
  });
  document.addEventListener('keyup', function (e) {
    var k = KEYMAP[e.key]; if (k) { G.held[k] = false; release(k); }
  });

  /* ---------- pointer on the board ---------- */
  function toCell(e) {
    var r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left - 2) / ((r.width - 4) / COLS),
             y: (e.clientY - r.top - 2) / ((r.height - 4) / ROWS) };
  }
  var pointerDown = false;

  /* ---------- Snake on touch screens ----------
     Swipe anywhere on the screen (not just the board), or tap where you want to go:
     moving up/down, tap left or right of the head; moving sideways, tap above or below it. */
  var sw = null, SWIPE_PX = 26;
  function snakeTouch() { return G.state === 'play' && G.mode === 'snake' && G.m; }
  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' || !snakeTouch()) return;
    if (e.target.closest && e.target.closest('button, a, input, summary')) return;
    sw = { x: e.clientX, y: e.clientY, t: Date.now(), moved: false };
  });
  document.addEventListener('pointermove', function (e) {
    if (!sw || !snakeTouch()) return;
    var dx = e.clientX - sw.x, dy = e.clientY - sw.y, ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < SWIPE_PX) return;
    if (ax < ay * 1.25 && ay < ax * 1.25) return;   /* too diagonal: wait until it's clearly one way */
    Snake.key(G.m, mirrorKey(ax > ay ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up')));
    sw.x = e.clientX; sw.y = e.clientY; sw.moved = true;
  });
  document.addEventListener('pointerup', function (e) {
    var s0 = sw; sw = null;
    if (!s0 || s0.moved || !snakeTouch() || Date.now() - s0.t > 300) return;
    if (Math.abs(e.clientX - s0.x) > 12 || Math.abs(e.clientY - s0.y) > 12) return;   /* a swipe that never committed, not a tap */
    var m = G.m, h = m.body[0], r = canvas.getBoundingClientRect(), cs = (r.width - 4) / COLS;
    var hx = r.left + 2 + (h.c + 0.5) * cs, hy = r.top + 2 + (h.r + 0.5) * cs;
    var last = m.queue.length ? m.queue[m.queue.length - 1] : m.dir;
    var k = last.r !== 0 ? (e.clientX < hx ? 'left' : 'right') : (e.clientY < hy ? 'up' : 'down');
    Snake.key(m, k);
  });
  document.addEventListener('pointercancel', function () { sw = null; });
  canvas.addEventListener('pointerdown', function (e) {
    if (G.state !== 'play') return;
    e.preventDefault();
    if (G.mode === 'snake' && e.pointerType !== 'mouse') return;   /* see "Snake on touch screens" */
    pointerDown = true;
    try { canvas.setPointerCapture(e.pointerId); } catch (x) {}
    var md = MODES[G.mode]; if (md.down) md.down(G.m, toCell(e), e);
  });
  canvas.addEventListener('pointermove', function (e) {
    if (G.state !== 'play') return;
    var md = MODES[G.mode]; if (md.move) md.move(G.m, toCell(e), e);
  });
  function endPointer(e) {
    if (!pointerDown) return;
    pointerDown = false;
    if (G.state !== 'play') return;
    var md = MODES[G.mode]; if (md.up) md.up(G.m, e.type === 'pointercancel' ? null : toCell(e), e);
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', function () { if (G.m && 'hover' in G.m) G.m.hover = null; });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  document.addEventListener('visibilitychange', function () { if (document.hidden && G.state === 'play') togglePause(); });

  /* ---------- sizing ---------- */
  function resize() {
    /* phone turned sideways: pause, and keep the size we had */
    if (sidewaysQ && sidewaysQ.matches) { if (G.state === 'play') togglePause(); return; }
    /* the on-screen keyboard is open for the nickname: don't shrink the board under it */
    var ae = document.activeElement;
    if (ae && ae.tagName === 'INPUT' && canvas.width) return;
    var parent = stage.parentElement, ps = getComputedStyle(parent);
    var wrapW = parent.clientWidth - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight) - 4;
    var top = stage.getBoundingClientRect().top + window.scrollY;
    var padH = 0;   /* the only buttons now sit in the goal line above the board */
    var vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
    var availH = vh - Math.min(top, 240) - padH - 16;
    cell = Math.floor(Math.min(wrapW / COLS, availH / ROWS));
    cell = clamp(cell, 18, 44);
    var dpr = window.devicePixelRatio || 1;
    canvas.style.width = cell * COLS + 'px';
    canvas.style.height = cell * ROWS + 'px';
    canvas.width = Math.round(cell * COLS * dpr);
    canvas.height = Math.round(cell * ROWS * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', function () { setTimeout(resize, 250); });
  /* the pad's height changes per mode, so re-fit the board after it changes */
  var lastPadH = -1;
  function refit() { if (padEl.offsetHeight !== lastPadH) { lastPadH = padEl.offsetHeight; resize(); } }

  /* ---------- HUD ---------- */
  var lastScore = -1, shownScore = 0;
  function setText(node, s) { if (node.textContent !== s) node.textContent = s; }
  function updateHud() {
    if (G.score !== lastScore) {
      if (lastScore >= 0 && G.score > lastScore && !reduced) {
        el.score.classList.remove('bump'); void el.score.offsetWidth; el.score.classList.add('bump');
      }
      if (G.score < lastScore || reduced) shownScore = G.score;
      lastScore = G.score;
    }
    /* the score counter rolls up to the new total */
    if (shownScore !== G.score) shownScore = Math.min(G.score, shownScore + Math.max(1, Math.ceil((G.score - shownScore) * 0.18)));
    setText(el.score, String(shownScore));
    setText(el.combo, G.combo > 1 && G.state === 'play' ? '×' + G.combo : '');
    setText(el.best, G.comfort || G.free ? '–' : String(G.best));
    var livesKey = G.comfort ? 'comfort' : String(G.lives);
    if (el.lives.getAttribute('data-k') !== livesKey) {
      el.lives.setAttribute('data-k', livesKey);
      if (G.comfort) { el.lives.innerHTML = '<span class="comfort">Comfort</span>'; el.lives.setAttribute('aria-label', 'Comfort mode, no lives lost'); }
      else {
        var pips = '';
        for (var i = 0; i < Math.max(3, G.lives); i++) pips += '<i class="pip' + (i < G.lives ? '' : ' off') + (G.livePulse && i === G.lives - 1 ? ' new' : '') + '"></i>';
        G.livePulse = 0;
        el.lives.innerHTML = pips;
        el.lives.setAttribute('aria-label', G.lives + (G.lives === 1 ? ' life' : ' lives'));
      }
    }
    setText(el.loop, String(G.loop + 1));
    for (var j = 0; j < el.track.length; j++) {
      var tm = el.track[j].getAttribute('data-mode'), playing = G.state !== 'title';
      el.track[j].classList.toggle('on', playing && tm === G.mode);
      el.track[j].classList.toggle('done', playing && tm !== G.mode && G.visited.indexOf(tm) >= 0);
    }
    var prog = G.state === 'play' && G.m ? clamp(MODES[G.mode].progress(G.m), 0, 1) : (G.state === 'morph' ? 1 : 0);
    /* while a star rush or fuse is running, the bar shows the time left */
    var rushOn = G.state === 'play' && G.rush && !G.rush.over;
    if (rushOn) prog = G.rush.left / G.rush.total;
    el.prog.parentNode.classList.toggle('rush', !!(rushOn && !G.rush.fuse));
    el.prog.parentNode.classList.toggle('fuse', !!(rushOn && G.rush.fuse));
    var w = Math.round(prog * 100) + '%';
    if (el.prog.style.width !== w) el.prog.style.width = w;
    var goal = '';
    if (G.state === 'title') goal = 'Press Play to start.';
    else if (G.state === 'morph') goal = 'Morphing into ' + NAMES[G.nextMode] + '…';
    else if (G.m) {
      goal = MODES[G.mode].goal(G.m);
      if (G.rush && !G.rush.over && G.rush.fuse) goal = 'Fuse: ' + Math.ceil(G.rush.left / 1000) + 's. ' + goal;
      else if (rushBonus() > 0) goal = 'Star rush +' + rushBonus() + '. ' + goal;
    }
    if (G.twist && G.state !== 'title') goal = TWISTS[G.twist].name.toUpperCase() + ' TWIST · ' + goal;
    setText(el.goal, goal);
    document.body.classList.toggle('playing', G.state === 'play' || G.state === 'morph');
    if (pauseBtn) pauseBtn.hidden = G.state !== 'play';
  }

  /* ---------- draw ---------- */
  function ease(p) { p = clamp(p, 0, 1); return p * p * (3 - 2 * p); }
  /* blend two #rrggbb colours */
  function mix(a, b, k) {
    if (!a || !b || a.length < 7 || b.length < 7) return k < 0.5 ? a : b;
    var pa = [1, 3, 5].map(function (i) { return parseInt(a.substr(i, 2), 16); });
    var pb = [1, 3, 5].map(function (i) { return parseInt(b.substr(i, 2), 16); });
    return 'rgb(' + pa.map(function (v, i) { return Math.round(v + (pb[i] - v) * k); }).join(',') + ')';
  }
  /* morph: the pieces you leave behind lift off, fly to their new spots and change colour,
     while the old board fades out and the new one fades in underneath */
  function drawMorph() {
    var W = cell * COLS, H = cell * ROWS, p = G.morphT / MORPH_MS, mfx = G.mfx;
    /* the new game is already drawn underneath; keep it veiled until the pieces arrive */
    var veil = 1 - ease((p - 0.45) / 0.5);
    if (veil > 0) { ctx.globalAlpha = veil; ctx.fillStyle = C.surface; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
    /* the old board fades away */
    var oldA = 1 - ease((p - 0.05) / 0.4);
    if (mfx && mfx.snap && oldA > 0) { ctx.globalAlpha = oldA; ctx.drawImage(mfx.snap, 0, 0, W, H); ctx.globalAlpha = 1; }
    if (!mfx) return;
    /* flying pieces */
    var endA = 1 - ease((p - 0.86) / 0.14);
    mfx.pairs.forEach(function (q) {
      var k = ease((p - 0.15 - q.d) / 0.55);
      var x = q.fc + (q.tc - q.fc) * k, y = q.fr + (q.tr - q.fr) * k;
      var dist = Math.abs(q.tc - q.fc) + Math.abs(q.tr - q.fr);
      y -= Math.sin(k * Math.PI) * Math.min(2.5, 0.6 + dist * 0.15);          /* a little hop */
      var lift = ease(p / 0.15);
      var size = cell * (0.86 + 0.16 * lift * (1 - k) + 0.12 * Math.sin(k * Math.PI));
      var a = q.vanish ? 1 - k : endA;
      if (a <= 0) return;
      if (k >= 1 && !q.hit) { q.hit = true; if (!q.vanish) burst(q.tc + 0.5, q.tr + 0.5, q.c1 === 'line' ? 'ink-muted' : q.c1, 2); }
      ctx.globalAlpha = a;
      ctx.fillStyle = mix(C[q.c0], C[q.c1], k);
      rr((x + 0.5) * cell - size / 2, (y + 0.5) * cell - size / 2, size, size, 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    /* small label: which game is next (and the loop twist, if a new loop starts) */
    if (p > 0.2 && p < 0.95) {
      var la = Math.min(1, (p - 0.2) / 0.1, (0.95 - p) / 0.1);
      var label = levelName(G.mode) + (G.newLoop && G.twist ? ' · ' + TWISTS[G.twist].name + ' twist' : '');
      var fs = Math.round(cell * (label.length > 22 ? 0.42 : 0.52));
      ctx.font = font(fs, 700, true);
      var tw = ctx.measureText(label).width, pw = Math.min(W - 12, tw + cell * 1.2), ph = cell * 1.3, px = (W - pw) / 2, py = cell * 0.5;
      ctx.globalAlpha = la;
      ctx.fillStyle = C.surface; ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
      ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, W / 2, py + ph / 2 + 1);
      ctx.globalAlpha = 1;
    }
  }

  /* ---------- 1UPs: an extra life now and then, more often when you are low ----------
     Never above 4 lives, never in comfort mode, at least 45 s apart, and it gets away if you are slow. */
  var MAX_LIVES = 4, ONEUP_GAP = 35000;
  var ONEUP_CHANCE = { 1: 0.036, 2: 0.016, 3: 0.007 };   /* chance per second of play */
  var oneUpRoll = 0;
  function tickOneUp(dt) {
    var o = G.oneUp;
    if (o) {
      if (o.cap) {   /* falling 1UP in Brick breaker and Shooter */
        o.cap.y += 3 * dt / 1000;
        var m = G.m, px = G.mode === 'bricks' ? m.paddle.x : m.ship.x, pw = G.mode === 'bricks' ? m.paddle.w : SHIP_W;
        var py = G.mode === 'bricks' ? PY : SY - 0.2;
        if (o.cap.y + 0.4 >= py && o.cap.y - 0.4 <= py + 0.6 && Math.abs(o.cap.x - px) <= pw / 2 + 0.4) { collectOneUp(o.cap.x, o.cap.y); return; }
        if (o.cap.y > ROWS + 0.5) { missOneUp(); return; }
      }
      if (o.ttl !== undefined) {
        o.ttl -= dt;
        if (o.ttl <= 0) { missOneUp(); return; }
        if (Math.floor((o.ttl + dt) / 1200) !== Math.floor(o.ttl / 1200)) { var p = oneUpPos(); if (p) ring(p.x, p.y, 'primary', 1.2); }
      }
      return;
    }
    if (G.comfort || G.lives >= MAX_LIVES || G.modeT < 8000) return;
    G.oneUpCD = (G.oneUpCD || 0) - dt;
    if (G.oneUpCD > 0) return;
    oneUpRoll += dt;
    if (oneUpRoll < 1000) return;
    oneUpRoll = 0;
    if (Math.random() < (ONEUP_CHANCE[G.lives] || 0)) spawnOneUp();
  }
  function spawnOneUp() {
    var m = G.m, o = { mode: G.mode };
    if (G.mode === 'snake') {
      var cellP = Snake.freeCell(m); if (!cellP) return;
      m.oneup = cellP; o.ttl = 9000;
    } else if (G.mode === 'bricks' || G.mode === 'shooter') {
      o.cap = { x: 1 + Math.random() * (COLS - 2), y: 0.5 };
    } else if (G.mode === 'blocks') {
      m.oneupPending = true;
    } else if (G.mode === 'runner') {
      m.oneup = { c: laneX(rnd(LANES)), r: -1 };
    } else if (G.mode === 'mines') {
      var hid = [];
      Mines.each(m, function (x, c, r) { if (!x.open && !x.mine && !x.flag && !same(m.star, { c: c, r: r }) && !same(m.radar, { c: c, r: r })) hid.push({ c: c, r: r }); });
      if (!hid.length) return;
      m.oneup = hid[rnd(hid.length)]; o.ttl = 14000;
    } else return;
    G.oneUp = o;
    var p = oneUpPos();
    if (p) { ring(p.x, p.y, 'primary', 2); burst(p.x, p.y, 'primary', 8); }
    toast(G.mode === 'blocks' ? '1UP piece coming! Clear its row.' : '1UP! Grab it before it gets away!');
    sfx('oneupspawn');
  }
  /* where the 1UP is right now, for rings and sparkles */
  function oneUpPos() {
    var o = G.oneUp, m = G.m; if (!o || !m) return null;
    if (o.cap) return { x: o.cap.x, y: o.cap.y };
    if (m.oneup) return { x: m.oneup.c + 0.5, y: m.oneup.r + 0.5 };
    return null;
  }
  function collectOneUp(x, y) {
    var m = G.m;
    if (m) { m.oneup = null; m.oneupPending = false; }
    G.oneUp = null; G.oneUpCD = ONEUP_GAP;
    if (G.lives < MAX_LIVES) { G.lives++; G.livePulse = 1; bigText('1UP!', 'primary'); }
    else { addScore(1000, x, y); bigText('+1000!', 'primary'); }
    starBurst(x, y); ring(x, y, 'primary', 3); burst(x, y, 'primary', 16);
    G.flash = 0.6; G.flashCol = 'accent'; shakeBig(5);
    sfx('oneup');
  }
  function missOneUp() {
    var m = G.m;
    if (m) { m.oneup = null; m.oneupPending = false; }
    G.oneUp = null; G.oneUpCD = ONEUP_GAP;
    toast('The 1UP got away');
  }
  /* the 1UP itself: a brick-red block with "1UP" on it, pulsing, with sparkles going round */
  function drawOneUpAt(x, y, t, scale) {
    var sz = cell * 0.92 * (scale || 1) * (1 + Math.sin(t / 120) * 0.07);
    ctx.fillStyle = C.primary; rr(x * cell - sz / 2, y * cell - sz / 2, sz, sz, 2); ctx.fill();
    ctx.strokeStyle = C.secondary; ctx.lineWidth = 2; rr(x * cell - sz / 2 + 2, y * cell - sz / 2 + 2, sz - 4, sz - 4, 2); ctx.stroke();
    text('1UP', x * cell, y * cell + 1, Math.round(sz * 0.36), C['on-primary']);
    if (!reduced) {
      ctx.fillStyle = C.secondary;
      for (var k = 0; k < 4; k++) {
        var a = t / 300 + k * Math.PI / 2, rad = sz * 0.75;
        ctx.fillRect(x * cell + Math.cos(a) * rad - 2, y * cell + Math.sin(a) * rad - 2, 4, 4);
      }
    }
  }
  function drawFallingOneUp(t) { var o = G.oneUp; if (o && o.cap && G.state === 'play') drawOneUpAt(o.cap.x, o.cap.y, t, 0.9); }

  /* ---------- perks: power-ups and twists you can see and feel ---------- */
  var TWIST_TAGS = { mirror: '⇄ MIRROR', turbo: 'TURBO', golden: '×2 GOLDEN' };
  /* everything active right now, each with a timer (left/total) for its bar */
  function activePerks() {
    var list = [], m = G.m;
    if (G.state !== 'play' || !m) return list;
    if (G.twist) list.push({ key: G.twist, label: TWIST_TAGS[G.twist], left: G.twistT, total: TWIST_MS, twist: true });
    if (G.mode === 'snake' && m.slowT > 0) list.push({ key: 'slow', label: 'SLOW MOTION', left: m.slowT, total: 5000 });
    if (G.mode === 'runner' && m.shieldT > 0) list.push({ key: 'shield', label: 'SHIELD', left: m.shieldT, total: 6000 });
    if (G.mode === 'shooter' && m.spreadT > 0) list.push({ key: 'spread', label: 'SPREAD SHOT', left: m.spreadT, total: 7000 });
    if (G.mode === 'bricks' && m.balls && m.balls.length > 1) list.push({ key: 'multi', label: 'MULTIBALL ×' + m.balls.length, left: 1, total: 1 });
    if (G.mode === 'mines' && m.ping) list.push({ key: 'radar', label: 'RADAR', left: m.ping.t, total: 4500 });
    if (G.oneUp && G.oneUp.ttl !== undefined) list.push({ key: 'oneup', label: '1UP!', left: G.oneUp.ttl, total: G.mode === 'mines' ? 14000 : 9000 });
    return list;
  }
  /* badges in the top-left corner, each with a shrinking timer bar */
  function drawPerks(t) {
    var list = activePerks(), fs = Math.max(10, Math.round(cell * 0.34)), h = fs * 1.7;
    /* in Brick breaker and Shooter the action is at the top, so badges stack up from just above the paddle or ship */
    var bottom = G.mode === 'bricks' || G.mode === 'shooter';
    var y = bottom ? cell * (ROWS - 1.9) - list.length * (h + 7) : 5;
    ctx.font = font(fs, 700);
    list.forEach(function (p) {
      var label = p.label + (p.total > 1 ? ' ' + Math.ceil(p.left / 1000) + 's' : '');
      var w = ctx.measureText(label).width + fs * 1.2, x = 5;
      var pulse = p.left < 2500 && p.total > 1 && Math.floor(t / 180) % 2;   /* blinks when nearly over */
      ctx.globalAlpha = pulse ? 0.55 : 1;
      ctx.fillStyle = p.twist ? C.secondary : C.accent; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = p.twist ? '#2e2620' : C.surface;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(label, x + w / 2, y + h / 2);
      ctx.globalAlpha = 1;
      ctx.fillStyle = C.ink; ctx.fillRect(x, y + h, w * clamp(p.left / p.total, 0, 1), 3);
      y += h + 7;
    });
  }
  /* ambient effects while a perk is on */
  var ambientT = 0;
  function perkAmbient(dt) {
    var list = activePerks();
    stage.classList.toggle('perk', list.length > 0);
    if (!list.length || reduced) return;
    ambientT += dt;
    if (ambientT < 70) return;
    ambientT = 0;
    var m = G.m;
    list.forEach(function (p) {
      if (p.key === 'golden') {
        FX.push({ x: Math.random() * COLS, y: ROWS + 0.2, vx: 0, vy: -3 - Math.random() * 2, life: 1, sz: 0.12 + Math.random() * 0.1, col: 'secondary', rise: true });
      } else if (p.key === 'spread') {
        burst(m.ship.x, SY + 0.4, 'accent', 1);
      } else if (p.key === 'multi') {
        burst(m.paddle.x + (Math.random() - 0.5) * m.paddle.w, PY + 0.2, 'accent', 1);
      }
    });
  }
  function drawPerkAmbient(t) {
    var list = activePerks(), W = cell * COLS, H = cell * ROWS;
    list.forEach(function (p) {
      if (p.key === 'slow') {
        /* a calm tint with slow ripples drifting down */
        ctx.globalAlpha = 0.08; ctx.fillStyle = C.accent; ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = 0.25; ctx.fillStyle = C.accent;
        for (var i = 0; i < 3; i++) { var yy = ((t / 22 + i * H / 3) % H); ctx.fillRect(0, yy, W, 2); }
        ctx.globalAlpha = 1;
      } else if (p.key === 'turbo' && !reduced) {
        /* speed streaks down both sides */
        ctx.globalAlpha = 0.35; ctx.fillStyle = C['ink-muted'];
        for (var k = 0; k < 6; k++) {
          var sy = ((t * 0.9 + k * H / 6) % (H + cell * 2)) - cell * 2;
          ctx.fillRect(3 + (k % 2) * 5, sy, 2, cell * 1.4);
          ctx.fillRect(W - 5 - (k % 2) * 5, (sy + H / 2) % (H + cell * 2) - cell * 2, 2, cell * 1.4);
        }
        ctx.globalAlpha = 1;
      } else if (p.key === 'mirror') {
        /* arrows pulse at both edges */
        ctx.globalAlpha = 0.25 + 0.2 * Math.sin(t / 200);
        text('⇄', cell * 0.45, H / 2, Math.round(cell * 0.7), C.secondary);
        text('⇄', W - cell * 0.45, H / 2, Math.round(cell * 0.7), C.secondary);
        ctx.globalAlpha = 1;
      }
    });
  }

  var STARS = [];
  for (var si = 0; si < 45; si++) STARS.push({ x: Math.random() * COLS, y: Math.random() * ROWS, v: 0.6 + Math.random() * 2.2, s: Math.random() < 0.2 ? 0.09 : 0.05 });
  /* ---------- level-ups inside a run: each game gets more exciting every time it comes back ----------
     Tier 1 normal, 2 new colour mix and a busier background, 3 grid pulses to the beat, 4 everything at full.
     Nothing is saved, so nothing can be lost. */
  var ROMAN = ['', '', ' II', ' III', ' IV', ' V', ' VI', ' VII', ' VIII', ' IX', ' X'];
  function visitCount() { return (G.visits && G.visits[G.mode]) || 1; }
  function tier() { return Math.min(4, visitCount()); }
  function levelName(mode) { var v = (G.visits && G.visits[mode]) || 1; return NAMES[mode] + (ROMAN[Math.min(v, 10)] || ''); }
  /* shift the brand colours round for higher tiers; ochre stays put so the star is always easy to spot */
  var SHIFT_KEYS = ['primary', 'pop', 'accent'], savedCols = null;
  function shiftColours() {
    var tr = tier(), k = tr >= 2 ? ((tr - 2) % 2) + 1 : 0;   /* tier 2 and 4 one shift, tier 3 the other */
    if (!k || G.state === 'title') return;
    savedCols = {};
    SHIFT_KEYS.forEach(function (key) { savedCols[key] = C[key]; });
    SHIFT_KEYS.forEach(function (key, i) { C[key] = savedCols[SHIFT_KEYS[(i + k) % 3]]; });
  }
  function restoreColours() { if (savedCols) { for (var key in savedCols) C[key] = savedCols[key]; savedCols = null; } }
  function beat() { return Math.max(0, 1 - (G.clock % 500) / 250); }   /* a pulse twice a second, near the music's 120 bpm */

  var DRIFT = [[1.5, 2.5, 4, 'pop'], [6, 8.5, 5, 'accent'], [0.5, 11.5, 3, 'secondary'], [6.5, 1, 2.5, 'primary']];
  function drawBackdrop(t) {
    if (G.mode === 'shooter') {
      ctx.fillStyle = C['ink-muted'];
      STARS.forEach(function (st) {
        var y = reduced ? st.y : (st.y + t / 1000 * st.v * (1 + 0.35 * (tier() - 1))) % ROWS;
        ctx.globalAlpha = 0.3 + st.s * 4;
        ctx.fillRect(st.x * cell, y * cell, st.s * cell, st.s * cell * 2.2);
      });
      ctx.globalAlpha = 1;
      return;
    }
    if (G.mode === 'mines') return;   /* keep the thinking game calm */
    var tr = tier(), sp = 1 + 0.6 * (tr - 1), boost = 1 + 0.45 * (tr - 1);
    var list = tr >= 2 ? DRIFT.concat(DRIFT.map(function (q) { return [COLS - q[0] - q[2], ROWS - q[1] - q[2], q[2] * 0.7, q[3]]; })) : DRIFT;
    list.forEach(function (q, i) {
      var x = (q[0] + (reduced ? 0 : Math.sin(t / (4200 / sp) + i) * 0.9 * boost)) * cell;
      var y = (q[1] + (reduced ? 0 : Math.cos(t / (5300 / sp) + i * 2) * 0.9 * boost)) * cell, sz = q[2] * cell;
      ctx.globalAlpha = 0.045 * boost; ctx.fillStyle = C[q[3]]; ctx.fillRect(x, y, sz, sz);
      ctx.globalAlpha = 0.09 * boost; ctx.strokeStyle = C[q[3]]; ctx.lineWidth = 2; ctx.strokeRect(x, y, sz, sz);
    });
    ctx.globalAlpha = 1;
  }

  function draw(t) {
    var W = cell * COLS, H = cell * ROWS;
    ctx.fillStyle = C.surface;
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (G.shake > 0) ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
    shiftColours();
    drawBackdrop(t);
    /* Prairie grid: horizontal lines lead, verticals stay faint */
    ctx.strokeStyle = C.line; ctx.lineWidth = 1;
    var pulse = tier() >= 3 && G.state === 'play' && !reduced ? beat() : 0;
    if (pulse) ctx.strokeStyle = C[tier() >= 4 ? 'secondary' : 'line'];
    ctx.globalAlpha = 0.5 + pulse * 0.35; ctx.beginPath();
    for (var r = 1; r < ROWS; r++) { ctx.moveTo(0, r * cell + 0.5); ctx.lineTo(W, r * cell + 0.5); }
    ctx.stroke();
    ctx.globalAlpha = 0.2; ctx.beginPath();
    for (var c = 1; c < COLS; c++) { ctx.moveTo(c * cell + 0.5, 0); ctx.lineTo(c * cell + 0.5, H); }
    ctx.stroke();
    ctx.globalAlpha = 1;
    if (G.state === 'play') drawPerkAmbient(t);
    if (G.m) MODES[G.mode].draw(G.m, t);
    drawFallingOneUp(t);
    drawFX();
    restoreColours();
    ctx.restore();
    drawPerks(t);
    if (G.flash > 0) {
      ctx.globalAlpha = G.flash * (G.flashCol === 'primary' ? 0.35 : 0.25);
      ctx.fillStyle = C[G.flashCol]; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = 1;
    }
    if (G.state === 'morph') drawMorph();
  }

  /* ---------- main loop ---------- */
  var last = performance.now();
  function frame(t) {
    var dt = Math.min(50, t - last);
    last = t;
    tick(dt);
    draw(t);
    updateHud();
    requestAnimationFrame(frame);
  }
  function tick(dt) {
    G.clock += dt;
    updateFX(dt);
    if (G.state === 'play') perkAmbient(dt); else stage.classList.remove('perk');
    if (G.state === 'play') {
      if (G.freeze > 0) { G.freeze -= dt; return; }
      G.modeT += dt;
      if (G.comboT > 0) { G.comboT -= dt; if (G.comboT <= 0) { G.combo = 1; G.comboN = 0; } }
      tickRush(dt);
      tickTwist(dt);
      tickOneUp(dt);
      if (G.state !== 'play') return;
      if (G.state !== 'play') return;
      MODES[G.mode].update(G.m, dt);
    } else if (G.state === 'morph') {
      G.morphT += dt;
      if (G.morphT >= MORPH_MS) {
        G.state = 'play'; G.mfx = null;
        if (G.pendingBlast) { var pb = G.pendingBlast; G.pendingBlast = null; if (G.mode === 'blocks') pb(); }
        if (document.hidden || (sidewaysQ && sidewaysQ.matches)) { togglePause(); return; }
        toast(G.newLoop && G.twist ? TWISTS[G.twist].name + ' twist for 15 seconds! ' + TWISTS[G.twist].help : levelName(G.mode) + '!');
        if (visitCount() >= 2) { bigText(levelName(G.mode).toUpperCase() + '!', 'primary'); sfx('levelup'); }
      }
    }
  }

  /* test hook, only with ?debug in the address */
  if (DEBUG) window.morphDebug = { G: G, morph: morph, newGame: newGame, MODES: MODES, press: press, spawnOneUp: spawnOneUp,
    showOverlay: showOverlay,
    step: function (ms) { for (var i = 0; i < ms / 16; i++) tick(16); draw(performance.now()); updateHud(); } };

  /* ---------- start ---------- */
  G.m = Snake.init([]);
  renderPad();
  resize();
  showOverlay('title');
  updateHud();
  requestAnimationFrame(frame);
})();
