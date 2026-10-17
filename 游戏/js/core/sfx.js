/* ==========================================================================
   促融共竞 · 音频层
   · BGM：使用官方曲目（data/bgm.js，路径取自 audio_data.json 的 bgmBanks，
          文件来自 PRTS 音乐库的同源 mp3），支持 intro→loop 衔接与淡入淡出。
   · 音效：**官方素材**。战斗音效包 audio/sound_beta_2/btl_snd_0..4.ab 里的块是鹰角
          私有编码（flags=4，LZ4/LZMA/LZHAM/zstd 皆不成立），改用 ArkUnpacker 解出
          带名字的 PCM wav，选 16 个放进 assets/audio/se/；事件名→素材名见 SAMPLE 表
          （取自官方 audio_data.json 的 soundFXBanks）。无样本的事件退回 WebAudio 合成。
   ========================================================================== */
(function (w) {
  'use strict';

  var enabled = true, started = false, unlocked = false;
  var ctx = null, master = null;
  var curKey = '', cur = null, pending = '', fadeTimer = null;

  function lib() { return w.CR_BGM || {}; }
  function track(key) {
    var L = lib();
    if (key === 'sys') return L.sys;
    var b = (L.battle || {})[key] || (L.battle || {})[L.fallback];
    return b || null;
  }

  /* ---------------- WebAudio 合成音效 ---------------- */
  function ac() {
    if (ctx) return ctx;
    var AC = w.AudioContext || w.webkitAudioContext;
    if (!AC) return null;
    try { ctx = new AC(); } catch (e) { ctx = null; }
    if (ctx) {
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
    }
    return ctx;
  }
  function tone(o) {
    var a = ac(); if (!a || !enabled) return;
    var t0 = a.currentTime;
    var osc = a.createOscillator(), g = a.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(o.f0, t0);
    if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + o.dur);
    var vol = (o.vol == null ? 0.25 : o.vol);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
    osc.connect(g); g.connect(master);
    osc.start(t0); osc.stop(t0 + o.dur + 0.02);
  }
  function noise(dur, vol, hp) {
    var a = ac(); if (!a || !enabled) return;
    var n = Math.max(1, Math.floor(a.sampleRate * dur));
    var buf = a.createBuffer(1, n, a.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = a.createBufferSource(); src.buffer = buf;
    var g = a.createGain(); g.gain.value = vol == null ? 0.2 : vol;
    var f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp || 600;
    src.connect(f); f.connect(g); g.connect(master);
    src.start();
  }
  /* ---------------- 官方音效样本 ----------------
     事件名 → 官方素材（audio_data.json 里 soundFXBanks 的 asset 名）：
       battle.ON_UNIT_BORN.char           → b_char_set       （部署）
       battle.ON_CHARACTER_WITHDRAW.char  → b_char_escape    （撤退）
       battle.ON_UNIT_DEAD.char           → b_char_dead      （干员阵亡）
       battle.ON_UNIT_DEAD.enemy          → b_enemy_dead_n   （击杀敌人）
       battle.ON_ABILITY_START.sk*_2/3    → b_char_atkboost  （技能开启）
       battle.ON_ENEMY_REACHED_EXIT       → b_ui_alarmenter  （漏怪警报）
       battle.ON_CUSTOM_TRIGGER…GAME_OVER → b_ui_win / b_ui_lose
     文件是 48k 立体声 PCM，浏览器可直接解码，无需转码。                        */
  var SE_DIR = 'assets/audio/se/';
  var SAMPLE = {
    deploy: 'b_char_set', retrieve: 'b_char_escape', dead: 'b_char_dead',
    skill: 'b_char_atkboost', skillbuf: 'b_char_tactboost',
    kill: 'b_enemy_dead_n', leak: 'b_ui_alarmenter',
    win: 'b_ui_win', lose: 'b_ui_lose',
    cost: 'b_ui_getcast', supply: 'b_ui_getresource',
    phase: 'b_ui_enemylevelup', click: 'b_ui_popup', mark: 'b_ui_mark',
    block: 'b_ui_activecost', warn: 'b_ui_forceretreat'
  };
  var sampleBuf = {}, sampleLoading = {}, sampleDead = {};
  function loadSample(n) {
    if (sampleBuf[n] || sampleLoading[n] || sampleDead[n]) return;
    var a = ac(); if (!a) return;
    sampleLoading[n] = 1;
    fetch(SE_DIR + n + '.wav').then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.arrayBuffer();
    }).then(function (ab) {
      return new Promise(function (res, rej) { a.decodeAudioData(ab, res, rej); });
    }).then(function (buf) { sampleBuf[n] = buf; sampleLoading[n] = 0; })
      .catch(function () { sampleLoading[n] = 0; sampleDead[n] = 1; });
  }
  function preload() { Object.keys(SAMPLE).forEach(function (k) { loadSample(SAMPLE[k]); }); }
  /* 返回 true = 该事件由官方样本负责，调用方不要再放合成音 */
  function playSample(name) {
    var n = SAMPLE[name]; if (!n) return false;
    if (sampleDead[n]) return false;
    var a = ac(); if (!a) return false;
    var buf = sampleBuf[n];
    if (!buf) { loadSample(n); return true; }
    var src = a.createBufferSource(); src.buffer = buf;
    var g = a.createGain(); g.gain.value = 0.75;
    src.connect(g); g.connect(master);
    try { src.start(); } catch (e) { }
    return true;
  }

  var SE = {
    click: function () { tone({ type: 'square', f0: 1400, f1: 1100, dur: 0.05, vol: 0.14 }); },
    deploy: function () { tone({ type: 'triangle', f0: 240, f1: 110, dur: 0.20, vol: 0.28 }); noise(0.09, 0.10, 900); },
    retrieve: function () { tone({ type: 'triangle', f0: 130, f1: 300, dur: 0.16, vol: 0.22 }); },
    skill: function () { tone({ type: 'sawtooth', f0: 380, f1: 1250, dur: 0.26, vol: 0.22 }); },
    hit: function () { noise(0.06, 0.14, 1400); },
    attack: function () { noise(0.05, 0.10, 1800); },
    kill: function () { tone({ type: 'square', f0: 700, f1: 300, dur: 0.12, vol: 0.16 }); },
    leak: function () { tone({ type: 'sawtooth', f0: 300, f1: 120, dur: 0.40, vol: 0.30 }); },
    rescue: function () { tone({ type: 'sine', f0: 880, dur: 0.12, vol: 0.20 }); setTimeout(function () { tone({ type: 'sine', f0: 1320, dur: 0.16, vol: 0.20 }); }, 110); },
    supply: function () { tone({ type: 'sine', f0: 660, dur: 0.14, vol: 0.20 }); setTimeout(function () { tone({ type: 'sine', f0: 990, dur: 0.20, vol: 0.20 }); }, 120); },
    phase: function () { tone({ type: 'sawtooth', f0: 180, f1: 240, dur: 0.45, vol: 0.26 }); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { setTimeout(function () { tone({ type: 'triangle', f0: f, dur: 0.30, vol: 0.22 }); }, i * 130); }); },
    lose: function () { [440, 392, 330, 262].forEach(function (f, i) { setTimeout(function () { tone({ type: 'triangle', f0: f, dur: 0.34, vol: 0.20 }); }, i * 150); }); }
  };

  /* ---------------- BGM ---------------- */
  function fadeTo(el, to, ms) {
    if (!el) return;
    var from = el.volume, t0 = performance.now();
    if (fadeTimer) clearInterval(fadeTimer);
    fadeTimer = setInterval(function () {
      var k = Math.min(1, (performance.now() - t0) / ms);
      el.volume = Math.max(0, Math.min(1, from + (to - from) * k));
      if (k >= 1) { clearInterval(fadeTimer); fadeTimer = null; }
    }, 40);
  }
  function playTrack(t) {
    if (!t) return;
    if (cur) { try { cur.pause(); } catch (e) { } cur = null; }
    var el = new Audio(t.intro || t.loop);
    el.loop = !t.intro;                     // 有 intro 时先把 intro 放完再切 loop
    el.volume = 0;
    cur = el;
    var p = el.play();
    if (p && p.catch) p.catch(function () { unlocked = false; });
    fadeTo(el, 0.55, 1200);
    if (t.intro) {
      el.addEventListener('ended', function () {
        if (cur !== el) return;
        var lp = new Audio(t.loop); lp.loop = true; lp.volume = 0; cur = lp;
        var q = lp.play(); if (q && q.catch) q.catch(function () { });
        fadeTo(lp, 0.55, 600);
      });
    }
  }
  function bgm(key) {
    if (!key) return;
    pending = key;
    if (!enabled) return;
    if (key === curKey && cur) return;
    curKey = key;
    playTrack(track(key));
  }

  /* 浏览器自动播放策略：首次用户手势后再真正出声。
     注意：headless/桌面 Chrome 用「粘性激活」，一次手势就够；部分浏览器要求 play() 就在手势回调里，
     或者第一次手势时音频还没就绪 —— 所以这里失败会复位 unlocked，下一次手势继续重试，并给一次提示。 */
  var hinted = false;
  function hintOnce() {
    if (hinted) return;
    hinted = true;
    try { if (w.K && w.K.toast) w.K.toast('点一下屏幕任意位置即可开启背景音乐', 4200); } catch (e) { }
  }
  function unlock() {
    var a = ac(); if (a && a.state === 'suspended') { try { a.resume(); } catch (e) { } }
    if (unlocked) return;
    unlocked = true;
    if (pending && enabled) { curKey = ''; bgm(pending); }
    setTimeout(function () {
      if (cur && cur.paused && enabled) {
        unlocked = false;                 // 还没出声 → 允许下一次手势再试
        if (pending) hintOnce();
      }
    }, 500);
  }
  ['pointerdown', 'touchstart', 'mousedown', 'click', 'keydown', 'wheel'].forEach(function (ev) {
    w.addEventListener(ev, unlock, { passive: true });
  });
  /* 调试探针用 */
  w.__audioUnlock = unlock;

  w.SFX = {
    get enabled() { return enabled; },
    set enabled(v) { w.SFX.setEnabled(v); },
    setEnabled: function (v) {
      enabled = !!v;
      if (!enabled) { if (cur) { try { cur.pause(); } catch (e) { } } }
      else if (pending) { curKey = ''; bgm(pending); }
    },
    init: function () { ac(); preload(); },
    /* 官方样本优先；无样本或样本加载失败时退回合成音 */
    play: function (name) {
      if (!enabled) return;
      if (playSample(name)) return;
      var f = SE[name]; if (f) { try { f(); } catch (e) { } }
    },
    /* 调试探针用：查看每个事件样本的加载状态 */
    _samples: function () {
      var out = {};
      Object.keys(SAMPLE).forEach(function (k) {
        out[k] = sampleBuf[SAMPLE[k]] ? 'ready' : (sampleDead[SAMPLE[k]] ? 'missing' : 'loading');
      });
      return out;
    },
    bgm: bgm,
    current: function () { return curKey; },
    /* 调试探针用：BGM 实际播放状态 */
    _state: function () {
      return {
        key: curKey, pending: pending, enabled: enabled, unlocked: unlocked,
        src: cur ? String(cur.src).split('/').pop() : '', paused: cur ? cur.paused : null,
        vol: cur ? +cur.volume.toFixed(3) : null, ready: cur ? cur.readyState : null,
        mediaErr: cur && cur.error ? cur.error.code : 0, dur: cur && cur.duration ? +cur.duration.toFixed(1) : null
      };
    },
    /* 供调试探针使用 */
    _tracks: function () { return { sys: !!lib().sys, battle: Object.keys(lib().battle || {}) }; }
  };
})(window);
