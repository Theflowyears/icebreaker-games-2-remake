/* ==========================================================================
   促融共竞 · 战斗特效（程序化 canvas，零外部美术）
   设计参考参考项目的做法：引擎只发"事件"，特效层自己决定长什么样；
   particle 全部按格坐标存，绘制时走同一个相机投影，所以永远贴在地图上。

   种类：hit 命中火花 / slash 斩击 / skill 技能环 / heal 治疗 / dmg 飘字 /
        boom 击杀爆散 / stun 眩晕星 / muzzle 远程枪口闪光
   ========================================================================== */
(function (w) {
  'use strict';

  var MAX = 220;
  var list = [];

  /* ---------------- 官方特效贴图 ----------------
     官方战斗特效是 Unity 粒子系统（battle/prefabs/effects/*.ab 里只有 png，没有 skel/atlas），
     粒子参数拿不到，但贴图可以复用：这些都是白色遮罩，运行时**按需要的颜色重新着色**再叠加。
     贴图来自 ArkUnpacker 解包，放在 assets/fx/。 */
  var TEXD = 'assets/fx/';
  var TEX = { spark: 'star_02.png', glow: 'mask_16.png', blob: 'airbomb_01.png', tri: 'sanjiao_01.png', debris: 'suikuai.png' };
  var IMG = {}, TINT = {}, preloaded = false;
  function preload() {
    if (preloaded) return;
    preloaded = true;
    Object.keys(TEX).forEach(function (k) {
      var im = new Image();
      im.src = TEXD + TEX[k];
      IMG[k] = im;
    });
  }
  /** 把白色遮罩染成指定颜色（按 贴图+颜色 缓存，避免每帧重画） */
  function tinted(name, color) {
    var kk = name + '|' + color;
    if (TINT[kk]) return TINT[kk];
    var im = IMG[name];
    if (!im || !im.complete || !im.naturalWidth) return null;
    var c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    var g = c.getContext('2d');
    g.drawImage(im, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = color;
    g.fillRect(0, 0, c.width, c.height);
    TINT[kk] = c;
    return c;
  }
  /** 画一枚着色贴图；返回 false 表示贴图还没就绪（调用方自己退回程序化画法） */
  function sprite(ctx, name, color, x, y, size, alpha, rot) {
    var c = tinted(name, color);
    if (!c) return false;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.drawImage(c, -size / 2, -size / 2, size, size);
    ctx.restore();
    return true;
  }

  function add(kind, gx, gy, opt) {
    preload();
    if (list.length >= MAX) list.shift();
    var o = opt || {};
    list.push({
      kind: kind, gx: gx, gy: gy, lvl: o.lvl || 0,
      t: 0, dur: o.dur || (kind === 'dmg' ? 0.9 : kind === 'skill' ? 0.7 : 0.42),
      seed: (list.length * 0.618) % 1,
      txt: o.txt || '', color: o.color || null, side: o.side || 'A',
      scale: o.scale || 1, ang: o.ang != null ? o.ang : 0
    });
  }

  function update(dt) {
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.t += dt;
      if (p.t >= p.dur) list.splice(i, 1);
    }
  }

  function clear() { list.length = 0; }

  /* 屏幕坐标下的一个"环" */
  function ring(ctx, x, y, r, w, color, alpha) {
    /* 半径可能被动画曲线算成负数（"扩散再收缩"类特效在末尾会穿过 0），
       Canvas 的 arc() 遇到负半径会抛 IndexSizeError，把整帧渲染打断 —— 这里统一夹住。 */
    if (!(r > 0) || !(w > 0) || !isFinite(r) || !isFinite(w)) return;
    if (!(alpha > 0)) return;
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.strokeStyle = color;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function draw(ctx, R) {
    var T = R.T || 60;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var k = Math.min(1, p.t / p.dur);
      var p0 = R.proj(p.gx, p.gy, p.lvl);
      var T2 = R.tileSize ? R.tileSize(p.gx, p.gy, p.lvl) : T;
      var x = p0[0], y = p0[1];
      ctx.save();
      switch (p.kind) {
        case 'deploy': {
          /* 官方空降：三角标从天而降 + 落地扩散环（贴图为白色遮罩，这里按阵营着色） */
          var dc = p.color || (p.side === 'B' ? '#ff6b6b' : '#5ec8ff');
          var kd = Math.min(1, p.t / p.dur);
          var sz = T2 * (0.9 + kd * 1.5);
          var drop = (1 - kd) * T2 * 1.1;
          ring(ctx, x, y, T2 * (0.25 + kd * 1.15), Math.max(1.5, T2 * 0.07 * (1 - kd)), dc, (1 - kd) * 0.9);
          ctx.globalAlpha = (1 - kd) * 0.95;
          ctx.strokeStyle = dc;
          ctx.lineWidth = Math.max(1.5, T2 * 0.05);
          ctx.beginPath();
          ctx.moveTo(x, y - T2 * 2.4 - drop * 0.2);
          ctx.lineTo(x, y - T2 * 0.15);
          ctx.stroke();
          sprite(ctx, 'tri', dc, x, y - T2 * 0.4, sz, (1 - kd) * 0.95, 0);
          break;
        }
        case 'hit': {
          var a1 = 1 - k;
          /* 官方命中星芒（白色遮罩染成暖色，随命中扩散淡出） */
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          sprite(ctx, 'spark', p.color || '#fff0b8', x, y - T2 * 0.35, T2 * (0.35 + k * 0.55), a1 * 0.85, p.seed * 3.1);
          ctx.restore();
          ring(ctx, x, y - T2 * 0.35, T2 * (0.12 + k * 0.34), Math.max(1.5, T2 * 0.05), p.color || '#fff6c8', a1 * 0.9);
          ctx.globalAlpha = a1;
          ctx.fillStyle = p.color || '#fff2b0';
          for (var s = 0; s < 5; s++) {
            var ang = (s / 5) * Math.PI * 2 + p.seed * 6;
            var rr = T2 * (0.10 + k * 0.42);
            ctx.beginPath();
            ctx.arc(x + Math.cos(ang) * rr, y - T2 * 0.35 + Math.sin(ang) * rr * 0.8, Math.max(1.2, T2 * 0.035 * (1 - k)), 0, Math.PI * 2);
            ctx.fill();
          }
          break;
        }
        case 'slash': {
          ctx.globalAlpha = (1 - k) * 0.95;
          ctx.strokeStyle = p.color || '#ffffff';
          ctx.lineWidth = Math.max(2, T2 * 0.07 * (1 - k * 0.5));
          ctx.beginPath();
          var r0 = T2 * (0.25 + k * 0.30);
          ctx.arc(x, y - T2 * 0.4, r0, p.ang - 0.9 + k * 0.5, p.ang + 0.9 + k * 0.5);
          ctx.stroke();
          break;
        }
        case 'muzzle': {
          ctx.globalAlpha = (1 - k) * 0.9;
          ctx.fillStyle = p.color || '#ffe39a';
          ctx.beginPath();
          ctx.ellipse(x, y - T2 * 0.45, T2 * 0.16 * (1 - k * 0.4), T2 * 0.09, p.ang, 0, Math.PI * 2);
          ctx.fill();
          break;
        }
        case 'skill': {
          var a2 = 1 - k;
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          sprite(ctx, 'glow', p.color || '#ffd200', x, y - T2 * 0.3, T2 * (0.8 + k * 1.3), a2 * 0.45, 0);
          ctx.restore();
          ring(ctx, x, y - T2 * 0.3, T2 * (0.2 + k * 0.95), Math.max(2, T2 * 0.06), p.color || '#ffd200', a2 * 0.85);
          ring(ctx, x, y - T2 * 0.3, T2 * (0.15 + k * 0.55), Math.max(1.5, T2 * 0.03), '#ffffff', a2 * 0.5);
          ctx.globalAlpha = a2 * 0.35;
          var g = ctx.createLinearGradient(x, y - T2 * 1.6, x, y);
          g.addColorStop(0, 'rgba(255,255,255,0)');
          g.addColorStop(1, p.color || 'rgba(255,210,0,.85)');
          ctx.fillStyle = g;
          ctx.fillRect(x - T2 * 0.22, y - T2 * 1.6, T2 * 0.44, T2 * 1.6);
          break;
        }
        case 'heal': {
          ctx.globalAlpha = (1 - k) * 0.9;
          ctx.fillStyle = p.color || '#8ff2b0';
          for (var h = 0; h < 4; h++) {
            var hx = x + (((h * 0.37 + p.seed) % 1) - 0.5) * T2 * 0.5;
            var hy = y - T2 * (0.25 + k * 0.85) - h * T2 * 0.1;
            ctx.fillRect(hx - T2 * 0.03, hy - T2 * 0.09, T2 * 0.06, T2 * 0.18);
            ctx.fillRect(hx - T2 * 0.09, hy - T2 * 0.03, T2 * 0.18, T2 * 0.06);
          }
          break;
        }
        case 'boom': {
          var a3 = 1 - k;
          /* 官方空爆贴图 + 碎片（都是白色/灰色遮罩，按需着色） */
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          sprite(ctx, 'blob', p.color || '#ffb056', x, y - T2 * 0.3, T2 * (0.55 + k * 1.7), a3 * 0.85, 0);
          ctx.restore();
          for (var dbi = 0; dbi < 4; dbi++) {
            var dang = (dbi / 4) * Math.PI * 2 + p.seed * 5;
            var drr = T2 * (0.2 + k * 0.75);
            sprite(ctx, 'debris', '#cfc7b8', x + Math.cos(dang) * drr, y - T2 * 0.3 + Math.sin(dang) * drr * 0.65,
              T2 * 0.22 * (1 - k * 0.6), a3 * 0.8, dang);
          }
          ring(ctx, x, y - T2 * 0.3, T2 * (0.15 + k * 0.9), Math.max(2, T2 * 0.08 * a3), p.color || '#ff9a5a', a3);
          ctx.globalAlpha = a3 * 0.7;
          ctx.fillStyle = p.color || '#ffcf8a';
          for (var b = 0; b < 7; b++) {
            var ba = (b / 7) * Math.PI * 2 + p.seed * 9;
            var br = T2 * (0.2 + k * 0.75);
            ctx.beginPath();
            ctx.arc(x + Math.cos(ba) * br, y - T2 * 0.3 + Math.sin(ba) * br * 0.7, Math.max(1.5, T2 * 0.05 * (1 - k)), 0, Math.PI * 2);
            ctx.fill();
          }
          break;
        }
        case 'stun': {
          ctx.globalAlpha = (1 - k) * 0.95;
          ctx.fillStyle = '#ffd200';
          ctx.font = Math.round(T2 * 0.28) + 'px sans-serif';
          ctx.textAlign = 'center';
          for (var st = 0; st < 3; st++) {
            var sa = p.t * 6 + st * 2.1;
            ctx.fillText('✦', x + Math.cos(sa) * T2 * 0.3, y - T2 * 0.95 + Math.sin(sa) * T2 * 0.08);
          }
          break;
        }
        case 'dmg': {
          var rise = k * T2 * 0.85;
          ctx.globalAlpha = k < 0.65 ? 1 : (1 - (k - 0.65) / 0.35);
          ctx.font = '800 ' + Math.round(T2 * 0.34 * (p.scale || 1)) + 'px "Microsoft YaHei",sans-serif';
          ctx.textAlign = 'center';
          ctx.lineWidth = Math.max(2, T2 * 0.05);
          ctx.strokeStyle = 'rgba(0,0,0,.75)';
          ctx.strokeText(p.txt, x, y - T2 * 0.55 - rise);
          ctx.fillStyle = p.color || '#ffffff';
          ctx.fillText(p.txt, x, y - T2 * 0.55 - rise);
          break;
        }
        default: break;
      }
      ctx.restore();
    }
  }

  w.BFX = { add: add, update: update, draw: draw, clear: clear,
    count: function () { return list.length; }, list: list,
    preload: preload, tex: function () { return Object.keys(TEX).map(function (k) { return k + ':' + (IMG[k] && IMG[k].complete ? 'ready' : 'loading'); }); } };
})(window);
