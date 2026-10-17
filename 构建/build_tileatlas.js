/* 构建/build_tileatlas.js —— 生成「tileKey → 官方地块贴图子矩形」映射表
 *
 * 第八十九轮：把官方**主题地图包**（arts/maps/map_<theme>/res.ab 与 arts/maps/common/res.ab）
 * 解出来的地块图集接进映射表，替掉上一轮"通用砖 + 乘性着色"的近似。
 *
 * 输入：官方地块图集 PNG（全部落在 游戏/assets/maps/tex/ 与 游戏/data/tile-atlas/）
 *       —— 来源包、命令、体积见 文档/89-官方主题地图解包与地块保真.md
 * 输出：游戏/data/tile-atlas.json   （运行时由 js/battle/render.js XHR 读取）
 *       游戏/assets/maps/tex/_gen/TX_reed_mud_A.png
 *         （把透明底的官方芦苇压在官方泥地上，零依赖、可重跑）
 *       游戏/_dev/_texprobe/atlas_check.png（把表里每个矩形裁出来拼成接触表，供人工复核）
 *
 * 用法：node 构建/build_tileatlas.js
 * 口径：rect = [x, y, w, h]，源图像素、y 向下
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const GAME = path.join(ROOT, '游戏');

/* ---------------- 合成图：官方芦苇（透明底）压到官方泥地上 ---------------- */
function buildReedComposite() {
  const P = require(path.join(GAME, '_dev', '_png.js'));
  const srcP = path.join(GAME, 'assets', 'maps', 'tex', 'TX_Doss_shore_common_A.png');
  const mudP = path.join(GAME, 'assets', 'maps', 'tex', 'TX_Doss_shore_sandground_B.png');
  if (!fs.existsSync(srcP) || !fs.existsSync(mudP)) return null;
  const src = P.decode(srcP), mud = P.decode(mudP);
  const CELL = 256, out = { W: CELL * 3, H: CELL, rgba: Buffer.alloc(CELL * 3 * CELL * 4) };
  const cells = [[0, 512], [512, 512], [256, 768]];
  for (let i = 0; i < 3; i++) {
    const sx = cells[i][0], sy = cells[i][1];
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      const sp = ((sy + y) * src.W + (sx + x)) * 4;
      const mp = ((640 + y) * mud.W + (384 + x)) * 4;
      const a = src.rgba[sp + 3] / 255;
      const dp = (y * out.W + i * CELL + x) * 4;
      for (let ch = 0; ch < 3; ch++) out.rgba[dp + ch] = Math.round(src.rgba[sp + ch] * a + mud.rgba[mp + ch] * (1 - a));
      out.rgba[dp + 3] = 255;
    }
  }
  const dst = path.join(GAME, 'assets', 'maps', 'tex', '_gen', 'TX_reed_mud_A.png');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  P.write(dst, out);
  console.log('[tileatlas] 合成 ' + dst + ' 768x256（官方芦苇 × 官方泥地）');
  return dst;
}

/* ---------------- 源图集 ---------------- */
const SOURCES = {
  A:     { path: 'data/tile-atlas/TX_Multi_player_A.png', w: 2048, h: 2048, note: '促融共竞（联机 v3）主地块图集 8x8@256，来源 素材工程/maps_mp_unpack（官方 [uc]multiv3.ab 的 Albedo）' },
  AC:    { path: 'assets/maps/tex/TX_Multi_player_common_A.png', w: 1024, h: 1024, note: '促融共竞通用标记图集 4x4@256（传送台 / 目标 / 出生 / 符文），同包 common_A' },
  LMC:   { path: 'assets/maps/tex/TX_ETC_LMC_D.png', w: 1024, h: 1024, note: '龙门特殊地块（水面 / 传送台），arts/maps/common/res.ab' },
  LMc:   { path: 'assets/maps/tex/TX_LM_common_A.png', w: 1024, h: 1024, note: '龙门通用地块图集 4x4@256（警示侧板 / 斜纹），map_lungmen/res.ab' },
  WATER: { path: 'assets/maps/tex/TX_Water_A.png', w: 1024, h: 1024, note: '官方水面材质底图（common/res.ab 的 lambert1_Base_Color，water_plane 用的那张）' },
  DOSS:  { path: 'assets/maps/tex/TX_Doss_shore_A.png', w: 2048, h: 2048, note: '多索雷斯海岸主图集 8x8@256（沙地 / 木栈道），map_doss_shore/res.ab' },
  SAND:  { path: 'assets/maps/tex/TX_Doss_shore_sandground_A.png', w: 1024, h: 1024, note: '海岸连续沙地（非网格，裁 256 方块用）' },
  MUD:   { path: 'assets/maps/tex/TX_Doss_shore_sandground_B.png', w: 1024, h: 1024, note: '海岸连续泥地 / 湿地' },
  GEN:   { path: 'assets/maps/tex/_gen/TX_reed_mud_A.png', w: 768, h: 256, note: '本脚本合成：官方芦苇 × 官方泥地（源 TX_Doss_shore_common_A 的透明底芦苇）' },
  MARK:  { path: 'assets/maps/tex/_gen/TX_markers_A.png', w: 1024, h: 1024, note: '本脚本合成：官方标记贴花（AC 整张，透明底）× 官方混凝土 A[0,1024] → 不透明地面砖' },
  ICE:   { path: 'assets/maps/tex/TX_Qcity_ice_A.png', w: 1024, h: 1024, note: '切尔诺伯格冰原 4x4@256（冰面 / 冰台），map_chernobog_ice/res.ab' },
  QCITY: { path: 'assets/maps/tex/TX_Qcity_Common_A.png', w: 1024, h: 1024, note: '切尔诺伯格通用 4x4@256（熔岩龟裂岩 / 警示斜纹），map_chernobog_a/res.ab' },
  WILD:  { path: 'assets/maps/tex/T_wilds_A.png', w: 2048, h: 2048, note: '荒野主图集 8x8@256（草地 / 木板 / 岩），map_wild/res.ab' },
  WILDC: { path: 'assets/maps/tex/T_wilds_common_A.png', w: 1024, h: 1024, note: '荒野通用 4x4@256（龟裂干土）' },
  MGC:   { path: 'assets/maps/tex/T_MGcity_common_A.png', w: 1024, h: 1024, note: 'MG 城通用 4x4@256（盾徽 / 雷击符文），map_mgcity/res.ab' },
  VOLC:  { path: 'assets/maps/tex/TX_volcano_A.png', w: 2048, h: 2048, note: '火山主图集 8x8@256（红热熔岩 / 熔岩网格），map_volcano/res.ab' }
};

/* ---------------- 命名矩形（源图像素） ---------------- */
const R = {
  A_g0: [256, 512, 256, 256],
  A_g1: [0, 1024, 256, 256],
  A_g2: [0, 1280, 256, 256],
  A_g3: [0, 1536, 256, 256],
  A_warn: [256, 768, 256, 256],
  A_frame: [0, 768, 256, 256],
  A_ebolt: [768, 0, 256, 256],
  A_edge: [0, 512, 256, 256],
  A_plate: [256, 0, 256, 256],
  A_plateL: [0, 0, 256, 256],
  A_plateM: [512, 0, 256, 256],
  A_dark: [512, 768, 256, 256],
  A_slats: [768, 768, 256, 256],
  A_pipe: [1280, 0, 256, 256],
  A_backdrop: [1280, 0, 256, 256],   // 岛下底板平面（暗灰整板，参考项目 tiles.js buildPlaneQuads 的混凝土底板）
  A_cliff: [1536, 0, 256, 256],      // 岛缘崖面（暗色竖向肋板，参考项目 tiles.js 的 cliff 面）
  A_pad: [768, 1536, 256, 256],
  AC_telin: [256, 0, 256, 256],
  AC_telout: [512, 768, 256, 256],
  AC_goal: [512, 0, 256, 256],
  AC_flystart: [0, 256, 256, 256],
  AC_grvty: [0, 512, 256, 256],
  AC_heal: [512, 256, 256, 256],
  AC_defup: [768, 256, 256, 256],
  LMc_side: [0, 768, 256, 256],
  LMc_side2: [256, 768, 256, 256],
  LMc_hatch: [512, 256, 256, 256],
  LMc_frame: [0, 0, 256, 256],
  LMC_water: [736, 872, 128, 128],
  W_mid: [320, 512, 128, 128],
  W_deep: [576, 456, 128, 128],
  D_merope: [0, 0, 256, 256],
  D_sand: [256, 0, 256, 256],
  D_deck: [0, 512, 256, 256],
  D_deck2: [256, 512, 256, 256],
  D_deckH: [256, 1536, 256, 256],
  D_deckH2: [512, 1536, 256, 256],
  S_sand: [384, 640, 256, 256],
  S_sand2: [352, 0, 256, 256],
  S_sand3: [768, 640, 256, 256],
  M_mud: [384, 640, 256, 256],
  M_mud2: [768, 640, 256, 256],
  G_reed: [0, 0, 256, 256],
  G_reedw: [256, 0, 256, 256],
  G_reedf: [512, 0, 256, 256],
  I_crack: [0, 0, 256, 256],
  I_ice: [256, 0, 256, 256],
  I_ice2: [512, 0, 256, 256],
  I_blue: [0, 256, 256, 256],
  I_blue2: [512, 256, 256, 256],
  I_dark: [256, 256, 256, 256],
  Q_lava: [256, 256, 256, 256],
  Q_hazard: [512, 256, 256, 256],
  Q_stripe: [0, 768, 256, 256],
  Q_redline: [256, 768, 256, 256],
  W_grass: [0, 0, 256, 256],
  W_wood: [256, 0, 256, 256],
  W_rock: [0, 512, 256, 256],
  WC_dirt: [512, 512, 256, 256],
  MGC_heal: [0, 512, 256, 256],
  MGC_defup: [256, 512, 256, 256],
  V_lava: [1792, 1280, 256, 256],
  V_crack: [512, 1280, 256, 256]
};

/* ---------------- tileKey → 贴图 ---------------- */
const A_GROUND = [R.A_g0, R.A_g1, R.A_g2, R.A_g3];
const TILES = {
  road:        { s: 'A', v: A_GROUND },
  floor:       { s: 'A', v: [R.A_g0, R.A_g1, R.A_g2] },
  stairs:      { s: 'A', v: [R.A_g0, R.A_g3] },
  passable_wall: { s: 'A', v: [R.A_g1, R.A_g2] },
  passable_wall_forbidden: { s: 'A', v: [R.A_warn, R.A_edge] },
  start:       { s: 'A', v: [R.A_g1, R.A_g0] },
  start_cooperate: { s: 'A', v: [R.A_g1, R.A_g0] },
  end:         { s: 'A', v: [R.A_pad] },
  end_cooperate: { s: 'A', v: [R.A_pad] },
  empty:       { s: 'A', v: [R.A_dark] },
  fence_bound: { s: 'A', v: [R.A_slats] },
  allygoal:    { s: 'A', v: [R.A_pad], tint: '#a0c8ff' },
  forbidden:   { s: 'A', v: [R.A_warn, R.A_frame, R.A_ebolt, R.A_edge] },
  wall:        { s: 'A', v: [R.A_plate], side: R.LMc_side, sideS: 'LMc' },
  telin:       { s: 'MARK', v: [R.AC_telin] },
  telout:      { s: 'MARK', v: [R.AC_telout] },
  enemygoal:   { s: 'MARK', v: [R.AC_goal] },
  flystart:    { s: 'MARK', v: [R.AC_flystart] },
  grvtybtn:    { s: 'MARK', v: [R.AC_grvty] },
  healing:     { s: 'MGC', v: [R.MGC_heal] },
  defup:       { s: 'MGC', v: [R.MGC_defup] },
  codpsea:     { s: 'LMC', v: [R.LMC_water] },
  deepwater:   { s: 'LMC', v: [R.W_mid] },
  deepsea:     { s: 'WATER', v: [R.W_deep] },
  quicksand:   { s: 'SAND', v: [R.S_sand, R.S_sand2, R.S_sand3] },
  sandrope_2:  { s: 'SAND', v: [R.S_sand2] },
  mire:        { s: 'MUD', v: [R.M_mud, R.M_mud2] },
  reed:        { s: 'GEN', v: [R.G_reed, R.G_reedf] },
  reedw:       { s: 'GEN', v: [R.G_reedw] },
  reedf:       { s: 'GEN', v: [R.G_reedf, R.G_reed] },
  icestr:      { s: 'ICE', v: [R.I_crack, R.I_ice] },
  icetur_lt:   { s: 'ICE', v: [R.I_ice2] },
  icetur_rt:   { s: 'ICE', v: [R.I_ice] },
  icetur_lb:   { s: 'ICE', v: [R.I_blue] },
  icetur_rb:   { s: 'ICE', v: [R.I_blue2] },
  volcano:     { s: 'VOLC', v: [R.V_lava] },
  volspread:   { s: 'QCITY', v: [R.Q_lava, R.Q_hazard] },
  infection:   { s: 'QCITY', v: [R.Q_redline] },
  wooden_wall: { s: 'DOSS', v: [R.D_deck, R.D_deck2], side: R.D_deckH, sideS: 'DOSS' },
  merope:      { s: 'DOSS', v: [R.D_merope, R.D_sand] },
  football:    { s: 'A', v: [R.A_g0, R.A_g1, R.A_g2] },
  sleep_road:  { s: 'A', v: [R.A_g2, R.A_g1], tint: '#8f9ac0' },
  sleep_wall:  { s: 'A', v: [R.A_plate], tint: '#8fa8d0', side: R.LMc_side, sideS: 'LMc' },
  ristar_road: { s: 'A', v: [R.A_g2], tint: '#a9a9d8' },
  ristar_road_forbidden: { s: 'A', v: [R.A_warn], tint: '#a9a9d8' },
  rcm_operator: { s: 'A', v: [R.A_g1], tint: '#9fd8d8' },
  smog:        { s: 'A', v: [R.A_g1], tint: '#a8a8b0' },
  creep:       { s: 'QCITY', v: [R.Q_lava], tint: '#b090d0' },
  creepf:      { s: 'QCITY', v: [R.Q_lava], tint: '#b090d0' }
};

const EXACT = [
  'road', 'floor', 'stairs', 'passable_wall', 'passable_wall_forbidden',
  'start', 'start_cooperate', 'end', 'end_cooperate', 'empty', 'fence_bound',
  'forbidden', 'wall', 'wooden_wall', 'sleep_wall', 'telin', 'telout', 'enemygoal', 'allygoal',
  'flystart', 'grvtybtn', 'healing', 'defup',
  'codpsea', 'deepwater', 'deepsea',
  'quicksand', 'sandrope_2', 'mire', 'reed', 'reedw', 'reedf',
  'icestr', 'icetur_lt', 'icetur_rt', 'icetur_lb', 'icetur_rb',
  'volcano', 'volspread', 'infection',
  'merope', 'football'
];
for (const k in TILES) TILES[k].cls = (EXACT.indexOf(k) >= 0) ? 'exact' : 'approx';

const NOT_DRAWN = ['hole'];

/* ---------------- 关卡 → 主题 ----------------
 * levelTheme 的键同时登记 CR 关卡 id 与 gd 关卡 id 两种写法，
 * 因为运行期 b.L.id 是哪一个取决于关卡表装载方式，两种都命中才稳。 */
const DOCK_LEVELS = [
  'IG-9', 'IG-OR-1', 'IG-OR-2', 'IG-S-4', 'IG-TR-2',
  'act2multi_07',
  'act2multi_raft_normal_basic', 'act2multi_raft_ex_basic',
  'act2multi_raft_hard_basic', 'act2multi_raft_tr_basic',
  'act2multi_raft_mid-lr-1', 'act2multi_raft_mid_lr_1',
  'act2multi_raft_hard_end-l-1', 'act2multi_raft_hard_end_l_1',
  'act2multi_raft_tr_start-r', 'act2multi_raft_tr_start_r'
];
const levelTheme = {};
for (const id of DOCK_LEVELS) levelTheme[id] = 'dock';

const themes = {
  dock: {
    /* 木栈道主题：D_deck2 是图里最干净的一块整板（D_deck 带大片纯黑斜缝，整场铺开会变成黑斑）；
       road 用荒野包的橙棕木板做第二色，避免整场一个样。 */
    road:        { s: 'WILD', v: [R.W_wood], cls: 'exact' },
    stairs:      { s: 'WILD', v: [R.W_wood], cls: 'exact' },
    floor:       { s: 'DOSS', v: [R.D_deck2], cls: 'exact' },
    forbidden:   { s: 'DOSS', v: [R.D_deck2], cls: 'exact' },
    passable_wall: { s: 'DOSS', v: [R.D_deck2], cls: 'exact' },
    wooden_wall: { s: 'DOSS', v: [R.D_deck2], side: R.D_deck, sideS: 'DOSS', cls: 'exact' },
    wall:        { s: 'DOSS', v: [R.D_deck2], side: R.D_deck, sideS: 'DOSS', cls: 'exact' },
    merope:      { s: 'DOSS', v: [R.D_merope], cls: 'exact' },
    /* 木栈道主题：底板也用官方木栈道整板（D_deck），岛缘用木栈道侧板（D_deckH）——
       否则「整场换成木栈道、岛下却还是灰色混凝土」 */
    backdrop:    { s: 'DOSS', v: [R.D_deck2] },
    cliff:       { s: 'DOSS', v: [R.D_deckH] },
    wallConn: { single: R.D_deck2, left: R.D_deck2, mid: R.D_deck2, right: R.D_deck2, rightFlip: false }
  }
};

/* 底图 / 岛缘专用材质（**不进 TILES**：没有 tileKey 叫这个名字，纯粹给渲染层的
   「岛下底板平面」与「岛缘崖面」用；见 js/battle/render.js 的 backdropMat/cliffMat）。
   照抄参考项目：public/js/render/board3d/atlas.js 里 backdrop 与 cliff 同样是独立于地块表的两个面。 */
const BACKDROP = { s: 'A', v: [R.A_backdrop] };
const CLIFF = { s: 'A', v: [R.A_cliff] };

const out = {
  v: 2,
  generatedBy: '构建/build_tileatlas.js',
  note: 'tileKey → 官方地块贴图子矩形。rect = 源图像素 [x,y,w,h]，y 向下。变体按格坐标 hash 取。themes/levelTheme = 个别关卡整套换地面（目前只有 dock：木栈道）。backdrop/cliff = 底图平面与岛缘崖面材质（沿用参考项目 tiles.js buildPlaneQuads / buildTileQuads 的口径）。',
  sources: SOURCES,
  tiles: TILES,
  backdrop: BACKDROP,
  cliff: CLIFF,
  notDrawn: NOT_DRAWN,
  wallConn: {
    single: R.A_plate, left: R.A_plateL, mid: R.A_plateM, right: R.A_plateL, rightFlip: true
  },
  themes: themes,
  levelTheme: levelTheme
};

/* 官方标记贴花（AC 图集）是**透明底**的，直接当整格地面砖会在地面层上打洞。
   这里把整张 AC 贴在官方混凝土砖 A[0,1024] 上烘成不透明的一张，语义不变、透明度归零。 */
function buildMarkerComposite() {
  const P = require(path.join(GAME, '_dev', '_png.js'));
  const srcP = path.join(GAME, 'assets', 'maps', 'tex', 'TX_Multi_player_common_A.png');
  const baseP = path.join(GAME, 'data', 'tile-atlas', 'TX_Multi_player_A.png');
  if (!fs.existsSync(srcP) || !fs.existsSync(baseP)) return null;
  const src = P.decode(srcP), bas = P.decode(baseP);
  const out = { W: src.W, H: src.H, rgba: Buffer.alloc(src.W * src.H * 4) };
  const bx = 0, by = 1024;                                     // A[0,1024] 磨损混凝土
  for (let y = 0; y < src.H; y++) for (let x = 0; x < src.W; x++) {
    const sp = (y * src.W + x) * 4;
    const bp = (((by + (y % 256)) * bas.W) + (bx + (x % 256))) * 4;
    const a = src.rgba[sp + 3] / 255, dp = (y * out.W + x) * 4;
    for (let ch = 0; ch < 3; ch++) out.rgba[dp + ch] = Math.round(src.rgba[sp + ch] * a + bas.rgba[bp + ch] * (1 - a));
    out.rgba[dp + 3] = 255;
  }
  const dst = path.join(GAME, 'assets', 'maps', 'tex', '_gen', 'TX_markers_A.png');
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  P.write(dst, out);
  console.log('[tileatlas] 合成 ' + dst + ' 1024x1024（官方标记贴花 × 官方混凝土）');
  return dst;
}

buildReedComposite();
buildMarkerComposite();

const dst = path.join(GAME, 'data', 'tile-atlas.json');
fs.mkdirSync(path.dirname(dst), { recursive: true });
fs.writeFileSync(dst, JSON.stringify(out, null, 1), 'utf8');
let n = 0; for (const k in TILES) n += TILES[k].v.length;
console.log('[tileatlas] ' + dst + '  tileKey=' + Object.keys(TILES).length + '  变体=' + n + '  源=' + Object.keys(SOURCES).length +
            '  主题=' + Object.keys(themes).length + '  关→主题=' + Object.keys(levelTheme).length);

/* ---------------- 复核接触表 ---------------- */
try {
  const P = require(path.join(GAME, '_dev', '_png.js'));
  const items = [], seen = {};
  function push(k, s, r, tint) {
    const key = s + '|' + r.join(',') + '|' + (tint || '');
    if (seen[key]) return; seen[key] = 1;
    items.push({ k: k, s: s, r: r, tint: tint || null });
  }
  for (const k in TILES) for (const v of TILES[k].v) push(k, TILES[k].s, v, TILES[k].tint);
  for (const k in TILES) if (TILES[k].side) push(k + '(side)', TILES[k].sideS || TILES[k].s, TILES[k].side, null);
  for (const tn in themes) { const th = themes[tn]; for (const k in th) { if (k === 'wallConn') continue; for (const v of th[k].v || []) push(tn + ':' + k, th[k].s, v, th[k].tint); if (th[k].side) push(tn + ':' + k + '(side)', th[k].sideS || th[k].s, th[k].side, null); } }
  const SZ = 128, GAP = 4, COLS = 8;
  const rows = Math.ceil(items.length / COLS);
  const SW = COLS * (SZ + GAP) + GAP, SH = rows * (SZ + GAP) + GAP;
  const buf = Buffer.alloc(SW * SH * 4);
  for (let i = 0; i < buf.length; i += 4) { buf[i] = 255; buf[i + 1] = 0; buf[i + 2] = 255; buf[i + 3] = 255; }
  const sheet = { W: SW, H: SH, rgba: buf };
  items.forEach(function (c, idx) {
    const im = P.decode(path.join(GAME, SOURCES[c.s].path));
    const p = P.crop(im, c.r[0], c.r[1], c.r[2], c.r[3]);
    const sc = P.scale(p, SZ / Math.max(p.W, p.H), true);
    const dx = GAP + (idx % COLS) * (SZ + GAP), dy = GAP + Math.floor(idx / COLS) * (SZ + GAP);
    for (let y = 0; y < Math.min(SZ, sc.H); y++) sc.rgba.copy(buf, ((dy + y) * SW + dx) * 4, y * sc.W * 4, (y + 1) * sc.W * 4);
  });
  const outPng = path.join(GAME, '_dev', '_texprobe', 'atlas_check.png');
  fs.mkdirSync(path.dirname(outPng), { recursive: true });
  P.write(outPng, sheet);
  console.log('[tileatlas] ' + outPng + ' ' + SW + 'x' + SH + ' 样例=' + items.length);
  items.forEach(function (c, i) { console.log('  [' + i + '] ' + (i % COLS) + ',' + Math.floor(i / COLS) + '  ' + c.s + ' ' + JSON.stringify(c.r) + '  ' + c.k + (c.tint ? ' tint=' + c.tint : '')); });
} catch (e) {
  console.log('[tileatlas] 接触表生成跳过：' + (e && e.message));
}
