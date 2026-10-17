/* ==========================================================================
   促融共竞 · 战场 3D 渲染层（第 115 轮 / 3D 线 · 路线 B）
   --------------------------------------------------------------------------
   目标：按**官方实现**重做战场表现 —— 地面/地块/岛缘/立体物件放进真正的 3D 场景，
   2D Spine 小人与 UI 仍在同一帧的 2D 合成层里（官方就是 3D 场景 + 2D billboard）。

   一、相机：官方战斗相机的精确复刻（不是"差不多"）
   --------------------------------------------------------------------------
   js/battle/projection.js 里那台相机是**透视**相机（不是正交/斜切）：
       俯角 30°、fovY 40°（P11 = 1/tan20）、near 0.3 / far 1000，
       机位 (0, vy, vz) = (0, -4.81, -7.76) × 距离倍率，世界 z = -0.4 × 高度档。
   它的 view 矩阵是 Rx(30°) 叠一次 z 反射（行列式 -1），所以**不能**直接换成
   "放一台 three 相机 lookAt 原点"（那样差 ~40px，见 构建/probe_3d_calib.mjs 的对照列）。

   把那次反射吸收进世界坐标的轴映射，就能得到一台**规矩的** three 相机：

       three 世界： X = x_e ,  Y = -z_e (= 0.4×高度档，Y 向上) ,  Z = -y_e
       于是  格 (gx,gy,高度档 L) → 世界 ( gx - W/2 , 0.4·L , H/2 - gy )
       相机位置 = ( px , -vz , -(vy+py) )      （px/py = 战场平移，与 projection.js 同口径）
       相机旋转 = Rx(-60°)                     （固定角度：官方 combat camera 只平移不转）
       fovY = 40° , aspect = rect.w/rect.h , near 0.3 , far 1000

   这四行就是"校准"。误差实测 ≤ 1e-3 px（构建/probe_3d_calib.mjs，逐格四角全量比对）。

   二、几何：格子 → 3D（官方的做法：每个格子实例化一块地形预制体）
   --------------------------------------------------------------------------
   · 地面顶面：每格一张 1×1 面片，贴官方 Albedo（data/tile-atlas.json 的源图 + 子矩形），
     逐格哈希选变体 —— 与 2D 的 tileSpec() **同一个函数**，所以贴图选择逐格一致。
   · 高台（heightType=1）：顶面抬到 Y=0.4，露出的南/东/西三面生成**真实侧壁**（贴 side 子矩形）。
   · 岛缘：没有已画邻格的方向，从 Y=0 往下拉 0.62（CLIFF_DEPTH）接到岛下底板 —— 与 2D
     drawIslandCliff 同口径、同材质、同明暗（S 0.84 / E、W 0.52）。
   · 岛下底板平面：Y=-0.62 的大平面，贴 backdrop 材质每 4 格重复一次，逐顶点乘上
     「到最近已画格的盒距离」接触阴影（planeOcclusion），与参考实现/2D 一致。
   · 高台落影：贴在低地顶面上一层 0.34 格的线性渐变暗带（顶点 alpha），深度测试让
     近处立体物件自然盖住它。
   · 格线 / 边界带（forbidden·hole）：LineSegments + 半透明面片，深度测试开 → 近处物件会挡住它们，
     与 2D「格线先画、单位后画」的层次一致（不再出现"线压在脸上"）。
   · 装置 / 障碍：**billboard 面片**。官方战斗相机角度固定，所以 billboard = 与视线垂直的一张
     四边形，世界尺寸由「屏幕像素 ÷ 该深度每世界单位的像素数」反算 —— 屏幕上与 2D 精灵
     逐像素同尺寸、同锚点，但**进深度缓冲**，于是会被高台侧壁正确遮挡（比 2D 更对）。
   · 官方主题网格（另一条线的产物 data/map-mesh.js：window.CR_MAP_MESH[theme]）：
     按 {name,mat,pos,norm,uv,idx} 直接塞进场景；没有该文件时跳过（不报错、不白屏）。

   三、回退
   --------------------------------------------------------------------------
   · 默认关闭：?render3d=1（或 w.BScene3D.setOn(true)）才启用；不带参数 = 现状 2D，逐帧可复现。
   · ?render3d=1 但 three 未到 / WebGL 不可用 / 图集未就绪 → **自动退回 2D**，
     原因写进 BScene3D.status().miss，页面顶部不弹白屏。
   ========================================================================== */
(function (w) {
  'use strict';

  /* ---------------- 常量（与 projection.js / render.js 必须一致） ---------------- */
  var HU = 0.4;                     // projection.js: HEIGHT_UNIT
  var FOV = 40, NEAR = 0.3, FAR = 1000;
  var TAN = Math.tan(FOV / 2 * Math.PI / 180);   // = tan20°，与 projection.js 的 TAN20 同值
  var ROT_X = -Math.PI / 3;         // -60°：由 projection.js 的 Rx(30°)+反射推导（见文件头）
  var CLIFF_DEPTH = 0.62;           // render.js: CLIFF_DEPTH
  var PLANE_SHADE = 0.62;           // render.js: PLANE_SHADE
  var PLANE_REPEAT = 4;             // render.js: PLANE_REPEAT
  var PLANE_MARGIN = 12;            // render.js: PLANE_MARGIN
  var HL_SHADOW = 0.34;             // render.js: HL_SHADOW
  var TILE_DARK = 0.93;             // lv=0 顶面叠 7% 暗（2D paintTiles 同口径）
  var UP = [0, 0.5, -0.8660254037844386];   // 相机上方向（Rx(-60°) 的第二列）
  var RIGHT = [1, 0, 0];

  function nowMs() { return (w.performance && w.performance.now) ? w.performance.now() : Date.now(); }
  function three() { return w.THREE || null; }

  /* ---------------- 〇、three 的**懒加载** ----------------
     three r186 只有 ESM。**绝对不能**在 index.html 里放 <script type="module">：
     那会让每次进入页面都多解析 2.1MB 的 JS（连 ?render3d=0 的纯 2D 路径也要付这个钱，
     实测把 __status 等门禁的启动等待都拖过了超时线）。
     这里改成**第一次真正需要 3D 时**才 import()：2D 路径一个字节都不加载、一行都不执行。
       · 路径按 document.baseURI 解析 → 站点放在根目录或任意子目录都能跑；
       · 失败（离线/文件缺失）→ state='fail'，渲染端自动退回 2D 并写进 status().miss。 */
  var THREE_P = null, THREE_ERR = null;
  function loadThree() {
    if (w.THREE) return null;
    if (THREE_P) return THREE_P;
    try {
      var u = new URL('js/vendor/three.module.js', document.baseURI).href;
      THREE_P = import(u).then(function (m) {
        w.THREE = m; w.__THREE_VER = m.REVISION;
        G.state = 'idle'; G.miss = '';
        return m;
      }, function (e) {
        THREE_ERR = String((e && e.message) || e);
        G.state = 'fail'; G.err = 'three 加载失败：' + THREE_ERR; G.miss = G.err;
        return null;
      });
    } catch (e) {
      THREE_P = null; G.state = 'fail'; G.err = 'three 加载异常：' + ((e && e.message) || e); G.miss = G.err;
    }
    return THREE_P;
  }

  /* ---------------- 一、相机 ---------------- */
  /** 官方战斗相机（projection.js 的 Camera 实例）→ three 相机参数 */
  function camSpec(cam) {
    var r = cam.rect;
    return {
      pos: [cam.px, -cam.vz, -cam.vy - cam.py],
      rotX: ROT_X, rotY: 0, rotZ: 0,
      fovDeg: FOV, aspect: r.w / r.h, near: NEAR, far: FAR,
      view: [r.x, r.y, r.w, r.h], tan: TAN
    };
  }
  /** 格坐标(+高度档) → three 世界坐标 */
  function world(gx, gy, level, W, H) {
    return [gx - W / 2, HU * (level || 0), H / 2 - gy];
  }
  /** 该点一世界单位 = 多少屏幕像素（透视：越远越小）。billboard 反算世界尺寸用。 */
  function pxPerWorld(cam, gx, gy, level) {
    var d = cam.viewW(gx, gy, level || 0);
    if (!(d > 1e-4)) return 0;
    return (cam.rect.h / (2 * TAN)) / d;
  }
  /** 探针：用 three 相机把格四角投成画布像素（与 projection.js 的 project() 同口径） */
  function projPx(cam, c3, gx, gy, level) {
    var T = three(); if (!T || !c3) return null;
    var p = world(gx, gy, level, cam.W, cam.H);
    var v = new T.Vector3(p[0], p[1], p[2])
      .applyMatrix4(c3.matrixWorldInverse).applyMatrix4(c3.projectionMatrix);
    return [cam.rect.x + (1 + v.x) / 2 * cam.rect.w, cam.rect.y + (1 - v.y) / 2 * cam.rect.h, v.z];
  }
  /** 探针/自检用：按 camSpec 现造一台 three 相机 */
  function makeCam(cam) {
    var T = three(); if (!T) return null;
    var s = camSpec(cam);
    var c = new T.PerspectiveCamera(s.fovDeg, s.aspect, s.near, s.far);
    c.position.set(s.pos[0], s.pos[1], s.pos[2]);
    c.rotation.set(s.rotX, s.rotY, s.rotZ, 'XYZ');
    c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    return c;
  }
  /* ---------------- 二、GL 状态（懒初始化） ---------------- */
  var G = {
    state: 'idle',          // idle | pending(等 three) | ready | fail
    r: null, scene: null, cam: null, cv: null,
    err: null, miss: '',
    tex: {},                // 源名 → THREE.Texture
    geo: [],                // 已建几何（换关/换图集时整体丢弃）
    key: '',                // 静态几何的缓存键（关卡 + 尺寸 + 图集 + 装置集）
    devKey: '',
    devGroup: null,
    meshes: [],             // 官方主题网格（data/map-mesh.js）
    official: 0,            // 官方网格顶点数（探针）
    tiles: 0, cliffs: 0, devices: 0, decals: 0, lines: 0,
    lastMs: 0, lastBuildMs: 0, frames: 0, rendMs: 0, renders: 0, texMiss: 0
  };

  /** render.js 暴露的只读内部接口（图集/主题/距离场/装置精灵名） */
  function internals() { return (w.BRender && w.BRender.i3) ? w.BRender.i3 : null; }

  var R3 = null;   // '?render3d=' 开关缓存
  /* 第 116 轮：**默认开启 3D**（用户拍板按官方口径做）。
     判定依据：相机逐格 0.000000px（11888 个格角点）、`?render3d=0` 回退逐像素一致（207 万像素 diff=0）、
     静止相机整帧 1.45ms(IG-1)/3.43ms(IG-DF-1)、漂航跟随相机 rAF 78.7→38.2ms，
     且默认 3D 下 __battlesmoke 14/14、__uichk 83/83、__animlive 9/9 全绿（8899 必须在跑）。
     注意：中途一次 0/14 是**共享服务器挂了**造成的假阴性，不是 3D 的问题。
     回退：`?render3d=0`；three 未到 / WebGL 不可用 / 图集未就绪 / 初始化失败 → 当帧自动退回 2D（见 status().miss）。 */
  function flagOn() {
    if (w.BScene3D && w.BScene3D.__force != null) return !!w.BScene3D.__force;
    if (R3 == null) {
      var m = /[?&]render3d=([01])/.exec(location.search || '');
      R3 = m ? (m[1] === '1') : true;      // 不带参数 = 默认 3D（第 116 轮）
    }
    return R3;
  }

  function init() {
    if (G.state === 'ready') return true;
    if (G.state === 'fail') return false;
    var T = three();
    if (!T) { G.state = 'pending'; G.miss = 'three.js 还没到（js/vendor/three-boot.js）'; return false; }
    try {
      G.cv = document.createElement('canvas');
      G.cv.width = 1920; G.cv.height = 1080;
      G.r = new T.WebGLRenderer({
        canvas: G.cv, antialias: false, alpha: true, premultipliedAlpha: true,
        depth: true, stencil: false, powerPreference: 'high-performance'
      });
      G.r.setPixelRatio(1);
      G.r.setSize(1920, 1080, false);
      G.r.setClearColor(0x000000, 0);
      /* 不做 sRGB 编码：官方 Albedo 直接当"已编码"的颜色用（与 Canvas2D 的 drawImage 同口径），
         否则 three 会在采样/输出两头各转一次，整张地图会偏亮。 */
      if (T.LinearSRGBColorSpace) G.r.outputColorSpace = T.LinearSRGBColorSpace;
      G.r.toneMapping = T.NoToneMapping;
      G.r.autoClear = false;
      G.r.sortObjects = true;
      G.scene = new T.Scene();
      G.cam = new T.PerspectiveCamera(FOV, 16 / 9, NEAR, FAR);
      G.state = 'ready'; G.miss = '';
      return true;
    } catch (e) {
      G.state = 'fail'; G.miss = 'WebGL 不可用：' + String((e && e.message) || e);
      G.err = String((e && e.stack) || e);
      return false;
    }
  }

  /* ---------------- 三、贴图缓存（直接吃 render.js 已经下好的官方图） ---------------- */
  function texOf(srcName) {
    var T = three(), I = internals();
    if (!T || !I) return null;
    var A = I.atlas();
    var s = A && A.sources && A.sources[srcName];
    if (!s) return null;
    var im = w.BRender.img(s.path);
    if (!im || !im._ok) return null;
    var t = G.tex[srcName];
    if (t && t.image === im) return t;
    t = new T.Texture(im);
    t.flipY = false;                                  // UV = 图集子矩形（像素坐标 / 尺寸），y 向下
    t.wrapS = t.wrapT = T.ClampToEdgeWrapping;
    t.magFilter = T.LinearFilter;
    t.generateMipmaps = true;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.anisotropy = 1;
    if (T.NoColorSpace) t.colorSpace = T.NoColorSpace;
    t.needsUpdate = true;
    G.tex[srcName] = t;
    return t;
  }

  /* ---------------- 四、几何累加器（按源图分桶，一源一 draw call） ---------------- */
  function Bkt(src) { return { src: src, pos: [], uv: [], col: [], idx: [] }; }
  var BUCKETS = {};
  function bkt(src) { return BUCKETS[src] || (BUCKETS[src] = Bkt(src)); }

  /** 推一个四边形：P=4 个世界坐标，U=4 组 uv，col=[r,g,b] */
  function pushQuad(B, P, U, col) {
    var base = B.pos.length / 3, i;
    for (i = 0; i < 4; i++) {
      B.pos.push(P[i][0], P[i][1], P[i][2]);
      B.uv.push(U[i][0], U[i][1]);
      B.col.push(col[0], col[1], col[2]);
    }
    B.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** 图集子矩形 → uv 四角（顺序 近左 / 近右 / 远右 / 远左，与 projection.js 的 tileQuad 同序） */
  function uvsOf(rect, srcW, srcH, flip) {
    var u0 = rect[0] / srcW, u1 = (rect[0] + rect[2]) / srcW;
    var v0 = rect[1] / srcH, v1 = (rect[1] + rect[3]) / srcH;
    if (flip) { var t = u0; u0 = u1; u1 = t; }
    return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  }

  /** 一格顶面（四角顺序：gy 小的那条边在"近"侧，与 2D texQuad 的 (0,0) 对应） */
  function pushTileTop(B, W, H, x, y, lv, U, col) {
    var yy = HU * lv, x0 = x - W / 2, x1 = x0 + 1, z0 = H / 2 - y, z1 = z0 - 1;
    pushQuad(B, [[x0, yy, z0], [x1, yy, z0], [x1, yy, z1], [x0, yy, z1]], U, col);
  }

  /* ---------------- 五、静态几何构建（换关/换图集才重建；相机移动完全不用重建） ----------------
     这是 3D 化最直接的收益：2D 那条路每换一次相机就要把 1920×1080 的地面层重烤一遍
     （跟随相机下 ~1.5ms/帧，漂航/堡垒跟随时每帧都在重建）；3D 的几何与相机无关，
     一关只建一次，之后每帧只是把同一批三角形重新光栅化。 */

  function dropGeom() {
    var T = three();
    for (var i = 0; i < G.geo.length; i++) {
      try { G.geo[i].geometry.dispose(); } catch (e) { }
    }
    G.geo.length = 0;
    if (G.devGroup && G.scene) { G.scene.remove(G.devGroup); }
    G.devGroup = null; G.meshes.length = 0;
    BUCKETS = {};
  }

  function finishBucket(B, T) {
    if (!B.idx.length) return null;
    var tex = texOf(B.src);
    if (!tex) { G.texMiss++; return null; }
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(B.pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(B.uv, 2));
    g.setAttribute('color', new T.Float32BufferAttribute(B.col, 3));
    g.setIndex(B.idx);
    g.computeBoundingSphere();
    var m = new T.MeshBasicMaterial({
      map: tex, vertexColors: true, side: T.DoubleSide,
      transparent: false, depthTest: true, depthWrite: true, fog: false
    });
    var mesh = new T.Mesh(g, m);
    mesh.frustumCulled = false;      // 一大块几何横跨整图，逐 mesh 外面自己算包围球意义不大
    G.geo.push(mesh);
    return mesh;
  }

  function buildTiles(renderer, b, I, A) {
    var T = three(), W = b.W, H = b.H;
    var theme = I.theme(b);
    var bd = I.backdropMat(b), cf = I.cliffMat(b);
    var notDrawn = (A.notDrawn || []);
    var order = renderer.buildOrder(b);       // 远→近：与 2D 的画家顺序一致（透明面片依赖它）
    var i, x, y, lv, c, spec, B, st;

    /* 5.1 岛下底板平面（Y = -CLIFF_DEPTH，每格一块，贴 backdrop 每 4 格重复） */
    var rg = renderer.planeRange(b);
    var step = ((rg.x1 - rg.x0) * (rg.y1 - rg.y0) > 4000) ? 2 : 1;
    var mat0 = bd && bd.v ? bd.v[0] : (bd && bd.rect);
    var srcBd = A.sources[bd.s], rectBd = mat0;
    var repW = rectBd[2] / PLANE_REPEAT, repH = rectBd[3] / PLANE_REPEAT;
    var planeY = -CLIFF_DEPTH;
    var bdW = srcBd ? srcBd.w : 2048, bdH = srcBd ? srcBd.h : 2048;
    var B0 = bkt(bd.s);
    for (y = rg.y0; y < rg.y1; y += step) {
      for (x = rg.x0; x < rg.x1; x += step) {
        var occ = I.planeDistAt(b, x + step / 2, y + step / 2);
        var sh = PLANE_SHADE * I.planeOcc(occ);
        if (sh < 0.01) continue;
        var sx = rectBd[0] + (((x % PLANE_REPEAT) + PLANE_REPEAT) % PLANE_REPEAT) * repW;
        var sy = rectBd[1] + (((y % PLANE_REPEAT) + PLANE_REPEAT) % PLANE_REPEAT) * repH;
        var U0 = uvsOf([sx, sy, repW, repH], bdW, bdH, false);
        var ax = x - W / 2, ax1 = ax + step, az = H / 2 - y, az1 = az - step;
        pushQuad(B0, [[ax, planeY, az], [ax1, planeY, az], [ax1, planeY, az1], [ax, planeY, az1]],
          U0, [sh, sh, sh]);
      }
    }

    /* 5.2 逐格：顶面 / 高台侧壁 / 岛缘崖面 / 边界带 */
    var CB = null;                                  // 边界带（forbidden/hole）暗面：单独一桶（无色贴图）
    for (i = 0; i < order.length; i++) {
      c = order[i]; x = c.x; y = c.y; lv = c.lv;
      var key = c.key;
      var isBand = I.band(key);
      /* drawn =「这一格有没有地面」：ATLAS.notDrawn（hole）里的才算坑，
         forbidden / empty 这些**边界带**是有官方贴图的（2D 里也是照贴，再压一层 edgeBand 暗），
         所以不能被当成"没有地面"处理，否则边界整圈会变成黑边（对照截图里一眼就看得出来）。 */
      var drawn = I.drawn(b, x, y);
      var top = HU * lv;
      var isPit = !drawn;
      if (!isPit) {
        spec = renderer.tileSpec(x, y);
        if (!spec) isPit = true;                        // 表里没有这条 key → 走"没砖"的深灰底（2D 的 TILE_STYLE 兜底）
      }
      if (isPit) {
        /* 真的没有地面（洞 / 表里没有的 key）：3D 里看到的是 0.62 深的下沉底板，
           在底板高度压一层暗（2D edgeBand 的 38% 同口径），位置取真正的坑底。 */
        var yb = planeY + 0.012;
        if (!CB) CB = { pos: [], col: [], idx: [], uv: [] };
        var bx0 = x - W / 2, bx1 = bx0 + 1, bz0 = H / 2 - y, bz1 = bz0 - 1;
        var base2 = CB.pos.length / 3;
        var bc = isBand ? 0.38 : 0.30;
        var P4 = [[bx0, yb, bz0], [bx1, yb, bz0], [bx1, yb, bz1], [bx0, yb, bz1]];
        for (var q = 0; q < 4; q++) {
          CB.pos.push(P4[q][0], P4[q][1], P4[q][2]);
          CB.col.push(0, 0, 0, bc);
          CB.uv.push(0, 0);
        }
        CB.idx.push(base2, base2 + 1, base2 + 2, base2, base2 + 2, base2 + 3);
        continue;
      }
      if (!spec) continue;
      st = A.sources[spec.img]; if (!st) continue;
      B = bkt(spec.img);
      var tint = spec.tint ? hex2rgb(spec.tint) : [1, 1, 1];
      var shl = (lv === 1) ? 1.0 : TILE_DARK;      // lv1 的提亮由下面 5.4 的白色面片负责（同 2D）
      var col = [tint[0] * shl, tint[1] * shl, tint[2] * shl];
      pushTileTop(B, W, H, x, y, lv, uvsOf(spec.rect, st.w, st.h, spec.flip), col);
      G.tiles++;
      /* 边界带（forbidden / hole / empty）：2D 的 edgeBand 是"贴完砖再压 38% 暗 + 该方向描边"，
         这里同样在**砖顶面之上**压一层（不是不贴砖）。 */
      if (isBand) {
        if (!CB) CB = { pos: [], col: [], idx: [], uv: [] };
        var ty2 = top + 0.005, bb0 = CB.pos.length / 3;
        var qx0 = x - W / 2, qx1 = qx0 + 1, qz0 = H / 2 - y, qz1 = qz0 - 1;
        var Q4 = [[qx0, ty2, qz0], [qx1, ty2, qz0], [qx1, ty2, qz1], [qx0, ty2, qz1]];
        for (var q2 = 0; q2 < 4; q2++) { CB.pos.push(Q4[q2][0], Q4[q2][1], Q4[q2][2]); CB.col.push(0, 0, 0, 0.38); CB.uv.push(0, 0); }
        CB.idx.push(bb0, bb0 + 1, bb0 + 2, bb0, bb0 + 2, bb0 + 3);
      }

      /* 5.2b 高台侧壁（南/东/西；邻格同高或更高就没有露出来的面） */
      if (lv === 1) {
        var st2 = I.tileDef(b, key);
        var sideSrc = (st2 && st2.side) ? (st2.sideS || st2.s) : spec.img;
        var sideRect = (st2 && st2.side) ? st2.side : spec.rect;
        var ss = A.sources[sideSrc];
        if (ss) {
          var SB = bkt(sideSrc);
          var Su = uvsOf(sideRect, ss.w, ss.h, false);
          pushSides(SB, W, H, x, y, 1, 0, Su, col, function (dx, dy) {
            var nb = (b.grid[y + dy] || [])[x + dx];
            return (nb && nb[1]) ? 1 : 0;
          });
          G.cliffs++;
        }
      }

      /* 5.2c 岛缘崖面：往"没有已画格"的方向从 Y=0 往下 0.62 */
      if (cf && cf.v && !I.band(key)) {
        var cs = A.sources[cf.s];
        if (cs) {
          var B2 = bkt(cf.s), Cu = uvsOf(cf.v[0], cs.w, cs.h, false);
          pushCliff(B2, W, H, x, y, Cu, function (dx, dy) { return I.drawn(b, x + dx, y + dy); });
        }
      }
    }

    /* 5.3 高台落影：低地顶面上一条 0.34 格的渐变暗带（顶点 alpha，两段近似 3 档渐变） */
    var DEC = null;
    if (!I.hlShadowOff()) {
      for (i = 0; i < order.length; i++) {
        c = order[i]; if (c.lv !== 1) continue;
        if (I.band(c.key)) continue;
        for (var k = 0; k < 3; k++) {
          var D = HL_DIRS[k];
          var nb = (b.grid[c.y + D.dy] || [])[c.x + D.dx];
          if (!nb || nb[1]) continue;
          if (I.band(nb[0])) continue;
          if (!DEC) DEC = { pos: [], col: [], idx: [], uv: [] };
          pushShadowDecal(DEC, W, H, c.x, c.y, D);
          G.decals++;
        }
      }
    }

    /* 5.4 lv1 顶面提亮（2D drawMap 的 rgba(255,255,255,.15)，改成 3D 面片 → 近处物件能挡住它） */
    var HI = null;
    for (i = 0; i < order.length; i++) {
      c = order[i]; if (c.lv !== 1) continue;
      if (I.band(c.key) || !I.drawn(b, c.x, c.y)) continue;
      if (!HI) HI = { pos: [], col: [], idx: [], uv: [] };
      var yy = HU * 1 + 0.006;
      var hx0 = c.x - W / 2, hx1 = hx0 + 1, hz0 = H / 2 - c.y, hz1 = hz0 - 1;
      pushQuad4(HI, [[hx0, yy, hz0], [hx1, yy, hz0], [hx1, yy, hz1], [hx0, yy, hz1]], 0.15);
    }
    G.hiGroup = mkOverlay(HI, 0x262626);   // 顶点 rgb=1 → 预乘后 0.149 ≈ 2D 的 15% 白
    if (G.hiGroup) G.hiGroup.renderOrder = 3;

    /* 5.5 格线（每格一圈；边界格用淡白线，其余用淡黑线 —— 与 2D drawMap 同口径） */
    var LINE_A = { pos: [], col: [], idx: [] }, LINE_B = { pos: [], col: [], idx: [] };
    for (i = 0; i < order.length; i++) {
      c = order[i];
      var isBd = I.band(c.key);
      var L = isBd ? LINE_B : LINE_A;
      var ly = HU * c.lv + 0.010;
      var lx0 = c.x - W / 2, lx1 = lx0 + 1, lz0 = H / 2 - c.y, lz1 = lz0 - 1;
      var seg = [[lx0, lz0, lx1, lz0], [lx1, lz0, lx1, lz1], [lx1, lz1, lx0, lz1], [lx0, lz1, lx0, lz0]];
      for (var s2 = 0; s2 < 4; s2++) {
        var b0 = L.pos.length / 3;
        L.pos.push(seg[s2][0], ly, seg[s2][1], seg[s2][2], ly, seg[s2][3]);
        L.col.push(0, 0, 0, 0, 0, 0);
        L.idx.push(b0, b0 + 1);
      }
    }
    G.lineA = mkLines(LINE_A, 0, 0.28, 1);
    G.lineB = mkLines(LINE_B, 0.18, 0.18, 1);
    G.lines = (LINE_A.idx.length + LINE_B.idx.length) / 2;

    /* 5.6 边界带描边（只在与非边界格相邻的那条边上画） */
    var EG = { pos: [], col: [], idx: [] };
    for (i = 0; i < order.length; i++) {
      c = order[i];
      if (!I.band(c.key)) continue;
      var gy2 = planeY + 0.016;
      var ex0 = c.x - W / 2, ex1 = ex0 + 1, ez0 = H / 2 - c.y, ez1 = ez0 - 1;
      var edges = [
        [I.bandAt(b, c.x, c.y - 1), ex0, ez0, ex1, ez0],
        [I.bandAt(b, c.x + 1, c.y), ex1, ez0, ex1, ez1],
        [I.bandAt(b, c.x, c.y + 1), ex1, ez1, ex0, ez1],
        [I.bandAt(b, c.x - 1, c.y), ex0, ez1, ex0, ez0]
      ];
      for (var e2 = 0; e2 < 4; e2++) {
        if (edges[e2][0]) continue;
        var c0 = EG.pos.length / 3;
        EG.pos.push(edges[e2][1], gy2, edges[e2][2], edges[e2][3], gy2, edges[e2][4]);
        EG.col.push(0, 0, 0, 0, 0, 0);
        EG.idx.push(c0, c0 + 1);
      }
    }
    G.edgeL = mkLines(EG, 0, 0.42, 2);

    G.bandGroup = mkOverlay(CB, 0x000000);
    if (G.bandGroup) G.bandGroup.renderOrder = 1;
    G.decalGroup = mkOverlay(DEC, 0x000000, true);
    if (G.decalGroup) G.decalGroup.renderOrder = 2;
  }

  /* 高台落影的三个可见方向（与 render.js paintHighlandShadow 的 DIRS 同向） */
  var HL_DIRS = [
    { dx: 0, dy: -1, a: [0, 0], bq: [1, 0], ao: [0, -HL_SHADOW], bo: [1, -HL_SHADOW] },
    { dx: 1, dy: 0, a: [1, 0], bq: [1, 1], ao: [1 + HL_SHADOW, 0], bo: [1 + HL_SHADOW, 1] },
    { dx: -1, dy: 0, a: [0, 0], bq: [0, 1], ao: [-HL_SHADOW, 0], bo: [-HL_SHADOW, 1] }
  ];

  /** 一条 0.34 格的渐变暗带：两段四边形，alpha 0.34 → 0.14 → 0 */
  function pushShadowDecal(D, W, H, x, y, dir) {
    var yy = HU * 0 + 0.008;
    function pt(p) { return [x + p[0] - W / 2, yy, H / 2 - (y + p[1])]; }
    var a0 = pt(dir.a), b0 = pt(dir.bq), a1 = pt(dir.ao), b1 = pt(dir.bo);
    var mid = function (p, q2) { return [(p[0] + q2[0]) / 2, (p[1] + q2[1]) / 2, (p[2] + q2[2]) / 2]; };
    var m0 = mid(a0, a1), m1 = mid(b0, b1);
    quadA(D, [a0, b0, m1, m0], [0.34, 0.34, 0.14, 0.14]);
    quadA(D, [m0, m1, b1, a1], [0.14, 0.14, 0, 0]);
  }
  function quadA(D, P, A) {
    var base = D.pos.length / 3, i;
    for (i = 0; i < 4; i++) {
      D.pos.push(P[i][0], P[i][1], P[i][2]);
      D.col.push(0, 0, 0, A[i]);
      D.uv.push(0, 0);
    }
    D.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  function pushQuad4(D, P, a) {
    var base = D.pos.length / 3, i;
    for (i = 0; i < 4; i++) {
      D.pos.push(P[i][0], P[i][1], P[i][2]);
      D.col.push(1, 1, 1, a);
      D.uv.push(0, 0);
    }
    D.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  /** 半透明覆盖层（黑/白，顶点 alpha；**预乘混合**：src=One, dst=1-srcA → 与 Canvas2D 的 source-over 同解） */
  function mkOverlay(D, color, isShadow) {
    var T = three();
    if (!D || !D.idx.length) return null;
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(D.pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(D.col, 4));
    g.setAttribute('uv', new T.Float32BufferAttribute(D.uv, 2));
    g.setIndex(D.idx);
    g.computeBoundingSphere();
    var m = new T.MeshBasicMaterial({
      color: color, vertexColors: true, transparent: true,
      depthTest: true, depthWrite: false, side: T.DoubleSide, fog: false,
      blending: T.CustomBlending, blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor, blendEquation: T.AddEquation
    });
    var mesh = new T.Mesh(g, m);
    mesh.frustumCulled = false;
    G.geo.push(mesh);
    return mesh;
  }
  /** 线：预乘混合（src=One, dst=1-srcA）。颜色与 alpha 都**预先乘好** →
      画布缓冲里存的就是预乘值，浏览器按 premultipliedAlpha 合成时与 Canvas2D 的 source-over 同解。
      rgb = 0 / alpha = .28 就是 28% 黑线；rgb = .18 / alpha = .18 就是 18% 白线。 */
  function mkLines(D, rgb, alpha, order) {
    var T = three();
    if (!D || !D.idx.length) return null;
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(D.pos, 3));
    g.setIndex(D.idx);
    g.computeBoundingSphere();
    var m = new T.LineBasicMaterial({
      transparent: true, opacity: alpha,
      depthTest: true, depthWrite: false, fog: false,
      blending: T.CustomBlending, blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor, blendEquation: T.AddEquation
    });
    m.color.setRGB(rgb, rgb, rgb);
    var line = new T.LineSegments(g, m);
    line.frustumCulled = false;
    line.renderOrder = order;
    G.geo.push(line);
    return line;
  }

  /** 高台侧壁（南/东/西三面，从顶面拉到 Y=0） */
  function pushSides(B, W, H, x, y, lvTop, lvBase, U, col, nLv) {
    var yt = HU * lvTop, yb = HU * lvBase;
    var x0 = x - W / 2, x1 = x0 + 1, z0 = H / 2 - y, z1 = z0 - 1;
    var F = [
      { dx: 0, dy: -1, P: [[x0, yt, z0], [x1, yt, z0], [x1, yb, z0], [x0, yb, z0]] },
      { dx: 1, dy: 0, P: [[x1, yt, z0], [x1, yt, z1], [x1, yb, z1], [x1, yb, z0]] },
      { dx: -1, dy: 0, P: [[x0, yt, z1], [x0, yt, z0], [x0, yb, z0], [x0, yb, z1]] }
    ];
    for (var i = 0; i < 3; i++) {
      if (nLv(F[i].dx, F[i].dy) >= lvTop) continue;
      pushQuad(B, F[i].P, U, col);
    }
  }
  /** 岛缘崖面（从 Y=0 拉到 -CLIFF_DEPTH；S 0.84 / E·W 0.52，与 2D drawIslandCliff 同明暗） */
  function pushCliff(B, W, H, x, y, U, drawn) {
    var x0 = x - W / 2, x1 = x0 + 1, z0 = H / 2 - y, z1 = z0 - 1, yt = 0, yb = -CLIFF_DEPTH;
    var F = [
      { dx: 0, dy: -1, sh: 0.84, P: [[x0, yt, z0], [x1, yt, z0], [x1, yb, z0], [x0, yb, z0]] },
      { dx: 1, dy: 0, sh: 0.52, P: [[x1, yt, z0], [x1, yt, z1], [x1, yb, z1], [x1, yb, z0]] },
      { dx: -1, dy: 0, sh: 0.52, P: [[x0, yt, z1], [x0, yt, z0], [x0, yb, z0], [x0, yb, z1]] }
    ];
    for (var i = 0; i < 3; i++) {
      if (drawn(F[i].dx, F[i].dy)) continue;
      pushQuad(B, F[i].P, U, [F[i].sh, F[i].sh, F[i].sh]);
    }
  }
  function hex2rgb(h) {
    var s = String(h || '#ffffff').replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    var n = parseInt(s, 16) || 0;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  /* ---------------- 六、立体物件：装置 / 障碍（billboard 面片，进深度缓冲） ----------------
     官方 combat camera 角度固定 → billboard 就是「与视线垂直的一张四边形」，
     四个角用相机上方向 UP 与右方向 RIGHT（都是常量）展开，因此整张面片深度恒定 = 一个精确的屏幕矩形。
     世界尺寸 = 屏幕像素 ÷ 该深度每世界单位的像素数；而 2D 精灵的像素尺寸是 wT·T（T = 该格屏上格宽），
     T / pxPerWorld 是个**与相机无关的常数**：
         T = ½·(沿 x 的投影长度 + 沿 y 的投影长度) = ½·(1 + cos30°)·pxPerWorld = 0.9330·pxPerWorld
     所以世界尺寸 = wT · 0.9330，逐像素与 2D 精灵同大小、同锚点（构建期就能定死，与相机无关）。
     -------------------------------------------------------------------------- */
  var TY_K = (1 + Math.cos(Math.PI / 6)) / 2;      // 0.9330127019

  function pushBillboard(B, W, H, gx, gy, lv, dwT, dhT, ax, ay, U) {
    var wW = dwT * TY_K, hW = dhT * TY_K;
    var A0 = world(gx, gy, lv, W, H);
    var cx = A0[0] + (0.5 - ax) * wW * RIGHT[0] + (ay - 0.5) * hW * UP[0];
    var cy = A0[1] + (0.5 - ax) * wW * RIGHT[1] + (ay - 0.5) * hW * UP[1];
    var cz = A0[2] + (0.5 - ax) * wW * RIGHT[2] + (ay - 0.5) * hW * UP[2];
    var hw = wW / 2, hh = hW / 2;
    function C(sx, sy) {
      return [cx + sx * hw * RIGHT[0] + sy * hh * UP[0],
              cy + sx * hw * RIGHT[1] + sy * hh * UP[1],
              cz + sx * hw * RIGHT[2] + sy * hh * UP[2]];
    }
    pushQuad(B, [C(-1, 1), C(1, 1), C(1, -1), C(-1, -1)], U, [1, 1, 1]);
  }

  function buildDevices(renderer, b, I, A) {
    var T = three();
    var D = I.devArt();
    if (!D || !D.pageImg || !D.pageImg._ok) return null;
    var pageImg = D.pageImg, pgW = D.pageW || pageImg.naturalWidth || pageImg.width;
    var pgH = D.pageH || pageImg.naturalHeight || pageImg.height;
    var list = (w.CR_DEVICES || {})[b.L && b.L.id];
    if (!list || !list.length) return null;
    var skip = (b.modeObj && b.modeObj.deviceSkip) || null;
    var live = {};
    (b.devices || []).forEach(function (e) { if (!e.dead) live[e.x + ',' + e.y] = 1; });
    var B = { src: '@devpage', pos: [], uv: [], col: [], idx: [] };
    var n = 0;
    w.__crDeviceDraws = [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d.k === 'trap_014_tower') continue;       // 留声机由 drawTowers 画（带占领进度）
      if (skip && skip[d.k]) continue;
      if (live[d.x + ',' + d.y]) continue;          // 引擎实体化的装置由 drawOp 画（带血条）
      var sx0 = d.x, sy0 = d.y, h = renderer.heightAt(sx0, sy0);
      var nm = I.deviceSprite(d.k) || D.roles[I.devRole(d.k)] || null;
      if (!nm) continue;
      var s = D.sprites[nm];
      if (!s || !s.w) continue;
      var k = I.devJitter(sx0, sy0);
      var U = [[s.x / pgW, s.y / pgH], [(s.x + s.w) / pgW, s.y / pgH],
               [(s.x + s.w) / pgW, (s.y + s.h) / pgH], [s.x / pgW, (s.y + s.h) / pgH]];
      pushBillboard(B, b.W, b.H, sx0 + 0.5, sy0 + 0.5, h, s.wT * k, s.hT * k, s.ax, s.ay, U);
      n++;
      /* 探针口保持一致：3D 模式下 deviceDraws() 仍然报「这个装置用的是哪张精灵」 */
      (w.__crDeviceDraws = w.__crDeviceDraws || []).push({
        key: d.k, role: I.devRole(d.k), sprite: nm, x: sx0, y: sy0, lv: h,
        px: null, py: null, T: null, d3: 1
      });
    }
    if (!n) return null;
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(B.pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(B.uv, 2));
    g.setIndex(B.idx);
    g.computeBoundingSphere();
    var st = G.tex['@devpage'];
    if (!st || st.image !== pageImg) {
      st = new T.Texture(pageImg);
      st.flipY = false;
      st.magFilter = T.LinearFilter;
      st.minFilter = T.LinearMipmapLinearFilter;
      st.generateMipmaps = true;
      if (T.NoColorSpace) st.colorSpace = T.NoColorSpace;
      st.needsUpdate = true;
      G.tex['@devpage'] = st;
    }
    var mat = new T.MeshBasicMaterial({
      map: st, side: T.DoubleSide, transparent: false, alphaTest: 0.5,
      depthTest: true, depthWrite: true, fog: false
    });
    var mesh = new T.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    G.devices = n;
    return mesh;
  }

  /* ---------------- 七、官方主题网格（解包线的产物 data/map-mesh.js） ----------------
     契约（已按实际产物对齐）：window.CR_MAP_MESH[theme] = { W,H,mode,tex,meshes:[ {name,mat,pos,norm,uv,idx} ] }
       · pos/norm/uv 在页面里已经是 Float32Array（data/map-mesh.js 用 base64 存、自己 atob 解出来），idx 是 Uint32Array；
       · 坐标口径与本文件一致（x = gx - W/2, y = 0.4×高度档向上, z = H/2 - gy）；UV 是 Unity/glTF 口径（原点左下）→ flipY = true；
       · 主题名来自 data/level-theme.js 的 window.CR_LEVEL_THEME[关卡 id]；没有就退回图集主题名。

     **默认不画**（?mesh=1 才画），原因写在这里也写进报告：
       multi_player（官方 co-op 场景）的 4 个 AB 里**只有 Mesh、没有 Material/Texture2D**，
       合并后是一个 13×13×2.4 的封闭外壳；直接摆进 12×8 的关卡会变成一个包住战场的大白盒子。
       解包线的口径也是「按 fit 缩放过的背景件，几何尺寸对不上就不要用」——
       所以这里做成**可选远景层**：开关打开时用暗色无光照材质当"背景建筑"，
       开关关掉（默认）时一个像素都不影响画面。
     -------------------------------------------------------------------------- */
  function meshFlag() {
    if (w.BScene3D && w.BScene3D.__mesh != null) return !!w.BScene3D.__mesh;
    return /[?&]mesh=1/.test(location.search || '');
  }
  function texFromPath(path) {
    var T = three();
    if (!path) return null;
    var k = '@tex:' + path;
    var t = G.tex[k];
    var im = w.BRender.img(path);
    if (!im || !im._ok) return null;
    if (t && t.image === im) return t;
    t = new T.Texture(im);
    t.flipY = true;                                  // 官方 glTF/Unity 口径：uv 原点在左下
    t.magFilter = T.LinearFilter;
    t.minFilter = T.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    if (T.NoColorSpace) t.colorSpace = T.NoColorSpace;
    t.needsUpdate = true;
    G.tex[k] = t;
    return t;
  }
  function matColor(mm) {
    if (mm == null) return 0xffffff;
    if (typeof mm === 'number') return mm;
    if (typeof mm === 'string') return /^#|^0x/.test(mm) ? parseInt(mm.replace('#', '0x'), 16) : 0xffffff;
    if (mm.color != null) return matColor(mm.color);
    return 0xffffff;
  }
  /** 懒加载 level-theme.js + map-mesh.js（2.3MB，只在 3D 打开时才拉，2D 路径零成本） */
  function loadMeshData() {
    if (G.meshLoad) return;
    G.meshLoad = 'loading';
    function inject(src2, cb) {
      var s = document.createElement('script');
      s.src = src2; s.async = false;
      s.onload = function () { cb(null); };
      s.onerror = function () { cb('404 ' + src2); };
      document.head.appendChild(s);
    }
    inject('data/level-theme.js', function (e1) {
      inject('data/map-mesh.js', function (e2) {
        G.meshLoad = (e1 || e2) ? ('fail:' + (e1 || e2)) : 'ready';
        G.meshErr = e1 || e2 || null;
        G.key = '';                                   // 数据到位 → 下一帧重建（把官方网格并进场景）
        CACHE.valid = false;
      });
    });
  }
  function meshTheme(b) {
    var id = b && b.L && b.L.id;
    var LT = w.CR_LEVEL_THEME;
    if (LT && id && LT[id]) return LT[id];
    var I = internals();
    return I ? I.themeName(b) : 'default';
  }
  function buildOfficial(theme) {
    var T = three(), M = w.CR_MAP_MESH;
    G.meshInfo = { loaded: !!M, theme: theme, name: null, meshes: 0, verts: 0, drawn: 0 };
    if (!M) return 0;
    var th = M[theme] || null;
    G.meshInfo.loaded = true;
    if (!th || !th.meshes || !th.meshes.length) { G.meshInfo.name = theme + '(无网格)'; return 0; }
    G.meshInfo.name = theme;
    G.meshInfo.meshes = th.meshes.length;
    if (!meshFlag()) return 0;                       // 默认不画（见本节开头的原因）
    var texPath = th.tex && (th.tex.path || th.tex);
    var tex = texPath ? texFromPath(texPath) : null;
    var n = 0;
    for (var i = 0; i < th.meshes.length; i++) {
      var m = th.meshes[i];
      if (!m || !m.pos || !m.idx) continue;
      var g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(m.pos, 3));
      if (m.uv) g.setAttribute('uv', new T.Float32BufferAttribute(m.uv, 2));
      if (m.norm) g.setAttribute('normal', new T.Float32BufferAttribute(m.norm, 3));
      g.setIndex(new T.Uint32BufferAttribute(m.idx, 1));
      g.computeBoundingSphere();
      var mm = m.mat || {};
      var mat = new T.MeshBasicMaterial({
        color: matColor(mm),
        map: mm.map ? texFromPath(mm.map) : tex,
        side: T.DoubleSide, transparent: false,
        depthTest: true, depthWrite: true, fog: false
      });
      /* 没有贴图 / 没有材质（multi_player 就是这样）→ 压成暗色"背景建筑"，
         否则素白会盖住整个战场（资产本身没材质，不是我们没接线）。 */
      if (!mat.map) mat.color.setRGB(0.16, 0.18, 0.21);
      var mesh = new T.Mesh(g, mat);
      mesh.name = m.name || ('mesh' + i);
      mesh.frustumCulled = true;
      G.root.add(mesh);
      G.geo.push(mesh);
      G.meshes.push(mesh);
      n += m.pos.length / 3;
    }
    G.official = n;
    G.meshInfo.drawn = n;
    return n;
  }

  /* ---------------- 八、构建编排 ---------------- */
  function dropGeom() {
    if (G.root) {
      for (var i = 0; i < G.root.children.length; i++) {
        var o = G.root.children[i];
        try { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); } catch (e) { }
      }
      while (G.root.children.length) G.root.remove(G.root.children[0]);
    }
    G.geo.length = 0; G.meshes.length = 0;
    G.lineA = G.lineB = G.edgeL = G.bandGroup = G.decalGroup = G.hiGroup = null;
    BUCKETS = {};
  }

  function buildFor(renderer, b) {
    var T = three(), I = internals();
    if (!T || !I) { G.miss = '内部接口缺失'; return false; }
    var A = I.atlas();
    if (!A) { G.miss = 'data/tile-atlas.json 未就绪'; return false; }
    var theme = I.themeName(b);
    var key = [b.L && b.L.id, b.W + 'x' + b.H, A.v || 0, devSig(b), meshFlag() ? 1 : 0, G.meshLoad].join('|');
    if (G.key === key && G.root) return true;
    var t0 = nowMs();
    dropGeom();
    if (!G.root) { G.root = new T.Group(); G.scene.add(G.root); }
    G.tiles = 0; G.cliffs = 0; G.devices = 0; G.decals = 0; G.lines = 0; G.texMiss = 0;
    BUCKETS = {};
    buildTiles(renderer, b, I, A);
    for (var s in BUCKETS) {
      var m = finishBucket(BUCKETS[s], T);
      if (m) G.root.add(m);
    }
    if (G.bandGroup) G.root.add(G.bandGroup);
    if (G.decalGroup) G.root.add(G.decalGroup);
    if (G.hiGroup) G.root.add(G.hiGroup);
    if (G.lineA) G.root.add(G.lineA);
    if (G.lineB) G.root.add(G.lineB);
    if (G.edgeL) G.root.add(G.edgeL);
    var dv = buildDevices(renderer, b, I, A);
    if (dv) G.root.add(dv);
    G.official = 0;
    try { buildOfficial(meshTheme(b)); } catch (e) { G.miss = '官方网格构建失败：' + ((e && e.message) || e); }
    /* 图集还没下完（某些源图 _ok=false）→ **不锁 key**，下一帧重来；
       否则第一帧建出来那半截几何会被永久缓存住（表现为"3D 地面没贴图"）。 */
    G.key = G.texMiss ? '' : key;
    G.lastBuildMs = nowMs() - t0;
    return true;
  }
  function devSig(b) {
    var live = 0;
    try { (b.devices || []).forEach(function (e) { if (!e.dead) live++; }); } catch (e) { }
    return live + '/' + ((w.CR_DEVICES && w.CR_DEVICES[b.L && b.L.id]) || []).length;
  }

  /* ---------------- 九、每帧 ----------------
     3D 层里**没有任何东西在动**（地面/地块/岛缘/装置都是静态的，相机只平移不旋转），
     所以和 2D 那条"地面层离屏烘焙 + 相机不变就复用"的老办法一样，这里也缓存合成结果：
       · 相机/关卡/画布/装置集一变 → 重渲 GL（软件渲染下 ~8ms）→ 存进 cacheCv；
       · 其它帧 → 只是把 cacheCv 贴到战场画布上（~1.5ms，和现在 2D 地面层的一次 blit 同价）。
     这既保住了「静止时和 2D 一样便宜」，也让跟随相机（漂航/堡垒）从"每帧重烤"变成"移动时才重渲"。 */
  var CACHE = { cv: null, key: '', valid: false, hits: 0, rends: 0 };

  function stateKey(renderer, b, cvW, cvH) {
    var c = renderer.cam, r = c.rect;
    return [G.key, cvW + 'x' + cvH, r.x + ',' + r.y + ',' + r.w + ',' + r.h,
      c.vy.toFixed(4), c.vz.toFixed(4), c.px.toFixed(4), c.py.toFixed(4)].join('|');
  }

  function frame(renderer, b, ctx) {
    if (!flagOn()) return false;
    if (!w.THREE) { loadThree(); G.miss = 'three.js 加载中…'; return false; }
    if (!init()) return false;
    loadMeshData();                    // 懒加载官方主题网格数据（只在 3D 打开时拉，2D 零成本）
    if (!buildFor(renderer, b)) return false;
    var I = internals(), cam = renderer.cam, s = camSpec(cam);
    var cvW = ctx.canvas.width, cvH = ctx.canvas.height;
    var key = stateKey(renderer, b, cvW, cvH);
    var t0 = nowMs();
    if (!CACHE.valid || CACHE.key !== key || !CACHE.cv) {
      if (!CACHE.cv) CACHE.cv = document.createElement('canvas');
      if (CACHE.cv.width !== cvW || CACHE.cv.height !== cvH) { CACHE.cv.width = cvW; CACHE.cv.height = cvH; }
      var c2 = CACHE.cv.getContext('2d');
      c2.clearRect(0, 0, cvW, cvH);
      I.gradient(c2, cvW, cvH);              // 背景渐变仍然按 2D 的口径铺在最底下
      if (G.cv.width !== cvW || G.cv.height !== cvH) {
        G.cv.width = cvW; G.cv.height = cvH;
        G.r.setSize(cvW, cvH, false);
      }
      var c3 = G.cam;
      c3.fov = s.fovDeg; c3.aspect = s.aspect; c3.near = s.near; c3.far = s.far;
      c3.position.set(s.pos[0], s.pos[1], s.pos[2]);
      c3.rotation.set(s.rotX, s.rotY, s.rotZ, 'XYZ');
      c3.updateProjectionMatrix();
      c3.updateMatrixWorld(true);
      /* 视口 = 相机的 rect（?fit=1 时 rect 比画布小，其余情况就是整块画布） */
      G.r.setViewport(s.view[0], cvH - s.view[1] - s.view[3], s.view[2], s.view[3]);
      G.r.setScissorTest(false);
      G.r.clear(true, true, false);
      var t1 = nowMs();
      G.r.render(G.scene, c3);
      c2.drawImage(G.cv, 0, 0);
      G.rendMs = nowMs() - t1;
      G.renders++;
      CACHE.key = key; CACHE.valid = true;
    } else {
      CACHE.hits++;
    }
    ctx.drawImage(CACHE.cv, 0, 0);
    G.lastMs = nowMs() - t0;
    G.frames++;
    G.retMs = G.rendMs; G.copyMs = G.lastMs;
    return true;
  }

  function status() {
    return {
      ver: 'r115-3d-b',
      on: flagOn(), state: G.state, miss: G.miss, err: G.err,
      three: (w.THREE && w.THREE.REVISION) || null,
      gl: !!G.r, tiles: G.tiles, cliffs: G.cliffs, devices: G.devices, decals: G.decals,
      lines: G.lines, official: G.official, meshes: G.meshes.length,
      meshLoad: G.meshLoad || 'idle', meshErr: G.meshErr || null,
      meshInfo: G.meshInfo || null, meshOn: meshFlag(),
      buildMs: +G.lastBuildMs.toFixed(2),
      frameMs: +G.lastMs.toFixed(2),          // 本帧 frame() 总耗时（贴图 1 次 blit）
      renderMs: +(G.rendMs || 0).toFixed(2),  // 最近一次"重渲 3D"的耗时（含 GL 光栅 + 拷进缓存）
      renders: G.renders | 0, hits: CACHE.hits | 0, cached: CACHE.valid,
      frames: G.frames, key: G.key, texMiss: G.texMiss | 0,
      tex: Object.keys(G.tex)
    };
  }

  w.BScene3D = {
    version: 'r115-3d-b',
    /* 相机（探针与渲染共用同一份推导） */
    camSpec: camSpec, world: world, projPx: projPx, makeCam: makeCam, pxPerWorld: pxPerWorld,
    TAN: TAN, ROT_X: ROT_X, HU: HU,
    /* 开关与状态 */
    on: flagOn,
    setOn: function (v) { w.BScene3D.__force = !!v; return flagOn(); },
    status: status,
    ready: function () { return G.state === 'ready'; },
    /* 供 render.js 调用 */
    frame: frame,
    invalidate: function () { G.key = ''; CACHE.valid = false; },
    /* 性能探针：强制重渲 n 次 / 强制命中 n 次，各自返回逐次耗时（ms） */
    benchRender: function (renderer, b, ctx, n) {
      var out = [];
      for (var i = 0; i < n; i++) { CACHE.valid = false; CACHE.key = ''; var t = nowMs(); frame(renderer, b, ctx); out.push(+(nowMs() - t).toFixed(2)); }
      return out;
    },
    benchCopy: function (renderer, b, ctx, n) {
      CACHE.valid = true;
      var out = [];
      for (var i = 0; i < n; i++) { var t = nowMs(); frame(renderer, b, ctx); out.push(+(nowMs() - t).toFixed(2)); }
      return out;
    },
    /* 常量（探针断言用） */
    TY_K: TY_K, CLIFF_DEPTH: CLIFF_DEPTH, PLANE_SHADE: PLANE_SHADE
  };
})(window);