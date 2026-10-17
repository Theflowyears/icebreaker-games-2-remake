/* ==========================================================================
   促融共竞 #2 · 启动
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, $ = w.K.$;
  function boot() {
    w.Stage.init();
    // 生成/读取房间号
    if (!w.CR.room.code) w.CR.room.code = w.CR.newCode();

    // 依赖检查
    var need = ['GD_OPS', 'GD_SKILLS', 'GD_LEVELS', 'CR_LEVELS', 'CR'];
    var missing = need.filter(function (k) { return !w[k]; });
    if (missing.length) console.warn('[boot] 缺少数据：', missing.join(', '));

    var start = 'home';
    var m = /[?&]screen=([a-zA-Z0-9_-]+)/.exec(location.search);
    if (m && m[1]) start = m[1];
    var st = /[?&]stage=([^&]+)/.exec(location.search);
    if (st) { try { w.CR.room.stageId = decodeURIComponent(st[1]); } catch (e) {} }

    // 调试：?project=soccer|fortress|boating|normal&stage=FT-1
    var qp = /[?&]project=([a-z]+)/.exec(location.search);
    if (qp && w.CR && w.CR.room) {
      w.CR.room.project = qp[1];
      var qs = /[?&]stage=([^&]+)/.exec(location.search);
      if (qs) { try { w.CR.room.stageId = decodeURIComponent(qs[1]); } catch (e) {} }
      else {
        var lv = (w.CR_LEVELS || []).filter(function (l) { return l.project === qp[1]; })[0];
        if (lv) { w.CR.room.stageId = lv.id; w.CR.room.diff = lv.diff; }
      }
      var qd = /[?&]diff=([a-z]+)/.exec(location.search);
      if (qd) w.CR.room.diff = qd[1];
    }
    var view = /[?&]view=([a-zA-Z0-9_-]+)/.exec(location.search);
    /* BGM：非战斗界面统一用官方活动大厅曲（sys.ON_ACTIVITY_LOADED.act2vmulti），
       战斗界面由 battle-screen 按关卡的官方 bgmEvent 覆盖 */
    if (w.Router.onChange) {
      w.Router.onChange(function (name) {
        if (!w.SFX) return;
        if (name === 'battle') return;                 // 战斗自己选曲
        w.SFX.bgm('sys');
      });
    }
    if (w.SFX && w.SFX.init) w.SFX.init();
    /* 音乐状态角标：右下角 ♪ / ✕，点一下切换静音；自动播放被拦时点它即可开启 */
    (function () {
      var b = document.createElement('div');
      b.id = 'audioBadge';
      b.title = '背景音乐：点击开启 / 静音';
      b.onclick = function (ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (w.__audioUnlock) w.__audioUnlock();
        if (w.SFX) w.SFX.setEnabled(!w.SFX.enabled);
        if (w.K && w.K.toast) w.K.toast(w.SFX && w.SFX.enabled ? '背景音乐：开' : '背景音乐：关', 1600);
        paint();
      };
      function paint() {
        if (!w.SFX) return;
        var st = w.SFX._state ? w.SFX._state() : null;
        var on = w.SFX.enabled;
        var playing = !!(st && !st.paused && st.src);
        b.textContent = !on ? '\u2715' : (playing ? '\u266b' : '\u266a');
        b.style.color = !on ? '#e2453f' : (playing ? '#7fe3c4' : '#ffcf6a');
        b.title = (on ? '背景音乐：开' : '背景音乐：关') + (st && st.src ? '（' + st.src + '）' : '') + ' — 点击切换';
      }
      b.style.cssText = 'position:fixed;right:14px;bottom:12px;width:34px;height:34px;border-radius:50%;'
        + 'display:flex;align-items:center;justify-content:center;font-size:18px;line-height:1;cursor:pointer;'
        + 'background:rgba(20,20,24,.72);box-shadow:0 2px 10px rgba(0,0,0,.35);z-index:900;user-select:none';
      document.body.appendChild(b);
      setInterval(paint, 1000);
      paint();
    })();
    bindGlobalBack();                       // 必须在首次 go() 之前，否则首屏的监听收不到
    w.Router.go(start, { view: view ? view[1] : null }, { noAnim: true });
    syncGlobalBack();

    /* 自测 / 联机：?name=昵称 直接指定本机昵称（真实游戏里由账号决定，不被覆盖） */
    var qn = /[?&]name=([^&]*)/.exec(location.search);
    if (qn && w.CR.me) { try { w.CR.me.name = decodeURIComponent(qn[1]).slice(0, 24); } catch (e) { } }

    // 联机自测入口：?lantest=host 创建房间；?lantest=guest&code=XXXX 加入房间
    var lt = /[?&]lantest=(host|guest)/.exec(location.search);
    if (lt) {
      var box = document.createElement('pre');
      box.id = 'lantestout';
      box.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#000;color:#0f0;font:13px monospace;padding:6px;margin:0';
      document.body.appendChild(box);
      var say = function (s) { box.textContent += s + '\n'; document.title = 'LANTEST ' + s; };
      say('lan=' + (!!(w.CR && w.CR.lan)) + ' url=' + location.href);
      setTimeout(function () {
        try {
          if (!w.CR || !w.CR.lan) { say('ERR no CR.lan'); return; }
          if (lt[1] === 'host') {
            say('createRoom...');
            w.CR.lan.createRoom({ onError: function (m) { say('ERR ' + m); } });
          } else {
            var code = /[?&]code=([A-Za-z0-9]+)/.exec(location.search);
            say('joinRoom ' + (code ? code[1] : ''));
            w.CR.lan.joinRoom(code ? code[1] : '', { onError: function (m) { say('ERR ' + m); } });
          }
        } catch (e) { say('THROW ' + e.message); }
      }, 600);
      var iv3 = setInterval(function () {
        if (!w.CR || !w.CR.lan) return;
        var S2 = w.CR.lan.ST;
        say('connected=' + S2.connected + ' inRoom=' + S2.inRoom + ' role=' + S2.role + ' code=' + S2.code + ' peer=' + S2.peer.joined + ' err=' + (S2.lastError || '-'));
        if (S2.inRoom) clearInterval(iv3);
      }, 800);
    }
    var bm = $('#bootmask');
    if (bm) { bm.classList.add('off'); setTimeout(function () { bm.remove(); }, 500); }
  }
  /* 全局返回大厅：除 home / battle 外都显示 */
  function syncGlobalBack() {
    var btn = document.getElementById('globalback');
    if (!btn) return;
    var n = w.Router.current ? w.Router.current() : 'home';
    btn.classList.toggle('on', !!n && n !== 'home' && n !== 'battle');
  }
  function bindGlobalBack() {
    var btn = document.getElementById('globalback');
    if (!btn) return;
    if (!btn.__bound) {
      btn.__bound = 1;
      btn.addEventListener('click', function () { w.Router.go('home', {}, { force: true }); });
    }
    w.Router.onChange(function (name) {
      btn.classList.toggle('on', name !== 'home' && name !== 'battle');
    });
  }

  w.__boot = boot;
  if (document.readyState === 'complete' || document.readyState === 'interactive') setTimeout(boot, 0);
  else document.addEventListener('DOMContentLoaded', boot);
})(window);