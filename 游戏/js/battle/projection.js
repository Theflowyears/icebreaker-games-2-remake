/* ==========================================================================
   促融共竞 · 官方战场投影（Arknights 战斗相机）

   来源：yuanyan3060/Arknights-Tile-Pos 的投影实现 + 940 张官方关卡里反推出来的相机档位，
        并与 Stronghold-Protocol 独立拟合的官方机位（base [0,-4.81,-7.76], pitch 30°）互相印证。

   要点：
   · 这是**透视**相机，不是正交/斜切；俯角 30°，fovY 20°，近 0.3 远 1000。
   · 世界坐标：x = gx - W/2 , y = gy - H/2 , z = -0.4 * 高度档（地面 0 / 高台 1）
   · 相机档位 view = (0, -0.6287*z, -z)，z = 基准距离 * dist
   · 屏幕：NDC → 像素，sx = (1+Nx/Nw)/2*W , sy = (1-Ny/Nw)/2*H

   全工程只有这一处做「格子 ↔ 屏幕」的换算：地图、干员、敌人、目标点、拾取判定全部走它，
   所以不可能再出现贴图与格子错位。

   —— 第九十八轮（W1）：默认改成「整张地图装得下」的自动取景 ——
   · 用户口径：四周留白 **10%~20%**（本作定档 **15%**），地图与全部标记必须完整可见。
   · 默认 mode = 'auto'：沿官方视线方向二分求最小距离 k，使「地图外框 + 标记盒顶」落进
     画布内缩 margin 的矩形里；margin 默认 0.15，可 ?margin=0.10~0.20 调。
   · HUD 安全区（pad）：顶栏/手牌的高度按「至少留这么多像素」参与判定，
     HUD 因此不会压住地图。
   · ?dist= 在自动取景之上**再拉远**（1~3 倍，只放大留白、不会让地图出屏）。
   · ?fit=1 = 第八十六轮的逐档自适应（兜底/AB）；?fixed=1 = 官方固定机位 × dist。
   · 取景实测：见 文档/98-W1-战场修复.md（48 关逐关留白百分比）。

   —— 第八十六轮（官方机位 + 拖动平移 + 距离倍率）——
   · 默认用**官方基准机位** OFFICIAL.base（= VIEW_LADDER[0]），不再按「去掉 HUD 的内缩区域」逐关退档。
     官方/参考项目任何关卡都用同一台相机，地图该出屏就出屏，另配「拖动平移」看战场。
   · **距离倍率 dist**：机位沿视线方向整体乘 k（默认 DEFAULT_DIST = 1.25，即"比官方机位适度拉远"）。
     透视、俯角完全不变，只有格距按 1/k 缩放（官方基准 12x8 关卡中心格距 ~147px，1.25 倍后 ~118px）。
     可用 URL 参数 ?dist=1.4 或 w.BRender.setDist(k) 运行期调整。
   · 相机可**沿地面平移**（cam.px / cam.py = 目标点相对地图中心的世界偏移）。平移写进
     matrix() 的平移项，因此 project / unproject / tileQuad / tileSizeAt / depth 全部自动跟着走。
   · 反投影是**解析单应**（直接从相机矩阵推出），不再「拿地图四角拟合」——40×40 这种大地图
     的四角会跑到相机背后，拟合出来的矩阵是坏的；解析解与地图尺寸无关。
   · 保留 opts.fit（URL 上加 ?fit=1）回到旧的「自适应退档」取景，便于 A/B 与兜底。
   ========================================================================== */
(function (w) {
  'use strict';

  var TAN20 = Math.tan(Math.PI * 20 / 180);
  var C30 = Math.cos(Math.PI * 30 / 180), S30 = Math.sin(Math.PI * 30 / 180);
  var NEAR = 0.3, FAR = 1000;
  var HEIGHT_UNIT = 0.4;      // 一个高度档 = 0.4 世界单位（官方 heightType * -0.4）
  /* 战场标记（参考项目 tiles.js:748 drawWireBox 的 z0 0.02 + height 0.92）盒顶的高度档：
     render.js 的 MARK_BOX 高度 0.92 世界单位 → 0.92 / 0.4 = 2.3 档。
     取景时必须把它一起算进去，否则「地图装得下」但标记盒顶被切掉。 */
  var MARK_TOP_LEVEL = 0.92 / HEIGHT_UNIT;

  /* 官方基准机位（与参考项目 Stronghold-Protocol/public/js/render/projection.js 的 OFFICIAL 对齐：
     base [0,-4.81,-7.76] / pitch 30° / fovY 40°；俯角与 fovY 已由本文件的 C30/S30/TAN20 体现） */
  var OFFICIAL = { base: [0, -4.81, -7.76], pitch: 30, fovY: 40 };

  /** 默认距离倍率（仅 ?fixed=1 的官方固定机位用）：官方机位 × 1.25 */
  var DEFAULT_DIST = 1.25;
  var DIST_MIN = 0.6, DIST_MAX = 4;

  /* ---- 第九十八轮（W1）：自动取景（整张地图装得下 + 四周留白） ------------------
     · DEFAULT_MARGIN = 0.15 = 用户口径「百分之十五」；?margin= 可在 2%~40% 之间调。
     · AUTO_ZOOM_MIN/MAX：?dist= 在自动取景之上只能**再拉远**（≥1），上限 3 倍，
       这样「地图一定装得下」这条硬约束不会被调参破坏。
     · FIT_K_MIN/MAX：自动取景二分搜索的机位倍率区间（相对 OFFICIAL.base）。 */
  var DEFAULT_MARGIN = 0.15, MARGIN_MIN = 0.02, MARGIN_MAX = 0.4;
  var AUTO_ZOOM_MIN = 1, AUTO_ZOOM_MAX = 3;
  var FIT_K_MIN = 0.25, FIT_K_MAX = 24;
  var ZERO_PAD = { t: 0, b: 0, l: 0, r: 0 };

  /** 把任意输入夹到 [MARGIN_MIN, MARGIN_MAX]，非数字回落到 DEFAULT_MARGIN */
  function clampMargin(m) {
    m = Number(m);
    if (!isFinite(m)) return DEFAULT_MARGIN;
    return Math.max(MARGIN_MIN, Math.min(MARGIN_MAX, m));
  }

  /* 旧的自适应档位（仅 opts.fit 时使用；从 940 张关卡数据统计；y/z ≈ 0.6287） */
  var VIEW_LADDER = [
    [-4.81, -7.76], [-5.08, -8.04], [-5.6, -8.92], [-6.1, -9.7],
    [-6.35, -10.12], [-6.6, -10.55], [-6.9, -11.0], [-7.2, -11.45],
    [-7.5, -11.9], [-7.8, -12.4], [-8.2, -13.05], [-8.6, -13.7]
  ];

  function mmul(a, b) {
    var o = new Array(16);
    for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) {
      var s = 0;
      for (var k = 0; k < 4; k++) s += a[i * 4 + k] * b[k * 4 + j];
      o[i * 4 + j] = s;
    }
    return o;
  }

  /** 把任意输入夹到 [DIST_MIN, DIST_MAX]，非数字回落到 DEFAULT_DIST */
  function clampDist(k) {
    k = Number(k);
    if (!isFinite(k) || k <= 0) return DEFAULT_DIST;
    return Math.max(DIST_MIN, Math.min(DIST_MAX, k));
  }

  function Camera() {
    this.W = 12; this.H = 8;
    this.rect = { x: 0, y: 0, w: 1280, h: 720 };
    this.vy = OFFICIAL.base[1]; this.vz = OFFICIAL.base[2];
    this.dist = DEFAULT_DIST;             // 实际距离倍率（1 = 官方机位）
    /* 平移：相机目标点相对「地图中心」的世界偏移（单位 = 格）。0,0 = 正对地图中心 */
    this.px = 0; this.py = 0;
    /* 取景模式：
       'auto'   默认 —— 整张地图（含标记）自动装进画布，四周留白 = margin
       'ladder' ?fit=1  —— 第八十六轮的逐档自适应（兜底 / AB）
       'fixed'  ?fixed=1 —— 官方固定机位 × dist（?fit 与 ?fixed 都不给时不会走到这里） */
    this.mode = 'auto';
    this.margin = DEFAULT_MARGIN;         // 自动取景的目标内边距（画布宽/高的比例）
    this.pad = ZERO_PAD;                  // HUD 安全区（画布像素，至少留这么多）
    this.zoomK = 1;                       // ?dist=：在自动取景之上再拉远的倍率（≥1）
    this.fitDist = DEFAULT_DIST;          // 自动取景求出的机位倍率（供探针读数）
    this.extra = null;                    // 额外参与取景的点 [[gx,gy,level],...]（标记盒顶）
    this.fit = false;                     // 兼容旧字段：true = 'ladder'
    this.version = 0;                     // 每次相机变化自增（渲染层据此丢弃缓存）
    this._m = null; this._hg = {};
    this.w = 1280; this.h = 720;
  }
  /* 相机 / 平移 / 距离一变，矩阵缓存与单应缓存必须**同时**失效
     （原来只清 _m，会留下用旧相机拟出来的单应 → 点击落点错位） */
  Camera.prototype._bump = function () {
    this._m = null; this._hg = {}; this.version++;
    return this;
  };

  /* 设定地图尺寸与画布区域。
     opts.mode：
       'auto'（默认）→ **整张地图装得下**：二分求最小机位倍率，使「地图外框 + extra 点」
                        落进画布内缩 opts.margin（默认 0.15）的矩形里，且不压 HUD 安全区；
                        最后再乘 opts.dist（?dist=，≥1，只拉远）。
       'ladder'（?fit=1）→ 第八十六轮的逐档自适应取景（原样保留，兜底 / AB）。
       'fixed'（?fixed=1）→ 官方固定机位 OFFICIAL.base × dist，不做任何 fit 判定。 */
  Camera.prototype.setup = function (W, H, rect, opts) {
    opts = opts || {};
    this.W = W; this.H = H; this.rect = rect;
    this.w = rect.w; this.h = rect.h;
    this.px = 0; this.py = 0;                 // 换关/换画布：平移归零
    this.mode = opts.mode || (opts.fit ? 'ladder' : 'auto');
    this.fit = (this.mode === 'ladder');
    this.margin = clampMargin(opts.margin);
    this.pad = opts.pad || ZERO_PAD;
    this.extra = opts.extra || null;
    var k = (opts.dist != null && isFinite(+opts.dist) && +opts.dist > 0) ? +opts.dist : null;
    this._m = null; this._hg = {};

    if (this.mode === 'auto') {
      this.zoomK = (k == null) ? 1 : Math.max(AUTO_ZOOM_MIN, Math.min(AUTO_ZOOM_MAX, k));
      return this.autoFit();
    }
    if (this.mode === 'fixed') {
      this.zoomK = (k == null) ? DEFAULT_DIST : clampDist(k);
      this.dist = this.zoomK;
      this.fitDist = this.dist;
      this.vy = OFFICIAL.base[1] * this.dist;
      this.vz = OFFICIAL.base[2] * this.dist;
      return this;
    }
    /* --- ladder：第八十六轮的逐档自适应 --- */
    this.dist = (k == null) ? DEFAULT_DIST : clampDist(k);
    var margin = this.margin;
    var pick = null, i;
    for (i = 0; i < VIEW_LADDER.length; i++) {
      this.vy = VIEW_LADDER[i][0] * this.dist; this.vz = VIEW_LADDER[i][1] * this.dist;
      this._m = null;
      if (this.fits(margin)) { pick = VIEW_LADDER[i]; break; }
    }
    if (!pick) {
      var last = VIEW_LADDER[VIEW_LADDER.length - 1];
      var kk = 1.0;
      for (var j = 0; j < 80; j++) {
        this.vy = last[0] * kk * this.dist; this.vz = last[1] * kk * this.dist;
        this._m = null;
        if (this.fits(margin)) break;
        kk *= 1.05;
      }
      pick = [this.vy, this.vz];
    }
    this.vy = pick[0] * this.dist; this.vz = pick[1] * this.dist;
    this._m = null; this._hg = {};
    return this;
  };

  /** 自动取景：二分求「装得下」的最小机位倍率 k（相对 OFFICIAL.base），再乘 ?dist= 倍率。
      k 越大 = 相机越远 = 地图越小 = 留白越大；bbox 对 k 单调，所以二分成立。 */
  Camera.prototype.autoFit = function () {
    var self = this, i;
    function tryK(k) {
      self.vy = OFFICIAL.base[1] * k; self.vz = OFFICIAL.base[2] * k;
      self._m = null; self._hg = {};
      return self.fits(self.margin);
    }
    var lo = FIT_K_MIN, hi = FIT_K_MAX, fitK;
    if (tryK(lo)) fitK = lo;
    else if (!tryK(hi)) fitK = hi;                  // 极端情况：到上限也装不下 → 取上限
    else {
      for (i = 0; i < 44; i++) { var mid = (lo + hi) * 0.5; if (tryK(mid)) hi = mid; else lo = mid; }
      fitK = hi;
    }
    this.fitDist = fitK;
    this.dist = fitK * this.zoomK;
    this.vy = OFFICIAL.base[1] * this.dist;
    this.vz = OFFICIAL.base[2] * this.dist;
    this._m = null; this._hg = {};
    return this;
  };

  /* 运行期改距离倍率（保持当前平移）
     · auto  ：只能**再拉远**（1 ~ 3 倍），保证「整张地图装得下」不被破坏
     · ladder：重新逐档取景
     · fixed ：格距 ∝ 1/dist */
  Camera.prototype.setDist = function (k) {
    var v = Number(k);
    if (!isFinite(v) || v <= 0) v = 1;
    if (this.mode === 'auto') {
      this.zoomK = Math.max(AUTO_ZOOM_MIN, Math.min(AUTO_ZOOM_MAX, v));
      return this.autoFit();
    }
    this.dist = clampDist(v);
    if (this.mode === 'ladder') {
      var r = this.rect;
      this.setup(this.W, this.H, r, { mode: 'ladder', margin: this.margin, dist: this.dist });
      return this;
    }
    this.vy = OFFICIAL.base[1] * this.dist;
    this.vz = OFFICIAL.base[2] * this.dist;
    return this._bump();
  };

  /* 「装得下」判定：包围盒必须落在**内缩 margin** 的矩形里（两个方向都算），
     并且至少让开 pad 这么宽的 HUD 安全区。margin 越大 = 要求留白越多 = 相机越远。 */
  Camera.prototype.fits = function (margin) {
    var b = this.bbox();
    if (!b) return false;
    var m = clampMargin(margin), w = this.rect.w, h = this.rect.h, p = this.pad;
    var l = Math.max(w * m, p.l || 0), r = Math.max(w * m, p.r || 0);
    var t = Math.max(h * m, p.t || 0), bo = Math.max(h * m, p.b || 0);
    return b[0] >= l && b[2] <= w - r && b[1] >= t && b[3] <= h - bo;
  };

  /* 内容（地图 0/1 两档 + 标记盒顶 + opts.extra 点）在画布局部坐标下的包围盒
     [minx,miny,maxx,maxy]；任何一个角点跑到相机背后（w ≤ 0.02）就返回 null
     —— 那种情况下投影会发散，不能当「装得下」用。 */
  Camera.prototype.bbox = function () {
    var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    var lvls = [0, 1, MARK_TOP_LEVEL];
    var pts = [[0, 0], [this.W, 0], [this.W, this.H], [0, this.H]];
    var li, i;
    var all = [];
    for (li = 0; li < lvls.length; li++) {
      var z = -HEIGHT_UNIT * lvls[li];
      for (i = 0; i < 4; i++) all.push([this.planeX(pts[i][0]), this.planeY(pts[i][1]), z]);
    }
    var ex = this.extra;
    if (ex) for (i = 0; i < ex.length; i++) {
      var q = ex[i];
      all.push([this.planeX(q[0]), this.planeY(q[1]), -HEIGHT_UNIT * (q[2] || 0)]);
    }
    for (i = 0; i < all.length; i++) {
      var p = this.raw(all[i][0], all[i][1], all[i][2]);
      if (!p || !isFinite(p[0]) || !isFinite(p[1]) || !(p[2] > 0.02)) return null;
      if (p[0] < minx) minx = p[0];
      if (p[0] > maxx) maxx = p[0];
      if (p[1] < miny) miny = p[1];
      if (p[1] > maxy) maxy = p[1];
    }
    if (minx > maxx) return null;
    return [minx, miny, maxx, maxy];
  };

  /* 实测留白（占画布宽/高的比例）：[左, 右, 上, 下]，以及最小值。
     断言/文档都读它 —— 免得「留白」两边各算一套。 */
  Camera.prototype.frameMargins = function () {
    var b = this.bbox();
    if (!b) return null;
    var w = this.rect.w, h = this.rect.h;
    var m = { left: b[0] / w, right: (w - b[2]) / w, top: b[1] / h, bottom: (h - b[3]) / h };
    m.min = Math.min(m.left, m.right, m.top, m.bottom);
    m.max = Math.max(m.left, m.right, m.top, m.bottom);
    m.bbox = [b[0], b[1], b[2], b[3]];
    m.w = w; m.h = h;
    return m;
  };

  Camera.prototype.planeX = function (gx) { return gx - this.W / 2; };
  /* 官方客户端里「行号自下而上」：level_*.json 的 row 0 是地图下边缘。
     本作数据已与官方同序，所以这里也必须是 gy - H/2（row 0 → 屏幕下方），
     否则整张地图与路线会相对官方上下颠倒（虽然自身仍然自洽）。 */
  Camera.prototype.planeY = function (gy) { return gy - this.H / 2; };

  Camera.prototype.matrix = function () {
    if (this._m) return this._m;
    var ratio = this.h / this.w;
    var P = [
      ratio / TAN20, 0, 0, 0,
      0, 1 / TAN20, 0, 0,
      0, 0, -(FAR + NEAR) / (FAR - NEAR), -(FAR * NEAR * 2) / (FAR - NEAR),
      0, 0, -1, 0
    ];
    var Rx = [1, 0, 0, 0, 0, C30, -S30, 0, 0, -S30, -C30, 0, 0, 0, 0, 1];
    /* 平移 = -view（官方 raw 矩阵里就是 -x,-y,-z）。
       战场平移就加在这里：相机目标点从 (0,0) 移到 (px,py)（世界坐标），
       画面随之整体平移，但俯角/焦距/透视一点没变 —— 所以
       project / unproject / tileQuad / tileSizeAt / depth 全都自动一致。 */
    var T = [1, 0, 0, -this.px, 0, 1, 0, -this.vy - this.py, 0, 0, 1, -this.vz, 0, 0, 0, 1];
    this._m = mmul(P, mmul(Rx, T));
    return this._m;
  };

  /* 世界坐标 → 画布局部像素。返回值第 3 项是透视除法的 w（**> 0 才在相机前方**）——
     bbox() 用它判定"角点是否跑到相机背后"，那种情况下像素毫无意义，不能当"装得下"。 */
  Camera.prototype.raw = function (x, y, z) {
    var m = this.matrix();
    var cx = m[0] * x + m[1] * y + m[2] * z + m[3];
    var cy = m[4] * x + m[5] * y + m[6] * z + m[7];
    var cw = m[12] * x + m[13] * y + m[14] * z + m[15];
    if (cw === 0) cw = 1e-6;
    return [(1 + cx / cw) / 2 * this.w, (1 - (1 + cy / cw) / 2) * this.h, cw];
  };

  /* 格坐标(gx,gy,高度档) → 屏幕（含 rect 偏移） */
  Camera.prototype.project = function (gx, gy, level) {
    var p = this.raw(this.planeX(gx), this.planeY(gy), -HEIGHT_UNIT * (level || 0));
    return [this.rect.x + p[0], this.rect.y + p[1]];
  };

  /* 一格的四角（顶面），顺序：近左 → 近右 → 远右 → 远左 */
  Camera.prototype.tileQuad = function (tx, ty, level) {
    var lv = level || 0, self = this;
    return [[tx, ty], [tx + 1, ty], [tx + 1, ty + 1], [tx, ty + 1]].map(function (c) {
      return self.project(c[0], c[1], lv);
    });
  };

  /* 3x3 求逆（行主序）；奇异返回 null */
  function inv3(H) {
    var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7], i = H[8];
    var A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
    var det = a * A + b * B + c * C;
    if (Math.abs(det) < 1e-12) return null;
    var k = 1 / det;
    return [A * k, (c * h - b * i) * k, (b * f - c * e) * k,
            B * k, (a * i - c * g) * k, (c * d - a * f) * k,
            C * k, (b * g - a * h) * k, (a * e - b * d) * k];
  }

  /* 格坐标 → 画布局部坐标 的**解析单应**（直接从相机矩阵推，不再拿地图四角拟合）
     地平面上的「格坐标 → 屏幕」是一个严格的射影变换：
       sx = w/2 · (c + a)/c ,  sy = h/2 · (c - b)/c
       a = m0·x + m1·y + a0 , b = m4·x + m5·y + b0 , c = m12·x + m13·y + c0
       （a0/b0/c0 含高度档带来的 z 项；x,y 是世界坐标 x = gx - W/2 , y = gy - H/2）
     好处：**与地图尺寸无关**。 */
  Camera.prototype.homography = function (level) {
    var key = 'h' + (level || 0);
    if (this._hg[key] !== undefined) return this._hg[key];
    var m = this.matrix(), z = -HEIGHT_UNIT * (level || 0);
    var a0 = m[2] * z + m[3], b0 = m[6] * z + m[7], c0 = m[14] * z + m[15];
    var H = [
      this.w / 2 * (m[0] + m[12]), this.w / 2 * (m[1] + m[13]), this.w / 2 * (a0 + c0),
      this.h / 2 * (m[12] - m[4]), this.h / 2 * (m[13] - m[5]), this.h / 2 * (c0 - b0),
      m[12], m[13], c0
    ];
    H[2] -= H[0] * this.W / 2 + H[1] * this.H / 2;
    H[5] -= H[3] * this.W / 2 + H[4] * this.H / 2;
    H[8] -= H[6] * this.W / 2 + H[7] * this.H / 2;
    this._hg[key] = H;
    return H;
  };
  /* 画布局部坐标 → 格坐标（上面那个的逆） */
  Camera.prototype.homographyInv = function (level) {
    var key = 'i' + (level || 0);
    if (this._hg[key] !== undefined) return this._hg[key];
    var h = inv3(this.homography(level));
    if (h) this._hg[key] = h;
    return h;
  };

  Camera.prototype.unproject = function (sx, sy, level) {
    var h = this.homographyInv(level);
    if (!h) return null;
    var x = sx - this.rect.x, y = sy - this.rect.y;
    var d = h[6] * x + h[7] * y + h[8];
    if (Math.abs(d) < 1e-9) return null;
    return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d];
  };

  /* 该处一格的屏幕像素尺寸（透视下越近越大） */
  Camera.prototype.tileSizeAt = function (gx, gy, level) {
    var a = this.project(gx, gy, level || 0);
    var b = this.project(gx + 1, gy, level || 0);
    var c = this.project(gx, gy + 1, level || 0);
    var dx = Math.hypot(b[0] - a[0], b[1] - a[1]);
    var dy = Math.hypot(c[0] - a[0], c[1] - a[1]);
    return (dx + dy) / 2 || 1;
  };

  /* 深度（**越大越远**），用于画家算法排序。
     BUG（已修）：原来多了一个负号 —— 返回值恒为负且「越大越近」，与这条注释以及三处调用点的
     "远的先画" 全部相反（render.js 的地砖/侧壁排序实际是先画近的，只因为四边形互不重叠才看不出来；
     而单位排序用升序反而歪打正着）。去掉负号后语义与注释一致；近平面判定另有 viewW()，不受影响。 */
  Camera.prototype.depth = function (gx, gy, level) {
    var m = this.matrix();
    var x = this.planeX(gx), y = this.planeY(gy), z = -HEIGHT_UNIT * (level || 0);
    return m[8] * x + m[9] * y + m[10] * z + m[11];
  };

  /* 透视除法的 w（**> 0 才在相机前方**）。屏幕剔除 / 近平面判定必须用它。 */
  Camera.prototype.viewW = function (gx, gy, level) {
    var m = this.matrix();
    var x = this.planeX(gx), y = this.planeY(gy), z = -HEIGHT_UNIT * (level || 0);
    return m[12] * x + m[13] * y + m[14] * z + m[15];
  };

  /* --------------------------------------------------------------------------
     第五轮B线 · 跟随式滚动相机（障碍漂航的 40x40 海图专用）
     --------------------------------------------------------------------------
     用户口径：漂航是 40x40 海面，原版**不会把整张大地图显示出来**，镜头跟着漂流艇走；
     而本作默认的 auto 取景把整张图缩进画面 → 船只剩几个像素，完全看不清。
     这里给相机加一条独立的「跟随」通路（mode 仍是官方机位 + 固定距离，只是能平移）：

       · setFollowSpan(n)：把机位距离定到「n 格刚好铺满画布宽」。透视/俯角/焦距全部沿用
         官方机位（OFFICIAL.base），所以画面口径与其它关卡完全一致，只是离得近。
       · visibleGroundBox()：当前相机在地平面上看得见的那块矩形（格坐标）。
         俯角 30° − fovY/2 20° = 10° ⇒ 视锥上边缘仍在地平线之下，画布四角永远落在地面上，
         不会有「反投影到相机背后」的病态点（仍然兜一层有限性检查）。
       · followTo(gx,gy)：把「看得见的地面中心」放到格 (gx,gy)，并在**地图内夹紧** ——
         可见矩形必须整个落在地图里，于是画布四周永远不会露出地图外的空白。
         偏移量 off 与半宽半高 hx/hy 只与距离/画布有关、与平移无关（相机沿地平面平移时，
         视锥与地平面的交面整体平移），所以量一次就能一直用。
     其它玩法（常规/堡垒/足球）不调用这些方法，一行都不改。
     -------------------------------------------------------------------------- */
  /** 可见地面矩形 [x0,y0,x1,y1]（格坐标）；反投影失败返回 null */
  Camera.prototype.visibleGroundBox = function () {
    var rx = this.rect.x, ry = this.rect.y, w = this.rect.w, h = this.rect.h;
    var cs = [[0, 0], [w, 0], [w, h], [0, h]];
    var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    for (var i = 0; i < 4; i++) {
      var g = this.unproject(rx + cs[i][0], ry + cs[i][1], 0);
      if (!g || !isFinite(g[0]) || !isFinite(g[1])) return null;
      if (g[0] < minx) minx = g[0]; if (g[0] > maxx) maxx = g[0];
      if (g[1] < miny) miny = g[1]; if (g[1] > maxy) maxy = g[1];
    }
    if (!(maxx > minx) || !(maxy > miny)) return null;
    return [minx, miny, maxx, maxy];
  };
  /** 量「可见中心 相对 相机目标点」的固定偏移与半宽半高（内部用，量完把平移还原） */
  Camera.prototype._measureFollow = function () {
    var sx = this.px, sy = this.py;
    this.px = 0; this.py = 0; this._bump();
    var box = this.visibleGroundBox();
    this.px = sx; this.py = sy; this._bump();
    if (!box) { this._follow = null; return null; }
    this._follow = {
      offx: (box[0] + box[2]) / 2 - this.W / 2,
      offy: (box[1] + box[3]) / 2 - this.H / 2,
      hx: (box[2] - box[0]) / 2,
      hy: (box[3] - box[1]) / 2
    };
    return this._follow;
  };
  /** 跟随机位：n 格铺满画布宽（默认 18）。返回实际距离倍率（供探针读数） */
  Camera.prototype.setFollowSpan = function (n) {
    this.px = 0; this.py = 0;
    this.mode = 'fixed';
    this.vy = OFFICIAL.base[1]; this.vz = OFFICIAL.base[2];
    this.dist = 1; this.zoomK = 1;
    this._bump();
    var t1 = this.tileSizeAt(this.W / 2, this.H / 2, 0);      // dist = 1 时中心格的屏上格宽
    var d = clampDist(t1 * (n > 0 ? n : 18) / this.rect.w);
    this.dist = d; this.fitDist = d;
    this.vy = OFFICIAL.base[1] * d; this.vz = OFFICIAL.base[2] * d;
    this._follow = null;
    this._bump();
    return d;
  };
  /** 直接把相机目标点放到世界偏移 (x,y)：跟随相机自己保证不露出地图外的空白，
      所以这里不走 panLimit/clampPan（那是「可以拖到地图任意角落」的另一套口径）。 */
  Camera.prototype.panToRaw = function (x, y) {
    this.px = x; this.py = y;
    return this._bump();
  };
  /** 跟随：把「看得见的地面中心」放到格 (gx,gy)（越靠边就夹住不动） */
  Camera.prototype.followTo = function (gx, gy) {
    var F = this._follow || this._measureFollow();
    if (!F) return this;
    var cx = (F.hx * 2 >= this.W) ? this.W / 2 : Math.max(F.hx, Math.min(this.W - F.hx, gx));
    var cy = (F.hy * 2 >= this.H) ? this.H / 2 : Math.max(F.hy, Math.min(this.H - F.hy, gy));
    return this.panToRaw(cx - this.W / 2 - F.offx, cy - this.H / 2 - F.offy);
  };
  Camera.prototype.followInfo = function () {
    var F = this._follow;
    return F ? { offx: F.offx, offy: F.offy, hx: F.hx, hy: F.hy, px: this.px, py: this.py, dist: this.dist } : null;
  };

  /* --------------------------------------------------------------------------
     战场平移（官方与参考项目都有：拖地面 = 相机沿地面平移）
     · px/py 是**相机目标点相对地图中心**的世界偏移 = 格偏移，0,0 就是正对地图中心
     · 夹取范围：目标点必须落在地图（外扩半格）内
     -------------------------------------------------------------------------- */
  var PAN_MARGIN = 0.5;
  Camera.prototype.panLimit = function () {
    return {
      x0: -this.W / 2 - PAN_MARGIN, x1: this.W / 2 + PAN_MARGIN,
      y0: -this.H / 2 - PAN_MARGIN, y1: this.H / 2 + PAN_MARGIN
    };
  };
  Camera.prototype.clampPan = function () {
    var L = this.panLimit();
    if (!(this.px > L.x0)) this.px = L.x0; else if (this.px > L.x1) this.px = L.x1;
    if (!(this.py > L.y0)) this.py = L.y0; else if (this.py > L.y1) this.py = L.y1;
    return this;
  };
  Camera.prototype.panTo = function (x, y) {
    this.px = x; this.py = y;
    this.clampPan();
    return this._bump();
  };
  Camera.prototype.panBy = function (dx, dy) { return this.panTo(this.px + dx, this.py + dy); };
  Camera.prototype.recenter = function () { return this.panTo(0, 0); };
  Camera.prototype.isCentered = function () { return this.px === 0 && this.py === 0; };
  Camera.prototype.panAtLimit = function () {
    var L = this.panLimit();
    var e = 1e-9;
    return {
      left: this.px <= L.x0 + e, right: this.px >= L.x1 - e,
      near: this.py <= L.y0 + e, far: this.py >= L.y1 - e
    };
  };

  w.BProj = {
    Camera: Camera, VIEW_LADDER: VIEW_LADDER, HEIGHT_UNIT: HEIGHT_UNIT,
    OFFICIAL: OFFICIAL, DEFAULT_DIST: DEFAULT_DIST, DIST_MIN: DIST_MIN, DIST_MAX: DIST_MAX,
    DEFAULT_MARGIN: DEFAULT_MARGIN, MARGIN_MIN: MARGIN_MIN, MARGIN_MAX: MARGIN_MAX,
    MARK_TOP_LEVEL: MARK_TOP_LEVEL, clampDist: clampDist, clampMargin: clampMargin
  };
})(window);
