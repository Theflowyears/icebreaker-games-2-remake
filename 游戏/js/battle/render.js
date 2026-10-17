/* ==========================================================================
   促融共竞 · 战场渲染
   坐标系统：**官方战斗相机**（见 js/battle/projection.js）
   地图、干员、敌人、目标点、拾取判定全部走同一个 Camera，错位在数学上不可能发生。
   地图不再是"贴一张官方预览截图"，而是按关卡格子数据逐格绘制（tileKey → 材质/颜色）。
   ========================================================================== */
(function (w) {
  'use strict';
  var IMG = {};
  function img(src) {
    if (IMG[src]) return IMG[src];
    var i = new Image(); i._ok = false; i.onload = function () { i._ok = true; }; i.onerror = function () { i._ok = false; };
    i.src = src; IMG[src] = i; return i;
  }
  w.BRender = { img: img };

  /* ==========================================================================
     一、底图 / 岛缘：**照抄参考项目 Stronghold-Protocol**
     --------------------------------------------------------------------------
     来源（逐条对应，数值原样搬）：
       public/js/render/style.js  COLORS.bgTop/bgMid/bgBottom = '#0b0f0e'/'#131a18'/'#07090a'
       public/js/render/tiles.js  CLIFF_DEPTH = 0.62        —— 岛缘侧面从地面下沉多少格
       public/js/render/tiles.js  EXPOSURE = 1.12           —— 板面整体提亮（顶点色 > 1）
       public/js/render/tiles.js  PLANE / buildPlaneQuads() —— 岛下的大块底板平面
                                   · z = −CLIFF_DEPTH
                                   · shade 0.62
                                   · 每 tilesPerRepeat 格重复一次贴图
                                   · 逐顶点烘焙接触阴影（见 occl 公式）
       public/js/render/tiles.js  buildTileQuads()          —— 岛缘 cliff 面（外侧三面下沉到 z=−CLIFF_DEPTH）
       public/js/render/tiles.js  projectMesh()             —— 雾 + 聚光灯逐顶点着色
     ========================================================================== */
  var CLIFF_DEPTH = 0.62;      // 参考 tiles.js:49
  var EXPOSURE = 1.12;         // 参考 tiles.js:51
  var PLANE_SHADE = 0.62;      // 参考 tiles.js buildPlaneQuads: shade 0.62
  var PLANE_REPEAT = 4;        // 参考 tiles.js tilesPerRepeat（官方表里是 5；本作用 4 以便整数切图，见文档「打折」）
  var PLANE_MARGIN = 12;       // 底板平面在地图外再铺多少格
  var BG_TOP = '#0b0f0e', BG_MID = '#131a18', BG_BOTTOM = '#07090a';   // 参考 style.js COLORS
  /* 对照/回退开关：?oldart=1（或运行期 w.BRender.__oldArt = true）→ 完全回到第八十六轮的
     底图与自绘菱形标记，用来拍「改造前/后」同关对照，也是出问题时的回退路径。 */
  var OLD_TOP = '#14171c', OLD_MID = '#1b1f26', OLD_BOTTOM = '#101318';
  /* ?oldart= 的档位（第九十八轮起）：
       0（默认）—— 只画参考项目 tiles.js:1138 drawWireBox() 那套线框盒
       1        —— **我们自己加过的一切**：线框盒 + 官方辉光精灵三件套 + 八十六轮的旧菱形
       2        —— 只叠官方精灵（九十三/九十四轮那版），不含旧菱形
     底图/岛缘那几处只关心"是不是旧观感"，仍旧读 oldArt()（= 档位 ≥1）。 */
  function oldArtLevel() {
    if (w.BRender.__oldArt != null) return w.BRender.__oldArt ? 1 : 0;
    var m = /[?&]oldart=(\d)/.exec(location.search);
    if (m) return parseInt(m[1], 10) || 0;
    return /[?&]oldart=1/.test(location.search) ? 1 : 0;
  }
  function oldArt() { return oldArtLevel() > 0; }
  /* 第 110 轮：干员头顶名字默认不显示（用户口径）；?showname=1 或 w.BRender.__showName = true 可对照 */
  function showName() { if (w.BRender.__showName != null) return !!w.BRender.__showName; return /[?&]showname=1/.test(location.search); }

  /* 逐顶点接触阴影（**原样照抄**参考 tiles.js buildPlaneQuads 的 occl）：
       接触阴影：岛脚下的暗环 → 缓慢衰减到远处暗场
       d  = 到最近「已画格」的盒距离（格）
       返回 (1 − 0.6·e^(−d/0.9)) · (0.42 + 0.58·e^(−d/7))                        */
  function planeOcclusion(d) {
    return (1 - 0.6 * Math.exp(-d / 0.9)) * (0.42 + 0.58 * Math.exp(-d / 7));
  }

  /* 二、官方战场标记精灵（促融共竞 coop 组 / battle 组）
     --------------------------------------------------------------------------
     路径一律经 w.K.ui(cat,name) 生成（js/core/kit.js:76 → '<ASSET>ui/<cat>/<name>.png'），
     探针据此直接核「用的是哪个官方文件」；UV = 整张 PNG [0,0,1,1]（都是独立精灵，不切图集）。

       coop/goal_get_round.png  40×48   目标点 · 转圈（红六边形环）
       coop/goal_fill.png       35×39   目标点 · 中心填充
       coop/goal_get_glow.png   61×64   目标点 · 辉光
       coop/act_multi_v3_battle_mark_glow_enemy.png 85×85   **出怪点** · 敌方侵入辉光
       coop/act_multi_v3_battle_mark_glow_exit.png 112×119  目标点 · 撤离辉光
       coop/act_multi_v3_battle_mark_glow_other.png 88×82   警告辉光
       battle/sprite_respawn_back.png 182×188  求援(再部署) · 底板
       battle/sprite_respawn_ring.png 100×100  求援 · 外圈
       battle/sprite_respawn_cd.png   113×113  求援 · 冷却圈
     ========================================================================== */
  var MARKER_LIST = [
    { key: 'goal_round', cat: 'coop', name: 'goal_get_round', role: 'goal', use: '目标点 · 转圈' },
    { key: 'goal_fill', cat: 'coop', name: 'goal_fill', role: 'goal', use: '目标点 · 中心填充' },
    { key: 'goal_glow', cat: 'coop', name: 'goal_get_glow', role: 'goal', use: '目标点 · 辉光' },
    { key: 'spawn_enemy', cat: 'coop', name: 'act_multi_v3_battle_mark_glow_enemy', role: 'spawn', use: '出怪点 · 敌方侵入辉光' },
    { key: 'goal_exit', cat: 'coop', name: 'act_multi_v3_battle_mark_glow_exit', role: 'goal', use: '目标点 · 撤离辉光' },
    { key: 'mark_warn', cat: 'coop', name: 'act_multi_v3_battle_mark_glow_other', role: 'warn', use: '警告辉光' },
    { key: 'down_back', cat: 'battle', name: 'sprite_respawn_back', role: 'down', use: '求援(再部署) · 底板' },
    { key: 'down_ring', cat: 'battle', name: 'sprite_respawn_ring', role: 'down', use: '求援 · 外圈' },
    { key: 'down_cd', cat: 'battle', name: 'sprite_respawn_cd', role: 'down', use: '求援 · 冷却圈' }
  ];
  var MTEX = {};
  function markerDef(key) {
    for (var i = 0; i < MARKER_LIST.length; i++) if (MARKER_LIST[i].key === key) return MARKER_LIST[i];
    return null;
  }
  function markerTex(key) {
    var t = MTEX[key];
    if (t) return t;
    var d = markerDef(key);
    if (!d) return null;
    var path = (w.K && w.K.ui) ? w.K.ui(d.cat, d.name) : ('assets/ui/' + d.cat + '/' + d.name + '.png');
    t = MTEX[key] = {
      key: key, group: d.cat, name: d.name, role: d.role, use: d.use,
      path: path, uv: [0, 0, 1, 1], img: img(path), w: 0, h: 0
    };
    return t;
  }
  /** 官方精灵（已解码）或 null（还在下 / 404） */
  function markerArt(key) {
    var t = markerTex(key);
    if (!t || !t.img || !t.img._ok) return null;
    if (!t.w) { t.w = t.img.naturalWidth || t.img.width; t.h = t.img.naturalHeight || t.img.height; }
    return t;
  }
  /** 探针：官方标记精灵清单（路径 / UV / 用途 / 就绪状态）——「用的是原始素材」的可证伪断言点 */
  w.BRender.markerSpec = function () {
    var out = [];
    for (var i = 0; i < MARKER_LIST.length; i++) {
      var d = MARKER_LIST[i], t = markerTex(d.key);
      out.push({
        key: d.key, group: d.cat, name: d.name, role: d.role, use: d.use,
        path: t ? t.path : '', uv: t ? t.uv : null,
        srcW: t ? (t.w || (t.img && t.img.naturalWidth) || 0) : 0,
        srcH: t ? (t.h || (t.img && t.img.naturalHeight) || 0) : 0,
        ready: !!(t && t.img && t.img._ok)
      });
    }
    return out;
  };
  /** 探针：官方标记用在哪一格（drawMarkers 每帧写入） */
  w.BRender.markerDraws = function () { return (w.__crMarkerDraws || []).slice(0); };

  /* ==========================================================================
     第九十八轮（W1）· 降级 / 进化 与 失败上报
     --------------------------------------------------------------------------
     用户口径：**地图与干员各自独立判定**，各自只允许「单一退化 / 单一进化」，
     加载失败必须**主动提示玩家刷新**，不许静默。

     地图（mapPlan）：'loading'（还在下图集 → 先画简易地图）
                     'full'   （图集 + 本关全部位图就绪 → 逐格铺官方地块）【进化，一次性】
                     'simple' （图集 404 / 解析失败 / 超时仍不齐 → 整场保持简易地图）【退化，不可逆】
     干员（BAnim.loadState）：'ready' 画官方小人【进化】/ 'loading' 暂时头像 /
                     'failed' 永久头像 + 上报 / 'none' 清单里没有 → 永久头像（不算失败）

     两条线读的是两套独立状态，互不影响：地图挂了照样画 Spine 小人，小人挂了照样铺地块。
     上报口只负责「报告」，弹什么由 js/ui/battle-screen.js 决定。
     ========================================================================== */
  var ISSUES = { map: null, unit: null };
  /** 上报一条资源加载失败；同一条（同一 kind + 同一文案）只报一次，返回是否是新的一条 */
  w.BRender.reportIssue = function (kind, text) {
    var cur = ISSUES[kind];
    if (cur && cur.text === text) return false;
    ISSUES[kind] = { kind: kind, text: text, at: Date.now() };
    if (typeof w.BRender.onIssue === 'function') { try { w.BRender.onIssue(kind, text); } catch (e) { } }
    return true;
  };
  w.BRender.loadIssues = function () {
    return { map: ISSUES.map ? { text: ISSUES.map.text } : null, unit: ISSUES.unit ? { text: ISSUES.unit.text } : null };
  };
  w.BRender.mapPlan = function () { return (w.BRender.__renderer && w.BRender.__renderer._mapPlan) || 'unknown'; };
  w.BRender.unitStates = function () {
    var out = {};
    try {
      var c = w.BAnim && w.BAnim.__cache || {};
      Object.keys(c).forEach(function (k) { var r = c[k]; out[k] = r.ready ? 'ready' : (r.fatal ? 'failed' : 'loading'); });
    } catch (e) { }
    return out;
  };


  /* --------------------------------------------------------------------------
     官方地块贴图表（data/tile-atlas.json，由 构建/build_tileatlas.js 生成）

     第八十六轮：**不再把官方 HD 缩略图当平面图贴地面**。
     那一版的做法是把 multi_v3_*.png（官方 **带透视的 3D 俯视渲染图**）按
     grid.json 的轴对齐仿射逐块摊到地平面——图自身的内透视/倾斜在视角拉近后
     就表现为"错位 + 旋转"，靠调仿射永远修不好（素材本身不是平面的）。

     现在改成**逐格铺官方地块贴图**：每格一个四边形，从官方地块图集里按
     tileKey 取子矩形（透视正确的 UV 用两三角形仿射近似，格距 ~120px 时误差 < 1px）。
     格子边界与贴图边界天然重合——逐格画就不可能有错位或旋转。

     表结构（构建/build_tileatlas.js 写出，人眼在官方图集上取的矩形）：
       sources: { 源名: { path, w, h } }
       tiles:   { tileKey: { s: 源名, v: [ [x,y,w,h], ... ], tint?: '#rrggbb', side?: [x,y,w,h] } }
                v 是变体数组，按格坐标 hash 取一个，避免整场一个样
       wallConn: 高台（heightType=1）顶面按横向连通性选砖（左端/中段/右端/单片）
       notDrawn: 明确不绘制的地块键
     表里没有的 tileKey → 退回 TILE_STYLE 纯色（见 drawMap 的 fallback 分支）。
     -------------------------------------------------------------------------- */
  var ATLAS = null, ATLAS_ERR = null, ATLAS_KEY = 0;
  function loadAtlas() {
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'data/tile-atlas.json?v=' + ATLAS_KEY, true);
      x.onload = function () {
        try {
          var t = JSON.parse(x.responseText);
          if (!t || !t.sources || !t.tiles) throw new Error('bad schema');
          ATLAS = t; ATLAS_ERR = null;
        } catch (err) { ATLAS = null; ATLAS_ERR = 'parse:' + err.message; }
      };
      x.onerror = function () { ATLAS = null; ATLAS_ERR = 'xhr'; };
      x.send();
    } catch (err) { ATLAS = null; ATLAS_ERR = 'xhr:' + err.message; }
  }
  loadAtlas();
  /* ---- 关卡主题：个别关卡整套换地面（tile-atlas.json 的 themes/levelTheme） ----
     解析结果按关卡 id 缓存；没有主题覆盖的关卡直接复用全局 tiles，零开销。 */
  var RT = { key: '\u0000', tiles: null, wallConn: null, theme: null, backdrop: null, cliff: null, _df: null, _dfKey: '' };
  function resolveTheme(t, lvId) {
    if (!t) return RT;
    var id = lvId || '';
    if (RT.key === id) return RT;
    var name = (t.levelTheme && id) ? t.levelTheme[id] : null;
    var ov = (name && t.themes) ? t.themes[name] : null;
    if (!ov) { RT.tiles = t.tiles; RT.wallConn = t.wallConn; }
    else {
      var m = {};
      for (var k in t.tiles) m[k] = t.tiles[k];
      for (var k2 in ov) { if (k2 === 'wallConn' || k2 === 'backdrop' || k2 === 'cliff') continue; m[k2] = ov[k2]; }
      RT.tiles = m; RT.wallConn = ov.wallConn || t.wallConn;
    }
    RT.backdrop = (ov && ov.backdrop) || t.backdrop || null;
    RT.cliff = (ov && ov.cliff) || t.cliff || null;
    RT.theme = name || null; RT.key = id;
    return RT;
  }
  /* 底图平面 / 岛缘崖面的材质（**照抄参考项目 tiles.js buildPlaneQuads / buildTileQuads 的面**）
     表里没写就用内置兜底矩形（A[1280,0] 暗灰整板 = 底板；A[1536,0] 竖向暗肋板 = 崖面）。 */
  var BACKDROP_FALLBACK = { s: 'A', v: [[1280, 0, 256, 256]] };
  var CLIFF_FALLBACK = { s: 'A', v: [[1536, 0, 256, 256]] };
  function backdropMat(t, lvId) {
    var r = resolveTheme(t, lvId);
    return (r && r.backdrop) || BACKDROP_FALLBACK;
  }
  function cliffMat(t, lvId) {
    var r = resolveTheme(t, lvId);
    return (r && r.cliff) || CLIFF_FALLBACK;
  }
  function curLevelId() {
    var g = w.__game;
    return (g && g.b && g.b.L && g.b.L.id) || (g && g.L && g.L.id) || null;
  }
  /** 地块贴图表（探针用）：**已按当前关卡主题解析**，探针读到的就是渲染真正用的那张 */
  w.BRender.tileAtlas = function (lvId) {
    if (!ATLAS) return null;
    var r = resolveTheme(ATLAS, lvId || curLevelId());
    if (r.tiles === ATLAS.tiles) return ATLAS;
    return {
      v: ATLAS.v, note: ATLAS.note, sources: ATLAS.sources, tiles: r.tiles,
      notDrawn: ATLAS.notDrawn, wallConn: r.wallConn,
      themes: ATLAS.themes, levelTheme: ATLAS.levelTheme, theme: r.theme
    };
  };
  /** 当前关卡用的主题名（探针用） */
  w.BRender.tileTheme = function (lvId) { return resolveTheme(ATLAS, lvId || curLevelId()).theme; };
  w.BRender.tileAtlasErr = function () { return ATLAS_ERR; };
  /** 探针用：某个源图的就绪状态 */
  w.BRender.atlasSrcState = function (name) { return srcState(ATLAS, name); };
  /** 重新拉一次表（构建完表后不用刷新页面） */
  w.BRender.reloadTileAtlas = function () { ATLAS_KEY++; loadAtlas(); return true; };
  /* 兼容旧探针：配准表已废弃 */
  w.BRender.mapGrid = function () { return null; };
  w.BRender.mapGridEntry = function () { return null; };

  /** 关卡结构变化（障碍漂航切换航段）时丢弃缓存的绘制顺序 */
  var ORDER_DIRTY = false;
  w.BRender.invalidateOrder = function () { ORDER_DIRTY = true; };
  w.BRender.takeOrderDirty = function () { var d = ORDER_DIRTY; ORDER_DIRTY = false; return d; };

  /* 本机阵营：官方「协作者的干员等单位将以较黑的模型显示，且带有墨绿色描边」
     —— 敌我着色必须以**本机**为基准，联机当自己抽到 B 方时才不会反色 */
  function mySide() { return (w.CR && w.CR.mySide) || 'A'; }
  function isMate(side) { return side !== mySide(); }

  /* --------------------------------------------------------------------------
     格子材质表：tileKey（已去掉 tile_ 前缀）→ 颜色 / 是否抬升
     heightType 由关卡数据给出（c[1]），这里只管"长什么样"
     -------------------------------------------------------------------------- */
  var TILE_STYLE = {
    road: ['#8d9298', '#7c8288'],
    floor: ['#767b82', '#686d74'],
    wall: ['#454a52', '#3a3f46'],
    wooden_wall: ['#5b4a38', '#4b3d2e'],
    sleep_wall: ['#3f4a5a', '#333d4b'],
    passable_wall: ['#5f656d', '#525860'],
    stairs: ['#8a8f95', '#787d83'],
    fence_bound: ['#6b7076', '#5d6268'],
    hole: null,
    forbidden: null,
    empty: null,
    codpsea: ['#2b5a72', '#234b60'],
    deepsea: ['#1d4257', '#173648'],
    deepwater: ['#24506b', '#1d4358'],
    mire: ['#4a5240', '#3e4536'],
    quicksand: ['#b9a06a', '#a08a59'],
    icestr: ['#bcd8e6', '#a3c2d2'],
    icetur_lt: ['#a8c8dc', '#8fadc0'],
    icetur_rt: ['#a8c8dc', '#8fadc0'],
    icetur_lb: ['#a8c8dc', '#8fadc0'],
    icetur_rb: ['#a8c8dc', '#8fadc0'],
    reed: ['#6b7a4a', '#5b683f'],
    reedw: ['#5f7043', '#516039'],
    reedf: ['#63734a', '#55633f'],
    sandrope_2: ['#a08f6a', '#8a7b5b'],
    football: ['#4e7a45', '#42693b'],
    merope: ['#5f6f8f', '#515f7a'],
    ristar_road: ['#7f7f9f', '#6d6d8a'],
    sleep_road: ['#6f6f8f', '#5f5f7a'],
    healing: ['#4f8f6a', '#437a5b'],
    defup: ['#4f6a8f', '#435b7a'],
    volspread: ['#8f5a4f', '#7a4d43'],
    smog: ['#6a6a72', '#5b5b62'],
    creep: ['#5a4f6a', '#4d4359'],
    creepf: ['#5a4f6a', '#4d4359'],
    infection: ['#6a4f5a', '#5b434d'],
    volcano: ['#8f4f3f', '#7a4336'],
    grvtybtn: ['#8f8f4f', '#7a7a43'],
    rcm_operator: ['#4f8f8f', '#437a7a'],
    // 出生点 / 目标点：颜色即语义（红=敌方出生，蓝=目标点）
    start: ['#b4433f', '#9a3935'],
    start_cooperate: ['#b4433f', '#9a3935'],
    flystart: ['#a34f7a', '#8a4368'],
    end: ['#3f7fb4', '#356d9a'],
    end_cooperate: ['#3f7fb4', '#356d9a'],
    enemygoal: ['#b4433f', '#9a3935'],
    allygoal: ['#3f7fb4', '#356d9a'],
    telin: ['#7a4fb4', '#684399'],
    telout: ['#7a4fb4', '#684399']
  };
  var TILE_FALLBACK = ['#7a7f86', '#6a6f76'];

  function Renderer(canvas) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    w.BRender.__renderer = this;      // 探针：w.BRender.mapPlan() 读它
    this.b = null;
    /* 地图降级状态（第九十八轮 W1，见 decideMapPlan）：'loading' | 'full' | 'simple' */
    this._mapPlan = null; this._mapWhy = ''; this._mapT0 = 0;
    this._planUsed = null; this._lastPaint = null;
    this._unitFail = {};
    this.cam = new w.BProj.Camera();
    this.area = { x: 0, y: 0, w: 1920, h: 1080 };
    this.showGrid = false;
    this.T = 64;                  // 参考格宽（供 UI 尺寸用，实际按相机逐格算）
    this._bmp = {};               // 地块贴图位图缓存（key → canvas / Image）
    this._tex = null;             // 本帧地面层信息 {key,tiles,tris,ms,pan,cv}（探针用）
    this._groundBlit = 0;         // 本帧对地面层的 drawImage 次数（0/1，探针用）
    this._groundTiles = 0;        // 本帧实际画的格数（缓存在相机变化时才重建）
    this._groundTris = 0;         // 本帧实际画的三角形数
    this._groundMs = 0;           // 上次重建耗时（ms）
    this._groundSkipped = 0;      // 被视锥剔除的格数
    this._cliffBmp = null;        // 岛缘崖面位图（地面层重建时刷新）
    this._planeCells = 0;         // 底图平面格数（探针用）
    /* ---- 第九十八轮（W1）取景参数（URL）----
       ?margin=0.15  自动取景的目标留白（0.02~0.40）
       ?dist=1.2     在自动取景之上**再拉远**（≥1，只放大留白，不会让地图出屏）
       ?fit=1        第八十六轮的逐档自适应取景（兜底 / AB）
       ?fixed=1      官方固定机位 × dist（第八十六轮的原默认） */
    this.marginK = (function () {
      var m = /[?&]margin=([\d.]+)/.exec(location.search);
      return m ? parseFloat(m[1]) : w.BProj.DEFAULT_MARGIN;
    })();
    this.camMode = /[?&]fit=1/.test(location.search) ? 'ladder'
                 : (/[?&]fixed=1/.test(location.search) ? 'fixed' : 'auto');
    this.fitMode = (this.camMode === 'ladder');         // 兼容旧字段（__panchk 等）
    this.distK = (function (mode) {
      var m = /[?&]dist=([\d.]+)/.exec(location.search);
      if (m) return parseFloat(m[1]);
      return (mode === 'auto') ? 1 : w.BProj.DEFAULT_DIST;
    })(this.camMode);
    this.setArea();
  }
  /** 战场可用区域（**只给 HUD/读数用**）：顶栏 ~128，底部手牌 ~210 */
  Renderer.prototype.setArea = function () {
    var top = 128, bottom = 210, side = 20;
    this.area = { x: side, y: top, w: this.cv.width - side * 2, h: this.cv.height - top - bottom };
  };
  /** 相机取景区域：官方固定机位 = **整块画布**（HUD 叠在画面上，官方就是这样，地图该出屏就出屏）；
      ?fit=1 = 旧的自适应取景（去掉顶栏/手牌的内缩区域，逐关退档）。 */
  Renderer.prototype.camArea = function () {
    if (this.fitMode) return this.area;
    return { x: 0, y: 0, w: this.cv.width, h: this.cv.height };
  };
  /* HUD 安全区（**画布像素**）：自动取景至少要让开这么宽，HUD 才不会压住地图。
     HUD 是 DOM（CSS 像素），画布是 1920×1080 的 backing store —— 两者按画布的 CSS
     盒子换算；窗口变小、画布被 CSS 缩小时，安全区跟着放大（否则 HUD 会盖住地图边）。 */
  /* HUD 占位（**画布设计像素**，基准 1920×1080；.battleRoot 整体等比缩放，
     所以设计像素就是画布像素，不必再换算 CSS 盒子）：
       · 顶：.hud-topbar top 14 + height 96 = 110（左上齿轮 18..96 也在里面）
       · 底：手牌 .hud-deck 顶边 868 → 下方 212
       · 侧：左侧齿轮 left 24 + 78 = 102，但左右该由 15% 留白决定，这里给 20 即可
     比值：顶 10.2% / 底 19.6% —— 都 ≤20%，所以不会把默认留白顶出「10~20%」区间。 */
  var HUD_TOP_PX = 110, HUD_BOT_PX = 212, HUD_SIDE_PX = 20;
  Renderer.prototype.hudPad = function () {
    var k = this.cv.height / 1080;
    return {
      t: Math.round(HUD_TOP_PX * k), b: Math.round(HUD_BOT_PX * k),
      l: Math.round(HUD_SIDE_PX * k), r: Math.round(HUD_SIDE_PX * k)
    };
  };
  /* ---------------- 第五轮B线：障碍漂航的跟随式滚动相机 ----------------
     判定：**引擎交出 modeObj.boat** 才算漂航（常规/堡垒/足球没有这个对象 → 一行都不动）。
     ?cam=follow / ?cam=auto 可强制 A/B；?span=N 调「横向几格」（默认 14，见下方 followSpan）。 */
  Renderer.prototype.followBoat = function () {
    var q = /[?&]cam=(auto|follow)/.exec(location.search);
    if (q) return q[1] === 'follow';
    var b = this.b;
    if (!b) return false;
    try { return !!(b.modeObj && b.modeObj.boat); } catch (e) { return false; }
  };
  /* ---------------- 第 113 轮 · 堡垒单独取景（用户口径第 6 轮 3） ----------------
     「堡垒关卡明显视角拉太远了」。
     改前：堡垒走默认的 auto 取景 —— 整张地图（含 15% 留白）装进画布，
           20x15 的堡垒图只占画布宽度的 63%，格宽 ~47px，设施与单位都看不清。
     现在：给堡垒一条**独立的取景通路**（和漂航的跟随相机同一套机制，只是不跟船、跟"我方部署重心"）：
       · 可视宽度 n 格（默认 clamp(图宽+0.5, 14, 22)，?span= 可覆盖）铺满画布宽；
       · 相机沿地面**轻微平移**：目标 = 我方单位重心 → 没有单位时取目标点/出怪点 → 再退回地图中心；
         followTo() 会把可见矩形夹在地图内，所以画布四周不会露出地图外的"空白"；
       · 阻尼时间常数与漂航一致（指数阻尼，转向不抖）。
     常规 / 足球 / 漂航一行都不动。 */
  Renderer.prototype.isFortress = function () {
    var b = this.b;
    if (!b) return false;
    var id = (b.L && b.L.id) || '';
    return /fortress/i.test(id);
  };
  /** 堡垒可视格数（setFollowSpan 的口径 = 该格数的屏上宽度铺满画布宽）
      实测（IG-DF-2 20x15 / 1920x1080）：span 29 时地图投影宽 ≈ 1940px ≈ 画布的 101%，
      也就是**画布宽度里正好看到这张 20 格宽的地图**（用户口径「可视 18~22 格宽」）。
      所以倍数取 1.45×图宽 —— 换一张 12 格或 32 格的堡垒图，取景密度保持一致。
      改前（auto 取景）：20x15 的地图只占画布宽 63%（格宽 47px），这就是「视角拉太远」。 */
  Renderer.prototype.fortressSpan = function () {
    var q = /[?&]span=([0-9]+(?:[.][0-9]+)?)/.exec(location.search);
    if (q) { var v = parseFloat(q[1]); if (isFinite(v) && v >= 6 && v <= 60) return v; }
    var W = (this.b && this.b.W) || 20;
    return Math.max(18, Math.min(34, +(W * 1.45).toFixed(2)));
  };
  /** 每帧把相机平滑推到「我方单位重心 / 目标点」，并按 followTo 的规则夹进地图 */
  Renderer.prototype.updateFortress = function (b, dt) {
    var tx = null, ty = null, n = 0, sx = 0, sy = 0;
    (b.ops || []).forEach(function (o) { if (!o.dead && o.kind !== 'item') { sx += o.x + .5; sy += o.y + .5; n++; } });
    if (n) { tx = sx / n; ty = sy / n; }
    if (tx == null) {
      /* 还没下人：看目标点（守方要看守住哪里），没有就退回地图中心 */
      var gs = (b.goals && b.goals[(w.CR && w.CR.mySide) || 'A']) || {};
      var ks = Object.keys(gs);
      if (ks.length) {
        var gx = 0, gy = 0;
        ks.forEach(function (kk) { var q = kk.split(','); gx += +q[0]; gy += +q[1]; });
        tx = gx / ks.length + .5; ty = gy / ks.length + .5;
      } else { tx = b.W / 2; ty = b.H / 2; }
    }
    var k = (dt > 0.0001) ? (1 - Math.exp(-dt / FOLLOW_TAU)) : 1;
    if (this._fx == null) { this._fx = tx; this._fy = ty; }
    else { this._fx += (tx - this._fx) * k; this._fy += (ty - this._fy) * k; }
    this.cam.followTo(this._fx, this._fy);
    this._followAt = [this._fx, this._fy, tx, ty];
  };
  /* 可见格数（横向几格铺满画布）：用户口径「船要看清楚」原本定 18，
     但实测 18 格时可见地砖 200+ 格、底板平板 300+ 格，地面层重建 12~57ms/帧（headless 软渲）；
     降到 14 格后可见面积按 (14/18)^2 = 0.60 收缩，船（6x5 格）仍占屏幕 38%x60%，
     ?span= 仍可在 6~40 之间覆盖。 */
  Renderer.prototype.followSpan = function () {
    var q = /[?&]span=([0-9]+(?:[.][0-9]+)?)/.exec(location.search);
    var n = q ? parseFloat(q[1]) : 14;
    return (isFinite(n) && n >= 6 && n <= 40) ? n : 14;
  };
  /* 跟随阻尼时间常数（秒）：指数阻尼 k = 1 - exp(-dt/TAU)，与帧率无关，船转向时画面不抖 */
  var FOLLOW_TAU = 0.35;
  /** 每帧把相机平滑推到跟随目标（漂流艇；没有就退回我方单位重心，再退回地图中心） */
  Renderer.prototype.updateFollow = function (b, dt) {
    var tx = null, ty = null;
    try {
      var bt = b.modeObj && b.modeObj.boat;
      if (bt && isFinite(bt.x) && isFinite(bt.y)) { tx = bt.x; ty = bt.y; }
    } catch (e) { }
    if (tx == null) {
      var n = 0, sx = 0, sy = 0;
      (b.ops || []).forEach(function (o) { if (!o.dead) { sx += o.x + .5; sy += o.y + .5; n++; } });
      if (n) { tx = sx / n; ty = sy / n; } else { tx = b.W / 2; ty = b.H / 2; }
    }
    var k = (dt > 0.0001) ? (1 - Math.exp(-dt / FOLLOW_TAU)) : 1;
    if (this._fx == null) { this._fx = tx; this._fy = ty; }
    else { this._fx += (tx - this._fx) * k; this._fy += (ty - this._fy) * k; }
    this.cam.followTo(this._fx, this._fy);
    this._followAt = [this._fx, this._fy, tx, ty];
  };
  /** 统一入口：按当前模式设定相机（setBattle / setFit / setDist 都走它） */
  Renderer.prototype.setupCam = function () {
    if (!this.b) return this;
    if (this.followBoat()) {
      this.camMode = 'follow';
      this.cam.setup(this.b.W, this.b.H, this.camArea(), { mode: 'fixed', dist: 1 });
      this.cam.setFollowSpan(this.followSpan());
      this._fx = null; this._fy = null;
      /* T 取「相机目标点」所在格的屏上格宽（跟随模式下地图中心可能在视野外，
         用它算出来的 T 会失真；HUD/提示条的字号全按它走） */
      this.T = this.cam.tileSizeAt(this.cam.px + this.b.W / 2, this.cam.py + this.b.H / 2, 0);
      this._tex = null;
      return this;
    }
    /* 堡垒：独立取景（见 updateFortress 的注释）。?fit=1 / ?fixed=1 仍然优先，
       方便和旧口径拍 A/B。 */
    if (this.isFortress() && this.camMode === 'auto') {
      this.camMode = 'fortress';
      this.cam.setup(this.b.W, this.b.H, this.camArea(), { mode: 'fixed', dist: 1 });
      this.cam.setFollowSpan(this.fortressSpan());
      this._fx = null; this._fy = null; this._follow = null;
      this.T = this.cam.tileSizeAt(this.cam.px + this.b.W / 2, this.cam.py + this.b.H / 2, 0);
      this._order = null; this._tex = null;
      return this;
    }
    this.cam.setup(this.b.W, this.b.H, this.camArea(), {
      mode: this.camMode, margin: this.marginK, dist: this.distK,
      pad: (this.camMode === 'ladder') ? null : this.hudPad(),
      extra: (this.camMode === 'auto') ? this.markerExtraPts(this.b) : null
    });
    this.T = this.cam.tileSizeAt(this.b.W / 2, this.b.H / 2, 0);
    this._order = null; this._tex = null;
    return this;
  };

  Renderer.prototype.setBattle = function (b) {
    this.b = b;
    this.forceFull = /[?&]full=1/.test(location.search);
    /* ?simple=1：调试/对照用 —— 强制走简易地图（降级路径的截图与断言） */
    this.forceSimpleMap = /[?&]simple=1/.test(location.search);
    /* 换关：降级状态重新判定（'loading' 起步，允许一次进化或一次退化） */
    this._mapPlan = null; this._mapWhy = ''; this._mapT0 = 0;
    this._planUsed = null; this._lastPaint = null;
    this._unitFail = {};
    this.setArea();
    this.setupCam();
    this.applyPanQuery();         // 调试/截图：?pan=gx,gy 直接指定平移目标格
    this._bmp = {};               // 换关：地块位图缓存作废（换图集也走这里）
    this._cliffBmp = null;
    this._planeCells = 0;
    this._missTries = 0;
  };

  /* ---------------- 取景 / 平移 / 距离：对外接口（battle-screen 与探针都走这里） ---------------- */
  /** 运行期切换取景（AB 对照、出问题兜底）：
      'auto'（默认，整图自动取景）/ 'ladder'（86 轮逐档）/ 'fixed'（官方固定机位）。
      为了兼容旧调用：setFit(true) = ladder、setFit(false) = auto。 */
  Renderer.prototype.setFit = function (on) {
    this.camMode = (on === 'ladder' || on === 'fixed' || on === 'auto') ? on : (on ? 'ladder' : 'auto');
    this.fitMode = (this.camMode === 'ladder');
    this.setArea();
    this.setupCam();
    this.applyPanQuery();
    return this;
  };
  /** 距离倍率：auto 模式 = 在自动取景之上再拉远（1~3）；其余模式 = 官方机位的倍率 */
  Renderer.prototype.setDist = function (k) {
    this.distK = (this.camMode === 'auto') ? k : w.BProj.clampDist(k);
    if (this.b) {
      this.cam.setDist(this.distK);
      this.T = this.cam.tileSizeAt(this.b.W / 2, this.b.H / 2, 0);
      this._order = null; this._tex = null;
    }
    return this.distK;
  };
  /** ?pan=gx,gy：把相机目标点放到该格中心（截图探针用，等价于「拖到那里」） */
  Renderer.prototype.applyPanQuery = function () {
    var m = /[?&]pan=(-?[\d.]+),(-?[\d.]+)/.exec(location.search);
    if (!m) return false;
    var gx = parseFloat(m[1]), gy = parseFloat(m[2]);
    if (!isFinite(gx) || !isFinite(gy)) return false;
    this.cam.panTo(gx + 0.5 - this.cam.W / 2, gy + 0.5 - this.cam.H / 2);
    return true;
  };
  Renderer.prototype.panTo = function (x, y) { this.cam.panTo(x, y); this._tex = null; return this; };
  Renderer.prototype.panBy = function (dx, dy) { this.cam.panBy(dx, dy); this._tex = null; return this; };
  Renderer.prototype.recenter = function () { this.cam.recenter(); this._tex = null; return this; };
  Renderer.prototype.panLimit = function () { return this.cam.panLimit(); };
  /** 探针用：一眼看清当前取景状态 */
  Renderer.prototype.camInfo = function () {
    var c = this.cam;
    return {
      mode: c.mode, fit: (c.mode === 'ladder'), margin: c.margin, zoomK: c.zoomK, fitDist: c.fitDist,
      vy: c.vy, vz: c.vz, px: c.px, py: c.py, dist: c.dist,
      rect: [c.rect.x, c.rect.y, c.rect.w, c.rect.h],
      pad: [c.pad.t, c.pad.b, c.pad.l, c.pad.r],
      rung: (function () { var L = w.BProj.VIEW_LADDER; for (var i = 0; i < L.length; i++) if (Math.abs(L[i][0] * c.dist - c.vy) < 1e-6) return i; return -1; })(),
      tile: c.tileSizeAt(c.px + c.W / 2, c.py + c.H / 2, 0),
      centered: c.isCentered(), limit: c.panLimit(),
      frame: this.frameInfo()
    };
  };
  /* 取景实测（探针/文档口径，**唯一**一处算「留白」）：
       map    —— 地图（0/1 两档）的屏幕包围盒
       content—— 地图 + 全部标记盒（含盒顶）的屏幕包围盒
       m*     —— 相对整块画布的四周留白（比例）；min = 四条里最小的那条
       inCanvas —— 内容是否完全落在画布内
     48 关断言读的就是它。 */
  Renderer.prototype.frameInfo = function () {
    var c = this.cam, b = this.b;
    if (!b) return null;
    var pads = this.hudPad();
    var oldPad = c.pad, oldExtra = c.extra;
    c.pad = { t: 0, b: 0, l: 0, r: 0 }; c.extra = null;
    var mb = c.bbox();
    c.extra = this.markerExtraPts(b);
    var cb = c.bbox();
    c.pad = oldPad; c.extra = oldExtra;
    if (!mb || !cb) return { ok: false, why: 'bbox behind camera' };
    var rx = c.rect.x, ry = c.rect.y;
    var cvW = this.cv.width, cvH = this.cv.height;
    var map = {
      left: (rx + mb[0]) / cvW, right: (cvW - rx - mb[2]) / cvW,
      top: (ry + mb[1]) / cvH, bottom: (cvH - ry - mb[3]) / cvH
    };
    map.min = Math.min(map.left, map.right, map.top, map.bottom);
    var con = {
      left: (rx + cb[0]) / cvW, right: (cvW - rx - cb[2]) / cvW,
      top: (ry + cb[1]) / cvH, bottom: (cvH - ry - cb[3]) / cvH
    };
    con.min = Math.min(con.left, con.right, con.top, con.bottom);
    map.inCanvas = (rx + mb[0] >= -0.5 && rx + mb[2] <= cvW + 0.5 && ry + mb[1] >= -0.5 && ry + mb[3] <= cvH + 0.5);
    con.inCanvas = (rx + cb[0] >= -0.5 && rx + cb[2] <= cvW + 0.5 && ry + cb[1] >= -0.5 && ry + cb[3] <= cvH + 0.5);
    map.bbox = mb; con.bbox = cb;
    return {
      ok: true, W: b.W, H: b.H, canvas: [cvW, cvH], pad: pads,
      margin: c.margin, mode: c.mode, dist: c.dist, tile: c.tileSizeAt(b.W / 2, b.H / 2, 0),
      map: map, content: con, markers: (c.extra || []).length
    };
  };
  /** 该格在屏幕上的像素尺寸（透视：越近越大） */
  Renderer.prototype.tileSize = function (gx, gy, level) {
    return this.cam.tileSizeAt(gx, gy, level || 0);
  };
  Renderer.prototype.proj = function (gx, gy, gz) {
    // 第三个参数是**高度档**（0 地面 / 1 高台），不是像素偏移
    return this.cam.project(gx, gy, gz ? 1 : 0);
  };
  /* 屏幕像素 → 格坐标。
     高台（level 1）在画面上会**遮住它身后的地面格**，所以两档都要解一遍：
     先按 level 1 解，如果这个点真的落在「该高台格的四边形」里、而且那一格确实是高台，就用它；
     否则退回 level 0。原来只解 level 0 —— 高台上的像素会反投影到隔壁地面格（IG-1 实测偏约 20px，
     表现为「点高台却部署到旁边地面」）。 */
  Renderer.prototype.inTileQuad = function (tx, ty, lv, px, py) {
    var q = this.tileQuad(tx, ty, lv), s = 0;
    for (var i = 0; i < 4; i++) {
      var a = q[i], b = q[(i + 1) % 4];
      var c = (b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0]);
      if (c === 0) continue;
      var sg = c > 0 ? 1 : -1;
      if (s === 0) s = sg; else if (sg !== s) return false;
    }
    return true;
  };
  Renderer.prototype.unproj = function (px, py) {
    var hi = this.cam.unproject(px, py, 1);
    if (hi) {
      var hx = Math.floor(hi[0]), hy = Math.floor(hi[1]);
      if (this.heightAt(hx, hy) === 1 && this.inTileQuad(hx, hy, 1, px, py)) return [hx, hy];
    }
    var g = this.cam.unproject(px, py, 0);
    return g || [0, 0];
  };
  /** 一格的四角（近左/近右/远右/远左） */
  Renderer.prototype.tileQuad = function (x, y, level) {
    return this.cam.tileQuad(x, y, level || 0);
  };
  /** 兼容旧接口：返回该格外接矩形 [x,y,w,h] */
  Renderer.prototype.tileRect = function (x, y, level) {
    var q = this.tileQuad(x, y, level);
    var minx = Math.min(q[0][0], q[1][0], q[2][0], q[3][0]);
    var maxx = Math.max(q[0][0], q[1][0], q[2][0], q[3][0]);
    var miny = Math.min(q[0][1], q[1][1], q[2][1], q[3][1]);
    var maxy = Math.max(q[0][1], q[1][1], q[2][1], q[3][1]);
    return [minx, miny, maxx - minx, maxy - miny];
  };
  /** 该格的高度档（0 地面 / 1 高台） */
  Renderer.prototype.heightAt = function (x, y) {
    var b = this.b; if (!b) return 0;
    var c = (b.grid[y] || [])[x]; if (!c) return 0;
    return c[1] ? 1 : 0;
  };


  /* ---------------- 绘制 ---------------- */
  /* ---------------- 绘制 ---------------- */
  /* HUD 安全区依赖画布的 **CSS 盒子**，而 Renderer 构造 / setBattle 时画布可能还没布局
     （那时 getBoundingClientRect 拿到 0×0，安全区按 1:1 算，偏小）。
     每 15 帧检查一次，一旦测出来的安全区变了就重新取景 —— 只会在布局就绪那一帧重算一次。 */
  Renderer.prototype.syncCamPad = function () {
    if (this.camMode !== 'auto' || !this.b) return;
    this._padTick = (this._padTick || 0) + 1;
    if (this._padTick % 15 !== 1) return;
    var p = this.hudPad(), q = this.cam.pad;
    if (!q || q.t !== p.t || q.b !== p.b || q.l !== p.l || q.r !== p.r) this.setupCam();
  };
  Renderer.prototype.draw = function (dt) {
    var b = this.b, ctx = this.ctx;
    this.syncCamPad();
    // 自适应画质：Spine 小人最吃性能；帧率低时减少同屏小人数量（其余回退成图标），
    // 避免低配机 / 软件渲染下主循环被拖慢（表现为「战斗时间比现实慢」）。
    if (dt > 0.001) {
      var fps = 1 / dt;
      this._fps = this._fps ? (this._fps * 0.88 + fps * 0.12) : fps;
      this._spineCap = this._fps < 13 ? 4 : (this._fps < 22 ? 9 : 18);
      if (this.forceFull) this._spineCap = 64;      // ?full=1：调试用，不降级
    }
    this._t = (this._t || 0) + (dt > 0 ? dt : 0);   // 地块特效闪烁用的连续时钟
    ctx.clearRect(0, 0, this.cv.width, this.cv.height);
    if (!b) return;
    /* 漂航：先把相机推到漂流艇附近，再画地面（地面层缓存键里带平移，会跟着重建）。
       modeObj 若在 setBattle 之后才挂上（引擎初始化顺序），这里补一次切换。 */
    if (this.camMode === 'follow') this.updateFollow(b, dt > 0.0001 ? dt : 1 / 60);
    else if (this.camMode === 'fortress') this.updateFortress(b, dt > 0.0001 ? dt : 1 / 60);
    else if (this.followBoat()) { this.setupCam(); this.updateFollow(b, 1 / 60); }
    this.drawGround(ctx, b);
    this.drawMap(ctx, b);
    this.drawDecor(ctx, b);
    this.drawGoals(ctx, b);
    this.drawDevices(ctx, b);
    this.drawTowers(ctx, b);
    this.drawEscorts(ctx, b);
    this.drawEntities(ctx, b, dt);
    // 战斗特效：消费引擎发来的事件，然后统一绘制
    if (w.BFX) {
      var q = b.drainFx ? b.drainFx() : [];
      for (var qi = 0; qi < q.length; qi++) {
        var e = q[qi];
        w.BFX.add(e.kind, e.gx, e.gy, Object.assign({ lvl: this.heightAt(Math.round(e.gx), Math.round(e.gy)) }, e.opt || {}));
      }
      w.BFX.update(dt);
      w.BFX.draw(ctx, this);
    }
    if (b.drawMode) b.drawMode(ctx, this);
    this.drawOverlay(ctx, b);
    if (this.showGrid) this.drawDebugGrid(ctx, b);
  };

  /* 底图底色：**照抄参考项目 style.js COLORS**（bgTop #0b0f0e / bgMid #131a18 / bgBottom #07090a）
     —— 原来是偏蓝的自配色 #14171c→#1b1f26→#101318，就是用户说的「底图很丑」的那块。
     参考项目的底色是**偏绿的墨色**，配合它铺的混凝土底板与雾，远处自然沉下去。 */
  function groundGradient(ctx, W, H) {
    var old = oldArt();
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, old ? OLD_TOP : BG_TOP);
    g.addColorStop(.5, old ? OLD_MID : BG_MID);
    g.addColorStop(1, old ? OLD_BOTTOM : BG_BOTTOM);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }

  /* --------------------------------------------------------------------------
     地面：**逐格官方地块贴图**（第八十六轮重做）
       · 每格一个四边形 → 拆两个三角形做仿射映射（Canvas2D 只有仿射、没有透视纹理映射；
         格距 ~120px 时两三角形近似的内部误差 < 1px，且**格边完全共点** → 邻格无缝隙/无重叠）
       · 每格的贴图子矩形按 tileKey 从官方地块图集里取（data/tile-atlas.json）
       · 高台（heightType=1）先画南/东/西三面侧壁再画顶面；顶面按横向连通性选砖（左端/中段/右端）
       · 可见剔除：四角投影包围盒与画布不相交就跳过（40×40 图从 1600 格降到几百格）
       · 相机没变时复用上一次的离屏地面层（每帧只 1 次 blit）；拖动/缩放时逐格重建
     -------------------------------------------------------------------------- */
  function nowMs() { return (w.performance && w.performance.now) ? w.performance.now() : Date.now(); }
  /* 把源三角形 (s0,s1,s2) 仿射映射到目标三角形 (d0,d1,d2) 后绘制贴图 */
  function triAffine(ctx, img, s0, s1, s2, d0, d1, d2) {
    var x0 = s0[0], y0 = s0[1], x1 = s1[0], y1 = s1[1], x2 = s2[0], y2 = s2[1];
    var det = x0 * (y1 - y2) - x1 * (y0 - y2) + x2 * (y0 - y1);
    if (Math.abs(det) < 1e-9) return;
    var a = (d0[0] * (y1 - y2) - d1[0] * (y0 - y2) + d2[0] * (y0 - y1)) / det;
    var b = (d0[1] * (y1 - y2) - d1[1] * (y0 - y2) + d2[1] * (y0 - y1)) / det;
    var c = -(d0[0] * (x1 - x2) - d1[0] * (x0 - x2) + d2[0] * (x0 - x1)) / det;
    var d = -(d0[1] * (x1 - x2) - d1[1] * (x0 - x2) + d2[1] * (x0 - x1)) / det;
    var e = (d0[0] * (x1 * y2 - x2 * y1) - d1[0] * (x0 * y2 - x2 * y0) + d2[0] * (x0 * y1 - x1 * y0)) / det;
    var f = (d0[1] * (x1 * y2 - x2 * y1) - d1[1] * (x0 * y2 - x2 * y0) + d2[1] * (x0 * y1 - x1 * y0)) / det;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(d0[0], d0[1]); ctx.lineTo(d1[0], d1[1]); ctx.lineTo(d2[0], d2[1]);
    ctx.closePath(); ctx.clip();
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }
  /* 目标三角形沿重心方向外扩 k 像素：消掉两个三角形之间的发丝缝 */
  function growTri(p, k) {
    var cx = (p[0][0] + p[1][0] + p[2][0]) / 3, cy = (p[0][1] + p[1][1] + p[2][1]) / 3;
    return p.map(function (q) {
      var dx = q[0] - cx, dy = q[1] - cy, L = Math.sqrt(dx * dx + dy * dy) || 1;
      return [q[0] + dx / L * k, q[1] + dy / L * k];
    });
  }
  /* 一格宽度外的发丝缝补偿：外扩 0.45px（相邻格共享顶点，外扩只会互相压住，不会留缝也不会错位） */
  var SEAM = 0.45;

  /** 一个四边形（近左/近右/远右/远左）贴一整张位图 */
  function texQuad(ctx, bmp, q, alpha) {
    var W = bmp.width, H = bmp.height;
    var A = growTri([q[0], q[1], q[2]], SEAM);
    var B = growTri([q[0], q[2], q[3]], SEAM);
    var pa = ctx.globalAlpha;
    if (alpha != null && alpha < 1) ctx.globalAlpha = pa * alpha;
    triAffine(ctx, bmp, [0, 0], [W, 0], [W, H], A[0], A[1], A[2]);
    triAffine(ctx, bmp, [0, 0], [W, H], [0, H], B[0], B[1], B[2]);
    if (alpha != null && alpha < 1) ctx.globalAlpha = pa;
  }

  /* ---------------- 地块位图（按 源名|矩形|着色|镜像 缓存） ---------------- */
  function atlasSrcReady(t, name) {
    var s = t.sources[name];
    if (!s) return null;
    var im = w.BRender.img(s.path);
    return (im && im._ok) ? im : null;
  }
  function bakeBmp(t, name, rect, tint, flip) {
    var im = atlasSrcReady(t, name);
    if (!im) return null;
    var w0 = rect[2], h0 = rect[3];
    var cv = document.createElement('canvas');
    cv.width = w0; cv.height = h0;
    var c = cv.getContext('2d');
    function put(fl) {
      c.save();
      if (fl) { c.translate(w0, 0); c.scale(-1, 1); }
      c.drawImage(im, rect[0], rect[1], w0, h0, 0, 0, w0, h0);
      c.restore();
    }
    put(flip);
    if (tint) {
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = tint; c.fillRect(0, 0, w0, h0);
      c.globalCompositeOperation = 'destination-in';
      put(flip);
      c.globalCompositeOperation = 'source-over';
    }
    return cv;
  }
  /** 取（必要时烘焙）一张地块位图；贴图还没下载完返回 null */
  Renderer.prototype.bmpOf = function (name, rect, tint, flip) {
    var key = name + '|' + rect[0] + ',' + rect[1] + ',' + rect[2] + ',' + rect[3] + '|' + (tint || '') + '|' + (flip ? 1 : 0);
    var hit = this._bmp[key];
    if (hit) return hit === 1 ? null : hit;
    if (!ATLAS) return null;
    var bmp = bakeBmp(ATLAS, name, rect, tint, flip);
    if (!bmp) return null;
    this._bmp[key] = bmp;
    return bmp;
  };

  /** **单个源图**的就绪状态：'ready' | 'loading'（还没下完）| 'dead'（404/解码失败） */
  function srcState(t, name) {
    var s = t && t.sources && t.sources[name];
    if (!s) return 'dead';
    var im = w.BRender.img(s.path);
    if (!im) return 'dead';
    if (!im.complete) return 'loading';
    return im._ok ? 'ready' : 'dead';
  }

  /* 高台键集合：连通性选砖用（与 build_tileatlas.js 的 wallConn 对应） */
  var WALL_KEYS = { wall: 1, wooden_wall: 1, sleep_wall: 1 };

  /** 高台顶面矩形：按横向连通性（左端 / 中段 / 右端 / 独立单片）选 */
  Renderer.prototype.wallRect = function (x, y, key) {
    if (!ATLAS || !ATLAS.wallConn) return null;
    var wc = resolveTheme(ATLAS, this.b && this.b.L && this.b.L.id).wallConn;
    if (!wc) return null;
    var b = this.b;
    function isWall(px, py) {
      var c = (b.grid[py] || [])[px];
      return !!(c && WALL_KEYS[c[0]]);
    }
    var L = x > 0 && isWall(x - 1, y), R = x < b.W - 1 && isWall(x + 1, y);
    if (L && R) return { rect: wc.mid, flip: false };
    if (L) return { rect: wc.right, flip: !!wc.rightFlip };
    if (R) return { rect: wc.left, flip: false };
    return { rect: wc.single, flip: false };
  };

  /** 该格用的贴图信息 → { img, rect, tint, flip } 或 null（null = 走纯色回落） */
  Renderer.prototype.tileSpec = function (x, y) {
    var b = this.b;
    if (!ATLAS || ATLAS_ERR) return null;
    var c = (b.grid[y] || [])[x];
    if (!c) return null;
    var key = c[0], lv = c[1] ? 1 : 0;
    if (ATLAS.notDrawn && ATLAS.notDrawn.indexOf(key) >= 0) return null;
    var st = resolveTheme(ATLAS, b.L && b.L.id).tiles[key];
    if (!st) return null;
    if (lv === 1 && WALL_KEYS[key]) {
      var wr = this.wallRect(x, y, key);
      if (wr) return { img: st.s, rect: wr.rect, tint: st.tint || null, flip: wr.flip };
    }
    var v = st.v[(hash2(x, y) % st.v.length)];
    return { img: st.s, rect: v, tint: st.tint || null, flip: false };
  };
  function hash2(x, y) { return ((x * 73856093) ^ (y * 19349663)) >>> 0; }

  /** 地面层缓存 key：关卡 / 画布 / 相机（含平移与距离）一变就重建 */
  Renderer.prototype.groundKey = function (b) {
    var c = this.cam;
    return (b.L && b.L.id) + '|' + b.W + 'x' + b.H + '|' + this.cv.width + 'x' + this.cv.height +
           '|' + c.vy.toFixed(4) + ',' + c.vz.toFixed(4) + '|' + c.px.toFixed(4) + ',' + c.py.toFixed(4);
  };

  /* 第五轮B线 · 透视炸开判定（跟随相机放大到 ~137px/格以后才暴露出来的老问题）
     贴着相机平面的格子（角点 w→0）投影会被放大几十倍：**一个格子的四边形就能盖满整块画布**。
     实测：障碍漂航 span=14 时整张地面层被一个炸开的格子涂成 (25,25,25) 纯色，海面全黑。
     判据两条，都只看已经算出来的屏幕四边形：
       · 四角必须都在相机前方（w > 0.05）—— 原来只检查格心，格心的 w 够大但角点已经翻过去了；
       · 投影包围盒不能超过画布的 3 倍（正常一格最多 ~140px，3 倍画布 = 5760px 只可能是炸开）。 */
  function quadBlown(q, W, H) {
    var minx = q[0][0], maxx = q[0][0], miny = q[0][1], maxy = q[0][1];
    for (var i = 1; i < 4; i++) {
      var px = q[i][0], py = q[i][1];
      if (!(px === px) || !(py === py)) return true;          // NaN
      if (px < minx) minx = px; else if (px > maxx) maxx = px;
      if (py < miny) miny = py; else if (py > maxy) maxy = py;
    }
    return (maxx - minx > W * 3) || (maxy - miny > H * 3);
  }
  /** 相机取景范围内、投影包围盒与画布相交的格（远 → 近排序，供画家算法用） */
  Renderer.prototype.visibleTiles = function (b) {
    var W = this.cv.width, H = this.cv.height, M = 24;
    var self = this, out = [], skipped = 0, blown = 0;
    for (var y = 0; y < b.H; y++) {
      for (var x = 0; x < b.W; x++) {
        var c = (b.grid[y] || [])[x];
        if (!c) continue;
        var lv = c[1] ? 1 : 0;
        if (self.cam.viewW(x + 0.5, y + 0.5, lv) <= 0.05) { skipped++; continue; }
        if (!(self.cam.viewW(x, y, lv) > 0.05 && self.cam.viewW(x + 1, y, lv) > 0.05 &&
              self.cam.viewW(x, y + 1, lv) > 0.05 && self.cam.viewW(x + 1, y + 1, lv) > 0.05)) { blown++; continue; }
        var q = self.tileQuad(x, y, lv);
        var minx = q[0][0], maxx = q[0][0], miny = q[0][1], maxy = q[0][1];
        for (var i = 1; i < 4; i++) {
          if (q[i][0] < minx) minx = q[i][0]; else if (q[i][0] > maxx) maxx = q[i][0];
          if (q[i][1] < miny) miny = q[i][1]; else if (q[i][1] > maxy) maxy = q[i][1];
        }
        if (quadBlown(q, W, H)) { blown++; continue; }
        if (maxx < -M || minx > W + M || maxy < -M || miny > H + M) { skipped++; continue; }
        out.push({ x: x, y: y, lv: lv, key: c[0], d: self.cam.depth(x + 0.5, y + 0.5, lv), q: q });
      }
    }
    out.sort(function (p, r) { return r.d - p.d; });     // 远的先画
    this._groundSkipped = skipped;
    this._groundBlown = blown;
    return out;
  };

  /** 画一格的侧壁（南 / 东 / 西三面；北面永远背对相机不画） */
  function drawTileSides(ctx, self, b, t, bmp) {
    var x = t.x, y = t.y;
    var base = self.tileQuad(x, y, 0);
    function nLv(dx, dy) {
      var c = (b.grid[y + dy] || [])[x + dx];
      return (c && c[1]) ? 1 : 0;
    }
    var faces = [
      { dir: 'S', dx: 0, dy: -1, i0: 0, i1: 1, shade: 0.86 },
      { dir: 'E', dx: 1, dy: 0, i0: 1, i1: 2, shade: 0.66 },
      { dir: 'W', dx: -1, dy: 0, i0: 0, i1: 3, shade: 0.66 }
    ];
    for (var f = 0; f < faces.length; f++) {
      var F = faces[f];
      if (nLv(F.dx, F.dy) >= t.lv) continue;             // 邻格同高或更高：没有露出来的侧壁
      var q = t.q, bs = base;
      var pts = [q[F.i0], q[F.i1], bs[F.i1], bs[F.i0]];
      if (bmp) texQuad(ctx, bmp, pts, null);
      else {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]); ctx.lineTo(pts[1][0], pts[1][1]);
        ctx.lineTo(pts[2][0], pts[2][1]); ctx.lineTo(pts[3][0], pts[3][1]);
        ctx.closePath();
        ctx.fillStyle = 'rgba(20,23,28,' + (F.shade > 0.7 ? 0.92 : 0.86) + ')';
        ctx.fill();
      }
      /* 侧壁不贴图时加一道暗压，贴图时靠贴图自身的明暗 */
      if (!bmp) { ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 1; ctx.stroke(); }
    }
  }

  /** 该格是不是「画出来的地块」（不在表里 / 在 notDrawn 里 → 不算，就是岛的边界） */
  function isDrawnCell(b, x, y) {
    if (x < 0 || y < 0 || x >= b.W || y >= b.H) return false;
    var c = (b.grid[y] || [])[x];
    if (!c) return false;
    if (ATLAS && ATLAS.notDrawn && ATLAS.notDrawn.indexOf(c[0]) >= 0) return false;
    return true;
  }
  /* z = −CLIFF_DEPTH 世界单位 → 相机「高度档」：cam.project 的第三参 level 满足 z = −HEIGHT_UNIT·level。
     BUG（已修）：这里原来写的是 level = +CLIFF_DEPTH/HEIGHT_UNIT，注释还把正负说反了。
     实测（projection.js 真实矩阵）：level=+1.55 → sy 更**小**（画到地平面之上），level=−1.55 → sy 更大（往下沉）。
     而 paintBackdrop 的岛下底板用的是 −CLIFF_DEPTH/HEIGHT_UNIT（往下）。原来的正号让崖面浮在地板之上、
     与底板差 1.24 格（≈110px），注释里"往下沉 CLIFF_DEPTH 接到岛下底板"永远不成立。 */
  var CLIFF_LEVEL = -CLIFF_DEPTH / 0.4;
  /** 岛缘崖面（**照抄参考 tiles.js buildTileQuads 的 'cliff' 面**）：
      往没画格的方向，从 z=0 的地平面再往下沉 CLIFF_DEPTH，接到岛下底板上。
      返回新增的三角形数（地面层统计用）。 */
  function drawIslandCliff(ctx, self, b, t, bmp) {
    var base = self.tileQuad(t.x, t.y, 0);
    var zl = -CLIFF_DEPTH / w.BProj.HEIGHT_UNIT;
    var deep = [
      self.cam.project(t.x, t.y, zl), self.cam.project(t.x + 1, t.y, zl),
      self.cam.project(t.x + 1, t.y + 1, zl), self.cam.project(t.x, t.y + 1, zl)
    ];
    /* 第 107 轮：侧壁加深（南 0.90→0.84、东/西 0.62→0.52）—— 高台块"厚度感"，参考 3D 棋盘侧面明显暗于顶面 */
    var faces = [
      { dx: 0, dy: -1, i0: 0, i1: 1, shade: 0.84 },
      { dx: 1, dy: 0, i0: 1, i1: 2, shade: 0.52 },
      { dx: -1, dy: 0, i0: 0, i1: 3, shade: 0.52 }
    ];
    var n = 0;
    for (var f = 0; f < 3; f++) {
      var F = faces[f];
      if (isDrawnCell(b, t.x + F.dx, t.y + F.dy)) continue;
      var pts = [base[F.i0], base[F.i1], deep[F.i1], deep[F.i0]];
      if (bmp) texQuad(ctx, bmp, pts, null);
      else { path(ctx, pts); ctx.fillStyle = 'rgba(17,20,19,.94)'; ctx.fill(); }
      if (F.shade < 0.999) { path(ctx, pts); ctx.fillStyle = 'rgba(0,0,0,' + (1 - F.shade).toFixed(3) + ')'; ctx.fill(); }
      n++;
    }
    return n * 2;
  }

  /** 把可见格逐格画进 ctx（地面层）
      simple = true（简易地图）时**一张贴图都不铺**：只画纯色地块 + 纯色崖面 + 淡格线。
      注意无论 simple 与否都会走一遍 tileSpec/bmpOf —— 这样 miss/loading 的口径不变，
      「什么时候算就绪」还是同一套统计（探针与降级判定读的都是它）。 */
  Renderer.prototype.paintTiles = function (ctx, b, list, simple) {
    var self = this, tiles = 0, tris = 0, miss = 0, loading = 0;
    var solid = {};
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var spec = self.tileSpec(t.x, t.y);
      var bmp = null;
      if (spec) bmp = self.bmpOf(spec.img, spec.rect, spec.tint, spec.flip);
      if (!simple && t.lv === 1 && TILE_STYLE[t.key] !== null) {
        var sideBmp = null;
        var st = ATLAS && resolveTheme(ATLAS, b.L && b.L.id).tiles[t.key];
        if (st && st.side) sideBmp = self.bmpOf(st.sideS || st.s, st.side, null, false);
        drawTileSides(ctx, self, b, t, sideBmp);
      }
      /* 岛缘崖面（**照抄参考 tiles.js buildTileQuads 的 'cliff'**）：
         某方向没有已画邻格 → 从地平面 z=0 往下再画 0.62 格（−CLIFF_DEPTH），
         让整块地图真的「立」在底板上，而不是浮在暗色渐变上。 */
      /* 第 108 轮：forbidden / 洞 等边界格不画崖面 —— 否则崖面把边界行盖成黑边（用户口径：上下行最不明显最杂乱） */
      if (!oldArt() && !simple && TILE_STYLE[t.key] !== null) tris += drawIslandCliff(ctx, self, b, t, self._cliffBmp);
      if (!bmp && spec) { miss++; if (srcState(ATLAS, spec.img) === 'loading') loading++; }
      if (bmp && !simple) {
        texQuad(ctx, bmp, t.q, null); tris += 2;
        /* 第 107 轮：地面格叠 7% 暗（烘焙进离屏层，只在重建时画一次）。
           反衬高台（顶面另提亮 15%），大图上高地一眼可分。 */
        if (t.lv === 0) { path(ctx, t.q); ctx.fillStyle = 'rgba(0,0,0,.07)'; ctx.fill(); }
      }
      else {
        var stl = TILE_STYLE[t.key];
        if (stl === null) {
          /* 第 108 轮：forbidden/洞 由 drawMap 逐帧画斜纹带（edgeBand），这里只计格数 */
          tiles++;
          continue;
        }
        var use = stl || TILE_FALLBACK;
        var fill = t.lv === 1 ? use[0] : mix(use[1], 1);
        ctx.fillStyle = solid[fill] || (solid[fill] = fill);
        path(ctx, t.q); ctx.fill();
      }
      tiles++;
    }
    return { tiles: tiles, tris: tris, miss: miss, loading: loading };
  }

  /* --------------------------------------------------------------------------
     第五轮B线 · 高台落影（增量精修，不改风格）
     参考项目的棋盘是 3D 网格，高台块的"立体感"有一半来自真实阴影；
     本作是 2D 贴图，高台只有侧面暗面 + 顶面提亮，块体看着仍然有点"贴"在地面上。
     这里在高台块朝**低地**的南/东/西三面、于地面上再铺一条 0.34 格的渐变暗带
     （靠方块一侧最深 .34、向外淡出到 0）。只落在 lv=0 的邻格上，邻格也是高台就不画
     （否则会把别的高台顶面压暗，"高台一眼可分"反而变差）。
     烘焙进离屏地面层 → 每帧零成本。可用 ?hlshadow=0 关掉做 A/B。
     -------------------------------------------------------------------------- */
  var HL_SHADOW = 0.34;
  function hlShadowOn() {
    if (w.BRender.__hlShadow != null) return !!w.BRender.__hlShadow;
    return !/[?&]hlshadow=0/.test(location.search);
  }
  function paintHighlandShadow(ctx, self, b, list) {
    if (!hlShadowOn()) return 0;
    var n = 0;
    /* 三个可见方向：南（近侧，朝相机）/ 东 / 西；北面永远背对相机 */
    var DIRS = [
      { dx: 0, dy: -1, a: [0, 0], b: [1, 0], ao: [0, -HL_SHADOW], bo: [1, -HL_SHADOW] },
      { dx: 1, dy: 0, a: [1, 0], b: [1, 1], ao: [1 + HL_SHADOW, 0], bo: [1 + HL_SHADOW, 1] },
      { dx: -1, dy: 0, a: [0, 0], b: [0, 1], ao: [-HL_SHADOW, 0], bo: [-HL_SHADOW, 1] }
    ];
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      if (t.lv !== 1) continue;
      if (TILE_STYLE[t.key] === null) continue;
      for (var k = 0; k < 3; k++) {
        var D = DIRS[k];
        var c = (b.grid[t.y + D.dy] || [])[t.x + D.dx];
        if (!c || c[1]) continue;                        // 图外 / 邻格也是高台
        if (TILE_STYLE[c[0]] === null) continue;         // 邻格是边界/洞：不铺
        var pa = self.cam.project(t.x + D.a[0], t.y + D.a[1], 0);
        var pb = self.cam.project(t.x + D.b[0], t.y + D.b[1], 0);
        var pc = self.cam.project(t.x + D.bo[0], t.y + D.bo[1], 0);
        var pd = self.cam.project(t.x + D.ao[0], t.y + D.ao[1], 0);
        var mx = (pa[0] + pb[0]) / 2, my = (pa[1] + pb[1]) / 2;
        var nx = (pc[0] + pd[0]) / 2, ny = (pc[1] + pd[1]) / 2;
        var g = ctx.createLinearGradient(mx, my, nx, ny);
        g.addColorStop(0, 'rgba(0,0,0,.34)');
        g.addColorStop(0.55, 'rgba(0,0,0,.14)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        markPath(ctx, [pa, pb, pc, pd]);
        ctx.fill();
        n++;
      }
    }
    return n;
  }

  /* --------------------------------------------------------------------------
     岛下底板平面（**照抄参考项目 tiles.js buildPlaneQuads**）
       · z = −CLIFF_DEPTH（地面往下 0.62 格），每格一个四边形
       · 贴图每 PLANE_REPEAT 格重复一次（整数切图，避免半像素接缝）
       · 逐格 shade = PLANE_SHADE · occl(到最近已画格的盒距离)，再叠雾与聚光灯
       · 只画「四角反投影落在画布附近」的格（视锥剔除）
     与参考的唯一差别：参考的 occl 对**每个顶点**遍历全部已画格（O(顶点×格)），
     这里改用两遍 chamfer 距离变换先把「到最近已画格的盒距离」算成一张场（O(格)），
     再双线性采样 —— 结果同口径，重建耗时与地图尺寸线性相关。
     -------------------------------------------------------------------------- */
  function drawnDistanceField(b) {
    var key = (b.L && b.L.id) + '|' + b.W + 'x' + b.H;
    if (RT._dfKey === key && RT._df) return RT._df;
    var M = PLANE_MARGIN, W = b.W + M * 2, H = b.H + M * 2;
    var INF = 1e9, d = new Float32Array(W * H), i, x, y;
    var nd = {};
    (ATLAS && ATLAS.notDrawn ? ATLAS.notDrawn : []).forEach(function (k) { nd[k] = 1; });
    for (i = 0; i < W * H; i++) d[i] = INF;
    for (y = 0; y < b.H; y++) {
      var row = b.grid[y] || [];
      for (x = 0; x < b.W; x++) {
        var c = row[x];
        if (!c || nd[c[0]]) continue;
        d[(y + M) * W + (x + M)] = 0;
      }
    }
    var D = 1.41421356;
    for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
      i = y * W + x; var v = d[i];
      if (x > 0 && d[i - 1] + 1 < v) v = d[i - 1] + 1;
      if (y > 0 && d[i - W] + 1 < v) v = d[i - W] + 1;
      if (x > 0 && y > 0 && d[i - W - 1] + D < v) v = d[i - W - 1] + D;
      if (x < W - 1 && y > 0 && d[i - W + 1] + D < v) v = d[i - W + 1] + D;
      d[i] = v;
    }
    for (y = H - 1; y >= 0; y--) for (x = W - 1; x >= 0; x--) {
      i = y * W + x; var v2 = d[i];
      if (x < W - 1 && d[i + 1] + 1 < v2) v2 = d[i + 1] + 1;
      if (y < H - 1 && d[i + W] + 1 < v2) v2 = d[i + W] + 1;
      if (x < W - 1 && y < H - 1 && d[i + W + 1] + D < v2) v2 = d[i + W + 1] + D;
      if (x > 0 && y < H - 1 && d[i + W - 1] + D < v2) v2 = d[i + W - 1] + D;
      d[i] = v2;
    }
    RT._dfKey = key; RT._df = { W: W, H: H, M: M, d: d };
    return RT._df;
  }
  /** 格坐标 → 到最近「已画地块」的盒距离（格）；参考里那个 max(0,|Δ|−0.5) 的等效量 */
  function planeDist(b, gx, gy) {
    var f = drawnDistanceField(b);
    if (!f) return 1e3;
    var x = Math.max(0, Math.min(f.W - 1, gx + f.M)), y = Math.max(0, Math.min(f.H - 1, gy + f.M));
    var x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    var x1 = Math.min(f.W - 1, x0 + 1), y1 = Math.min(f.H - 1, y0 + 1);
    var a = f.d[y0 * f.W + x0], bb = f.d[y0 * f.W + x1], c = f.d[y1 * f.W + x0], e = f.d[y1 * f.W + x1];
    var top = a + (bb - a) * fx, bot = c + (e - c) * fx;
    return Math.max(0, (top + (bot - top) * fy) - 0.5);
  }
  /** 底板可见格的范围（把画布四角反投影回格坐标，再外扩 PLANE_MARGIN） */
  Renderer.prototype.planeRange = function (b) {
    var W = this.cv.width, H = this.cv.height;
    var minx = 1e9, miny = 1e9, maxx = -1e9, maxy = -1e9;
    var cs = [[0, 0], [W, 0], [W, H], [0, H]];
    for (var i = 0; i < 4; i++) {
      var g = this.cam.unproject(cs[i][0], cs[i][1], 0);
      if (!g || !isFinite(g[0]) || !isFinite(g[1])) { minx = -PLANE_MARGIN; miny = -PLANE_MARGIN; maxx = b.W + PLANE_MARGIN; maxy = b.H + PLANE_MARGIN; break; }
      if (g[0] < minx) minx = g[0]; if (g[0] > maxx) maxx = g[0];
      if (g[1] < miny) miny = g[1]; if (g[1] > maxy) maxy = g[1];
    }
    return {
      x0: Math.max(-PLANE_MARGIN, Math.floor(minx - 1)), x1: Math.min(b.W + PLANE_MARGIN, Math.ceil(maxx + 1)),
      y0: Math.max(-PLANE_MARGIN, Math.floor(miny - 1)), y1: Math.min(b.H + PLANE_MARGIN, Math.ceil(maxy + 1))
    };
  };
  /* ---------------- 第五轮B线 · 底板平面剔除（纯优化，像素等价） ----------------
     paintBackdrop 的平板铺在 z = −CLIFF_DEPTH 上，**绝大多数格子随后就被地砖整块盖住**
     （地砖在 z=0，比平板更靠近相机，且不透明）。原来每格照画不误 ——
     漂航跟随相机放大到 ~107px/格时，可见范围内有 300+ 格平板，等于白画 300+ 个贴图四边形
     （实测占地面层重建耗时的一半以上，见 文档/_r5B 证据里的逐相位计时）。
     判据（保守、可证）：某格平板要被完全盖住，需要**它自己 + 周围一圈共 3×3（step=2 时 4×4）
     格都是「已画地块」**。平板格（level −1.55）相对地砖格（level 0）在屏幕上朝观察者方向
     最多偏移约 25px，远小于一格的 107px，所以往外扩一圈足以覆盖这点偏移；
     岛缘那一圈、以及洞/未画格照旧绘制，岛下"床"的接触阴影一点不少（?planefull=1 可关掉剔除做 A/B）。
     该剔除对所有取景模式都成立（不是只为漂航开的），所以没有加模式判断。
     逐像素实测（_r5B/pixdiff_ground.js，同帧同相机重建两次地面层比对）：
       · 高台图（IG-1）：严格版（邻域含高台就不剔）差异 **0 像素**；
         早先"只看距离场"的版本会在高台块脚下差 6341px（平均单通道 ~5/255），所以加了高台邻域判定。
       · 平地图（IG-OR-1 海图，全图无高台）：剔除 228/228 格，差异 **489px = 画面的 0.024%**，
         且全部是**孤立 1px 宽**的抗锯齿缝（thick_clusters=0），单通道最大差 4.5/255 —— 不可见。
     收益（同一 URL/同一 headless 口径，逐帧 30+ 帧平均）：漂航海图地面层重建 4.69ms -> 2.19ms。 */
  function planeCovered(df, b, gx, gy, step) {
    if (!df) return false;
    var M = df.M, W = df.W, H = df.H;
    for (var yy = gy - 1; yy <= gy + step; yy++) {
      var row = b.grid[yy];
      for (var xx = gx - 1; xx <= gx + step; xx++) {
        var ix = xx + M, iy = yy + M;
        if (ix < 0 || iy < 0 || ix >= W || iy >= H) return false;
        if (df.d[iy * W + ix] !== 0) return false;
        /* 邻域里只要有**高台格**就不剔除：高台块的顶/侧壁与它脚下的平板之间
           在屏幕上存在一个约 0.5 格的"台阶"关系（实测逐像素比对会差 6341px），
           所以高台周围这一圈平板照画，只有纯平地上被地砖完全盖住的格子才跳过。 */
        var c = row && row[xx];
        if (!c || c[1]) return false;
      }
    }
    return true;
  }
  /* A/B：?gcnoreuse=1（或 w.BRender.__gcNoReuse）→ 每帧新建离屏画布（改前行为） */
  function gcReuseOff() {
    if (w.BRender.__gcNoReuse != null) return !!w.BRender.__gcNoReuse;
    return /[?&]gcnoreuse=1/.test(location.search);
  }
  function planeCull() {
    if (w.BRender.__planeFull != null) return !w.BRender.__planeFull;
    return !/[?&]planefull=1/.test(location.search);
  }
  /** 画整块底板平面（在地砖之前）——参考 buildPlaneQuads 的 2D 版 */
  Renderer.prototype.paintBackdrop = function (ctx, b) {
    var mat = backdropMat(ATLAS, b.L && b.L.id);
    var rect0 = mat.v ? mat.v[0] : mat.rect;
    var R = PLANE_REPEAT, cw = rect0[2] / R, ch = rect0[3] / R;
    var zl = -CLIFF_DEPTH / w.BProj.HEIGHT_UNIT;          // z = −0.62 世界单位 → 相机「高度档」
    var rg = this.planeRange(b), self = this, cells = 0;
    var step = 1;
    if ((rg.x1 - rg.x0) * (rg.y1 - rg.y0) > 4000) step = 2;   // 极远视距时降一档密度（视觉上地板是暗的，看不出来）
    var df = planeCull() ? drawnDistanceField(b) : null;        // 被地砖完全盖住的平板格直接跳过
    for (var gy = rg.y0; gy < rg.y1; gy += step) {
      for (var gx = rg.x0; gx < rg.x1; gx += step) {
        if (df && planeCovered(df, b, gx, gy, step)) { this._planeCulled = (this._planeCulled || 0) + 1; continue; }
        var q = [
          this.cam.project(gx, gy, zl), this.cam.project(gx + step, gy, zl),
          this.cam.project(gx + step, gy + step, zl), this.cam.project(gx, gy + step, zl)
        ];
        var ao = planeOcclusion(planeDist(b, gx + step / 2, gy + step / 2));
        var shade = PLANE_SHADE * ao;                      // 参考：shade 0.62 × 顶点 ao
        if (shade < 0.01) continue;
        var bmp = null;
        if (ATLAS) {
          var sx = rect0[0] + (((gx % R) + R) % R) * cw, sy = rect0[1] + (((gy % R) + R) % R) * ch;
          bmp = this.bmpOf(mat.s, [sx, sy, cw, ch], null, false);
        }
        if (bmp) texQuad(ctx, bmp, q, null);
        else { path(ctx, q); ctx.fillStyle = '#1a1d1c'; ctx.fill(); }
        if (shade < 0.999) { path(ctx, q); ctx.fillStyle = 'rgba(0,0,0,' + (1 - shade).toFixed(3) + ')'; ctx.fill(); }
        cells++;
      }
    }
    return cells;
  };

  /* ---- 地图降级判定（第九十八轮 W1）------------------------------------------
     · 'full'  和 'simple' 一旦定档就**不再变**（单一进化 / 单一退化）
       —— 避免出现「一半官方贴图 + 一半纯色」这种既不像简易地图也不像正式地图的中间态。
     · 只有 'loading'（还在下图集）允许往两边走：位图齐了就进化成 'full'，
       图集 404 / 超时（MAP_WAIT_MS）就退化成 'simple' 并**上报**（弹刷新提示）。 */
  var MAP_WAIT_MS = 7000;
  Renderer.prototype.decideMapPlan = function (b) {
    if (this._mapPlan === 'full' || this._mapPlan === 'simple') return this._mapPlan;
    if (this.forceSimpleMap) { this._mapPlan = 'simple'; this._mapWhy = '调试开关'; return 'simple'; }
    if (ATLAS_ERR) {
      this._mapPlan = 'simple'; this._mapWhy = 'tile-atlas.json ' + ATLAS_ERR;
      w.BRender.reportIssue('map', '地图图集加载失败（data/tile-atlas.json ' + ATLAS_ERR + '），已改用简易地图');
      return 'simple';
    }
    var st = this._lastPaint;
    if (ATLAS && st && st.miss === 0 && !st.cliffPending) {
      this._mapPlan = 'full'; this._mapWhy = '就绪';
      return 'full';
    }
    var el = nowMs() - (this._mapT0 || 0);
    if (el > MAP_WAIT_MS) {
      this._mapPlan = 'simple';
      this._mapWhy = '等 ' + Math.round(el) + 'ms 仍未就绪（缺图 ' + (st ? st.miss : '?') + ' 格）';
      w.BRender.reportIssue('map', '地图地块贴图未能加载（缺 ' + (st ? st.miss : '?') + ' 格），已改用简易地图');
      return 'simple';
    }
    return 'loading';
  };
  /** 取（必要时重建）地面层离屏画布；返回 {cv,tiles,tris,ms} */
  Renderer.prototype.groundLayer = function () {
    var b = this.b;
    if (!b) return null;
    var key = this.groundKey(b);
    /* 图集图片还没下完时不缓存：下完那一帧自动重建一次（否则第一帧的纯色兜底会被永久缓存） */
    if (this._tex && this._tex.key === key && !this._tex.pending) return this._tex;
    if (!this._mapT0) this._mapT0 = nowMs();
    var plan = this.decideMapPlan(b);
    var simple = (plan !== 'full');
    var planChanged = (this._planUsed !== plan);
    this._planUsed = plan;
    var t0 = nowMs();
    var W = this.cv.width, H = this.cv.height;
    /* 第五轮B线：离屏地面层画布**复用**（原来每帧 new 一张 1920x1080 = 8MB 反复分配）。
       复用是安全的：下面第一件事就是 groundGradient 把整张画布不透明铺满，
       所有旧内容都被覆盖，不会留残影。 */
    var cv = gcReuseOff() ? null : this._gc;
    if (!cv || cv.width !== W || cv.height !== H) {
      cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      if (!gcReuseOff()) this._gc = cv;
    }
    var cx = cv.getContext('2d');
    groundGradient(cx, W, H);
    /* 岛下底板平面（照抄参考 tiles.js：地面层之前先铺 backdrop plane） */
    this._planeCells = 0; this._planeCulled = 0;
    if (!oldArt()) { try { this._planeCells = this.paintBackdrop(cx, b); } catch (e) { this._planeErr = String(e && e.message || e); } }
    /* 岛缘崖面材质：表里没有 cliff 就用内置兜底；位图还没下完 → 这一帧的崖面先用平色，且**不锁定**地面层 */
    var cmat = cliffMat(ATLAS, b.L && b.L.id);
    this._cliffBmp = (ATLAS && cmat && cmat.v) ? this.bmpOf(cmat.s, cmat.v[0], null, false) : null;
    var cliffPending = !!ATLAS && !!cmat && !this._cliffBmp;
    var list = this.visibleTiles(b);
    var st = this.paintTiles(cx, b, list, simple);
    this._hlShadow = simple ? 0 : paintHighlandShadow(cx, this, b, list);
    var ms = nowMs() - t0;
    this._lastPaint = { miss: st.miss || 0, loading: st.loading || 0, cliffPending: !!cliffPending };
    /* 有格子没能贴上图（图还没下完）→ 这一帧的地面层不锁定，下一帧重建。
       最多重试 _missTries 次（图 404 时不至于每帧白重建）；一旦全部贴上就锁定。 */
    this._missTries = (st.miss > 0 || cliffPending) ? ((this._missTries || 0) + 1) : 0;
    var aState = (plan === 'full') ? 'ready' : (plan === 'loading' ? 'loading' : 'simple');
    this._tex = {
      key: key, cv: cv, tiles: st.tiles, tris: st.tris, miss: st.miss || 0,
      ms: Math.round(ms * 100) / 100, pan: [this.cam.px, this.cam.py],
      dist: this.cam.dist, level: b.L && b.L.id, skipped: this._groundSkipped,
      atlas: !!ATLAS, atlasErr: ATLAS_ERR, atlasState: aState, loading: st.loading || 0,
      plane: this._planeCells || 0, cliff: !!this._cliffBmp,
      mapPlan: plan, mapWhy: this._mapWhy || '', simple: simple,
      pending: planChanged || plan === 'loading' ||
               ((st.miss > 0 || cliffPending) && this._missTries < 90)
    };
    return this._tex;
  };

  Renderer.prototype.drawGround = function (ctx, b) {
    var W = this.cv.width, H = this.cv.height;
    /* ------------------------------------------------------------------
       第 115 轮 / 3D 线：?render3d=1 → 地面层交给 three（js/battle/scene3d.js）
       · 背景渐变仍然由 2D 铺（3D 画布在地板之外是透明的，透出来的就是这个渐变）；
       · three 一次渲染 地面 + 地块 + 高台侧壁 + 岛缘 + 落影 + 格线 + 装置，然后一次 drawImage 贴上来；
       · 任何一步不成立（three 没到 / WebGL 不可用 / 图集没就绪 / 抛异常）→ **原样落回下面 2D 那条路**，
         逐帧可复现现状。?render3d 默认就是关的。
       · 3D 的几何与相机**无关**（一关只建一次），所以跟随相机（漂航 / 堡垒）不再每帧重烤地面层。
       ------------------------------------------------------------------ */
    this._ground3d = false;
    if (w.BScene3D && w.BScene3D.on()) {
      var ok3 = false;
      try { ok3 = w.BScene3D.frame(this, b, ctx); }
      catch (e3) { this._ground3dErr = String((e3 && e3.stack) || e3); ok3 = false; }
      if (ok3) {
        var s3 = w.BScene3D.status();
        this._ground3d = true; this._tex = null;
        this._groundBlit = 1;
        this._groundTiles = s3.tiles; this._groundTris = s3.tiles * 2 + s3.cliffs * 2;
        this._groundMs = s3.frameMs; this._ground3dMs = s3.frameMs;
        this._ground3dBuild = s3.buildMs;
        this._ground3dDev = s3.devices;
        return;
      }
    }
    var L = null;
    try { L = this.groundLayer(); this._groundErr = null; }
    catch (err) { L = null; this._tex = null; this._groundErr = (err && (err.stack || err.message)) || String(err); }
    if (L && L.cv) {
      ctx.drawImage(L.cv, 0, 0);        // ← 相机没变时每帧唯一的一次 blit
      this._groundBlit = 1;
      this._groundTiles = L.tiles; this._groundTris = L.tris; this._groundMs = L.ms;
      return;
    }
    this._groundBlit = 0; this._groundTiles = 0; this._groundTris = 0; this._groundMs = 0;
    groundGradient(ctx, W, H);
  };

  /* --------------------------------------------------------------------------
     格线 / 地形特效用的格列表（地面贴图已由 drawGround 逐格铺好，这里只管叠加层）
     远→近排序，保证格线与特效的遮挡关系与地面一致
     -------------------------------------------------------------------------- */
  Renderer.prototype.buildOrder = function (b) {
    if (w.BRender.takeOrderDirty && w.BRender.takeOrderDirty()) this._order = null;
    // 缓存键包含关卡 id：障碍漂航航段切换后尺寸不变但地块全变，必须重建绘制顺序
    if (this._order && this._order.w === b.W && this._order.h === b.H &&
        this._order.id === (b.L && b.L.id)) return this._order.list;
    var list = [];
    for (var y = 0; y < b.H; y++) for (var x = 0; x < b.W; x++) {
      var c = b.grid[y][x];
      if (!c) continue;
      var st = TILE_STYLE[c[0]];
      /* 第 108 轮：forbidden/洞 也必须进绘制列表 —— 否则边界行是底板黑洞
         （用户口径：上下行最不明显最杂乱）。官方贴图有砖的画砖，没有的画深灰底纹+格线。 */
      list.push({ x: x, y: y, key: c[0], lv: c[1] ? 1 : 0, d: this.cam.depth(x + .5, y + .5, c[1] ? 1 : 0) });
    }
    list.sort(function (p, q) { return q.d - p.d; });   // 远的先画
    this._order = { w: b.W, h: b.H, id: b.L && b.L.id, list: list };
    return list;
  };

  function path(ctx, q) {
    ctx.beginPath();
    ctx.moveTo(q[0][0], q[0][1]);
    ctx.lineTo(q[1][0], q[1][1]);
    ctx.lineTo(q[2][0], q[2][1]);
    ctx.lineTo(q[3][0], q[3][1]);
    ctx.closePath();
  }

  /* 第 113 轮：边界（forbidden / 洞 / empty）**去掉整片网格**（用户口径第 6 轮 1「白纱」）
     --------------------------------------------------------------------------
     改前的做法（第 109 轮）：每格都铺一层不透明的蓝灰底 rgba(52,58,66,.94)，
     再把该格的**两条对角线**画成白线、两条反对角线画成暗线。
     一格接一格铺开 → 所有对角线连成一张巨大的菱形白网，把官方地块贴图整块盖掉；
     堡垒关 20x15 里有 133 格 forbidden（44%），整张图看起来就是「一层白纱」。
     现在：
       · 底色改成很淡的压暗（alpha .38），官方地面贴图仍然透得出来；
       · 格线只在**与非边界格相邻的那条边**上画一道暗线（边界描边），
         大片边界内部一条线都不画 —— 不再有菱形网。 */
  function edgeBand(ctx, q, self, t) {
    ctx.fillStyle = 'rgba(8,10,13,.38)';
    path(ctx, q); ctx.fill();
    var b = self.b;
    if (!b) return;
    var g = b.grid || [];
    function isBand(x, y) {
      var c = (g[y] || [])[x];
      return !!(c && isBandKey(c[0]));
    }
    /* q: [近左, 近右, 远右, 远左] —— 对应 -y / +x / +y / -x 四条边 */
    var edges = [
      [isBand(t.x, t.y - 1), q[0], q[1]],
      [isBand(t.x + 1, t.y), q[1], q[2]],
      [isBand(t.x, t.y + 1), q[2], q[3]],
      [isBand(t.x - 1, t.y), q[3], q[0]]
    ];
    ctx.lineWidth = Math.max(1, self.tileSize(t.x + .5, t.y + .5, t.lv) * 0.014);
    ctx.strokeStyle = 'rgba(0,0,0,.42)';
    for (var i = 0; i < edges.length; i++) {
      if (edges[i][0]) continue;                 // 邻格也是边界 → 这条边在内部，不画
      ctx.beginPath();
      ctx.moveTo(edges[i][1][0], edges[i][1][1]);
      ctx.lineTo(edges[i][2][0], edges[i][2][1]);
      ctx.stroke();
    }
  }
  function isBandKey(k) { return k === 'forbidden' || k === 'hole' || k === 'empty'; }

  Renderer.prototype.drawMap = function (ctx, b) {
    /* 3D 模式：格线 / 边界带 / 高台顶面提亮 已经作为**三维几何**进场景了（深度测试开 → 近处立体物件
       会正确挡住它们；2D 版是把线画在所有东西之上的）。所以逐格那一圈**整个跳过** ——
       但下面「官方地形效果可视化」(b.terra：溟痕/盐漠/芦苇/沼泽/源石/医疗符文) 是**会动的**，
       仍然每帧由 2D 画在地砖之上，一格都不动。list 传空数组即可（省掉一次 buildOrder）。 */
    var self = this, list = this._ground3d ? [] : this.buildOrder(b), tf = b.tileFX;
    ctx.save();
    list.forEach(function (t) {
      var st = TILE_STYLE[t.key] || TILE_FALLBACK;
      var top = self.tileQuad(t.x, t.y, t.lv);
      /* 透视炸开的格一并跳过（见 quadBlown）：否则一个格子的描边会横穿整块画布 */
      if (quadBlown(top, self.cv.width, self.cv.height)) return;
      var texOn = !!self._groundBlit;
      /* 高台侧面已经在 drawGround 的逐格绘制里画过了（贴官方侧面砖 / 或纯色兜底），
         这里不再重画。兜底：万一地面层没建起来，仍然给一层纯色侧板。 */
      if (t.lv === 1 && !texOn) {
        var base = self.tileQuad(t.x, t.y, 0);
        ctx.fillStyle = '#2f333a';
        // 南面
        ctx.beginPath();
        ctx.moveTo(top[3][0], top[3][1]); ctx.lineTo(top[2][0], top[2][1]);
        ctx.lineTo(base[2][0], base[2][1]); ctx.lineTo(base[3][0], base[3][1]);
        ctx.closePath(); ctx.fill();
        // 东面
        ctx.beginPath();
        ctx.moveTo(top[2][0], top[2][1]); ctx.lineTo(top[1][0], top[1][1]);
        ctx.lineTo(base[1][0], base[1][1]); ctx.lineTo(base[2][0], base[2][1]);
        ctx.closePath(); ctx.fill();
        // 西面
        ctx.beginPath();
        ctx.moveTo(top[0][0], top[0][1]); ctx.lineTo(top[3][0], top[3][1]);
        ctx.lineTo(base[3][0], base[3][1]); ctx.lineTo(base[0][0], base[0][1]);
        ctx.closePath(); ctx.fill();
      }
      /* 顶面：
         · 无贴图：纯色填充（地面 0.88 明暗 + 高台原色），与原版一致；
         · 有贴图：地面格完全不填（让官方贴图透上来），高台只叠一层**很淡的提亮**
           —— 既不再有纯色长方体，又保留「这一格是高地」这个会影响部署/射程的信息。 */
      if (texOn) {
        if (isBandKey(t.key)) edgeBand(ctx, top, self, t);
        else if (t.lv === 1) { ctx.fillStyle = 'rgba(255,255,255,.15)'; path(ctx, top); ctx.fill(); }
        else path(ctx, top);                       // 只为下面的格线准备路径
      } else {
        var shade = t.lv === 1 ? 1 : 0.88;
        if (isBandKey(t.key)) edgeBand(ctx, top, self, t);
        else { ctx.fillStyle = mix(st[0], shade); path(ctx, top); ctx.fill(); }
      }
      // 格线（很淡，让"一格"始终可见；第 108 轮：forbidden/洞 这类深灰底上改用淡白线，否则看不见）
      ctx.strokeStyle = (t.key === 'forbidden' || t.key === 'hole' || t.key === 'empty')
        ? 'rgba(255,255,255,.18)' : 'rgba(0,0,0,.28)';
      ctx.lineWidth = Math.max(0.6, self.tileSize(t.x + .5, t.y + .5, t.lv) * 0.012);
      ctx.stroke();
      // 高台顶面加亮边（第 105 轮：加粗到 1.5px、更亮 —— 参考高台块有明显的顶缘感）
      if (t.lv === 1) {
        ctx.strokeStyle = texOn ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.22)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    });
    /* ---------- 官方地形效果的可视化 ----------
       必须画在「地砖顶面」之后，否则会被顶面的不透明填充整块盖掉（第二十三轮修正）。 */
    var T = b.terra;
    if (T) {
      var now = self._t || 0;
      var quad = function (x, y) { return self.tileQuad(x, y, self.heightAt(x, y)); };
      var tsz = function (x, y) { return self.tileSize(x + .5, y + .5, self.heightAt(x, y)); };
      /* 溟痕：紫黑色有机覆盖层（会动态扩散，所以按 terra.creep 画而不是按地块 key 上色） */
      if (T.creep && T.creep.length) {
        T.creep.forEach(function (c) {
          var q = quad(c.x, c.y), s = tsz(c.x, c.y);
          path(ctx, q);
          var pulse = 0.30 + 0.06 * Math.abs(Math.sin(now * 1.6 + c.x * 0.9 + c.y * 1.3));
          ctx.fillStyle = 'rgba(96,60,140,' + pulse.toFixed(2) + ')';
          ctx.fill();
          ctx.strokeStyle = 'rgba(178,132,236,.5)';
          ctx.lineWidth = Math.max(0.8, s * 0.014); ctx.stroke();
          var pc = self.cam.project(c.x + .5, c.y + .5, self.heightAt(c.x, c.y) + 0.05);
          for (var t2 = 0; t2 < 2; t2++) {
            var phc = (now * 0.35 + t2 * 0.5 + (c.x * 5 + c.y * 7) % 10 / 10) % 1;
            ctx.beginPath();
            ctx.arc(pc[0] + (t2 ? .18 : -.18) * s, pc[1] - phc * s * 0.1, Math.max(1, s * 0.07 * (1 - phc * 0.5)), 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(206,168,255,' + (0.5 * (1 - phc)).toFixed(2) + ')';
            ctx.fill();
          }
        });
      }
      /* 盐漠：沙纹（官方「盐漠」，地块本身已是沙色） */
      if (T.quicksand && T.quicksand.length) {
        T.quicksand.forEach(function (c) {
          var q = quad(c.x, c.y), s = tsz(c.x, c.y);
          path(ctx, q);
          ctx.fillStyle = 'rgba(216,196,138,.10)'; ctx.fill();
          ctx.strokeStyle = 'rgba(226,208,156,.28)';
          ctx.lineWidth = Math.max(0.7, s * 0.01);
          for (var w2 = -1; w2 <= 1; w2++) {
            var tw = 0.25 + (w2 + 1) * 0.25;
            var ax = q[0][0] + (q[1][0] - q[0][0]) * tw, ay = q[0][1] + (q[1][1] - q[0][1]) * tw;
            var bx = q[3][0] + (q[2][0] - q[3][0]) * tw, by = q[3][1] + (q[2][1] - q[3][1]) * tw;
            ctx.beginPath();
            ctx.moveTo(ax + (bx - ax) * 0.2, ay + (by - ay) * 0.2);
            ctx.lineTo(ax + (bx - ax) * 0.8, ay + (by - ay) * 0.8);
            ctx.stroke();
          }
        });
      }
      /* 芦苇丛：未燃烧画竖向芦苇纹（官方「枯干的芦苇丛」） */
      T.reed.forEach(function (c) {
        var q = quad(c.x, c.y), s = tsz(c.x, c.y);
        if (c.st === 0) {
          path(ctx, q);
          ctx.fillStyle = 'rgba(196,178,96,.13)'; ctx.fill();
          ctx.strokeStyle = 'rgba(214,196,110,.34)';
          ctx.lineWidth = Math.max(0.8, s * 0.012);
          for (var i2 = -1; i2 <= 1; i2++) {
            var t0 = (i2 + 1) / 3, t1 = t0 + 1 / 3;
            var ax = q[0][0] + (q[1][0] - q[0][0]) * t0, ay = q[0][1] + (q[1][1] - q[0][1]) * t0;
            var bx2 = q[3][0] + (q[2][0] - q[3][0]) * t0, by2 = q[3][1] + (q[2][1] - q[3][1]) * t0;
            ctx.beginPath();
            ctx.moveTo(ax + (bx2 - ax) * 0.15, ay + (by2 - ay) * 0.15);
            ctx.lineTo(ax + (bx2 - ax) * 0.85, ay + (by2 - ay) * 0.85);
            ctx.stroke();
          }
        } else if (c.st === 1) {
          path(ctx, q);
          var flick = 0.42 + 0.20 * Math.abs(Math.sin(now * 9 + c.x * 1.7 + c.y));
          ctx.fillStyle = 'rgba(255,116,26,' + flick.toFixed(2) + ')';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,222,140,.9)';
          ctx.lineWidth = Math.max(1, s * 0.02); ctx.stroke();
          // 火苗
          var pc = self.cam.project(c.x + .5, c.y + .5, self.heightAt(c.x, c.y) + 0.05);
          for (var f = 0; f < 3; f++) {
            var ph = now * 3.2 + f * 2.1 + c.x + c.y;
            var fy2 = pc[1] - s * (0.10 + 0.09 * ((ph % 1)));
            var rad = s * (0.10 - 0.03 * ((ph % 1)));
            ctx.beginPath();
            ctx.arc(pc[0] + (f - 1) * s * 0.20, fy2, Math.max(1, rad), 0, Math.PI * 2);
            ctx.fillStyle = f === 1 ? 'rgba(255,214,110,.85)' : 'rgba(255,140,40,.75)';
            ctx.fill();
          }
        } else {
          path(ctx, q);
          ctx.fillStyle = 'rgba(26,20,15,.85)'; ctx.fill();
          ctx.strokeStyle = 'rgba(126,92,64,.4)'; ctx.lineWidth = 1; ctx.stroke();
        }
      });
      /* 沼泽地段：暗色气泡（官方「沼泽地段」） */
      T.mire.forEach(function (c) {
        var q = quad(c.x, c.y), s = tsz(c.x, c.y);
        path(ctx, q);
        ctx.fillStyle = 'rgba(40,54,32,.30)'; ctx.fill();
        var pc = self.cam.project(c.x + .5, c.y + .5, self.heightAt(c.x, c.y) + 0.05);
        for (var k = 0; k < 2; k++) {
          var ph2 = (now * 0.5 + k * 0.5 + (c.x * 7 + c.y * 3) % 10 / 10) % 1;
          ctx.beginPath();
          ctx.arc(pc[0] + (k ? 1 : -1) * s * 0.16, pc[1] - s * 0.06 - ph2 * s * 0.16, Math.max(1, s * 0.05), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(150,170,110,' + (0.30 * (1 - ph2)).toFixed(2) + ')';
          ctx.fill();
        }
      });
      /* 活性源石：法术辉光 + 上升颗粒（duration 内有效） */
      T.infect.forEach(function (c) {
        if (c.left <= 0) return;
        var q = quad(c.x, c.y), s = tsz(c.x, c.y);
        path(ctx, q);
        ctx.fillStyle = 'rgba(150,70,180,.24)'; ctx.fill();
        ctx.strokeStyle = 'rgba(226,150,255,.75)';
        ctx.lineWidth = Math.max(1, s * 0.02); ctx.stroke();
        var pc = self.cam.project(c.x + .5, c.y + .5, self.heightAt(c.x, c.y) + 0.05);
        for (var k2 = 0; k2 < 3; k2++) {
          var ph3 = (now * 0.7 + k2 / 3 + (c.x + c.y) % 5 / 5) % 1;
          ctx.beginPath();
          ctx.arc(pc[0] + (k2 - 1) * s * 0.18, pc[1] - ph3 * s * 0.34, Math.max(1, s * 0.045 * (1 - ph3)), 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(232,170,255,' + (0.75 * (1 - ph3)).toFixed(2) + ')';
          ctx.fill();
        }
      });
      /* 热泵通道 / 岩浆喷射处：临喷发前红光渐亮（官方「每隔一段时间喷出高温气体 / 岩浆」） */
      var volDraw = function (list, rgb) {
        list.forEach(function (c) {
          var q = quad(c.x, c.y), s = tsz(c.x, c.y);
          var lead = Math.max(0, 1 - c.t / 2.2);            // 最后 2.2 秒开始预警
          path(ctx, q);
          ctx.fillStyle = 'rgba(' + rgb + ',' + (0.18 + 0.42 * lead).toFixed(2) + ')';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255,' + (140 + Math.round(90 * lead)) + ',90,' + (0.45 + 0.5 * lead).toFixed(2) + ')';
          ctx.lineWidth = Math.max(1, s * 0.02); ctx.stroke();
          var pc = self.cam.project(c.x + .5, c.y + .5, self.heightAt(c.x, c.y) + 0.05);
          for (var k3 = 0; k3 < 3; k3++) {
            var ph4 = (now * (0.5 + lead * 2.2) + k3 / 3 + (c.x + c.y) % 4 / 4) % 1;
            ctx.beginPath();
            ctx.arc(pc[0] + (k3 - 1) * s * 0.16, pc[1] - ph4 * s * 0.30, Math.max(1, s * (0.05 + 0.05 * lead) * (1 - ph4)), 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(255,' + (170 + Math.round(60 * lead)) + ',90,' + ((0.35 + 0.5 * lead) * (1 - ph4)).toFixed(2) + ')';
            ctx.fill();
          }
        });
      };
      volDraw(T.volcano || [], '255,120,40');
      volDraw(T.volspread || [], '255,90,60');
      /* 防御符文 / 医疗符文：地面符文图形 */
      T.defup.forEach(function (c) {
        var q = quad(c.x, c.y), s = tsz(c.x, c.y);
        path(ctx, q); ctx.fillStyle = 'rgba(70,110,190,.22)'; ctx.fill();
        ctx.strokeStyle = 'rgba(150,196,255,.85)'; ctx.lineWidth = Math.max(1, s * 0.022);
        var pc = self.cam.project(c.x + .5, c.y + .5, self.heightAt(c.x, c.y) + 0.05);
        ctx.beginPath();
        ctx.moveTo(pc[0], pc[1] - s * 0.20); ctx.lineTo(pc[0] + s * 0.16, pc[1] - s * 0.08);
        ctx.lineTo(pc[0] + s * 0.16, pc[1] + s * 0.12); ctx.lineTo(pc[0], pc[1] + s * 0.22);
        ctx.lineTo(pc[0] - s * 0.16, pc[1] + s * 0.12); ctx.lineTo(pc[0] - s * 0.16, pc[1] - s * 0.08);
        ctx.closePath(); ctx.stroke();
      });
      T.heal.forEach(function (c) {
        var q = quad(c.x, c.y), s = tsz(c.x, c.y);
        path(ctx, q); ctx.fillStyle = 'rgba(60,170,110,.22)'; ctx.fill();
        ctx.strokeStyle = 'rgba(150,255,200,.85)'; ctx.lineWidth = Math.max(1, s * 0.028);
        var pc = self.cam.project(c.x + .5, c.y + .5, self.heightAt(c.x, c.y) + 0.05);
        ctx.beginPath();
        ctx.moveTo(pc[0] - s * 0.15, pc[1]); ctx.lineTo(pc[0] + s * 0.15, pc[1]);
        ctx.moveTo(pc[0], pc[1] - s * 0.15); ctx.lineTo(pc[0], pc[1] + s * 0.15);
        ctx.stroke();
      });
    } else if (tf) {
      tf.cells.forEach(function (c) {
        if (!c.st) return;
        var q = self.tileQuad(c.x, c.y, self.heightAt(c.x, c.y));
        path(ctx, q);
        ctx.fillStyle = c.st === 1 ? 'rgba(255,116,26,.5)' : 'rgba(26,20,15,.85)';
        ctx.fill();
      });
    }
    /* 板框：原来是**一条纯白矩形**（rgba(255,255,255,.22)）—— 参考项目里根本没有这条线，
       整块地图的边界是**岛缘崖面**（drawIslandCliff）自己立出来的。
       这里只在**贴图全挂**（ATLAS 没起来、只剩纯色兜底）时保留一条极淡的框，
       当调试兜底用，正常路径不再画。 */
    if (!this._groundBlit || oldArt()) {
      var c0 = this.cam.project(0, 0, 0), c1 = this.cam.project(b.W, 0, 0);
      var c2 = this.cam.project(b.W, b.H, 0), c3 = this.cam.project(0, b.H, 0);
      ctx.strokeStyle = oldArt() ? 'rgba(255,255,255,.22)' : 'rgba(255,255,255,.10)';
      ctx.lineWidth = oldArt() ? 2 : 1;
      path(ctx, [c0, c1, c2, c3]); ctx.stroke();
    }
    ctx.restore();
  };

  /* 官方元素条：元素值不为满时，在模型下方以白条（此处按元素种类着色）显示剩余元素值 */
  var EP_COLOR = { FIRE: '#ff7a3c', SANITY: '#c58cff', WATER: '#59c8ff', DARK: '#8f7bff', ANGER: '#ffd200' };
  function drawEpBar(ctx, o, x, y, w, h) {
    if (!o || !o.ep) return;
    var keys = Object.keys(o.ep);
    if (!keys.length) return;
    var kind = keys[0], min = o.ep[kind];
    for (var i = 1; i < keys.length; i++) { if (o.ep[keys[i]] < min) { min = o.ep[keys[i]]; kind = keys[i]; } }
    var max = o.epMaxv || 1000;
    if (min >= max && !o.epBurst) return;
    var frac = Math.max(0, Math.min(1, min / max));
    ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = EP_COLOR[kind] || '#ffd200'; ctx.fillRect(x, y, w * frac, h);
    if (o.epBurst) { ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(x, y - 2, w, 1.5); }
  }

  /** 把 #rrggbb 按系数调亮/调暗 */
  function mix(hex, k) {
    var n = parseInt(hex.slice(1), 16);
    var r = Math.round(((n >> 16) & 255) * k), g = Math.round(((n >> 8) & 255) * k), b2 = Math.round((n & 255) * k);
    return 'rgb(' + Math.min(255, r) + ',' + Math.min(255, g) + ',' + Math.min(255, b2) + ')';
  }

  /* 调试：强网格 + 可部署格 + 出怪路线 */
  Renderer.prototype.drawDebugGrid = function (ctx, b) {
    var self = this;
    ctx.save();
    for (var y = 0; y < b.H; y++) for (var x = 0; x < b.W; x++) {
      var bt = (b.grid[y] || [])[x]; bt = bt && bt[2];    // 空洞格：本文件其余 8 处都按可空处理
      if (!bt) continue;
      var q = self.tileQuad(x, y, self.heightAt(x, y));
      ctx.fillStyle = bt === 1 ? 'rgba(60,140,255,.30)' : (bt === 2 ? 'rgba(255,180,40,.30)' : 'rgba(160,90,255,.30)');
      path(ctx, q); ctx.fill();
    }
    ctx.strokeStyle = 'rgba(0,255,120,.8)'; ctx.lineWidth = 1.5;
    for (var i = 0; i <= b.W; i++) {
      var a = self.cam.project(i, 0, 0), c2 = self.cam.project(i, b.H, 0);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c2[0], c2[1]); ctx.stroke();
    }
    for (var j = 0; j <= b.H; j++) {
      var a2 = self.cam.project(0, j, 0), c3 = self.cam.project(b.W, j, 0);
      ctx.beginPath(); ctx.moveTo(a2[0], a2[1]); ctx.lineTo(c3[0], c3[1]); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255,60,60,.9)'; ctx.lineWidth = 3;
    (b.routes || []).forEach(function (r) {
      if (!r.pts || r.pts.length < 2) return;
      ctx.beginPath();
      r.pts.forEach(function (pt, i2) {
        var pp = self.proj(pt[0] + .5, pt[1] + .5, self.heightAt(pt[0], pt[1]));
        if (i2 === 0) ctx.moveTo(pp[0], pp[1]); else ctx.lineTo(pp[0], pp[1]);
      });
      ctx.stroke();
    });
    ctx.restore();
  };

  /* --------------------------------------------------------------------------
     关卡预置装置（官方 predefines.tokenInsts，构建期抽到 data/level-devices.js）
     留声机 / 城市霓虹 / 源石祭坛 / 源石冰晶 / 阵地屏障 / 设施 …… 全部按官方坐标落位。
     各玩法自己负责绘制的装置（如堡垒守御的设施）在 modeObj.deviceSkip 里声明跳过。
     -------------------------------------------------------------------------- */
  var DEVICE_STYLE = {
    'trap_014_tower': { label: '', color: '#e8d24a', r: .30, glyph: 'tower' },
    'trap_048_neonlamp': { label: '', color: '#6ad4ff', r: .24, glyph: 'lamp' },
    'trap_011_ore': { label: '', color: '#e0503a', r: .28, glyph: 'crystal' },
    'trap_010_frosts': { label: '', color: '#8fd8ff', r: .28, glyph: 'crystal' },
    'trap_020_roadblock': { label: '', color: '#b08a5a', r: .32, glyph: 'block' },
    'trap_208_mufrst': { label: '', color: '#b08a5a', r: .34, glyph: 'block' },
    'trap_203_mufrprn': { label: '', color: '#7a6a52', r: .32, glyph: 'rubble' },
    'trap_172_trbox': { label: '', color: '#d8a63c', r: .26, glyph: 'box' },
    'trap_219_fttreant': { label: '', color: '#5f8f5a', r: .32, glyph: 'block' }
  };
  var DEVICE_FALLBACK = { color: '#9aa7b4', r: .24, glyph: 'dot' };
  /* ---------------- 第五轮B线 · 装置/障碍按官方角色分类绘制 ----------------
     用户口径：「原版就有的障碍贴图……也少了」。
     参考项目对同一批官方装置是有**分类画法**的（tiles.js:204 DEVICE_ROLES =
     crate / platform / mound / blower / turret / waterPlatform / bush / sealedFloor，
     tiles.js:206 DEVICE_BOX 给出各自的尺寸，tiles.js:1112/1124 drawMound/drawBush 给出堆与草丛画法）。
     本作此前**所有**装置共用同一个 0.42×0.20 的深灰小箱，等于把 49 种装置的差异全丢了。
     这里按官方名称把装置映射到参考项目的角色上，逐类画：
       障碍物 / 道路障碍物 / 城防路障 / 混凝土路障 / 宝箱 / 打光道具 → 木箱（crate，最大的一类）
       坍塌的杂物堆                                                  → 矮瓦砾堆（rubble）
       土石结构                                                      → 土堆（mound，椭圆堆）
       巨蕈 / 汲营枯枝 / 盾与墙                                        → 草丛（bush，双色圆簇）
       特制水上平台 / 基础浮板 / 液压式高台                              → 低平台（platform）
       弩炮 / 巫术弩炮 / 盐坨子炮 / L-44留声机旁的炮位                   → 炮座（turret）
       其余（控制点 / 祭坛 / 冰晶 / 工事…）                            → 原来的低调小箱（block） */
  var DEV_ROLE = {
    trap_001_crate: 'crate', trap_020_roadblock: 'crate', trap_097_hstone: 'crate',
    trap_208_mufrst: 'crate', trap_172_trbox: 'crate', trap_178_trrbox: 'crate',
    trap_248_crprop: 'crate', trap_203_mufrprn: 'rubble',
    trap_032_mound: 'mound',
    trap_015_tree: 'bush', trap_086_larva: 'bush', trap_219_fttreant: 'bush',
    trap_040_canoe: 'platform', trap_260_murbas: 'platform', trap_207_mufrwl: 'platform',
    trap_196_cnnon: 'turret', trap_147_spblls: 'turret', trap_007_ballis: 'turret'
  };
  /* 尺寸照参考项目 DEVICE_BOX（crate 0.84/0.74、platform 0.94/0.26），
     block 沿用本作原来的 0.42/0.20（控制点那类不能挡视线） */
  var DEV_BOX2 = {
    crate: { size: 0.80, height: 0.62 },
    rubble: { size: 0.68, height: 0.30 },
    platform: { size: 0.94, height: 0.22 },
    turret: { size: 0.72, height: 0.34 },
    block: { size: 0.42, height: 0.20 }
  };
  function devLegacy() {
    if (w.BRender.__oldDevice != null) return !!w.BRender.__oldDevice;
    return /[?&]olddev=1/.test(location.search);
  }

  /* ==========================================================================
     第 113 轮 · 装置 / 装饰改成**官方贴图精灵**（用户口径第 6 轮 3）
     --------------------------------------------------------------------------
     用户原话：「场上充斥着各种奇怪的立方体和东西，重新找素材啊！绘制贴图，重新填充！」
     改前：drawDevices 用 markBox() 现场画一个轴对齐立方体（顶面 + 两个侧面 + 描边），
           颜色写死在代码里 → 满地图灰盒子。
     现在：贴图在构建期生成 —— 构建/build_device_art.js 把官方 Albedo 贴图
           （素材工程/tile_out/res 的 wood/stone/moss/steel/hazard/crystal/mud/concrete）
           裁成材质片，拼成 13 张**正对镜头的 billboard 精灵**，打成
           游戏/assets/maps/dev/device-atlas.png，并把描述写进 data/device-art.js。
           渲染端只读描述：按 (ax, ay) 锚点贴在格心上，**不旋转、不斜切**。
     失败兜底：data/device-art.js 还没到 / 解析失败 → 退回原来的立方体（devLegacy 那条路径），
           绝不留空白格。
     ========================================================================== */
  var DA = null, DA_ERR = null, DA_KEY = 0;
  function loadDeviceArt() {
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'data/device-art.js?v=' + DA_KEY, true);
      x.onload = function () {
        try {
          /* 产物是 window.CR_DEVICE_ART = {...}; —— 取第一个 { 到最后一个 } 再 JSON.parse，
             这样既不依赖 index.html 加 <script>（本工程 index.html 是固定的），
             也不会因为末尾的分号/注释解析失败。 */
          var t = x.responseText, a = t.indexOf('{'), b = t.lastIndexOf('}');
          var o = JSON.parse(t.slice(a, b + 1));
          if (!o || !o.sprites || !o.page) throw new Error('bad schema');
          DA = o; DA.pageImg = img(o.page); DA_ERR = null;
        } catch (err) { DA = null; DA_ERR = 'parse:' + err.message; }
      };
      x.onerror = function () { DA = null; DA_ERR = 'xhr'; };
      x.send();
    } catch (err) { DA = null; DA_ERR = 'xhr:' + err.message; }
  }
  loadDeviceArt();
  /** 探针：贴图表描述 + 图集就绪状态 */
  w.BRender.deviceArt = function () {
    if (!DA) return { ready: false, err: DA_ERR };
    return {
      ready: !!(DA.pageImg && DA.pageImg._ok), err: DA_ERR, page: DA.page,
      sprites: Object.keys(DA.sprites), keys: Object.keys(DA.keys).length,
      roles: DA.roles, deco: DA.deco, cell: DA.cell, base: DA.base
    };
  };
  w.BRender.reloadDeviceArt = function () { DA_KEY++; loadDeviceArt(); return true; };
  /** 官方装置 key / 语义角色 / 装饰类型 → 精灵名（找不到返回 null） */
  function deviceSpriteName(key) {
    if (!DA) return null;
    if (DA.sprites[key]) return key;                       // 直接给精灵名
    var role = DA.keys[key];
    if (role && DA.roles[role]) return DA.roles[role];
    if (DA.roles[key]) return DA.roles[key];
    return null;
  }
  /** 探针：drawDevices 每帧写入的「装置 → 精灵」清单 */
  w.BRender.deviceDraws = function () { return (w.__crDeviceDraws || []).slice(0); };
  w.BRender.deviceSpriteOf = function (key) {
    var n = deviceSpriteName(key);
    if (!n || !DA) return null;
    var s = DA.sprites[n];
    return { name: n, x: s.x, y: s.y, w: s.w, h: s.h, ax: s.ax, ay: s.ay, wT: s.wT, hT: s.hT, page: DA.page };
  };
  /** 在 (px,py) = 格心投影处贴一张精灵；scale 用来做个体差异（0.9~1.1） */
  Renderer.prototype.blitDevice = function (ctx, name, px, py, T, alpha, scale) {
    if (!DA || !DA.pageImg || !DA.pageImg._ok) return false;
    var s = DA.sprites[name];
    if (!s || !(T > 0)) return false;
    var k = (scale == null ? 1 : scale);
    var dw = s.wT * T * k, dh = s.hT * T * k;
    var pa = ctx.globalAlpha;
    if (alpha != null && alpha < 1) ctx.globalAlpha = pa * alpha;
    ctx.drawImage(DA.pageImg, s.x, s.y, s.w, s.h,
                  px - s.ax * dw, py - s.ay * dh, dw, dh);
    if (alpha != null && alpha < 1) ctx.globalAlpha = pa;
    return true;
  };
  /* 同一装置 key 的个体差异（位置哈希 → 0.92~1.08），避免整片装置一模一样 */
  function devJitter(gx, gy) { return 0.92 + dhash(gx * 31 + 7, gy * 17 + 3) * 0.16; }
  function qpt(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  function qinset(q, k) {
    var cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
    return q.map(function (p) { return [p[0] + (cx - p[0]) * k, p[1] + (cy - p[1]) * k]; });
  }
  /** 参考项目 textures.js:405 crateSide/crateTop 的 Canvas2D 版：
      木箱底色 + 内缩面板 + 两条横板线 + 两道浅色对角木条 + 深色外框。
      全部由四边形四角插值得到，**不做任何旋转**，所以贴在顶面/侧面都自然。 */
  function crateQuad(ctx, q, T, a) {
    var old = ctx.globalAlpha;
    if (a != null) ctx.globalAlpha = old * a;
    ctx.fillStyle = '#7d5529'; markPath(ctx, q); ctx.fill();
    var inner = qinset(q, 0.14);
    ctx.fillStyle = '#b98a4e'; markPath(ctx, inner); ctx.fill();
    ctx.strokeStyle = 'rgba(90,58,24,.55)'; ctx.lineWidth = Math.max(1, T * 0.016);
    for (var i = 1; i <= 2; i++) {
      var t = i / 3;
      markSeg(ctx, qpt(inner[0], inner[3], t), qpt(inner[1], inner[2], t));
    }
    ctx.strokeStyle = '#e0b877'; ctx.lineWidth = Math.max(1.4, T * 0.035);
    markSeg(ctx, inner[0], inner[2]); markSeg(ctx, inner[1], inner[3]);
    ctx.strokeStyle = '#3c2810'; ctx.lineWidth = Math.max(1.4, T * 0.035);
    markPath(ctx, q); ctx.stroke();
    ctx.globalAlpha = old;
  }
  /** 参考项目 tiles.js:1112 drawMound：5 个椭圆、两色土黄，堆在格面上方 */
  function moundArt(ctx, self, x, y, z0, T) {
    for (var i = 0; i < 5; i++) {
      var rx = (dhash(x * 13 + i, y * 7) - 0.5) * 0.5, ry = (dhash(x * 5, y * 11 + i) - 0.5) * 0.4;
      var p = self.cam.project(x + .5 + rx, y + .5 + ry, (z0 / w.BProj.HEIGHT_UNIT) + 0.12 + i * 0.03);
      var s2 = T * (0.19 + dhash(x + i, y) * 0.08);
      ctx.fillStyle = (i % 2) ? 'rgba(138,122,94,.95)' : 'rgba(117,102,76,.95)';
      ctx.beginPath(); ctx.ellipse(p[0], p[1], s2, s2 * 0.62, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  /** 参考项目 tiles.js:1124 drawBush：6 个圆、两色绿 —— 官方「巨蕈 / 汲营枯枝」的草丛观感 */
  function bushArt(ctx, self, x, y, z0, T) {
    for (var i = 0; i < 6; i++) {
      var rx = (dhash(x * 17 + i, y * 3) - 0.5) * 0.55, ry = (dhash(x * 3, y * 19 + i) - 0.5) * 0.45;
      var p = self.cam.project(x + .5 + rx, y + .5 + ry, (z0 / w.BProj.HEIGHT_UNIT) + 0.18 + dhash(x + i, y * 2) * 0.2);
      var s2 = T * (0.13 + dhash(x * 7 + i, y) * 0.07);
      ctx.fillStyle = (i % 2) ? 'rgba(63,122,58,.95)' : 'rgba(47,98,48,.95)';
      ctx.beginPath(); ctx.arc(p[0], p[1], s2, 0, Math.PI * 2); ctx.fill();
    }
  }
  /* 第 105 轮：装置不再画自加的彩色字形（菱形/块/箱/灯/圆点 —— 用户口径「莫名其妙的菱形标志」），
     改成参考项目那种**低调贴地小箱**（tiles.js DEVICE_BOX crate 观感：深灰、小、统一）。
     留声机 trap_014_tower 仍由 drawTowers 画（带占领进度，是玩法核心）。 */
  Renderer.prototype.drawDevices = function (ctx, b) {
    /* 3D 模式：装置已经作为 billboard 面片进场景（会被高台侧壁正确遮挡），
       w.__crDeviceDraws 由 scene3d.js 在构建时填好，探针口径不变。 */
    if (this._ground3d) return;
    /* 探针口：这一帧每个装置用的是哪张精灵（w.BRender.deviceDraws()） */
    w.__crDeviceDraws = [];
    var list = (w.CR_DEVICES || {})[b.L && b.L.id];
    if (!list || !list.length) return;
    var skip = (b.modeObj && b.modeObj.deviceSkip) || null;
    /* 第 112 轮：有行为的装置已被引擎实体化（Battle.initDevices → this.ops 的 kind='device'），
       它们由 drawOp 的装置分支绘制（带血条），这里按坐标跳过，否则会画两遍。 */
    var live = {};
    (b.devices || []).forEach(function (e) { if (!e.dead) live[e.x + ',' + e.y] = 1; });
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d.k === 'trap_014_tower') continue;
      if (skip && skip[d.k]) continue;
      if (live[d.x + ',' + d.y]) continue;
      var x = d.x, y = d.y;
      var h = this.heightAt(x, y);
      var z0 = h ? w.BProj.HEIGHT_UNIT : 0;
      var T = this.tileSize(x + .5, y + .5, h);
      if (!(T > 0)) continue;
      /* A/B：?olddev=1 → 回到「所有装置一个 0.42×0.20 深灰小箱」的旧口径 */
      var role = devLegacy() ? 'block' : (DEV_ROLE[d.k] || 'block');
      /* 第 113 轮：优先贴**官方材质精灵**（构建/build_device_art.js 生成）。
         role 只是语义分类，真正的图由 data/device-art.js 的 keys/roles 决定。 */
      if (!devLegacy() && (DA && DA.pageImg && DA.pageImg._ok)) {
        var nm = deviceSpriteName(d.k) || DA.roles[role] || null;
        var pc = this.proj(x + .5, y + .5, h);
        if (nm && this.blitDevice(ctx, nm, pc[0], pc[1], T, null, devJitter(x, y))) {
          w.__crDeviceDraws.push({ key: d.k, role: role, sprite: nm, x: x, y: y, lv: h, px: pc[0], py: pc[1], T: T });
          continue;
        }
      }
      ctx.save();
      /* 土堆 / 草丛：参考项目里它们**不是盒子**，而是深度排序层里的椭圆/圆簇 */
      if (role === 'mound') { moundArt(ctx, this, x, y, z0, T); ctx.restore(); continue; }
      if (role === 'bush') { bushArt(ctx, this, x, y, z0, T); ctx.restore(); continue; }
      var bx = DEV_BOX2[role] || DEV_BOX2.block;
      var k = this.markBox(x + .5, y + .5, z0, bx.size, bx.height);
      // 侧面（南 / 东）：先铺暗面，木箱再补一层木色
      if (role === 'crate') {
        ctx.fillStyle = 'rgba(58,38,16,.88)';
        markPath(ctx, [k.b3, k.b2, k.t2, k.t3]); ctx.fill();
        ctx.fillStyle = 'rgba(48,31,13,.80)';
        markPath(ctx, [k.b2, k.b1, k.t1, k.t2]); ctx.fill();
        crateQuad(ctx, [k.t0, k.t1, k.t2, k.t3], T, 1);
      } else {
        ctx.fillStyle = 'rgba(14,16,19,.90)';
        markPath(ctx, [k.b3, k.b2, k.t2, k.t3]); ctx.fill();
        ctx.fillStyle = 'rgba(14,16,19,.68)';
        markPath(ctx, [k.b2, k.b1, k.t1, k.t2]); ctx.fill();
        // 平台 / 炮座：金属顶面（参考 platformTop / turretTop 的冷灰 + 描边）
        ctx.fillStyle = role === 'platform' ? 'rgba(120,131,138,.96)'
          : role === 'turret' ? 'rgba(75,83,87,.96)' : 'rgba(40,45,52,.95)';
        markPath(ctx, [k.t0, k.t1, k.t2, k.t3]); ctx.fill();
        if (role === 'turret') {
          var tc = [(k.t0[0] + k.t2[0]) / 2, (k.t0[1] + k.t2[1]) / 2];
          ctx.strokeStyle = 'rgba(255,106,61,.85)'; ctx.lineWidth = Math.max(1, T * 0.018);
          ctx.beginPath(); ctx.arc(tc[0], tc[1], T * 0.11, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.strokeStyle = role === 'platform' ? 'rgba(255,255,255,.30)' : 'rgba(255,255,255,.12)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(k.t0[0], k.t0[1]); ctx.lineTo(k.t1[0], k.t1[1]);
        ctx.lineTo(k.t2[0], k.t2[1]); ctx.lineTo(k.t3[0], k.t3[1]); ctx.closePath(); ctx.stroke();
      }
      ctx.restore();
    }
  };

  /* --------------------------------------------------------------------------
     第 111 轮 · 地图装饰（障碍 / 野草）
     基础功能完成后地图显得空洞。加一层**确定性散点装饰**：
       · 堡垒主题（id 含 fortress）：泥地/道路上的野草簇；
       · 常规主题：道路/地板上的碎石 / 小箱（障碍感）。
     按关卡 id 缓存（每关算一次），按格坐标哈希取随机 → 画面稳定不闪烁；
     只铺在可通行地面格上，避开装置/标记/高台，画在单位之下（背景层）。
     -------------------------------------------------------------------------- */
  var DECOR_CACHE = null;
  /* 第五轮B线：装饰可铺的地块按**地表类别**分档（原来只有 5 个硬地 key，
     冰面 / 湿地 / 沙地上一件装饰都没有 —— 用户口径「冰雪地面、堡垒的草也少了」）：
       hard 道路·地板·楼梯·栏杆·木栈道 → 常规主题：碎石 + 小箱 + 零星草丛；堡垒主题：野草 + 灌木
       wet  沼泽·芦苇丛               → 芦苇 + 草簇（官方湿地）
       ice  冰面·拐角冰面              → 积雪 + 冰裂纹（官方「冰面 / 拐角冰面」）
       sand 盐漠                      → 风纹 */
  var DECOR_KEYS = {
    road: 'hard', floor: 'hard', stairs: 'hard', fence_bound: 'hard', merope: 'hard',
    football: 'hard', sleep_road: 'hard', ristar_road: 'hard',
    sandrope_2: 'sand',
    mire: 'wet', reed: 'wet', reedw: 'wet', reedf: 'wet',
    icestr: 'ice', icetur_lt: 'ice', icetur_rt: 'ice', icetur_lb: 'ice', icetur_rb: 'ice'
  };
  function dhash(x, y) {
    var h = (x * 374761393 + y * 668265263) | 0;
    h = ((h ^ (h >>> 13)) * 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  }
  /* A/B：?olddecor=1 → 回到第一百一十一轮的那套装饰计划（只有 5 个硬地 key、3 种装饰） */
  function decorLegacy() {
    if (w.BRender.__oldDecor != null) return !!w.BRender.__oldDecor;
    return /[?&]olddecor=1/.test(location.search);
  }
  var DECOR_KEYS_OLD = { road: 1, floor: 1, stairs: 1, fence_bound: 1, merope: 1 };
  Renderer.prototype.decorPlan = function (b) {
    if (DECOR_CACHE && DECOR_CACHE.id === b.L.id) return DECOR_CACHE.items;
    var isFort = /fortress/.test(b.L && b.L.id);
    var skip = {}, devs = (w.CR_DEVICES || {})[b.L && b.L.id] || [];
    devs.forEach(function (d) { skip[d.x + ',' + d.y] = 1; });
    this.markerCells(b).forEach(function (c) { skip[c.x + ',' + c.y] = 1; });
    var items = [];
    for (var y = 1; y < b.H - 1; y++) {
      for (var x = 1; x < b.W - 1; x++) {
        var c = b.grid[y] && b.grid[y][x];
        if (decorLegacy()) {
          if (!c || !DECOR_KEYS_OLD[c[0]] || c[1] || skip[x + ',' + y]) continue;
          var ro = dhash(x, y);
          if (isFort) { if (ro < 0.30) items.push({ gx: x, gy: y, type: 'grass', seed: ro }); }
          else if (ro < 0.10) items.push({ gx: x, gy: y, type: 'stone', seed: ro });
          else if (ro >= 0.44 && ro < 0.48) items.push({ gx: x, gy: y, type: 'crate', seed: ro });
          continue;
        }
        var cls = c && DECOR_KEYS[c[0]];
        if (!cls) continue;
        if (c[1]) continue;                       // 高台格不铺：保住「高台一眼可分」
        if (skip[x + ',' + y]) continue;
        var r = dhash(x, y), r2 = dhash(x + 977, y + 131);
        if (cls === 'ice') {
          if (r < 0.40) items.push({ gx: x, gy: y, type: 'snow', seed: r });
          else if (r < 0.58) items.push({ gx: x, gy: y, type: 'icecrack', seed: r2 });
        } else if (cls === 'wet') {
          if (r < 0.30) items.push({ gx: x, gy: y, type: 'reed', seed: r });
          else if (r < 0.44) items.push({ gx: x, gy: y, type: 'bush', seed: r2 });
        } else if (cls === 'sand') {
          if (r < 0.18) items.push({ gx: x, gy: y, type: 'ripple', seed: r });
        } else if (isFort) {
          if (r < 0.42) items.push({ gx: x, gy: y, type: 'grass', seed: r });
          else if (r >= 0.72 && r < 0.78) items.push({ gx: x, gy: y, type: 'bush', seed: r2 });
        } else {
          if (r < 0.12) items.push({ gx: x, gy: y, type: 'stone', seed: r });
          else if (r >= 0.42 && r < 0.47) items.push({ gx: x, gy: y, type: 'crate', seed: r });
          else if (r >= 0.80 && r < 0.85) items.push({ gx: x, gy: y, type: 'grass', seed: r2 });
        }
      }
    }
    DECOR_CACHE = { id: b.L.id, items: items };
    return items;
  };
  Renderer.prototype.drawDecor = function (ctx, b) {
    var self = this, items = this.decorPlan(b);
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var h = self.heightAt(it.gx, it.gy);
      var p = self.proj(it.gx + .5, it.gy + .5, h);
      var T = self.tileSize(it.gx + .5, it.gy + .5, h);
      if (!(T > 0)) continue;
      var s2 = it.seed;
      /* 第 113 轮：crate / stone / bush / grass 这四类改贴**官方材质精灵**
         （原来是现场画的椭圆 / 立方体，用户口径「奇怪的立方体」）。
         雪痕 / 冰裂 / 芦苇 / 风纹仍是贴地笔触 —— 它们没有体积，不会被读成方块。 */
      var dname = (DA && DA.deco) ? DA.deco[it.type] : null;
      if (dname && DA.pageImg && DA.pageImg._ok) {
        if (this.blitDevice(ctx, dname, p[0], p[1], T, null, 0.88 + s2 * 0.24)) continue;
      }
      if (it.type === 'grass') {
        ctx.save();
        ctx.strokeStyle = (s2 < 0.15 ? 'rgba(112,150,74,.70)' : 'rgba(96,138,68,.55)');
        ctx.lineWidth = Math.max(1, T * 0.035);
        ctx.lineCap = 'round';
        var n = 2 + Math.floor(s2 * 2);
        var ox = (s2 - 0.5) * T * 0.5, oy = (dhash(it.gx, 77 + it.gy) - 0.5) * T * 0.18;
        for (var g = 0; g < n; g++) {
          var a = (g / n) * Math.PI * 0.9 + 0.05 - 0.45 + (dhash(it.gx + g, it.gy * 3) - 0.5) * 0.3;
          var L = T * (0.16 + dhash(it.gx * 5 + g, it.gy * 7) * 0.10);
          var bx = p[0] + ox + g * T * 0.10, by = p[1] + T * 0.30;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + Math.cos(a) * L, by - Math.abs(Math.sin(a)) * L * 1.6);
          ctx.stroke();
        }
        ctx.restore();
      } else if (it.type === 'stone') {
        ctx.save();
        var rr = T * (0.16 + s2 * 0.08), ox2 = (s2 - 0.5) * T * 0.4;
        ctx.fillStyle = 'rgba(96,100,106,.60)';
        ctx.beginPath(); ctx.ellipse(p[0] + ox2, p[1] + T * 0.28, rr, rr * 0.7, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(60,64,70,.45)';
        ctx.beginPath(); ctx.ellipse(p[0] + ox2 - rr * 0.2, p[1] + T * 0.30, rr * 0.7, rr * 0.5, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      } else if (it.type === 'bush') {
        /* 灌木/草丛（参考 tiles.js:1124 drawBush 的双色圆簇；堡垒硬地上的零星灌木、
           湿地芦苇丛里的草簇共用）—— 画在格面上方一点点，有体积感 */
        ctx.save();
        var bx0 = p[0] + (s2 - 0.5) * T * 0.4, by0 = p[1] + T * 0.26;
        for (var bi = 0; bi < 5; bi++) {
          var bxx = bx0 + (dhash(it.gx * 7 + bi, it.gy * 3) - 0.5) * T * 0.34;
          var byy = by0 - T * (0.06 + dhash(it.gx + bi, it.gy * 5) * 0.12);
          var br = T * (0.10 + dhash(it.gx * 3 + bi, it.gy * 11) * 0.055);
          ctx.fillStyle = (bi % 2) ? 'rgba(63,122,58,.92)' : 'rgba(47,98,48,.92)';
          ctx.beginPath(); ctx.arc(bxx, byy, br, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      } else if (it.type === 'snow') {
        /* 积雪：格面上一片偏白的薄霜（官方「冰面」上本来就有雪痕，这里补可读的细节） */
        ctx.save();
        var sn = T * (0.16 + s2 * 0.12);
        ctx.fillStyle = 'rgba(232,244,252,.40)';
        ctx.beginPath();
        ctx.ellipse(p[0] + (s2 - 0.5) * T * 0.34, p[1] + T * 0.22, sn, sn * 0.52, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.28)';
        ctx.beginPath();
        ctx.ellipse(p[0] + (s2 - 0.5) * T * 0.34 - sn * 0.25, p[1] + T * 0.20 - sn * 0.14, sn * 0.55, sn * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (it.type === 'icecrack') {
        /* 冰裂纹：两道浅色折线（冰面的招牌细节） */
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,.42)';
        ctx.lineWidth = Math.max(0.8, T * 0.012);
        var cx0 = p[0] + (s2 - 0.5) * T * 0.3, cy0 = p[1] + T * 0.2;
        for (var ci = 0; ci < 2; ci++) {
          var aa = (dhash(it.gx + ci * 3, it.gy) - 0.5) * 1.4;
          ctx.beginPath();
          ctx.moveTo(cx0 - T * 0.16, cy0 + (ci - 0.5) * T * 0.12);
          ctx.lineTo(cx0, cy0 + (ci - 0.5) * T * 0.12 - T * 0.05);
          ctx.lineTo(cx0 + Math.cos(aa) * T * 0.17, cy0 + (ci - 0.5) * T * 0.12 + Math.sin(aa) * T * 0.07);
          ctx.stroke();
        }
        ctx.restore();
      } else if (it.type === 'reed') {
        /* 芦苇：官方「枯干的芦苇丛」同款竖纹小簇（湿地） */
        ctx.save();
        ctx.strokeStyle = 'rgba(206,190,112,.62)';
        ctx.lineWidth = Math.max(1, T * 0.022);
        ctx.lineCap = 'round';
        var n3 = 3 + Math.floor(s2 * 2);
        for (var ri = 0; ri < n3; ri++) {
          var rx3 = p[0] + (ri - (n3 - 1) / 2) * T * 0.075 + (s2 - 0.5) * T * 0.12;
          var ry3 = p[1] + T * 0.28;
          var lh = T * (0.16 + dhash(it.gx * 5 + ri, it.gy * 9) * 0.12);
          var lean = (dhash(it.gx + ri, it.gy * 3) - 0.5) * 0.5;
          ctx.beginPath(); ctx.moveTo(rx3, ry3);
          ctx.lineTo(rx3 + lean * lh, ry3 - lh); ctx.stroke();
        }
        ctx.restore();
      } else if (it.type === 'ripple') {
        /* 盐漠风纹（官方「盐漠」的沙脊走向） */
        ctx.save();
        ctx.strokeStyle = 'rgba(232,214,164,.34)';
        ctx.lineWidth = Math.max(0.8, T * 0.014);
        var rw = T * 0.30;
        for (var wi = -1; wi <= 1; wi++) {
          ctx.beginPath();
          ctx.moveTo(p[0] - rw + wi * T * 0.06, p[1] + T * 0.24 + wi * T * 0.055);
          ctx.quadraticCurveTo(p[0], p[1] + T * 0.20 + wi * T * 0.055, p[0] + rw + wi * T * 0.06, p[1] + T * 0.24 + wi * T * 0.055);
          ctx.stroke();
        }
        ctx.restore();
      } else if (it.type === 'crate') {
        ctx.save();
        var z0 = h ? w.BProj.HEIGHT_UNIT : 0;
        var k2 = self.markBox(it.gx + .5, it.gy + .5, z0, 0.30, 0.14);
        ctx.fillStyle = 'rgba(14,16,19,.90)';
        markPath(ctx, [k2.b3, k2.b2, k2.t2, k2.t3]); ctx.fill();
        ctx.fillStyle = 'rgba(14,16,19,.68)';
        markPath(ctx, [k2.b2, k2.b1, k2.t1, k2.t2]); ctx.fill();
        ctx.fillStyle = 'rgba(46,50,57,.95)';
        markPath(ctx, [k2.t0, k2.t1, k2.t2, k2.t3]); ctx.fill();
        ctx.restore();
      }
    }
  };

  /* L-44"留声机"：中立=灰、我方=蓝、敌方=红；上方画占领进度条 */
  Renderer.prototype.drawTowers = function (ctx, b) {
    var list = b.towers;
    if (!list || !list.length) return;
    for (var i = 0; i < list.length; i++) {
      var t = list[i];
      var h = this.heightAt(t.x, t.y);
      var p = this.proj(t.x + .5, t.y + .5, h);
      var T = this.tileSize(t.x + .5, t.y + .5, h);
      var rad = T * 0.30;
      var col = t.owner === 1 ? '#3fc8f5' : (t.owner === -1 ? '#e8404a' : '#9aa4b0');
      if (t.pulse > 0) { ctx.save(); ctx.globalAlpha = Math.min(1, t.pulse); }
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = rad;
      ctx.fillStyle = 'rgba(10,12,16,.75)';
      ctx.beginPath(); ctx.arc(p[0], p[1], rad * 1.2, 0, Math.PI * 2); ctx.fill();
      ctx.shadowBlur = 0;
      // 占满时给一圈底色
      if (t.owner) {
        ctx.strokeStyle = col; ctx.globalAlpha = 0.35; ctx.lineWidth = rad * 0.5;
        ctx.beginPath(); ctx.arc(p[0], p[1], rad * 1.05, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      // 喇叭形
      ctx.strokeStyle = col; ctx.lineWidth = Math.max(1.6, rad * 0.18);
      ctx.beginPath();
      ctx.moveTo(p[0] - rad * .8, p[1] + rad * .55);
      ctx.lineTo(p[0] - rad * .25, p[1] - rad * .15);
      ctx.lineTo(p[0] + rad * .7, p[1] - rad * .85);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(p[0] + rad * .72, p[1] - rad * .88, rad * .34, 0, Math.PI * 2); ctx.stroke();
      // 占领进度条（-100..100）
      var bw = T * 0.72, bh = Math.max(3, T * 0.05);
      var bx = p[0] - bw / 2, by = p[1] - T * 0.78;
      ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      var frac = Math.max(-1, Math.min(1, t.charge / 100));
      if (frac >= 0) { ctx.fillStyle = '#3fc8f5'; ctx.fillRect(bx + bw / 2, by, bw / 2 * frac, bh); }
      else { ctx.fillStyle = '#e8404a'; ctx.fillRect(bx + bw / 2 + (bw / 2) * frac, by, -(bw / 2) * frac, bh); }
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(bx + bw / 2 - 0.5, by, 1, bh);
      ctx.restore();
      if (t.pulse > 0) ctx.restore();
    }
  };

  /* 护送目标（官方中立单位，如反巫术变位炸弹）：地面圈 + 速度条 + 已推进格数 */
  Renderer.prototype.drawEscorts = function (ctx, b) {
    if (!b.enemies) return;
    for (var i = 0; i < b.enemies.length; i++) {
      var e = b.enemies[i];
      if (!e.escort || e.dead || e.reachedEnd) continue;
      var gx = Math.round(e.fx), gy = Math.round(e.fy);
      var h = this.heightAt(gx, gy);
      var p = this.proj(e.fx, e.fy, h);
      var T = this.tileSize(e.fx, e.fy, h);
      ctx.save();
      ctx.strokeStyle = '#ffb066'; ctx.lineWidth = Math.max(2, T * 0.06);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], T * 0.46, T * 0.46 * 0.72, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([T * 0.1, T * 0.08]);
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], T * 0.62, T * 0.62 * 0.72, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      // 推进格数 / 速度
      var base = e.spd || 0.4;
      var frac = Math.max(0, Math.min(1, ((e.escortSpd || base) - base * 0.25) / (base * 2.75)));
      var bw = T * 0.8, bh = Math.max(3, T * 0.05);
      ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(p[0] - bw / 2 - 1, p[1] - T * 1.05 - 1, bw + 2, bh + 2);
      ctx.fillStyle = frac > 0.5 ? '#7fe6c0' : '#ffb066';
      ctx.fillRect(p[0] - bw / 2, p[1] - T * 1.05, bw * frac, bh);
      ctx.fillStyle = '#ffd9b0';
      ctx.font = 'bold ' + Math.round(T * 0.22) + 'px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(Math.floor(e.moveProgress || 0) + ' 格', p[0], p[1] - T * 1.2);
      ctx.restore();
    }
  };

  /* ==========================================================================
     目标点 / 出怪点：**照抄参考项目** Stronghold-Protocol/public/js/render/tiles.js
     --------------------------------------------------------------------------
     参考项目对「出怪点(gate)」「目标点(objective)」的做法：
       tiles.js:19      —— "gate (red) and objective (blue) wireframe boxes with warning glyphs, pulsing"
       tiles.js:717-750 —— 逐格建盒；pulse：gate = 0.62+0.38·(0.5+0.5·sin(t·3.4+c))，
                          objective = 0.75+0.25·(0.5+0.5·sin(t·2.1))；
                          颜色 gate = COLORS.gateRed #ff3b30，objective = COLORS.objBlue #39a7ff；
                          混合模式 ADD（board3d/scene.js:47-50 说明这是官方 clip 的 _TintColor.a，2 s 循环）
       tiles.js:1138-1177 drawWireBox() —— 面/背面暗边/正面+顶面亮边/顶面 3.2× 柔光/
                          正面四角角标/正面中央「警示三角 + 竖条 + 点」
     本文件把 drawWireBox 的几何、线宽、透明度、角标、警示图案、呼吸曲线**逐条搬过来**
     （PIXI Graphics → Canvas2D），再在其上叠**官方精灵**：
       出怪点 → coop/act_multi_v3_battle_mark_glow_enemy.png（官方「敌方侵入」辉光）
       目标点 → coop/goal_get_glow.png + coop/goal_get_round.png + coop/goal_fill.png
     取代原先自己发明的菱形 door()。
     ========================================================================== */
  var GATE_RED = '#ff3b30';        // 参考 style.js COLORS.gateRed
  var OBJ_BLUE = '#39a7ff';        // 参考 style.js COLORS.objBlue
  /* 参考 tiles.js:748 的同名常量（size 0.96 / height 0.92 原样照抄）。
     z0 参考项目取 0.02（那是给 PIXI 深度排序留的防 z-fighting 抬升）；Canvas2D 没有
     z-fighting，而用户口径要求「盒底与格顶 ≤1px」—— 0.02 世界单位 ≈ 1.15px，超了。
     所以这里取 0：盒底**正好**落在格子顶面上（高台格落在台面）。 */
  var MARK_BOX = { z0: 0, size: 0.96, height: 0.92 };
  function lerp2(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; }
  function hexA(hex, a) {
    var h = hex.charAt(0) === '#' ? hex.slice(1) : hex;
    var n = parseInt(h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a.toFixed(3) + ')';
  }
  function markPath(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }
  function markSeg(ctx, a, b) { ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); }
  /** 轴对齐立方体的 8 个角（**与参考 tiles.js boxCorners 同口径**：(cx,cy) = 格中心，z 单位为格） */
  /* 参考 tiles.js:1054 boxCorners 的 Canvas2D 版。
     注意 **z 的符号与参考项目相反**：参考项目 z 向上为正；本作相机把「上」编码成
     level = z / HEIGHT_UNIT（世界 z = −HEIGHT_UNIT·level，越高越负）。
     原来这里写的是 −z/U，等于把整个盒子**上下翻转**：盒顶被画到格子下方、
     正面阴影三角埋进地里 —— 用户看到的「标记不贴地」就是它。 */
  Renderer.prototype.markBox = function (cx, cy, z0, size, height) {
    var a = size / 2, cam = this.cam, U = w.BProj.HEIGHT_UNIT;
    function P(x, y, z) { return cam.project(x, y, z / U); }   // 相机第三参是「高度档」= z / 0.4
    var f = P(cx, cy - a, z0 + height * 0.5);                  // 正面（近面）中心 —— 警示图案的位置
    return {
      b0: P(cx - a, cy - a, z0), b1: P(cx + a, cy - a, z0), b2: P(cx + a, cy + a, z0), b3: P(cx - a, cy + a, z0),
      t0: P(cx - a, cy - a, z0 + height), t1: P(cx + a, cy - a, z0 + height),
      t2: P(cx + a, cy + a, z0 + height), t3: P(cx - a, cy + a, z0 + height),
      f: f
    };
  };
  /** 参考 tiles.js:1139 drawWireBox 的 Canvas2D 版（几何/线宽/透明度/角标/警示图案全部照抄） */
  /* 与参考 drawWireBox 逐条对应；透明度一律走 globalAlpha（不再每帧拼 rgba 字符串，
     叠加混合下与 rgba(...,a) 像素等价，省掉每帧上百次字符串分配） */
  var MARK_WARN_GATE = '#ffd0c8', MARK_WARN_OBJ = '#d8f0ff', MARK_WHITE = '#ffffff';
  function alphaTo(ctx, a) { ctx.globalAlpha = a < 0 ? 0 : (a > 1 ? 1 : a); }
  /* 第五轮B线 · 警示图案**贴到立方体顶面**（用户口径：感叹号应该在立方体顶上，而不是前侧悬空）。
     顶面四角 t0..t3 里，t1−t0 = +x（向右）、t3−t0 = +y（朝远处 = 屏幕向上），
     所以取这两条边当基向量，把三角形 / 竖条 / 圆点画成**躺在顶面平面上的贴花**：
     透视跟着格子走、形状随顶面被压扁，全程不引入任何旋转（用户口径：战场必须轴对齐）。
     线宽仍用屏幕像素，和标记盒其余线条同一口径。 */
  function warnDecalTop(ctx, k, gc, pulse, lw) {
    var t0 = k.t0, t1 = k.t1, t2 = k.t2, t3 = k.t3;
    var cx = (t0[0] + t1[0] + t2[0] + t3[0]) / 4, cy = (t0[1] + t1[1] + t2[1] + t3[1]) / 4;
    var ux = (t1[0] - t0[0]) / 2, uy = (t1[1] - t0[1]) / 2;      // +u：顶面近边向右
    var vx = (t3[0] - t0[0]) / 2, vy = (t3[1] - t0[1]) / 2;      // +v：进深（屏幕向上）
    function M(a, b) { return [cx + ux * a + vx * b, cy + uy * a + vy * b]; }
    ctx.save();
    ctx.lineWidth = lw * 1.4; ctx.strokeStyle = gc; ctx.fillStyle = gc;
    alphaTo(ctx, 0.95 * pulse);
    // 警示三角（顶点朝远处 = 屏幕上方，与参考项目前脸那枚同朝向）
    var ap = M(0, 0.72), bl = M(-0.74, -0.40), br = M(0.74, -0.40);
    ctx.beginPath();
    ctx.moveTo(ap[0], ap[1]); ctx.lineTo(br[0], br[1]); ctx.lineTo(bl[0], bl[1]);
    ctx.closePath(); ctx.stroke();
    // 感叹号竖条
    markPath(ctx, [M(-0.10, 0.30), M(0.10, 0.30), M(0.10, -0.04), M(-0.10, -0.04)]);
    ctx.fill();
    // 感叹号圆点（在顶面基里画成椭圆 = 贴地圆的透视）
    ctx.beginPath();
    for (var i = 0; i < 10; i++) {
      var th = i / 10 * Math.PI * 2, q = M(Math.cos(th) * 0.105, -0.25 + Math.sin(th) * 0.105);
      if (i === 0) ctx.moveTo(q[0], q[1]); else ctx.lineTo(q[0], q[1]);
    }
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  /** 参考 tiles.js:1138 drawWireBox 的 Canvas2D 版；warnTop=true 时警示图案画在**顶面**，
      false = 旧口径（前脸中心，?oldart 对照用） */
  function drawWireBox(ctx, k, s, color, pulse, gate, warnTop) {
    var lw = Math.max(1.2, s * 0.028);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // faces（正面 0.08·pulse / 顶面 0.05·pulse）
    ctx.lineWidth = 0;
    ctx.fillStyle = color;
    alphaTo(ctx, 0.08 * pulse); markPath(ctx, [k.b0, k.b1, k.t1, k.t0]); ctx.fill();
    alphaTo(ctx, 0.05 * pulse); markPath(ctx, [k.t0, k.t1, k.t2, k.t3]); ctx.fill();
    // back edges (dim)
    ctx.lineWidth = lw * 0.7; ctx.strokeStyle = color; alphaTo(ctx, 0.3 * pulse);
    markSeg(ctx, k.b2, k.b3); markSeg(ctx, k.b2, k.t2); markSeg(ctx, k.b3, k.t3);
    markSeg(ctx, k.b1, k.b2); markSeg(ctx, k.b0, k.b3);
    // front + top edges (bright)
    ctx.lineWidth = lw * 1.6; alphaTo(ctx, 0.95 * pulse);
    markPath(ctx, [k.b0, k.b1, k.t1, k.t0]); ctx.stroke();
    markPath(ctx, [k.t0, k.t1, k.t2, k.t3]); ctx.stroke();
    ctx.lineWidth = lw * 3.2; alphaTo(ctx, 0.25 * pulse);
    markPath(ctx, [k.t0, k.t1, k.t2, k.t3]); ctx.stroke();
    // corner ticks on the front face
    ctx.lineWidth = lw * 1.3; ctx.strokeStyle = MARK_WHITE; alphaTo(ctx, 0.55 * pulse);
    var tick = 0.18;
    var T4 = [[k.b0, k.b1, k.t0], [k.b1, k.b0, k.t1], [k.t0, k.t1, k.b0], [k.t1, k.t0, k.b1]];
    for (var i = 0; i < 4; i++) {
      var a = T4[i][0], b = T4[i][1], c2 = T4[i][2];
      var p1 = lerp2(a, b, tick), p2 = lerp2(a, c2, tick);
      ctx.beginPath(); ctx.moveTo(p1[0], p1[1]); ctx.lineTo(a[0], a[1]); ctx.lineTo(p2[0], p2[1]); ctx.stroke();
    }
    var gc = gate ? MARK_WARN_GATE : MARK_WARN_OBJ;
    if (warnTop) warnDecalTop(ctx, k, gc, pulse, lw);
    else {
      // 旧口径（?oldart）：警示三角 glyph 画在**前脸**中心
      var f = k.f, tri = s * 0.2;
      ctx.lineWidth = lw * 1.4; ctx.strokeStyle = gc; alphaTo(ctx, 0.95 * pulse);
      ctx.beginPath();
      ctx.moveTo(f[0], f[1] - tri); ctx.lineTo(f[0] + tri * 1.1, f[1] + tri * 0.8);
      ctx.lineTo(f[0] - tri * 1.1, f[1] + tri * 0.8); ctx.closePath(); ctx.stroke();
      ctx.fillStyle = gc;
      ctx.fillRect(f[0] - lw * 0.7, f[1] - tri * 0.45, lw * 1.4, tri * 0.75);
      ctx.beginPath(); ctx.arc(f[0], f[1] + tri * 0.52, lw * 0.9, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  /** 画一张官方标记精灵：中心 (cx,cy)，宽 = wTiles × T（T = 该格屏幕格宽），可旋转 / 叠加混合 */
  function drawMarkSprite(ctx, key, cx, cy, wTiles, T, spin, alpha, additive) {
    var t = markerArt(key);
    if (!t || !t.w || !t.h) return null;
    var W = wTiles * T, H = W * (t.h / t.w);
    ctx.save();
    if (additive) ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = (alpha == null) ? 1 : alpha;
    ctx.translate(cx, cy);
    if (spin) ctx.rotate(spin);
    ctx.drawImage(t.img, -W / 2, -H / 2, W, H);
    ctx.restore();
    return { key: key, path: t.path, uv: t.uv, w: W, h: H, x: cx, y: cy, spin: spin || 0 };
  }
  /* ---- 标记收集：drawGoals 与相机取景共用同一份 ----------------------------------
     取景要算「地图 + 全部标记」，画的时候取的是同一批格子 —— 一份数据两处用，
     不会出现「取景按一批算、画的是另一批」。 */
  function clusterCells(list, tol) {
    var out = [];
    list.forEach(function (p) {
      for (var i = 0; i < out.length; i++) {
        if (Math.abs(out[i][0] - p[0]) + Math.abs(out[i][1] - p[1]) <= (tol || 3)) { out[i][2]++; return; }
      }
      out.push([p[0], p[1], 1]);
    });
    return out;
  }
  /** 本关全部标记格 [{x,y,kind,color}] */
  Renderer.prototype.markerCells = function (b) {
    var out = [];
    if (!b) return out;
    var starts = [];
    (b.routes || []).forEach(function (r) { if (r.pts && r.pts.length) starts.push(r.pts[0]); });
    clusterCells(starts).forEach(function (p) { out.push({ x: p[0], y: p[1], kind: 'spawn', color: GATE_RED }); });
    /* 保护目标点：坐标来自官方 tile_end_cooperate 地块（data/level-goals.js）；
       颜色随视角变化（本机为基准）—— 己方 = 参考项目的 objBlue，协作者 = 参考项目的 mint */
    var mine = (w.CR && w.CR.mySide) || 'A';
    var MINE = OBJ_BLUE, MATE = '#12c79b';
    var gA = Object.keys((b.goals && b.goals.A) || {});
    var gB = Object.keys((b.goals && b.goals.B) || {});
    function put(list, color) {
      list.forEach(function (kk) { var p = kk.split(','); out.push({ x: +p[0], y: +p[1], kind: 'goal', color: color }); });
    }
    if (mine === 'A') { put(gA, MINE); put(gB, MATE); } else { put(gB, MINE); put(gA, MATE); }
    if (!gA.length && !gB.length) {
      var ends = [];
      (b.routes || []).forEach(function (r) { if (r.pts && r.pts.length) ends.push(r.pts[r.pts.length - 1]); });
      clusterCells(ends).forEach(function (p) { out.push({ x: p[0], y: p[1], kind: 'goal', color: MINE }); });
    }
    return out;
  };
  /* 标记盒顶的高度档：盒顶 = 格面 + MARK_BOX.height 世界单位 */
  function markTopLevel() { return MARK_BOX.height / (w.BProj.HEIGHT_UNIT || 0.4); }
  /** 取景用：每个标记盒的顶面中心（保证「盒顶」也落在画布内） */
  Renderer.prototype.markerExtraPts = function (b) {
    var cells = this.markerCells(b), out = [];
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      out.push([c.x + 0.5, c.y + 0.5, this.heightAt(c.x, c.y) + markTopLevel()]);
    }
    return out;
  };
  /** 目标点 / 出怪点（方法名保留 drawGoals：__panchk_body.js 的逐段计时按这个名字挂）
      默认（不给 ?oldart）= **只画参考项目 tiles.js:1138 drawWireBox() 那套线框盒**。
      我们自己加过的内容（官方辉光精灵、额外图案、八十六轮的旧菱形）全部撤掉，
      只留在 ?oldart 下做对照（档位见 oldArtLevel 的注释）。 */
  Renderer.prototype.drawGoals = function (ctx, b) {
    var lv = oldArtLevel();
    /* 第 113 轮（用户口径第 6 轮 3「场上充斥着各种奇怪的立方体」）：
       默认改成**只画官方标记精灵**（tiles.js drawWireBox 那套线框立方体退到 ?oldart 档），
       因为线框盒本身就是一个 0.96×0.92 格的立方体，一格一个、满屏都是 —— 那才是用户
       说的"奇怪的立方体"。官方精灵（goal_get_round / goal_fill / goal_get_glow /
       mark_glow_enemy）是官方**平面**贴花，贴在格子上不产生任何体积感。 */
    if (lv >= 2) return this.drawGoalsSprite(ctx, b);            // ?oldart=2：线框盒 + 官方精灵
    if (lv === 1) { this.drawGoalsLegacy(ctx, b); return this.drawGoalsSprite(ctx, b); }
    return this.drawGoalsHi(ctx, b);                             // 默认：只有官方精灵
  };
  /** 默认路径：**官方标记精灵**（无人造线框盒、无旧菱形）。
      图层与 drawGoalsSprite 一致（辉光/转圈/中心填充），探针读到的字段也一样，
      所以 __hudchk / __panchk 那些按 markerDraws 断言的装置不受影响。 */
  Renderer.prototype.drawGoalsHi = function (ctx, b) {
    var self = this, draws = [], now = this._t || 0;
    this.markerCells(b).forEach(function (c) {
      var lvH = self.heightAt(c.x, c.y);
      var T = self.tileSize(c.x + .5, c.y + .5, lvH);
      var p = self.proj(c.x + .5, c.y + .5, lvH);
      var pulse = (c.kind === 'spawn')
        ? 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(now * 3.4 + c.y))
        : 0.75 + 0.25 * (0.5 + 0.5 * Math.sin(now * 2.1));
      var sp = [];
      if (c.kind === 'spawn') {
        var a1 = drawMarkSprite(ctx, 'spawn_enemy', p[0], p[1], 1.05, T, 0, 0.50 + 0.30 * pulse, true);
        if (a1) sp.push(a1);
        var a2 = drawMarkSprite(ctx, 'mark_warn', p[0], p[1], 0.62, T, 0, 0.34 + 0.18 * pulse, true);
        if (a2) sp.push(a2);
      } else {
        var g1 = drawMarkSprite(ctx, 'goal_glow', p[0], p[1], 1.35, T, 0, 0.30 + 0.22 * pulse, true);
        if (g1) sp.push(g1);
        var g2 = drawMarkSprite(ctx, 'goal_exit', p[0], p[1], 1.02, T, 0, 0.22 + 0.16 * pulse, true);
        if (g2) sp.push(g2);
        var g3 = drawMarkSprite(ctx, 'goal_round', p[0], p[1], 0.70, T, now * 0.9, 1, false);
        if (g3) sp.push(g3);
        var g4 = drawMarkSprite(ctx, 'goal_fill', p[0], p[1], 0.46, T, 0, 0.92, false);
        if (g4) sp.push(g4);
      }
      draws.push({
        kind: c.kind, x: c.x, y: c.y, lv: lvH, color: c.color, pulse: pulse,
        box: { z0: 0, size: MARK_BOX.size, height: MARK_BOX.height },
        layer: 'marker', order: 2, sprites: sp,
        sprite: sp.length ? sp[0].key : null, spritePath: sp.length ? sp[0].path : null,
        px: p[0], py: p[1], T: T, wireBox: false
      });
    });
    w.__crMarkerDraws = draws;
    this._mdraws = draws;
    return draws;
  };
  /** 默认路径：只有参考项目的线框盒（几何 / 线宽 / 透明度 / 角标 / 警示图案全部照抄） */
  Renderer.prototype.drawGoalsWire = function (ctx, b) {
    var self = this, draws = [], now = this._t || 0;
    this.markerCells(b).forEach(function (c) {
      var lvH = self.heightAt(c.x, c.y);
      var T = self.tileSize(c.x + .5, c.y + .5, lvH);
      var z0 = MARK_BOX.z0 + (lvH ? w.BProj.HEIGHT_UNIT : 0);   // 高台上的标记要抬到台面
      var k = self.markBox(c.x + .5, c.y + .5, z0, MARK_BOX.size, MARK_BOX.height);
      var pulse = (c.kind === 'spawn')
        ? 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(now * 3.4 + c.y))     // 参考 tiles.js:746（gate）
        : 0.75 + 0.25 * (0.5 + 0.5 * Math.sin(now * 2.1));          // 参考 tiles.js:746（objective）
      /* 第五轮B线：默认把警示图案画在**顶面**（用户口径：感叹号应在立方体顶上） */
      drawWireBox(ctx, k, T, c.color, Math.min(1.25, pulse), c.kind === 'spawn', true);
      var p = self.proj(c.x + .5, c.y + .5, lvH);
      draws.push({
        kind: c.kind, x: c.x, y: c.y, lv: lvH, color: c.color, pulse: pulse,
        box: { z0: z0, size: MARK_BOX.size, height: MARK_BOX.height },
        layer: 'marker', order: 2, sprites: [], sprite: null, spritePath: null,
        px: p[0], py: p[1], T: T, corners: k
      });
    });
    w.__crMarkerDraws = draws;
    this._mdraws = draws;
    return draws;
  };
  /** 对照路径（?oldart≥1）：参考项目线框盒 **+ 官方辉光精灵三件套**（九十三/九十四轮那版） */
  Renderer.prototype.drawGoalsSprite = function (ctx, b) {
    var self = this, draws = [], now = this._t || 0;
    /* 一格上画一个「参考项目线框盒 + 官方精灵」的标记 */
    function marker(x, y, kind, color) {
      var lvH = self.heightAt(x, y);
      var T = self.tileSize(x + .5, y + .5, lvH);
      var z0 = MARK_BOX.z0 + (lvH ? w.BProj.HEIGHT_UNIT : 0);   // 高台上的标记要抬到台面
      var k = self.markBox(x + .5, y + .5, z0, MARK_BOX.size, MARK_BOX.height);
      var pulse = (kind === 'spawn')
        ? 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(now * 3.4 + y))     // 参考 tiles.js:746（gate）
        : 0.75 + 0.25 * (0.5 + 0.5 * Math.sin(now * 2.1));        // 参考 tiles.js:746（objective）
      drawWireBox(ctx, k, T, color, Math.min(1.25, pulse), kind === 'spawn', false);
      var p = self.proj(x + .5, y + .5, lvH);
      var sp = [];
      if (kind === 'spawn') {
        /* 出怪点：官方「敌方侵入」辉光（coop/act_multi_v3_battle_mark_glow_enemy.png）
           —— 官方图集里就叫 enemy，就是出怪点用的那一张 */
        var a1 = drawMarkSprite(ctx, 'spawn_enemy', p[0], p[1], 1.00, T, 0, 0.45 + 0.28 * pulse, true);
        if (a1) sp.push(a1);
      } else {
        /* 目标点：官方三件套 —— 辉光(底) / 转圈 / 中心填充 */
        var g1 = drawMarkSprite(ctx, 'goal_glow', p[0], p[1], 1.35, T, 0, 0.26 + 0.20 * pulse, true);
        if (g1) sp.push(g1);
        var g2 = drawMarkSprite(ctx, 'goal_exit', p[0], p[1], 1.02, T, 0, 0.18 + 0.15 * pulse, true);
        if (g2) sp.push(g2);
        var g3 = drawMarkSprite(ctx, 'goal_round', p[0], p[1], 0.66, T, now * 0.9, 1, false);
        if (g3) sp.push(g3);
        var g4 = drawMarkSprite(ctx, 'goal_fill', p[0], p[1], 0.44, T, 0, 0.9, false);
        if (g4) sp.push(g4);
      }
      draws.push({
        kind: kind, x: x, y: y, lv: lvH, color: color, pulse: pulse,
        box: { z0: z0, size: MARK_BOX.size, height: MARK_BOX.height },
        layer: 'marker', order: 2, sprites: sp,
        sprite: sp.length ? sp[0].key : null, spritePath: sp.length ? sp[0].path : null,
        px: p[0], py: p[1], T: T
      });
    }
    self.markerCells(b).forEach(function (c) { marker(c.x, c.y, c.kind, c.color); });
    w.__crMarkerDraws = draws;
    this._mdraws = draws;
    return draws;
  };
  /* ---------------- 改造前的实现（?oldart=1 对照 / 回退用，逻辑与第八十六轮逐字一致） ---------------- */
  Renderer.prototype.drawGoalsLegacy = function (ctx, b) {
    var self = this;
    w.__crMarkerDraws = [];
    this._mdraws = w.__crMarkerDraws;
    var MINE = '#3fc8f5', MATE = '#12c79b';
    function cluster(list) {
      var out = [];
      list.forEach(function (p) {
        for (var i = 0; i < out.length; i++) {
          if (Math.abs(out[i][0] - p[0]) + Math.abs(out[i][1] - p[1]) <= 3) { out[i][2]++; return; }
        }
        out.push([p[0], p[1], 1]);
      });
      return out;
    }
    var starts = [];
    (b.routes || []).forEach(function (r) { if (r.pts && r.pts.length) starts.push(r.pts[0]); });
    cluster(starts).forEach(function (p) { self.doorLegacy(ctx, p[0], p[1], '#e8404a'); });
    var gA = Object.keys((b.goals && b.goals.A) || {});
    var gB = Object.keys((b.goals && b.goals.B) || {});
    function put(list, color) { list.forEach(function (k) { var p = k.split(','); self.doorLegacy(ctx, +p[0], +p[1], color); }); }
    var mine = (w.CR && w.CR.mySide) || 'A';
    if (mine === 'A') { put(gA, MINE); put(gB, MATE); } else { put(gB, MINE); put(gA, MATE); }
    if (!gA.length && !gB.length) {
      var ends = [];
      (b.routes || []).forEach(function (r) { if (r.pts && r.pts.length) ends.push(r.pts[r.pts.length - 1]); });
      cluster(ends).forEach(function (p) { self.doorLegacy(ctx, p[0], p[1], MINE); });
    }
    return null;
  };
  Renderer.prototype.doorLegacy = function (ctx, x, y, color) {
    var p = this.proj(x + .5, y + .5, this.heightAt(x, y));
    var T = this.tileSize(x + .5, y + .5, this.heightAt(x, y));
    var s = T * 0.86;
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, s * 0.09);
    ctx.shadowColor = color; ctx.shadowBlur = s * 0.55;
    var hw = s * 0.5, hh = s * 0.34;
    ctx.beginPath();
    ctx.moveTo(-hw, hh * 0.2); ctx.lineTo(-hw, -hh * 0.6); ctx.lineTo(0, -hh);
    ctx.lineTo(hw, -hh * 0.6); ctx.lineTo(hw, hh * 0.2); ctx.lineTo(0, hh * 0.8); ctx.closePath(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-hw, hh * 0.2); ctx.lineTo(0, -hh * 0.2); ctx.lineTo(hw, hh * 0.2);
    ctx.moveTo(0, -hh * 0.2); ctx.lineTo(0, hh * 0.8); ctx.stroke();
    ctx.restore();
  };

  /** 兼容旧接口：door() 现在就是「官方标记」本身（外部若还有调用，行为不再是自绘菱形） */
  Renderer.prototype.door = function (ctx, x, y, color) {
    var kind = (color === GATE_RED || color === '#e8404a') ? 'spawn' : 'goal';
    var lvH = this.heightAt(x, y);
    var T = this.tileSize(x + .5, y + .5, lvH);
    var z0 = MARK_BOX.z0 + (lvH ? w.BProj.HEIGHT_UNIT : 0);
    var k = this.markBox(x + .5, y + .5, z0, MARK_BOX.size, MARK_BOX.height);
    drawWireBox(ctx, k, T, kind === 'spawn' ? GATE_RED : color, 1, kind === 'spawn', false);
    if (oldArtLevel() > 0) {                       // 官方精灵只在 ?oldart 对照里出现
      var p = this.proj(x + .5, y + .5, lvH);
      if (kind === 'spawn') drawMarkSprite(ctx, 'spawn_enemy', p[0], p[1], 1.00, T, 0, 0.6, true);
      else {
        drawMarkSprite(ctx, 'goal_glow', p[0], p[1], 1.35, T, 0, 0.36, true);
        drawMarkSprite(ctx, 'goal_round', p[0], p[1], 0.66, T, (this._t || 0) * 0.9, 1, false);
        drawMarkSprite(ctx, 'goal_fill', p[0], p[1], 0.44, T, 0, 0.9, false);
      }
    }
    return null;
  };

  Renderer.prototype.drawEntities = function (ctx, b, dt) {
    var self = this;
    var list = [];
    b.ops.forEach(function (o) { if (!o.dead) list.push({ z: 1, o: o, kind: 'op' }); });
    // 阵地屏障由 modes.soccer 自己绘制（带生命条），这里跳过避免叠画
    b.enemies.forEach(function (e) { if (!e.dead && !e.reachedEnd && !e.barrier) list.push({ z: 2, o: e, kind: 'enemy' }); });
    list.sort(function (a, c) {
      var pa = self.proj(a.o.x + .5, a.o.y + .5, self.heightAt(a.o.x, a.o.y));
      var pc = self.proj(c.o.x + .5, c.o.y + .5, self.heightAt(c.o.x, c.o.y));
      return pa[1] - pc[1];
    });
    list.forEach(function (it) {
      var T = self.tileSize(it.o.x + .5, it.o.y + .5, self.heightAt(it.o.x, it.o.y));
      if (it.kind === 'op') self.drawOp(ctx, it.o, T, b);
      else self.drawEnemy(ctx, it.o, T, b);
    });
  };

  Renderer.prototype.drawOp = function (ctx, o, T, b) {
    var p = this.proj(o.x + .5, o.y + .5, this.heightAt(o.x, o.y));
    var size = T * 1.15;
    var isItem = o.kind === 'item';
    /* 引擎实体化的装置 / 召唤物（Battle.initDevices / spawnSummon）：kind='device' / 'summon' */
    var isDev = (o.kind === 'device' || o.kind === 'summon');
    /* 目标点沦陷后：干员停止行动（官方描述「表现上同保全派驻被击倒求援中的干员」）
       —— 整体降饱和 + 半透明 + 头顶「求援」标记 */
    if (o.down) {
      ctx.save();
      ctx.globalAlpha = 0.45;
      ctx.filter = 'grayscale(1) brightness(.7)';
    }
    /* 求援（再部署中）：**官方再部署标记三件套**（用户点名的 sprite_respawn_*；
       本作引擎里 o.down 的语义就是官方串里的「表现上同保全派驻被击倒求援中的干员」，
       所以这里正是这三张官方精灵的用途）：
         battle/sprite_respawn_back.png 182×188  底板（外圈 + REDEPLOY 字样 + 两侧方点）
         battle/sprite_respawn_ring.png 100×100  外圈（叠加发光）
         battle/sprite_respawn_cd.png   113×113  冷却圈
       引擎当前没有给 down 状态记剩余再部署秒数（o.down 是「求援」而不是「阵亡冷却」），
       所以**不编造进度弧**，cd 圈按官方原图静态叠上去；一旦将来有了倒计时数值，
       在这里按 progress 画弧即可。 */
    if (o.down && !isItem) {
      var dsp = [];
      var d1 = drawMarkSprite(ctx, 'down_back', p[0], p[1] + size * 0.10, 1.02, T, 0, 0.92, false);
      if (d1) dsp.push(d1);
      var d2 = drawMarkSprite(ctx, 'down_ring', p[0], p[1], 0.50, T, 0, 0.85, true);
      if (d2) dsp.push(d2);
      var d3 = drawMarkSprite(ctx, 'down_cd', p[0], p[1], 0.62, T, 0, 0.90, true);
      if (d3) dsp.push(d3);
      if (this._mdraws) this._mdraws.push({
        kind: 'down', x: o.x, y: o.y, lv: this.heightAt(o.x, o.y), color: '#ffffff', pulse: 1,
        layer: 'marker', order: 3, sprites: dsp,
        sprite: dsp.length ? dsp[0].key : null, spritePath: dsp.length ? dsp[0].path : null,
        px: p[0], py: p[1], T: T
      });
    }
    // 底座
    ctx.save();
    ctx.translate(p[0], p[1]);
    ctx.fillStyle = o.side === 'A' ? 'rgba(46,155,232,.90)' : 'rgba(18,199,155,.90)';
    ctx.beginPath(); ctx.ellipse(0, size * 0.42, size * 0.40, size * 0.17, 0, 0, Math.PI * 2); ctx.fill();
    // 朝向箭头
    var dir = o.facing === 1 ? 1 : o.facing === 3 ? -1 : 0;
    if (dir) {
      ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.beginPath(); ctx.moveTo(dir * size * 0.44, size * 0.42);
      ctx.lineTo(dir * size * 0.30, size * 0.34); ctx.lineTo(dir * size * 0.30, size * 0.50); ctx.closePath(); ctx.fill();
    }
    // 图标
    if (isDev) {
      /* 装置 / 召唤物：与关卡静态装置同一套「低调贴地小箱」观感（drawDevices），
         再加一条顶色带区分敌我（敌对装置红、我方装置/召唤物青绿）。
         血量由本函数末尾的统一血条绘制 —— 于是「装置可摧毁、有血量」在画面上可见。 */
      var dv = size * 0.40;
      ctx.fillStyle = o.hostile ? 'rgba(70,40,40,.95)' : 'rgba(40,45,52,.95)';
      ctx.fillRect(-dv, -dv * 1.15, dv * 2, dv * 1.7);
      ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1;
      ctx.strokeRect(-dv, -dv * 1.15, dv * 2, dv * 1.7);
      ctx.fillStyle = o.hostile ? 'rgba(255,120,110,.85)' : 'rgba(201,237,69,.85)';
      ctx.fillRect(-dv, -dv * 1.15, dv * 2, Math.max(1, dv * 0.24));
    } else if (isItem) {
      ctx.fillStyle = '#f8b729';
      ctx.beginPath(); ctx.arc(0, 0, size * 0.36, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#111'; ctx.font = 'bold ' + Math.round(size * 0.36) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('★', 0, 0);
    } else {
      var url = w.K.opIcon(o.name);
      var im = IMG[url] || img(url);
      var ci = w.K.clsInfo(o.cls);
      ctx.save();
      var mate = isMate(o.side);
      if (mate) {
        ctx.shadowColor = 'rgba(6,92,76,.95)'; ctx.shadowBlur = Math.max(4, size * 0.16);
      }
      /* 协作者着色 / 求援降饱和：原来用 ctx.filter（每个 drawImage 都要过一遍滤镜层），
         改成**预着色贴图**（像素等价、每帧零成本）。注意原来内层 filter 会覆盖外层
         的「求援」灰度，这里用同一个优先级还原。 */
      var iconSpec = mate ? MATE_TINT : (o.down ? DOWN_TINT : null);
      if (iconSpec) ctx.filter = 'none';
      // 底色（职业色）
      ctx.fillStyle = ci.color;
      ctx.beginPath(); ctx.arc(0, 0, size * 0.38, 0, Math.PI * 2); ctx.fill();
      if (im._ok) {
        ctx.beginPath(); ctx.arc(0, 0, size * 0.36, 0, Math.PI * 2); ctx.clip();
        ctx.drawImage(tintedTex(im, iconSpec), -size * 0.36, -size * 0.42, size * 0.72, size * 0.72);
      } else {
        // 无立绘/头像的干员（预备干员、Misery 等）：用官方职业图标占位
        var ci2 = IMG[ci.icon ? w.K.ui('battle', ci.icon) : ''] || (ci.icon ? img(w.K.ui('battle', ci.icon)) : null);
        if (ci2 && ci2._ok) {
          var cw = size * 0.5;
          ctx.globalAlpha = 0.92;
          ctx.drawImage(tintedTex(ci2, iconSpec), -cw / 2, -cw / 2 - size * 0.02, cw, cw);
          ctx.globalAlpha = 1;
        }
      }
      ctx.restore();
      // 选中 / 冻结 / 受击
      if (o.hitFlash > 0) { ctx.fillStyle = 'rgba(255,80,80,' + (o.hitFlash * 4) + ')'; ctx.beginPath(); ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2); ctx.fill(); }
      if (o.skillActive) { ctx.strokeStyle = '#ffd200'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, 0, size * 0.45, 0, Math.PI * 2); ctx.stroke(); }
      // 求援中：头顶「求援」标记
      if (o.down) {
        ctx.fillStyle = 'rgba(0,0,0,.7)';
        ctx.fillRect(-size * 0.34, -size * 0.66, size * 0.68, size * 0.24);
        ctx.fillStyle = '#ffd200';
        ctx.font = 'bold ' + Math.round(size * 0.17) + 'px "Microsoft YaHei",sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('求援', 0, -size * 0.54);
      }
    }
    ctx.restore();
    if (o.down) ctx.restore();

    // 血条
    var c = b.calc(o);
    var hpk = Math.max(0, o.hp / c.maxHp);
    var bw = T * 0.86, bh = Math.max(4, T * 0.055);
    var bx = p[0] - bw / 2, by = p[1] - T * 0.52;
    ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = isMate(o.side) ? '#12c79b' : '#019efe'; ctx.fillRect(bx, by, bw * hpk, bh);
    if (o.shield > 0) { ctx.fillStyle = '#ffd200'; ctx.fillRect(bx, by, bw * Math.min(1, o.shield / c.maxHp), bh); }
    // SP 条
    if (!isItem && o.spMax > 0) {
      var ky = by - bh - 3;
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 1, ky - 1, bw + 2, bh * 0.7 + 2);
      ctx.fillStyle = o.sp >= o.spMax ? '#ffd200' : '#f8b729';
      ctx.fillRect(bx, ky, bw * Math.min(1, o.sp / o.spMax), bh * 0.7);
    }
    // 名字（第 110 轮：默认不显示，?showname=1 对照）
    if (showName()) {
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.font = Math.round(T * 0.15) + 'px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(o.name, p[0], by - bh - (o.spMax > 0 ? bh : 0) - 4);
    }
    /* 技能就绪（图标回落路径）：第五轮B线 —— 标记从「干员右侧、和别人挤在一起」
       搬到**头顶正上方**（用户口径：标志是在头顶的）。只有黄色菱形，没有外圈。 */
    if (!isItem && o.spMax > 0 && o.sp >= o.spMax && !o.skillActive) {
      var sx = p[0], sy = p[1] - T * 1.62;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffd200'; ctx.fillRect(-T * 0.12, -T * 0.12, T * 0.24, T * 0.24);
      ctx.restore();
      ctx.fillStyle = '#111'; ctx.font = 'bold ' + Math.round(T * 0.11) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', sx, sy);
    }
  };

  Renderer.prototype.drawEnemy = function (ctx, o, T) {
    // route 里的坐标是「格子索引」，而干员用的是「格心 (x+.5)」：敌人渲染统一 +0.5，
    // 否则敌人会整体偏半格（表现为「敌人和目标点/干员错位」）
    var p = this.proj(o.fx + .5, o.fy + .5, this.heightAt(Math.round(o.fx), Math.round(o.fy)));
    var size = T * 0.95;
    var im = IMG[w.K.enArt(o.name)] || img(w.K.enArt(o.name));
    ctx.save();
    ctx.translate(p[0], p[1]);
    if (im._ok) {
      var iw = im.naturalWidth, ih = im.naturalHeight;
      var sc = size / Math.max(iw, ih);
      ctx.drawImage(im, -iw * sc / 2, -ih * sc * 0.82, iw * sc, ih * sc);
    } else {
      ctx.fillStyle = '#c0392b'; ctx.beginPath(); ctx.arc(0, -size * 0.25, size * 0.28, 0, Math.PI * 2); ctx.fill();
    }
    if (o.hitFlash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + (o.hitFlash * 3) + ')'; ctx.beginPath(); ctx.arc(0, -size * 0.25, size * 0.34, 0, Math.PI * 2); ctx.fill(); }
    if (o.stun > 0) { ctx.fillStyle = '#ffd200'; ctx.font = Math.round(size * 0.4) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.fillText('✦', 0, -size * 0.9); }
    ctx.restore();
    // 血条
    var hpk = Math.max(0, o.hp / o.maxHp);
    var bw = T * 0.76, bh = Math.max(4, T * 0.05);
    var bx = p[0] - bw / 2, by = p[1] - T * 0.78;
    ctx.fillStyle = 'rgba(0,0,0,.66)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = o.boss ? '#e6004c' : '#e8404a'; ctx.fillRect(bx, by, bw * hpk, bh);
    if (o.shared) { ctx.fillStyle = '#ffd200'; ctx.fillRect(bx + bw / 2 - 2, by - 6, 4, 5); }
  };

  /** 四向箭头轮盘：官方落位后围绕干员的朝向指示 */
  /* 逐格合法性配色表（键与 battle-screen 的 deployReason 返回的 code 一一对应）
     参考 参考项目 ui/gameLogic/placement.js：canPlace() 把「地形不允许 / 已被占用 /
     费用与部署位不够」拆成不同 code 返回，UI 再按 code 着色与提示。本项目原来是
     非黑即白的两种色，教练看不出「为什么这格不能放」。 */
  var CELL_COLOR = {
    ok: 'rgba(120,225,255,.16)',
    type: 'rgba(255,214,90,.26)',        // 地形在，但站位不符（近战位/远程位）
    terrain: 'rgba(255,90,90,.20)',      // 该格根本不能站人
    occupied: 'rgba(255,150,60,.26)',    // 已经有单位了
    global: 'rgba(150,165,190,.18)',     // 费用不足 / 部署位已满（整片同色）
    other: 'rgba(255,90,90,.20)'
  };
  var CELL_LABEL = {
    ok: '可部署', type: '站位不符', terrain: '该格不可部署',
    occupied: '已有单位', global: '费用/人数不足', other: '不可部署'
  };

  /** 光标处的小提示条（部署原因 / 朝向说明） */
  Renderer.prototype.drawHint = function (ctx, x, y, text, tone) {
    if (!text) return;
    var fs = Math.max(13, Math.round((this.T || 64) * 0.27));
    ctx.save();
    ctx.font = '600 ' + fs + 'px "Microsoft YaHei",sans-serif';
    var w2 = ctx.measureText(text).width + fs * 1.2;
    var h2 = fs * 1.75;
    var bx = x - w2 / 2, by = y - h2;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(bx, by, w2, h2, h2 / 2); else ctx.rect(bx, by, w2, h2);
    ctx.fillStyle = 'rgba(8,12,18,.84)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = (tone === 'bad') ? 'rgba(255,110,110,.95)'
      : (tone === 'warn') ? 'rgba(255,214,90,.95)' : 'rgba(120,225,255,.95)';
    ctx.stroke();
    ctx.fillStyle = '#f2f7ff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, x, by + h2 / 2 + 1);
    ctx.restore();
  };

  /** 部署界面左下角的图例（只在落位/选向阶段出现） */
  Renderer.prototype.drawDeployLegend = function (ctx, cells) {
    var fs = Math.max(12, Math.round((this.T || 64) * 0.22));
    var pad = fs * 0.55, box = fs * 0.82, gap = fs * 0.5;
    /* 放右上角：左下角被"干员详情"面板压住，图例会被挡掉 */
    var totalH = cells.length * (box + gap) - gap;
    var maxw0 = 0;
    ctx.font = '500 ' + fs + 'px "Microsoft YaHei",sans-serif';
    cells.forEach(function (c) { maxw0 = Math.max(maxw0, ctx.measureText(c[1]).width); });
    var x = this.area.x + this.area.w - (box + gap + maxw0) - pad * 2 - fs * 0.6;
    var y = this.area.y + fs * 0.8;
    ctx.save();
    ctx.font = '500 ' + fs + 'px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    var maxw = maxw0;
    ctx.fillStyle = 'rgba(8,12,18,.62)';
    ctx.fillRect(x - pad, y - pad, box + gap + maxw + pad * 2, totalH + pad * 2);
    cells.forEach(function (c, i) {
      var cy = y + i * (box + gap);
      ctx.fillStyle = c[0];
      ctx.fillRect(x, cy, box, box);
      ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1;
      ctx.strokeRect(x + .5, cy + .5, box - 1, box - 1);
      ctx.fillStyle = 'rgba(240,246,255,.92)';
      ctx.fillText(c[1], x + box + gap, cy + box / 2);
    });
    ctx.restore();
  };

  Renderer.prototype.drawDirWheel = function (ctx, gx, gy, facing, ok) {
    var lv = this.heightAt(gx, gy);
    var c = this.proj(gx + .5, gy + .5, lv);
    var T = this.tileSize(gx + .5, gy + .5, lv);
    var cx = c[0], cy = c[1];
    var dist = T * 0.86;
    var s = T * 0.30;
    var DIRS = [[1, 0, 1], [0, 1, 2], [-1, 0, 3], [0, -1, 4]];
    var PTS = {
      1: [[1, 0], [-0.75, -1], [-0.75, 1]],
      3: [[-1, 0], [0.75, -1], [0.75, 1]],
      2: [[0, 1], [-1, -0.75], [1, -0.75]],
      4: [[0, -1], [-1, 0.75], [1, 0.75]]
    };
    ctx.save();
    /* 当前朝向：从格心拉一条指示线 + 在箭头上加一圈光晕 —— 参考 参考项目
       ui/facingWheel.js：方向一旦选定，那一侧的箭头会"点亮"，其它三个退成暗色描边。
       本项目原来只有颜色差，透视缩小后几乎看不出选了哪一边。 */
    var act = null;
    for (var q = 0; q < 4; q++) if (DIRS[q][2] === facing) act = DIRS[q];
    if (act && !w.BRender.__simplePreview) {
      var ax0 = cx + act[0] * dist, ay0 = cy + act[1] * dist;
      var t0 = (Date.now() % 1000) / 1000;
      ctx.strokeStyle = ok ? 'rgba(255,214,0,.55)' : 'rgba(255,90,90,.55)';
      ctx.lineWidth = Math.max(2, T * 0.035);
      ctx.setLineDash([Math.max(4, T * 0.09), Math.max(3, T * 0.06)]);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(ax0, ay0); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(ax0, ay0, s * (1.25 + t0 * 0.35), 0, Math.PI * 2);
      ctx.strokeStyle = ok ? 'rgba(255,214,0,' + (0.75 - t0 * 0.5) + ')' : 'rgba(255,90,90,' + (0.75 - t0 * 0.5) + ')';
      ctx.lineWidth = Math.max(1.5, T * 0.03);
      ctx.stroke();
    }
    for (var i = 0; i < 4; i++) {
      var d = DIRS[i], on = (facing === d[2]);
      var ax = cx + d[0] * dist, ay = cy + d[1] * dist;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.beginPath();
      var pts = PTS[d[2]];
      for (var k = 0; k < 3; k++) { var X = pts[k][0] * s, Y = pts[k][1] * s * 0.9; if (k === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y); }
      ctx.closePath();
      ctx.fillStyle = on ? (ok ? 'rgba(255,214,0,.98)' : 'rgba(255,80,80,.98)') : 'rgba(255,255,255,.62)';
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, s * 0.16); ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  };

  /** 一格最终用哪一档颜色（**全局原因优先**：没钱/没部署位时整片同色）。
      抽成纯函数，探针可以直接断言这个优先级。 */
  Renderer.prototype.cellCode = function (pv, x, y, gWhy) {
    if (gWhy && gWhy.k) return gWhy.k;
    if (pv.cellAt) return pv.cellAt(x, y);
    return pv.okAt(x, y) ? 'ok' : 'terrain';
  };

  Renderer.prototype.drawOverlay = function (ctx, b) {
    var self = this;
    // 部署预览：整格高亮 + 攻击范围 + 落点框 + 朝向轮盘 + 半透明干员
    if (this.preview) {
      var pv = this.preview;
      var lvl = function (x, y) { return self.heightAt(x, y); };
      /* 与格子无关的全局原因（费用不足）每帧只问一次，然后**整片**用同一种色 —— 
         玩家一眼就能分清"是没钱"还是"这个格子不行"。 */
      /* 对照开关（和 w.BRender.__spineLegacy 一个路子）：
         __simplePreview = true → 退回旧版的"红/蓝两色、无图例、无原因提示"部署预览，
         用来给改造前后拍对照截图，也方便将来回归时逐项确认。 */
      var simple = !!w.BRender.__simplePreview;
      var gWhy = (!simple && pv.global) ? pv.global() : null;
      ctx.save();
      for (var yy = 0; yy < b.H; yy++) {
        for (var xx = 0; xx < b.W; xx++) {
          /* 近战位/远程位**都要**上色：只画"本站位能站"的格子，
             会把「该格只能放近战」这种原因彻底藏掉（那正是玩家最需要看到的反馈）。 */
          if (!w.AKBattle.buildable(b.grid, xx, yy, pv.isMelee) &&
              !w.AKBattle.buildable(b.grid, xx, yy, !pv.isMelee)) continue;
          var code = simple ? (pv.okAt(xx, yy) ? 'ok' : 'terrain') : self.cellCode(pv, xx, yy, gWhy);
          path(ctx, self.tileQuad(xx, yy, lvl(xx, yy)));
          ctx.fillStyle = CELL_COLOR[code] || CELL_COLOR.terrain;
          ctx.fill();
        }
      }
      var cells = w.BF.rangeCells(pv.rangeId, pv.facing);
      cells.forEach(function (c) {
        var x = pv.x + c[0], y = pv.y + c[1];
        if (x < 0 || y < 0 || y >= b.H || x >= b.W) return;
        var lv = lvl(x, y);
        path(ctx, self.tileQuad(x, y, lv));
        ctx.fillStyle = 'rgba(249,119,9,.28)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(249,119,9,.90)';
        ctx.lineWidth = Math.max(1.5, self.tileSize(x + .5, y + .5, lv) * 0.02);
        ctx.stroke();
      });
      if (pv.x >= 0 && pv.y >= 0) {
        var hereCode = self.cellCode(pv, pv.x, pv.y, gWhy);
        var okHere = (hereCode === 'ok');
        var lvH = lvl(pv.x, pv.y);
        var T = self.tileSize(pv.x + .5, pv.y + .5, lvH);
        var cp = self.proj(pv.x + .5, pv.y + .5, lvH);
        // 半透明干员头像，明确「要放的是谁」
        if (pv.name) {
          var im2 = IMG[w.K.opIcon(pv.name)] || img(w.K.opIcon(pv.name));
          if (im2._ok) {
            var iw2 = im2.naturalWidth, ih2 = im2.naturalHeight;
            var sc2 = T / Math.max(iw2, ih2) * 0.95;
            ctx.globalAlpha = 0.75;
            ctx.drawImage(im2, cp[0] - iw2 * sc2 / 2, cp[1] - ih2 * sc2 * 0.75, iw2 * sc2, ih2 * sc2);
            ctx.globalAlpha = 1;
          }
        }
        path(ctx, self.tileQuad(pv.x, pv.y, lvH));
        ctx.strokeStyle = okHere ? '#ffffff' : (hereCode === 'type' ? '#ffd65a' : '#ff5555');
        ctx.lineWidth = Math.max(3, T * 0.05);
        ctx.stroke();
        self.drawDirWheel(ctx, pv.x, pv.y, pv.facing, okHere);
        /* 光标处一句话说清"为什么不能放"（原来只有红/蓝两色，玩家得靠猜） */
        if (!simple) {
          var hint = '';
          if (gWhy) hint = gWhy.why;
          else if (!okHere && pv.cellWhy) hint = pv.cellWhy(pv.x, pv.y);
          if (hint) self.drawHint(ctx, cp[0], cp[1] - T * 0.15, hint, hereCode === 'type' ? 'warn' : 'bad');
          else self.drawHint(ctx, cp[0], cp[1] - T * 0.15, '左键确认 · 右键/ESC 取消', 'ok');
        }
      }
      /* 图例：只在落位/选向阶段出现 */
      if (!simple) self.drawDeployLegend(ctx, [
        [CELL_COLOR.ok, CELL_LABEL.ok],
        [CELL_COLOR.type, CELL_LABEL.type],
        [CELL_COLOR.occupied, CELL_LABEL.occupied],
        [CELL_COLOR.terrain, CELL_LABEL.terrain],
        [CELL_COLOR.global, CELL_LABEL.global]
      ]);
      ctx.restore();
    }
    // 标记（整格）
    if (b.markers) {
      b.markers.forEach(function (m) {
        var lvM = self.heightAt(m.x, m.y);
        ctx.save();
        ctx.strokeStyle = m.side === 'A' ? '#18b7f0' : '#1fc9a0';
        ctx.lineWidth = 4;
        path(ctx, self.tileQuad(m.x, m.y, lvM)); ctx.stroke();
        ctx.setLineDash([8, 6]);
        var grow = (Date.now() % 900) / 900;
        var c = self.proj(m.x + .5, m.y + .5, lvM);
        var s = self.tileSize(m.x + .5, m.y + .5, lvM) * (0.5 + grow * 0.35);
        ctx.beginPath(); ctx.arc(c[0], c[1], s, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      });
    }
  };


  /* ==========================================================================
     官方战斗小人渲染（干员 + 敌人）
     加载/重试/角色映射全部在 js/battle/anim.js（构建期已把片段名固化成表）；
     这里只做两件事：① 把逻辑状态翻译成动画角色 ② 按相机投影摆放骨架。
     ========================================================================== */
  /* ==========================================================================
     Spine 小人渲染加速（画面等价）
     --------------------------------------------------------------------------
     官方小人是**带蒙皮网格的骨架**：一个干员约 700 个三角形，实测 99.5% 的三角形
     彼此仿射变换不同（真在形变），所以**不能**合并成四边形/矩形。
     js/vendor/spine-canvas.js 自带的 triangleRendering 会对每个三角形做一次
     「整张贴图 drawImage + 三角形 clip」，一帧十几个单位就是上万次 clip+drawImage。
     实测（IG-1 / 13 个单位 / headless）三层开销：
       · 每三角形整图 drawImage + clip          ≈107 ms/帧
       · 每三角形一次 ctx.filter（协作者着色）  ≈170 ms/帧
       · 每三角形一次 ctx.shadowBlur（墨绿描边）≈266 ms/帧
     这里把三层逐个换成语义等价的快路径（见 文档/74-战斗性能优化.md）：
       ① 三角形改用 pattern 填充：把三角形放进**贴图坐标系**再 fill，pattern 随 CTM
          一起变换 —— 不需要 clip，也不画整张贴图（实测 1.74x，像素等价）。
       ② 协作者着色改用**预着色贴图**：把 CSS 滤镜的线性颜色矩阵提前烘到贴图副本上，
          烘焙一次、之后每帧零成本。
       ③ 墨绿描边：整只小人先画进离屏画布，再**一次性**带 shadowBlur 合成
          —— 从每三角形一次模糊层变成每只小人一次。
     兜底/对照开关：w.BRender.__spineLegacy = true 可完全回到原版渲染。
     ========================================================================== */
  var MATE_TINT = "brightness(.58) saturate(.7)";    // 协作者：较黑的模型
  var DOWN_TINT = "grayscale(1) brightness(.7)";     // 目标点沦陷：整体降饱和
  var MATE_OUTLINE = "rgba(6,92,76,.95)";            // 协作者的墨绿色描边

  /** 饱和度矩阵（Rec.709 亮度系数，与 CSS saturate() 一致） */
  function saturateM(s) {
    return [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
            0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
            0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s];
  }
  /** CSS 滤镜串（本项目只用到 brightness/saturate/grayscale）→ 3x3 颜色矩阵；不认识就返回 null */
  function filterMatrix(spec) {
    /* BUG（已修）：原来是 split(/s+/) —— 漏了反斜杠，按**字母 s** 切分；
       后面那条正则也漏了转义（[d.] 应为 [\d.]）并且没有 CSS 函数的字面括号。
       结果 "brightness(.58) saturate(.7)" 一个 token 都匹配不上 → 本函数**恒返回 null**
       → tintedTex() 对任何 spec 都直接返回原图，协作者"较黑模型"与求援降饱和全线失效。 */
    var parts = String(spec).trim().split(/\s+/), m = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    for (var i = 0; i < parts.length; i++) {
      var mm = /^([a-z]+)\((-?[\d.]+)(%?)\)$/.exec(parts[i] || "");
      if (!mm) return null;
      var f = parseFloat(mm[2]) / (mm[3] === "%" ? 100 : 1), cm;
      if (mm[1] === "brightness") cm = [f, 0, 0, 0, f, 0, 0, 0, f];
      else if (mm[1] === "grayscale") cm = saturateM(1 - f);
      else if (mm[1] === "saturate") cm = saturateM(f);
      else return null;
      var o = new Array(9);                       // o = cm ∘ m（先 m 后 cm，与 CSS 从左到右一致）
      for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) {
        o[r * 3 + c] = cm[r * 3] * m[c] + cm[r * 3 + 1] * m[3 + c] + cm[r * 3 + 2] * m[6 + c];
      }
      m = o;
    }
    return m;
  }
  /* 贴图 → 着色副本缓存（WeakMap：图没了缓存自动回收） */
  var TINT_CACHE = (typeof WeakMap === "function") ? new WeakMap() : null;
  /** 把贴图按 CSS 滤镜烘成着色副本；同一张图 + 同一滤镜只做一次像素运算 */
  function tintedTex(im, spec) {
    if (!im || !spec || !TINT_CACHE) return im;
    var m = filterMatrix(spec);
    if (!m) return im;
    var e = TINT_CACHE.get(im);
    if (!e) { e = {}; TINT_CACHE.set(im, e); }
    if (e[spec]) return e[spec];
    var w0 = im.naturalWidth || im.width, h0 = im.naturalHeight || im.height;
    if (!w0 || !h0) return im;
    try {
      var c = document.createElement("canvas");
      c.width = w0; c.height = h0;
      var g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(im, 0, 0);
      var d = g.getImageData(0, 0, w0, h0), p = d.data;
      for (var i = 0; i < p.length; i += 4) {
        var r = p[i], gg = p[i + 1], b = p[i + 2];
        p[i] = m[0] * r + m[1] * gg + m[2] * b;
        p[i + 1] = m[3] * r + m[4] * gg + m[5] * b;
        p[i + 2] = m[6] * r + m[7] * gg + m[8] * b;
      }
      g.putImageData(d, 0, 0);
      e[spec] = c;
      return c;
    } catch (err) { return im; }                  // 读像素失败（跨域等）→ 退回原图
  }
  /** 每个 ctx 缓存一份 pattern；创建时把 CTM 归零，避免把当时的状态烘进去 */
  function patternFor(R, im) {
    if (!R._pat) R._pat = new Map();
    var p = R._pat.get(im);
    if (p) return p;
    var ctx = R.ctx, sv = null;
    if (ctx.getTransform) { sv = ctx.getTransform(); ctx.setTransform(1, 0, 0, 1, 0, 0); }
    p = ctx.createPattern(im, "no-repeat");
    if (sv) ctx.setTransform(sv);
    R._pat.set(im, p);
    return p;
  }

  /** 快路径：逐三角形 pattern 填充（等价于原版的「整图 + 三角形 clip」） */
  function spineFastDraw(skeleton) {
    var sp = w.spine, ctx = this.ctx, order = skeleton.drawOrder;
    var tint = w.BRender.__spineTint || null;
    var base = ctx.getTransform ? ctx.getTransform() : null;
    var ident = !base || (base.a === 1 && base.b === 0 && base.c === 0 && base.d === 1 && base.e === 0 && base.f === 0);
    var QUAD = sp.canvas.SkeletonRenderer.QUAD_TRIANGLES;
    var sc = skeleton.color, curImg = null;
    for (var i = 0, n = order.length; i < n; i++) {
      var slot = order[i];
      if (!slot.bone.active) continue;
      var att = slot.getAttachment();
      if (!att) continue;
      var al = sc.a * slot.color.a * att.color.a;
      if (al <= 0.002) continue;                   // 全透明：原版也画不出任何像素
      var im, verts, tris;
      if (att instanceof sp.RegionAttachment) {
        verts = this.computeRegionVertices(slot, att, false); tris = QUAD;
        im = att.region.texture.getImage();
      } else if (att instanceof sp.MeshAttachment) {
        verts = this.computeMeshVertices(slot, att, false); tris = att.triangles;
        im = att.region.renderObject.texture.getImage();
      } else continue;
      if (tint) {
        if (w.BRender.__tintLegacy) { if (ctx.filter !== tint) ctx.filter = tint; }   // 对照用：原版逐附件滤镜
        else im = tintedTex(im, tint);
      }
      if (!im) continue;
      ctx.globalAlpha = al;
      if (im !== curImg) { curImg = im; ctx.fillStyle = patternFor(this, im); }
      var IW = im.width, IH = im.height;
      for (var j = 0, tn = tris.length; j < tn; j += 3) {
        var i1 = tris[j] * 8, i2 = tris[j + 1] * 8, i3 = tris[j + 2] * 8;
        var x0 = verts[i1], y0 = verts[i1 + 1], a0 = verts[i1 + 6] * IW, b0 = verts[i1 + 7] * IH;
        var x1 = verts[i2], y1 = verts[i2 + 1], a1 = verts[i2 + 6] * IW, b1 = verts[i2 + 7] * IH;
        var x2 = verts[i3], y2 = verts[i3 + 1], a2 = verts[i3 + 6] * IW, b2 = verts[i3 + 7] * IH;
        var u1 = a1 - a0, v1 = b1 - b0, u2 = a2 - a0, v2 = b2 - b0;
        var det = u1 * v2 - u2 * v1;
        if (det === 0 || !isFinite(det)) continue;
        var inv = 1 / det, dx1 = x1 - x0, dy1 = y1 - y0, dx2 = x2 - x0, dy2 = y2 - y0;
        var ma = (v2 * dx1 - v1 * dx2) * inv, mb = (v2 * dy1 - v1 * dy2) * inv;
        var mc = (u1 * dx2 - u2 * dx1) * inv, md = (u1 * dy2 - u2 * dy1) * inv;
        var me = x0 - ma * a0 - mc * b0, mf = y0 - mb * a0 - md * b0;
        if (ident) ctx.setTransform(ma, mb, mc, md, me, mf);
        else ctx.setTransform(base.a * ma + base.c * mb, base.b * ma + base.d * mb,
                              base.a * mc + base.c * md, base.b * mc + base.d * md,
                              base.a * me + base.c * mf + base.e, base.b * me + base.d * mf + base.f);
        ctx.beginPath();
        ctx.moveTo(a0, b0); ctx.lineTo(a1, b1); ctx.lineTo(a2, b2);
        ctx.fill();                                // pattern 随 CTM 变换 → 与 clip+drawImage 等价
      }
    }
    if (w.BRender.__tintLegacy && ctx.filter !== 'none') ctx.filter = 'none';
    if (base) ctx.setTransform(base);
    ctx.globalAlpha = 1;
  }

  /** 离屏合成一只小人：返回 {cv,x,y}，失败返回 null（调用方退回原版）。
      tint=null 表示不着色 —— 这条路也是**唯一能让"整体透明度"生效**的地方：
      vendor/spine-canvas.js 在每个附件上都绝对赋值 globalAlpha 再复位成 1，
      所以外层 ctx.globalAlpha 对小人不起作用，必须经离屏层合成才乘得上去。 */
  function unitLayer(ent, sk, T, tint) {
    try {
      var b = ent._spB || (ent._spB = { x: 0, y: 0, set: function (x, y) { this.x = x; this.y = y; } });
      var s = ent._spS || (ent._spS = { x: 0, y: 0, set: function (x, y) { this.x = x; this.y = y; } });
      var tmp = ent._spT || (ent._spT = []);
      sk.getBounds(b, s, tmp);
      var blur = Math.max(4, T * 0.13);
      var pad = Math.ceil(blur * 2 + 6);
      var x0 = Math.floor(b.x - pad), y0 = Math.floor(b.y - pad);
      /* BUG（已修）：这里原来用的是 s.x / s.y 的**绝对值**（那是屏幕坐标，动辄上千），
         而 x0 已经减掉了 b.x —— 于是画布被开成「屏幕坐标那么大」，
         地图右半屏的单位必然超过下面的 1200 上限 → unitLayer 直接 return null，
         整条离屏合成（协作者着色/描边、以及新增的 alpha 合成）被**静默跳过**，
         表现为同一局里左右两侧的渲染不一致。宽高应当只取包围盒的**跨度**。 */
      var w0 = Math.ceil(s.x - b.x) + pad * 2 + 4, h0 = Math.ceil(s.y - b.y) + pad * 2 + 4;
      if (!(w0 > 0) || !(h0 > 0) || w0 > 2400 || h0 > 2400) return null;
      var c = ent._spCv;
      if (!c) c = ent._spCv = document.createElement("canvas");
      if (c.width < w0) c.width = w0;
      if (c.height < h0) c.height = h0;
      var g = c.getContext("2d");
      if (!c._rend) c._rend = new w.spine.canvas.SkeletonRenderer(g);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.width, c.height);
      g.translate(-x0, -y0);
      var prev = w.BRender.__spineTint;
      w.BRender.__spineTint = tint || null;
      try { c._rend.draw(sk); } finally { w.BRender.__spineTint = prev; }
      g.setTransform(1, 0, 0, 1, 0, 0);
      return { cv: c, x: x0, y: y0 };
    } catch (e) { return null; }
  }

  /**
   * 一次性把 spine 渲染器接到**运行时自带的批处理路径**（保留原版与旧 pattern 路径做兜底/对照）
   *   · 默认      → SkeletonRenderer.prototype.drawBatched（区域附件一次仿射 blit；网格附件按贴图 mip
   *                 逐三角形 setTransform+fill；见 js/vendor/spine-canvas.js 顶部说明）
   *   · __spinePattern = true → 旧的逐三角形整图 pattern 路径（对照用）
   *   · __spineLegacy  = true → 原版 drawTriangles / drawImages
   *   · __spineSmooth  = true → 网格附件保留双线性（默认关：mip 已与屏幕同档，关掉更快也更锐）
   * 着色（协作者配色）通过 imageResolver 钩子把贴图换成同尺寸的预着色副本，逐帧零滤镜开销。
   */
  function installFastSpine() {
    if (!w.spine || !w.spine.canvas || !w.spine.canvas.SkeletonRenderer) return false;
    var proto = w.spine.canvas.SkeletonRenderer.prototype;
    if (proto.__crFast) return true;
    var orig = proto.draw;
    w.BRender.__spineOriginalDraw = orig;
    proto.draw = function (skeleton) {
      if (w.BRender.__spineLegacy) return orig.call(this, skeleton);
      var tint = w.BRender.__spineTint || null;
      if (w.BRender.__spinePattern || w.BRender.__tintLegacy) {
        try { return spineFastDraw.call(this, skeleton); }
        catch (e) {
          w.BRender.__spineLegacy = true;
          if (w.console) console.warn("[render] Spine 旧 pattern 路径异常，已回退原版：" + (e && e.message));
          return orig.call(this, skeleton);
        }
      }
      if (this.batchedRendering === undefined) return orig.call(this, skeleton);   // 运行时没有批处理路径
      this.batchedRendering = true;
      this.nearest = !w.BRender.__spineSmooth;
      if (tint !== this._crTint) {                 // 只在着色档位变化时换钩子（避免逐帧建闭包）
        this._crTint = tint;
        this.imageResolver = tint ? (function (spec) {
          return function (im) { return tintedTex(im, spec); };
        })(tint) : null;
      }
      try { return this.drawBatched(skeleton); }
      catch (e) {
        w.BRender.__spineLegacy = true;            // 出任何意外就永久退回原版，绝不让画面消失
        if (w.console) console.warn("[render] Spine 批处理路径异常，已回退原版：" + (e && e.message));
        return orig.call(this, skeleton);
      }
    };
    proto.__crFast = true;
    return true;
  }
  w.BRender.__spineLegacy = false;
  w.BRender.__spinePattern = false;    // 对照：true = 旧的逐三角形整图 pattern 路径
  w.BRender.__spineSmooth = false;     // true = 网格附件保留双线性（默认关，走 mip + 最近邻）
  w.BRender.__tintLegacy = false;      // 对照：true = 逐附件 ctx.filter 着色
  w.BRender.__outlineLegacy = false;   // 对照：true = 逐三角形 shadowBlur 描边
  w.BRender.__spineTint = null;
  /* URL 开关（第九十八轮 W1）：怀疑"是不是渲染路径把骨架画坏了"时，**不用改代码**就能二分：
       ?spinelegacy=1   → 完全回到原版 drawImages/drawTriangles（最慢、最保守）
       ?spinepattern=1  → 旧的逐三角形 pattern 快路径
       ?spinesmooth=1   → 网格附件保留双线性（默认走 mip + 最近邻）
       ?unitoldscale=1  → 屏上高度分母回到「绑定姿势包围盒」（第八十六轮以前的口径）
       ?tintlegacy=1 / ?outlinelegacy=1 → 着色 / 描边的旧实现 */
  if (/[?&]spinelegacy=1/.test(location.search)) w.BRender.__spineLegacy = true;
  if (/[?&]spinepattern=1/.test(location.search)) w.BRender.__spinePattern = true;
  if (/[?&]spinesmooth=1/.test(location.search)) w.BRender.__spineSmooth = true;
  if (/[?&]unitoldscale=1/.test(location.search)) w.BRender.__unitScaleLegacy = true;
  if (/[?&]tintlegacy=1/.test(location.search)) w.BRender.__tintLegacy = true;
  if (/[?&]outlinelegacy=1/.test(location.search)) w.BRender.__outlineLegacy = true;
  if (/[?&]oldpreview=1/.test(location.search)) w.BRender.__simplePreview = true;
  installFastSpine();

  var SPINE_REND = null;
  function spineRend(ctx) {
    if (!SPINE_REND && w.spine && w.spine.canvas) {
      installFastSpine();
      SPINE_REND = new w.spine.canvas.SkeletonRenderer(ctx);
      SPINE_REND.triangleRendering = true;   // 原版回退路径仍需要三角渲染，否则网格附件不可见
    }
    return SPINE_REND;
  }

  /** 朝向 → 正/背面（官方：朝上用背面，其余用正面；朝左靠水平镜像） */
  function sideForFacing(facing) { return facing === 4 ? 'back' : 'front'; }
  /** 落地动作（Start）的时长：一个干员一次，取正/反面里较长的那套 */
  function deployDur(ent) {
    if (ent._depDur != null) return ent._depDur;
    var d = 0;
    try {
      d = Math.max(w.BAnim.dur(ent.charId, 'front', 'start') || 0, w.BAnim.dur(ent.charId, 'back', 'start') || 0);
    } catch (e) { d = 0; }
    ent._depDur = d;
    return d;
  }
  /** 实体逻辑状态 → 动画角色 */
  function roleFor(ent) {
    if (ent.dead) return 'die';
    /* 目标点沦陷 → 干员停止行动（官方：表现上同被击倒求援中的干员）。不要再站姿 idle。
       有官方 Stun 动作就用它表达"无法行动"；模型缺这一段时保持原判定，绝不因此整只退回图标。 */
    if (ent.down && ent.kind !== 'enemy' && w.BAnim && w.BAnim.hasRole &&
        w.BAnim.hasRole(ent.charId, sideForFacing(ent.facing), 'stun')) return 'stun';
    if (ent.kind === 'enemy') {
      if (ent.stun > 0) return 'stun';
      /* 攻击前瞻（文档/90 §5.5 ①）：起手窗口内也算攻击 —— 让挥砍在**命中帧之前**就开始演。
         ent.atkWindup 由引擎每 tick 刷新（= windupT > 0）；引擎/数据缺失时它是 undefined，
         真假判断安全，退化成改动前的角色判定。 */
      if (ent.blocked || ent.atkWindup) return 'attack';
      return (ent.isRanged && (ent.cd > 0 || ent.atkWindup)) ? 'attack' : 'move';
    }
    if (ent.skillActive) return 'skill';
    if (ent.actionTimer > 0 || ent.atkWindup) return 'attack';
    /* 落地演出：从「第一次被画到」起算（_depT 由 drawEntities 每帧累加）。
       原来这里读的是引擎侧的 _deployed，而 drawEntities 在画之前就把它置 true 了，
       于是 'start' 分支**永远走不到** —— 官方的落地动作从来没播过。 */
    if (ent._depT != null) { var dd = deployDur(ent); if (dd > 0 && ent._depT < dd) return 'start'; }
    return 'idle';
  }
  /* 官方常量（来自参考项目对官方客户端的研究，已互证）：
     · 飞行单位的悬浮高度是**模型无关的常量** Vector3(0,0.35,0)，换算成格子 = 0.35/0.27 ≈ 1.3 格
     · 官方所有敌人动画都**不位移身体**（root 位移实测 0.000 格），纵向位置全由渲染层决定
     · 倒地动画最长约 8 秒（盐风主教昆图斯 7.97s），所以不能按固定 1.4s 截断 */
  var FLY_HOVER = 1.3;
  /* 脚底锚点校正量（格）：实测包围盒下沿比脚底高 0.03~0.09 格（随动画帧摆动），
     取 0.04 —— 正好把鞋底压到格心那条线上，又不会让单位整体陷进格子前沿。 */
  var FOOT_BIAS = 0.04;

  /* 覆盖绘制：优先官方小人，缺模型时回退到官方头像/立绘图标 */
  var _drawOpIcon = Renderer.prototype.drawOp;
  var _drawEnemyIcon = Renderer.prototype.drawEnemy;

  Renderer.prototype.drawEntities = function (ctx, b, dt) {
    var self = this;
    this._spineBudget = this._spineCap || 18;
    var list = [];
    function dieKeep(gid) {
      // 用模型自己的 Die 片段时长（官方最长 7.97s），没有就退回 1.4s
      var d = gid && w.BAnim ? w.BAnim.dur(gid, 'front', 'die') : 0;
      if (!d) d = gid && w.BAnim ? w.BAnim.dur(gid, 'back', 'die') : 0;
      return Math.min(8, Math.max(1.2, d || 1.4));
    }
    /* 第 109 轮：出界单位不画（照参考 units.js 的 culled 语义 —— 视口外不动画不绘制）。
       被位移推出地图 / 坠出图外仍存活或播放死亡动画的单位，手脚残影不再出现在地图两侧空白区。 */
    function onMap(x, y) { return x >= -0.6 && y >= -0.6 && x < b.W + 0.6 && y < b.H + 0.6; }
    b.ops.forEach(function (o) {
      if (!o.dead) {
        if (o._depT == null) o._depT = 0; else o._depT += dt;   // 落地演出计时（见 roleFor）
        if (onMap(o.x, o.y)) list.push({ o: o, kind: 'op' });
      }
      else {
        if (o._dieT == null) o._dieT = dieKeep(o.charId);
        if (o._dieT > 0 && onMap(o.x, o.y)) list.push({ o: o, kind: 'op', dying: true });
      }
    });
    b.enemies.forEach(function (e) {
      if (!e.dead && !e.reachedEnd) { if (onMap(e.fx, e.fy)) list.push({ o: e, kind: 'enemy' }); }
      else if (e.dead) {
        if (e._dieT == null) e._dieT = dieKeep(e.key);
        if (e._dieT > 0 && onMap(e.fx, e.fy)) list.push({ o: e, kind: 'enemy', dying: true });
      }
    });
    function entXY(o) {
      return o.kind === 'enemy' ? [o.fx + .5, o.fy + .5] : [o.x + .5, o.y + .5];
    }
    list.sort(function (a, c) {
      var A = entXY(a.o), C = entXY(c.o);
      /* depth 语义已统一为「越大越远」，所以这里取降序 —— 远的先画 */
      return self.cam.depth(C[0], C[1], self.heightAt(Math.round(C[0]), Math.round(C[1]))) -
             self.cam.depth(A[0], A[1], self.heightAt(Math.round(A[0]), Math.round(A[1])));
    });
    /* 第 105 轮 · 可读性：单位贴地阴影（照抄参考 units.js shadow 层口径：
       椭圆渐变、alpha≈0.5、宽≈0.95T（boss 1.55T）、永远贴在所在格顶面上；
       飞行单位阴影留在其下方地面格 —— 参考的 shadowZ 语义）。画在单位之前（shadow 层）。 */
    list.forEach(function (it) {
      var o = it.o;
      var gx = o.kind === 'enemy' ? Math.round(o.fx) : Math.round(o.x);
      var gy = o.kind === 'enemy' ? Math.round(o.fy) : Math.round(o.y);
      if (gx < 0 || gy < 0 || gx >= b.W || gy >= b.H) return;
      var h = self.heightAt(gx, gy);
      var q = self.proj(gx + .5, gy + .5, h);
      var T = self.tileSize(gx + .5, gy + .5, h);
      if (!(T > 0)) return;
      var w = T * (o.boss ? 1.55 : 0.95), al = 0.5 * (it.dying ? 0.35 : 1);
      var grad = ctx.createRadialGradient(q[0], q[1], w * 0.06, q[0], q[1], w * 0.5);
      grad.addColorStop(0, 'rgba(0,0,0,' + (0.44 * al).toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(q[0], q[1], w * 0.5, w * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
    list.forEach(function (it) {
      var o = it.o;
      if (it.dying) {
        /* BUG（已修）：这里原来写的是 DIE_KEEP —— 全工程没有这个全局（同段 2701 行已改名 dieKeep()），
           一旦命中就是 ReferenceError，会把 requestAnimationFrame 主循环打断。 */
        if (o._dieT == null) o._dieT = dieKeep(it.kind === 'enemy' ? o.key : o.charId);
        o._dieT -= dt;
        if (o._dieT <= 0) return;
      }
      var gx = o.kind === 'enemy' ? o.fx + .5 : o.x + .5;
      var gy = o.kind === 'enemy' ? o.fy + .5 : o.y + .5;
      var hl = self.heightAt(Math.round(gx), Math.round(gy));
      var p = self.proj(gx, gy, hl);
      var T = self.tileSize(gx, gy, hl);      // 透视：越近的格子越大
      var gid = (it.kind === 'enemy') ? o.key : o.charId;
      var ok = false;
      var onScreen = p[0] > -320 && p[0] < self.cv.width + 320 && p[1] > -380 && p[1] < self.cv.height + 260;
      /* 官方「隐形」：隐形中的敌人半透明显示（远程单位无法选中，见 engine.enemiesInRange） */
      var inv = (it.kind === 'enemy' && o.invisible > 0);
      /* 本帧这只单位的整体透明度：隐形敌人 0.35、倒地淡出按 _dieT 收尾。
         BUG（已修）：原来算出的 al 从未被使用（globalAlpha 又写死 1），而且那段位于
         drawUnit/drawBars **之后**，即使填上也包不住已经画完的内容 —— 死亡单位不会淡出、
         隐形敌人半透明完全不生效。现在把 alpha 交给 drawUnit 走离屏合成
         （spine 内部会在每个附件上绝对赋值 globalAlpha 再复位，外层设不住）。 */
      var alpha = 1;
      if (inv) alpha *= 0.35;
      if (it.dying) alpha *= Math.max(0, Math.min(1, o._dieT / 0.7));
      var downTint = (it.kind === 'op' && o.down && o.kind !== 'item') ? DOWN_TINT : null;
      if (alpha < 1) ctx.globalAlpha = alpha;         // 图标回退路径直接用（canvas 会照乘）
      if (onScreen && gid && w.BAnim && w.BAnim.hasModel(gid) && self._spineBudget > 0) {
        if (self.drawUnit(ctx, o, gid, p, T, dt, it.kind, alpha, downTint)) { ok = true; self._spineBudget--; }
      }
      if (!ok) {
        if (it.kind === 'op') _drawOpIcon.call(self, ctx, o, T, b);
        else _drawEnemyIcon.call(self, ctx, o, T, b);
      } else {
        ctx.globalAlpha = 1;                    // 血条 / 求援标记保持满不透明（可读性）
        self.drawBars(ctx, o, T, p, b, it.kind);
        /* 求援：官方再部署三件套 + 头顶「求援」。旧 drawOp 里那一段原来只有"没有模型"的
           干员才看得到 —— 有官方 Q 版小人的干员被击倒求援时画面毫无变化。 */
        if (o.down) self.drawDownMark(ctx, o, p, T, it.kind);
      }
      ctx.globalAlpha = 1;                      // 小人 / 图标两条路径都要还原
    });
  };

  /* --------------------------------------------------------------------------
     单位包围盒（屏上高度归一化用）
       · data/chibi-anims.js 的 h/w/offY = 官方 sk.getBounds() 在**绑定姿势**（setup pose）下的
         包围盒，含高举的长枪 / 大盾 / 特效附件，**不能**直接当"这个单位多高"。
         实测 885 个模型：idle 站姿高 / 绑定姿势高 的比值从 0.191 到 2.638（13.8 倍跨度）——
         也就是说改前口径下，有的干员身体被缩到 1/5，有的被放到 2.6 倍，这就是用户看到的
         「有的干员立绘大有的干员立绘小」。
       · 现在按 idle 片段第 0 帧量一次（"站姿实高"）作为分母。优先读**构建期**生成的
         游戏/data/chibi-unitbox.json（构建/build_unitbox.js，260KB，覆盖 2919 个模型 = 458 干员 + 2461 敌人），
         拿不到时才在运行期现算一次（结果缓存在 rec 上）。
       · 都拿不到 → 退回官方 h（再退 300）。
     -------------------------------------------------------------------------- */
  /* A/B 开关：?legacyunit=1 或 w.BRender.__unitEnemyScaleLegacy → 敌人回到旧的「一律 1.0 格高」 */
  function enemyScaleLegacy() {
    if (w.BRender.__unitEnemyScaleLegacy != null) return !!w.BRender.__unitEnemyScaleLegacy;
    return /[?&]legacyunit=1/.test(location.search);
  }
  var UNITBOX = null;
  (function () {
    try {
      var x = new XMLHttpRequest();
      x.open('GET', 'data/chibi-unitbox.json', true);
      x.onload = function () { try { var t = JSON.parse(x.responseText); if (t && t.op) UNITBOX = t; } catch (e) { } };
      x.onerror = function () { };
      x.send();
    } catch (e) { }
  })();
  /** 构建期表里的包围盒（拿不到 → null） */
  function unitBoxFromTable(rec) {
    if (!UNITBOX) return null;
    try {
      if (rec.kind === 'enemy') {
        var e = UNITBOX.enemy && UNITBOX.enemy[rec.gid];
        return (e && e.h > 1) ? { h: e.h, offY: e.offY || 0, src: 'unitbox' } : null;
      }
      var o = UNITBOX.op && UNITBOX.op[rec.gid];
      if (!o) return null;
      var b = (rec.side === 'back' && o.back) ? o.back : (o.front || o.back);
      return (b && b.h > 1) ? { h: b.h, offY: b.offY || 0, src: 'unitbox' } : null;
    } catch (e) { return null; }
  }
  /** 运行期兜底：把 idle 片段 apply 到第 0 帧再量一次 */
  function unitBoxRuntime(rec) {
    var out = { h: (rec.h && rec.h > 1) ? rec.h : 300, offY: (rec.offY || 0), src: 'setup' };
    try {
      var sp = w.spine, data = rec.data;
      var name = (rec.roles && rec.roles.idle) || null;
      var an = (data && data.findAnimation) ? (name ? data.findAnimation(name) : null) : null;
      if (an) {
        var sk = new sp.Skeleton(data);
        sk.setToSetupPose();
        try { an.apply(sk, 0, 0, false, [], 1); } catch (e1) { try { an.apply(sk, 0, false); } catch (e2) { } }
        sk.updateWorldTransform();
        var off = new sp.Vector2(), size = new sp.Vector2();
        sk.getBounds(off, size);
        if (size && size.y > 1) { out.h = size.y; out.offY = off.y; out.src = 'idle'; }
      }
    } catch (e) { }
    return out;
  }
  function unitBaseBox(rec) {
    if (rec._ub) return rec._ub;
    var out = unitBoxFromTable(rec) || unitBoxRuntime(rec);
    rec._ub = out;
    return out;
  }
  w.BRender.unitBox = function (rec) { return unitBaseBox(rec); };
  /* 探针：**单位框比例报告**（「干员:敌人」屏上高度比的唯一口径）
     对当前场上的每个单位算：mh = idle 站姿包围盒高、targetH/T = 屏上高度（格）。
     干员一律 OP_TILE_H；敌人 = OP_TILE_H × mh / 419。返回中位数与比值。 */
  w.BRender.unitScaleReport = function () {
    var R = w.BRender.__renderer, b = R && R.b;
    if (!b) return null;
    var ops = [], ens = [];
    function one(o, kind) {
      var inst = o._inst;
      var rec = (inst && inst.rec) || null;
      var ub = unitBaseBox(rec || { gid: (kind === 'enemy' ? o.key : o.charId), kind: kind });
      var mh = (ub && ub.h) || 300;
      var leg = w.BRender.__unitEnemyScaleLegacy || /[?&]legacyunit=1/.test(location.search);
      var tile = (kind === 'enemy') ? (leg ? (mh / 320) : (1.45 * mh / 419)) : 1.45;
      return { gid: (kind === 'enemy' ? o.key : o.charId), mh: +mh.toFixed(1), tiles: +tile.toFixed(3) };
    }
    (b.ops || []).forEach(function (o) { if (!o.dead && o.kind !== 'item') ops.push(one(o, 'op')); });
    (b.enemies || []).forEach(function (e) { if (!e.dead) ens.push(one(e, 'enemy')); });
    function med(a) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); return +s[Math.floor(s.length / 2)].toFixed(3); }
    var om = med(ops.map(function (x) { return x.tiles; })), em = med(ens.map(function (x) { return x.tiles; }));
    return {
      opMedianTiles: om, enemyMedianTiles: em,
      ratioOpOverEnemy: (om && em) ? +(om / em).toFixed(3) : null,
      legacy: !!(w.BRender.__unitEnemyScaleLegacy || /[?&]legacyunit=1/.test(location.search)),
      ops: ops, enemies: ens
    };
  };
  w.BRender.unitBoxSource = function () { return UNITBOX ? 'table' : 'none'; };

  /** 干员/敌人模型失败上报（同一模型只报一次） */
  Renderer.prototype.noteUnitFail = function (gid, side) {
    if (!w.BAnim || !w.BAnim.loadState) return;
    if (w.BAnim.loadState(gid, side) !== 'failed') return;
    var k = gid + ':' + side;
    if (this._unitFail[k]) return;
    this._unitFail[k] = 1;
    var fi = w.BAnim.failInfo ? w.BAnim.failInfo(gid, side) : null;
    w.BRender.reportIssue('unit', '战斗小人模型加载失败：' + gid +
      (fi && fi.err ? ('（' + fi.err + '）') : '') + ' —— 该单位只显示头像');
  };
  /** 画一个单位（返回是否成功画出小人） */
  Renderer.prototype.drawUnit = function (ctx, ent, gid, p, T, dt, kind, alpha, tintSpec) {
    var R = spineRend(ctx);
    if (!R) return false;
    if (!(alpha > 0)) alpha = 1;
    if (alpha > 1) alpha = 1;
    var role = roleFor(ent);
    var side = (kind === 'enemy') ? 'front' : sideForFacing(ent.facing);
    // 官方 97% 的反面模型没有 Die → 倒地换回正面演摔倒
    if (role === 'die' && side === 'back' &&
        !w.BAnim.hasRole(gid, 'back', 'die') && w.BAnim.hasRole(gid, 'front', 'die')) side = 'front';
    if (!w.BAnim.has(gid, side)) {
      if (ent._reqKey !== gid + side) { ent._reqKey = gid + side; w.BAnim.load(gid, side, function () { }); }
      /* 干员降级判定（第九十八轮 W1）：只把「重试次数用尽」当失败并上报；
         'loading' 只是这一帧用头像，不算失败、不提示。清单里没有的模型（'none'）也不算失败。 */
      this.noteUnitFail(gid, side);
      return false;                            // 还没好：本帧用图标，绝不永久退化（模块内会有界重试）
    }
    if (ent._inst && (ent._inst.gid !== gid || ent._inst.side !== side)) { w.BAnim.release(ent._inst); ent._inst = null; }
    if (!ent._inst) ent._inst = w.BAnim.instance(gid, side);
    var inst = ent._inst;
    if (!inst) return false;
    /* ---- 攻击动作相位（移植参考项目 render/spine.js 的 attack()/windUpPlan()）----
       引擎在**结算伤害的同一 tick** 置 actionTimer（干员）或把 cd 重置回攻击间隔（敌人），
       所以「这个读数突然变大」就是"这一帧刚打完一下" —— 由它驱动 attack()，
       让挥砍片段从命中帧起播，画面上的刀光与命中火花、伤害数字同帧出现。
       参考项目有快照前瞻，可以在命中前提前起手；本项目拿不到前瞻，走的是参考项目
       「批次迟到、没来得及起手」时的同一条分支（spine.js:417 start: hit）。 */
    if (role === 'start') {
      /* 落地动作：只起播一次，之后让骨架自己走（每帧重设会把 TrackEntry 反复重建）。
         起播时按"已经过去多少秒"续播 —— 模型迟到时就不会把这段演出整段吃掉
         （参考 units.js _pendingDeployElapsed）。 */
      if (inst.curRole !== 'start' && !w.BAnim.deploy(inst, ent._depT || 0)) w.BAnim.play(inst, 'idle');
    } else if (w.BAnim.busy(inst)) {
      /* 技能起手/收招段还没演完：这一帧不许被普攻打断（参考项目 skillEnd 窗口） */
    } else if (role === 'attack') {
      /* 边缘 = 「起手开始」（文档/90 §5.5 ②）。
         旧口径用 actionTimer / cd **突然变大**当边缘 —— 那是引擎在命中帧那一 tick 才置的，
         所以片段从命中帧起播、挥砍发生在伤害之后。起手窗口到了就起播，命中帧才自然对上。 */
      var sig = (kind === 'enemy') ? (ent.cd || 0) : (ent.actionTimer || 0);
      var hasWindup = (ent.atkWindup !== undefined);
      var edge = hasWindup
        ? ((ent.atkWindup === true) && (ent._atkW !== true))
        : ((ent._atkSig != null) && (sig > ent._atkSig + 1e-6));
      ent._atkW = (ent.atkWindup === true);
      ent._atkSig = sig;                       // 仍维护旧信号：引擎没有 atkWindup 时回落到它
      if (inst.curRole === 'skill') {
        /* 技能刚结束、干员立刻转入挥砍：这一帧先让 play() 播技能收招段
           （Skill_x_End → 排队 Idle），下一帧再进攻击相位 —— 移植参考项目
           spine.js setSkill(false) 的 skillEnd 分支，避免收招被普攻硬切掉。 */
        w.BAnim.play(inst, 'idle');
      } else if (edge || inst.curRole !== 'attack') {
        var iv = 0;
        try {
          iv = (kind === 'enemy') ? (ent.atkInterval || 0)
                                  : ((this.b && this.b.calc) ? this.b.calc(ent).atkInterval : (ent.atkInterval || 0));
        } catch (eA) { iv = 0; }
        /* 被阻挡的近战敌人是「持续交战」：片段循环挥砍，每次攻击只把相位拨回命中帧 */
        /* whole:true ⇒ 片段从第 0 帧起播（动画自己的 timeScale = dur/iv 不变，anim.js:585/608）。
           片段演到自己的命中帧要 hit / (dur/iv) = hit×iv/dur 秒，正好等于引擎的 windupT
           ⇒ 画面的命中帧与引擎的命中帧同帧（文档/90 §5.5 ③）。
           退化：引擎没给 atkWindup 时走的是旧的「命中之后」边缘，那时伤害已经结算完，
           必须仍从命中帧起播（whole:false），否则刀光会晚一整段前摇。 */
        var drv = w.BAnim.attack(inst, { interval: iv, whole: hasWindup, loop: !!(kind === 'enemy' && ent.blocked) });
        // 骨架没有攻击片段（构建期就没导出 attack 的干员）：继续演 idle，别僵在最后一帧
        if (!drv) w.BAnim.play(inst, 'idle');
      }
    } else {
      ent._atkSig = null;
      ent._atkW = false;               // 离开攻击相位 ⇒ 不在起手里（下次起手仍能吃到上升沿）
      w.BAnim.play(inst, role);
    }
    var rec = inst.rec;
    /* 屏上高度归一化（第八十六轮）：用**官方真实包围盒**当分母，但取 idle 片段第 0 帧的包围盒，
       不用 setup pose 的。data/chibi-anims.js 里的 h/w 是 sk.getBounds() 在**绑定姿势**下量到的，
       含高举的长枪 / 大盾 / 特效附件：458 个干员实测 p10=374 / p50=433 / p90=682 / max=2553，
       直接拿它当分母，武器大的干员身体会被缩到别人一半 —— 这就是用户看到的"有的立绘大有的小"。
       改成 idle 站姿的包围盒后，同一格上的干员屏上高度一致（见 文档/86 的三人并排截图）。 */
    /* 对照开关（只在探针里用）：true = 改前的口径（拿绑定姿势的包围盒当分母） */
    var ub = w.BRender.__unitScaleLegacy
      ? { h: (rec.h && rec.h > 1) ? rec.h : 300, offY: (rec.offY || 0), src: 'legacy' }
      : unitBaseBox(rec);
    var mh = ub.h;
    /* ---------------- 第五轮B线 · 敌人比例校正 ----------------
       改前：**所有敌人一律缩到 1.0 格高**（targetH = T * 1.0）—— 等于把官方单位框里的
       尺寸信息整段丢掉：
         ① 用户实测「敌人的模型显得好小」：干员 1.45T / 敌人 1.0T，同屏差 45%；
            而官方两边骨架本来就差不多大（本作 idle 包围盒中位数：干员 419 / 敌人 391，
            h/320 分别是 1.31 格与 1.22 格）；
         ② 大型 / Boss / 飞行子类的相对比例被抹平（体型差本来全在包围盒里，缩成同一高度就没了）。
       改后：敌人走**参考项目的官方口径**——Stronghold-Protocol/public/js/render/style.js:205
         UNIT.modelScale = 1/320、units.js:1215 `sc = s * UNIT.modelScale * modelK`
         （s = 该格屏幕格宽）= 官方包围盒高 / 320 格，不再按身高归一化。
         于是「小体型的虫子还是小、大型 Boss 依旧大」，中位敌人从 1.0T 抬到 ≈1.22T。
       干员**一行不动**（仍是 1.45T 归一化，第八十六轮用户口径：干员之间要一样高）。
       ?legacyunit=1 或 w.BRender.__unitEnemyScaleLegacy=true 仍可切回旧口径做 A/B。 */
    /* 第 113 轮 · 敌人比例重新定标（用户口径第 6 轮 2「相比干员小了很多」）
       ------------------------------------------------------------------
       上一轮：敌人 = 官方包围盒 / 320（参考 style.js UNIT.modelScale），中位 391/320 = 1.22 格；
               干员仍是「一律 1.45 格」。于是屏上「干员:敌人 = 1.45 : 1.22 = 1.19 : 1」，
               而官方两条骨架本来就差不多大（本作 idle 包围盒中位数 干员 419 / 敌人 391
               → 官方相对高度 391/419 = 0.93，即 1.07 : 1）。
       本轮：把敌人也**按官方单位框相对干员定标**——
               enemyH = 1.45 × (敌人包围盒 / 干员包围盒中位数)
             中位敌人 391 → 1.45 × 0.933 = 1.353 格（比上一轮的 1.22 格高 11%），
             大型 / Boss / 飞行子类继续按各自包围盒放大，体型差一点不丢。
       ?legacyunit=1 或 w.BRender.__unitEnemyScaleLegacy = true → 回到上一轮的 包围盒/320。 */
    var OP_MEDIAN_H = 419;                 // 本作 458 个干员 idle 站姿包围盒的中位数（见 构建/build_unitbox.js）
    var OP_TILE_H = 1.45;                  // 干员统一屏上高度（格）——第八十六轮用户口径
    var targetH;
    if (kind === 'enemy') {
      /* ?legacyunit=1 = **上一轮**的口径（官方包围盒 / 320）；默认 = 相对干员定标 */
      targetH = enemyScaleLegacy() ? mh * (T / 320) : mh * (OP_TILE_H / OP_MEDIAN_H) * T;
    } else {
      targetH = T * OP_TILE_H;
    }
    /* `?unitratio=1` 调试：把敌人强行拉成和干员一样高（验证锚点用） */
    var qr = /[?&]unitratio=([0-9.]+)/.exec(location.search);
    if (qr && kind === 'enemy') targetH = T * parseFloat(qr[1] || '1.45');
    var sc = targetH / mh;
    /* 敌人朝向：优先用引擎写的 ent.dir（本帧实际移动方向）。
       BUG（已修）：ent.dir 以前**从来没有人赋值**，undefined >= 0 恒为 false ⇒ 所有敌人一律朝左画，
       表现为「协作方那一路的敌人倒着走路」（A 方路线本来就朝左，所以看不出来）。
       这里再兜一层：dir 还没有时用上一帧位移推一次，最后才退回朝右 —— 绝不再默认朝左。 */
    var eDir = ent.dir;
    if (kind === 'enemy' && eDir == null) {
      var ddx = (ent.px != null && ent.fx != null) ? (ent.fx - ent.px) : 0;
      eDir = ddx >= 0 ? 1 : -1;
    }
    var faceRight = (kind === 'enemy') ? (eDir >= 0)
      : (ent.facing === 1 || ent.facing === 2);     // 朝左/朝下按镜像处理（官方只有左右镜像）
    if (ent.facing === 3) faceRight = false;
    var sk = inst.skeleton;
    // 飞行单位：官方是模型无关的常量抬升 1.3 格（影子留在地面）
    var lift = (kind === 'enemy' && (ent.flying || ent.isFlying)) ? T * FLY_HOVER : 0;
    sk.x = p[0];
    /* 脚底锚点校正（用户口径第 6 轮 2：「敌人明显落在一个格子的上半部分」）
       --------------------------------------------------------------------
       原来的锚点 = **包围盒下沿**：sk.y = p[1] + offY·sc，即包围盒最低点正好落在格心。
       问题是官方 idle 包围盒的下沿并不等于脚底 —— 走/跑/攻击帧里后拖的脚、以及模型自带的
       接触阴影附件都画在脚底以下，实测（IG-1 逐帧截图，格宽 61px）脚底比包围盒下沿高
       约 4~6px = 0.07~0.09 格 ⇒ 看起来"站在格子上半部"。
       这里给一个**按格的固定下移**把脚底压回格心：FOOT_BIAS × T。
       实测取值 0.04 格（包围盒下沿比脚底高 0.03~0.09 格，随动画帧摆动，取中位）；
       ?feetbias= 可在 0~0.2 之间覆盖（探针 / A-B 用）。 */
    var fb = FOOT_BIAS;
    var qfb = /[?&]feetbias=([0-9.]+)/.exec(location.search);
    if (qfb) { var vfb = parseFloat(qfb[1]); if (isFinite(vfb)) fb = Math.max(0, Math.min(0.2, vfb)); }
    sk.y = p[1] + ub.offY * sc - lift + fb * T;     // Spine 是 Y 向上、canvas 是 Y 向下
    sk.scaleX = (faceRight ? 1 : -1) * sc;
    sk.scaleY = -sc;
    sk.timeScale = 1;
    var tinted = (kind === 'op' && isMate(ent.side));
    var tint = tinted ? MATE_TINT : (tintSpec || null);      // 协作者配色优先，其次求援降饱和
    inst.state.update(dt);
    inst.state.apply(sk);
    sk.updateWorldTransform();
    var needLayer = (tinted || alpha < 1) && !w.BRender.__spineLegacy && !w.BRender.__outlineLegacy;
    if (needLayer) {
      /* 离屏合成：整只小人先画进离屏画布，再带**一次** shadowBlur 贴回主画布。
         原来每个三角形都要过一次 shadowBlur（一个干员 ≈700 个三角形 = 700 次模糊层），
         现在每只小人一次；描边颜色 / 模糊半径 / 落点与原来一致。
         现在这条路径同时也承担「整体透明度」：隐形敌人与倒地淡出都靠这里的 globalAlpha。 */
      var off = unitLayer(ent, sk, T, tint);
      if (off) {
        ctx.save();
        ctx.globalAlpha = alpha;
        if (tinted) {
          ctx.shadowColor = MATE_OUTLINE;
          ctx.shadowBlur = Math.max(4, T * 0.13);
        }
        ctx.drawImage(off.cv, off.x, off.y);
        ctx.restore();
        return true;
      }
    }
    var prevTint = w.BRender.__spineTint;
    w.BRender.__spineTint = tint;
    var legacyShadow = tinted && (w.BRender.__spineLegacy || w.BRender.__outlineLegacy);
    /* 旧版路径：尽力而为（骨架内部会逐附件复位 globalAlpha，所以外层设不住）。
       注意 drawEntities 在调用前已经设过 ctx.globalAlpha = alpha，这里不能再乘一次 —— 否则会变成 alpha²。 */
    var prevAlpha = ctx.globalAlpha;
    if (alpha < 1 && prevAlpha > alpha) ctx.globalAlpha = alpha;
    if (legacyShadow) {
      ctx.save();
      if (w.BRender.__spineLegacy) ctx.filter = MATE_TINT;   // 旧版整条链路：逐三角形滤镜
      ctx.shadowColor = MATE_OUTLINE;
      ctx.shadowBlur = Math.max(4, T * 0.13);
    }
    try { R.draw(sk); } finally {
      w.BRender.__spineTint = prevTint;
      ctx.globalAlpha = prevAlpha;
      if (legacyShadow) ctx.restore();
    }
    return true;
  };

  /** 目标点沦陷后的「求援」标记（官方再部署三件套 + 头顶文字）。
      新 drawEntities 走的是 drawUnit→drawBars，旧的 drawOp 已经退化成"没模型时才用的图标路径"，
      于是 o.down 的表现（降饱和 + 三件套 + 头顶「求援」）在有官方小人的干员身上**整段丢失**。
      这里把那一段原样搬出来共用。 */
  Renderer.prototype.drawDownMark = function (ctx, o, p, T, kind) {
    if (!o || !o.down) return;
    if (kind === 'op' && o.kind === 'item') return;
    var size = T * 1.15;
    var dsp = [];
    var d1 = drawMarkSprite(ctx, 'down_back', p[0], p[1] + size * 0.10, 1.02, T, 0, 0.92, false);
    if (d1) dsp.push(d1);
    var d2 = drawMarkSprite(ctx, 'down_ring', p[0], p[1], 0.50, T, 0, 0.85, true);
    if (d2) dsp.push(d2);
    var d3 = drawMarkSprite(ctx, 'down_cd', p[0], p[1], 0.62, T, 0, 0.90, true);
    if (d3) dsp.push(d3);
    if (this._mdraws) this._mdraws.push({
      kind: 'down', x: o.x, y: o.y, lv: this.heightAt(o.x, o.y), color: '#ffffff', pulse: 1,
      layer: 'marker', order: 3, sprites: dsp,
      sprite: dsp.length ? dsp[0].key : null, spritePath: dsp.length ? dsp[0].path : null,
      px: p[0], py: p[1], T: T
    });
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.7)';
    ctx.fillRect(p[0] - size * 0.34, p[1] - size * 0.66, size * 0.68, size * 0.24);
    ctx.fillStyle = '#ffd200';
    ctx.font = 'bold ' + Math.round(size * 0.17) + 'px "Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('求援', p[0], p[1] - size * 0.54);
    ctx.restore();
  };

  /* 血条 / 技力条（与图标版一致，抽出来复用） */
  Renderer.prototype.drawBars = function (ctx, o, T, p, b, kind) {
    if (kind === 'enemy') {
      var hpk0 = Math.max(0, o.hp / o.maxHp);
      var bw0 = T * 0.76, bh0 = Math.max(4, T * 0.05);
      /* 血条高度 = 参考项目 units.js:1303 的 headroom 口径
         clamp(包围盒高/320 * 0.92, 0.55, boss ? 3.2 : 2.2) 格；下限仍取原来的 0.95T，
         这样小体型敌人（虫子之类）血条位置一点不变，只有大体型敌人的血条被抬到头顶以上。 */
      var headT = 0.95;
      try {
        var erec = o._inst && o._inst.rec;
        if (erec) { var eub = unitBaseBox(erec); if (eub && eub.h > 1) headT = Math.max(0.95, Math.min(o.boss ? 3.2 : 2.2, eub.h / 320 * 0.92)); }
      } catch (eHead) { }
      var bx0 = p[0] - bw0 / 2, by0 = p[1] - T * headT;
      ctx.fillStyle = 'rgba(0,0,0,.66)'; ctx.fillRect(bx0 - 1, by0 - 1, bw0 + 2, bh0 + 2);
      ctx.fillStyle = o.boss ? '#e6004c' : '#e8404a'; ctx.fillRect(bx0, by0, bw0 * hpk0, bh0);
      if (o.shared) { ctx.fillStyle = '#ffd200'; ctx.fillRect(bx0 + bw0 / 2 - 2, by0 - 6, 4, 5); }
      // 元素条（官方：元素值不为满时在模型下部以白条显示剩余元素值）
      drawEpBar(ctx, o, bx0, by0 + bh0 + 2, bw0, Math.max(3, T * 0.035));
      /* 官方「寒冷 / 冻结」：脚下冰霜标记（冻结为实心亮蓝，寒冷为淡蓝虚框） */
      if (o.freezeT > 0 || o.coldT > 0) {
        var frz = o.freezeT > 0;
        ctx.save();
        ctx.strokeStyle = frz ? 'rgba(150,225,255,.95)' : 'rgba(150,225,255,.45)';
        ctx.lineWidth = Math.max(1, T * (frz ? 0.02 : 0.012));
        ctx.beginPath();
        ctx.arc(p[0], p[1] - T * 0.42, T * 0.30, 0, Math.PI * 2);
        ctx.stroke();
        if (frz) {
          ctx.beginPath();
          ctx.moveTo(p[0] - T * 0.22, p[1] - T * 0.42); ctx.lineTo(p[0] + T * 0.22, p[1] - T * 0.42);
          ctx.moveTo(p[0], p[1] - T * 0.64); ctx.lineTo(p[0], p[1] - T * 0.20);
          ctx.stroke();
        }
        ctx.restore();
      }
      /* 官方「麻痹」：剩余层数用小方块显示 */
      if (o.palsy > 0) {
        ctx.save();
        for (var pi = 0; pi < Math.min(6, o.palsy); pi++) {
          ctx.fillStyle = 'rgba(255,214,90,.95)';
          ctx.fillRect(bx0 + pi * (T * 0.075), by0 - T * 0.14, T * 0.05, T * 0.05);
        }
        ctx.restore();
      }
      return;
    }
    var c = b.calc(o);
    var hpk = Math.max(0, o.hp / c.maxHp);
    var bw = T * 0.86, bh = Math.max(4, T * 0.055);
    var bx = p[0] - bw / 2, by = p[1] - T * 0.95;
    ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
    ctx.fillStyle = isMate(o.side) ? '#12c79b' : '#019efe'; ctx.fillRect(bx, by, bw * hpk, bh);
    if (o.shield > 0) { ctx.fillStyle = '#ffd200'; ctx.fillRect(bx, by, bw * Math.min(1, o.shield / c.maxHp), bh); }
    if (o.kind === 'op' && o.spMax > 0) {
      var ky = by - bh - 3;
      ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(bx - 1, ky - 1, bw + 2, bh * 0.7 + 2);
      ctx.fillStyle = o.sp >= o.spMax ? '#ffd200' : '#f8b729';
      ctx.fillRect(bx, ky, bw * Math.min(1, o.sp / o.spMax), bh * 0.7);
    }
    // 元素条（灼燃损伤）：满值时官方不显示，因此只在受损时绘制
    drawEpBar(ctx, o, bx, by + bh + 2, bw, Math.max(3, T * 0.035));
    // 迷彩：官方「迷彩」——半透明 + 叶片标记
    if (o.camou) {
      ctx.save();
      ctx.globalAlpha = 0.85;
      ctx.strokeStyle = 'rgba(150,230,150,.9)';
      ctx.lineWidth = Math.max(1, T * 0.012);
      ctx.beginPath();
      ctx.ellipse(bx + bw + T * 0.12, by + bh * 0.5, T * 0.075, T * 0.045, -0.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (showName()) {
      ctx.fillStyle = 'rgba(255,255,255,.92)';
      ctx.font = Math.round(T * 0.15) + 'px "Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillText(o.name, p[0], by - bh - (o.kind === 'op' && o.spMax > 0 ? bh : 0) - 4);
    }
    /* 技能就绪（官方小人路径）：第五轮B线 —— 同上，只有黄色菱形、位于**头顶正上方**。
       横向对齐干员中线（原来是 +0.44T 贴在右侧，和小人/其它标记挤在一起）；
       纵向按干员屏上高度（1.45T）再抬一点，保证压在头顶而不是盖住脸。 */
    if (o.kind === 'op' && o.spMax > 0 && o.sp >= o.spMax && !o.skillActive) {
      var sx = p[0], sy = p[1] - T * 1.62;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffd200'; ctx.fillRect(-T * 0.12, -T * 0.12, T * 0.24, T * 0.24);
      ctx.restore();
      ctx.fillStyle = '#111'; ctx.font = 'bold ' + Math.round(T * 0.11) + 'px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('!', sx, sy);
    }
  };

  /* 进关时预热本关所有单位的小人（含正/背面）与回退图 */
  var _setBattle = Renderer.prototype.setBattle;
  Renderer.prototype.setBattle = function (b) {
    _setBattle.call(this, b);
    /* 换关：3D 的静态几何整批丢弃（下一帧重建；与相机无关，所以只在这里失效） */
    if (w.BScene3D && w.BScene3D.invalidate) { try { w.BScene3D.invalidate(); } catch (e) { } }
    try {
      var ops = [], enemies = [];
      (b.opts && b.opts.lineups ? Object.keys(b.opts.lineups) : []).forEach(function (k) {
        (b.opts.lineups[k] || []).forEach(function (it) { if (it && it.charId && ops.indexOf(it.charId) < 0) ops.push(it.charId); });
      });
      (b.spawnQueue || []).forEach(function (s2) { if (s2 && s2.id && enemies.indexOf(s2.id) < 0 && enemies.length < 30) enemies.push(s2.id); });
      var want = [];
      ops.forEach(function (g) { want.push({ gid: g, side: 'front' }); want.push({ gid: g, side: 'back' }); });
      enemies.forEach(function (g) { want.push({ gid: g, side: 'front' }); });
      if (w.BAnim) w.BAnim.preload(want, function () { });
      // 同时预热回退用的头像/立绘
      var imgs = [];
      ops.concat(enemies).forEach(function (g) {
        var op = w.CR.opById && w.CR.opById(g);
        imgs.push(op ? w.K.opIcon(op.name) : w.K.enArt(g));
      });
      if (w.K.preload) w.K.preload(imgs);
    } catch (e) { }
  };

  /* ==========================================================================
     第 115 轮 / 3D 线：给 js/battle/scene3d.js 的**只读**内部接口
     --------------------------------------------------------------------------
     3D 层需要和 2D 层用**同一个口径**：同一份图集、同一个主题解析、同一张地块→子矩形的表、
     同一套"已画格/边界格/接触阴影"判定、同一份装置精灵描述。
     把这些在这里**一次导出**，scene3d.js 里就一行都不用复制实现 —— 2D 与 3D 改一边、另一边
     自动跟着变，不会出现"两边各自维护一份贴图映射，改完对不上"的老毛病。
     只读、无副作用：取值函数都在调用时才读当前状态（图集 XHR 是异步的）。
     ========================================================================== */
  w.BRender.i3 = {
    atlas: function () { return ATLAS; },
    atlasErr: function () { return ATLAS_ERR; },
    theme: function (b) { return resolveTheme(ATLAS, b && b.L && b.L.id); },
    themeName: function (b) { var r = resolveTheme(ATLAS, b && b.L && b.L.id); return (r && r.theme) || 'default'; },
    tileDef: function (b, key) { var r = resolveTheme(ATLAS, b && b.L && b.L.id); return (r && r.tiles) ? r.tiles[key] : null; },
    backdropMat: function (b) { return backdropMat(ATLAS, b && b.L && b.L.id); },
    cliffMat: function (b) { return cliffMat(ATLAS, b && b.L && b.L.id); },
    band: isBandKey,
    bandAt: function (b, x, y) { var c = ((b.grid || [])[y] || [])[x]; return !!(c && isBandKey(c[0])); },
    drawn: isDrawnCell,
    planeDistAt: planeDist,
    planeOcc: planeOcclusion,
    hlShadowOff: function () { return !hlShadowOn(); },
    gradient: groundGradient,          // 背景渐变（3D 缓存层最底下那一层，口径必须完全一样）
    devArt: function () { return DA; },
    deviceSprite: deviceSpriteName,
    devRole: function (key) { return DEV_ROLE[key] || 'block'; },
    devJitter: devJitter
  };

  w.BRender.Renderer = Renderer;
})(window);