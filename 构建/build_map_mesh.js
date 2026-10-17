/* ==========================================================================
   促融共竞 · 官方地图主题 3D mesh 导出 / 打包
   构建/build_map_mesh.js
   ---------------------------------------------------------------------------
   【它做什么】
     1) --extract : 从**本机** APK 直接读 zip 中央目录，抽出 arts/maps/** 的 AB
                    （不解压整个 APK，也不联网）
     2) --unpack  : 把 AB 镜像成 arts/maps/<theme>/<sub>/<ab>.ab 的临时树，一次性交给
                    ArkUnpacker 导出 PNG + OBJ + typetree JSON
     3) --pack    : 解析 typetree 的场景图（Transform 层级 / MeshFilter / Renderer /
                    Material），把 OBJ 顶点按世界矩阵变换、**按材质合并**，归一化到
                    渲染端网格坐标口径，写成 游戏/data/map-mesh.js（base64）
                    同时把实际用到的 albedo 贴图复制到 游戏/assets/maps/mesh/<theme>/
     4) --levels  : 生成 游戏/data/level-theme.js（关卡 → 主题）
     5) --verify  : 主题包围盒 vs 关卡 w/h 的对照表

   【依赖】（都是本机已有，不需要联网、不需要 npm install）
     * node >= 18          —— 只用内建 fs / path / zlib / child_process
     * ArkUnpacker.exe     —— 素材工程/tools/ArkUnpacker.exe
                              **唯一能解本作 UnityFS 块压缩（LZHAM）的工具**；
                              AssetStudioMod v0.19 会报 "Unsupported block
                              compression type: Lzham"（见报告 §1）
     * arknights-hg-2771.apk —— 素材工程/ 下，1.88 GB

   【坐标口径】（与 游戏/js/battle/scene3d.js 的 world() 逐字一致）
       x_world = gx - W/2          gx = 格坐标 x，W = 主题网格覆盖宽（格）
       y_world = 0.4 * L           L = 高度档（scene3d.js: HU = 0.4），y 向上
       z_world = H/2 - gy          gy = 格坐标 y，H = 主题网格覆盖高（格）
     ⇒ 1 单位 = 1 格，地图中心在原点，+X 向右，+Y 向上，+Z 远离相机（屏幕上方）。
     （注意：任务书写的是「+Z 向屏幕下」，但 scene3d.js 实现是 z = H/2 - gy，
        gy 越大 z 越小、离相机越近 ⇒ +Z 实际朝**屏幕上方**。本脚本按代码实现输出，
        并在报告里标出这处出入。）

   【Unity → 格 的换算依据】
     doss_shore 的 30 块 100×100 水面 pPlane + 1 块 5094×5094 海面，按 Transform 层级
     解出来后整体 XZ 包围盒 = 1099.3 × 1099.3 Unity 单位；本作关卡尺寸集中在
     12×9 / 13×9 / 12×8 / 13×8（见 --verify 表），11×11 格正好覆盖一张 11~13 格的图
     ⇒ **S = 100 Unity 单位 = 1 格**。该常数写死在 SCALE 里，并在 --verify 里复核。
     其余主题的 background_mesh / mesh 是**独立导出的道具/背景件**（各自 0.26~0.41 格），
     并非与水面同一场景，官方由代码各自摆放 → 这些主题按 'fit' 归一化（见 packTheme）。

   【UV】
     OBJ 的 vt 原样输出（Unity 口径：v 原点在**下**）。渲染端 flipY = true
     （scene3d.js texFromPath 就是这么设的），所以这里**不做 v 翻转**。

   【实测结论：12 个主题包里到底有什么】（--pack 的原始输出可复现）
     | 主题 | 包内网格 | 判定 |
     |---|---|---|
     | map_doss_shore | 32 个 Mesh：全部 4 顶点 100x100 水面/浮台片 + 1 张 5094^2 海面 | **唯一**有「场景级」网格的包：33 个 Transform 已拼成 11x11 格 |
     | common | 28 个 meshes/*.ab 共 137 个 Mesh（补给/陷阱/岩壁/蘑菇/装置…） | 共享**道具**包，不是场景；官方按关卡装置数据逐个摆放 |
     | map_chernobog_a | 223 个 Mesh（s_map_qcity_guide_01/02） | 城市引导件，独立尺度 |
     | map_chernobog_b / mgcity / roof / training / lungmen / wild | 1~33 个 Mesh（background_mesh / mesh） | 背景幕布/道具，各自独立尺度 |
     | map_chernobog_ice / map_theresa / map_volcano | **0 个 Mesh**（只有 PNG + typetree） | 这三个包根本没有网格资产 |
     关键点：res.ab 只有 doss_shore 带 Mesh；其余 11 个包的 Mesh 在 APK 里**另外的**
     arts/maps/<theme>/mesh/*.ab 与 background_mesh/*.ab，本脚本会一并抽出。
     另外 arts/maps/multi_player/res.ab（促融共竞官方真正用的那张图，热更包）里
     **也没有 Mesh**（11 张 PNG + 7 个 Material）—— 官方 3D 地形是运行期按格子生成的。

   【建议用途（--verify 会打印，也写进 map-mesh-stats.json 的 themes[].use）】
     场景底板 1 个：map_doss_shore（唯一 official 真值，bbox 与最近关卡 Δ2 格）
     远景道具 4 个：common / map_lungmen / map_roof / map_training（fit 后与最近关卡 Δ2 格）
     不可用   7 个：map_chernobog_a(Δ4) / map_chernobog_b(Δ4) / map_mgcity(Δ3) / map_wild(Δ8)
                    + map_chernobog_ice / map_theresa / map_volcano（包内 Mesh 计数 = 0）
     判据见 useFor()：official 且 Δ<=2 → 场景底板；fit 且 Δ<=2 → 远景道具；否则不可用。

   【co-op 补充件（已取得，见 COOP_AB 常量）】
     arts/maps/multi_player/{background_mesh/bg_multi_player_roof.ab, mesh/light_fog.ab,
       mesh/s_multi_trap_elevator_up.ab, mesh/s_multi_trap_elevator_down.ab}
     —— 这 4 个 APK 里没有、旧版整包热更里也没有：它们只存在于官方**打包热更包**里
        （resVersion 26-10-14 的 lpack_lart1，353 MB）。取法（已实测跑通）：
          1. 热更清单 .../assets/<V>/hot_update_list.json 的 abInfos 给出 pid=包名、abSize、md5；
          2. 包本体 .../assets/<V>/<pid>.dat 是**普通 ZIP**（Aliyun OSS，支持 Range）；
          3. 只读尾部 EOCD + 中央目录，再按 localOffset/compSize 单独 Range 取这 4 条记录
             → 实际只拉了约 80 KB，不必下整包。
        口径：清单的 totalSize 是包内该 ZIP 记录的大小（本地头 + 压缩数据），
             abSize 才是 .ab 本体大小，hash 是热更缓存名、md5 才是文件 md5。
        已落盘 素材工程/maps_mp_ab/<path>（URL/md5/日期见同目录 _SOURCE.txt），
        由 stepUnpack 一并交给 ArkUnpacker，主题名 multi_player（见 THEMES）。
     实测（--unpack 产物）：4 个包各 1~2 个 Mesh、合计 7 个实例 / 522 面；typetree 里
     **只有 Mesh 引用、没有 Material 对象也没有 Texture2D**（材质/贴图在 common 的共用包里），
     所以 map-mesh.js 里 multi_player 的 meshes[].tex 为 null、材质名是 (no material)，
     渲染端按 0xffffff 素色走 —— 这是资产本身如此，不是解包失败。

   【归一化规则（packTheme）】
     · official：XZ 最大边 >= 3 格 → 认为官方已按 100 单位/格 拼好，factor = 1/100
     · fit     ：否则是「各自独立尺度的背景/道具件」，按
                   factor = min(目标XZ / 实际XZ, YCAP / 实际Y)，YCAP = 6 格
                 做**统一缩放 + 高度封顶**（绝不各向异性拉伸），W/H 按缩放后实际覆盖取整。
                 YCAP 触顶时横向铺不满地图 —— 如实写进 verify 表，不粉饰。
     · 两者都再做：x,z 减包围盒中心 → 原点居中；y 减包围盒最低点 → 落地 y=0。

   【命令行】
     node 构建/build_map_mesh.js                  # 全流程（抽 APK → 解包 → 打包 → 校验）
     node 构建/build_map_mesh.js --extract        # 只抽 AB 到 素材工程/map_theme_mesh/_src_ab
     node 构建/build_map_mesh.js --unpack         # 只跑 ArkUnpacker
     node 构建/build_map_mesh.js --pack --levels --verify   # 只重算 js / 映射 / 校验表
   ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const cp = require('child_process');

/* ------------------------------------------------------------------ 常量 */
const ROOT = path.resolve(__dirname, '..');                    // 促融共竞复刻/
const P = (s) => path.join(ROOT, s.replace(/\//g, path.sep));

const APK = P('素材工程/arknights-hg-2771.apk');
const ARKUNPACKER = P('素材工程/tools/ArkUnpacker.exe');
const MESHROOT = P('素材工程/map_theme_mesh');
const SRCDIR = path.join(MESHROOT, '_src_ab');
const STAGEDIR = path.join(MESHROOT, '_stage');
const ARTS = path.join(MESHROOT, 'arts', 'maps');

const OUT_JS = P('游戏/data/map-mesh.js');
const OUT_TEX = P('游戏/assets/maps/mesh');
const OUT_LV = P('游戏/data/level-theme.js');
const OUT_STATS = path.join(MESHROOT, 'map-mesh-stats.json');

/** 1 格 = 多少 Unity 单位（依据见文件头） */
const SCALE = 100;
/** 主题清单（任务定义的 12 个 + co-op 场景件 multi_player，后者来源见 COOP_AB） */
const THEMES = ['common', 'map_chernobog_a', 'map_chernobog_b', 'map_chernobog_ice',
  'map_doss_shore', 'map_lungmen', 'map_mgcity', 'map_roof', 'map_theresa',
  'map_training', 'map_volcano', 'map_wild', 'multi_player'];

/* 促融共竞 co-op 官方场景件（4 个 mesh AB）—— 已从官方 CDN 取得，落盘在 素材工程/maps_mp_ab/
   来源：hot_update_list.json 的 abInfos（pid=lpack_lart1，给出 abSize/md5），
        包本体 {hu}/{device}/assets/<resVersion>/lpack_lart1.dat，
        取法见文件头【co-op 补充件】。md5 与清单一致，前 8 字节为 UnityFS。
   字段口径：totalSize = 包内 ZIP 记录大小；abSize = .ab 本体大小；hash = 热更缓存名；md5 = 文件 md5。 */
const MP_AB_DIR = P('素材工程/maps_mp_ab');
const COOP_AB = [
  { path: 'arts/maps/multi_player/background_mesh/bg_multi_player_roof.ab', totalSize: 5494, abSize: 7400, hash: 'ddd1f9b9b526e15123da15e18ea49f90', md5: 'e30732df607e46177785e59e9e35112b', note: 'co-op 竞技场远景/屋顶背景板' },
  { path: 'arts/maps/multi_player/mesh/light_fog.ab', totalSize: 10788, abSize: 15028, hash: '152698f107484da66c8f8d4c776a845d', md5: 'a54299e07b3d4d0a3be992e909f9e578', note: 'co-op 场景体积光/雾片' },
  { path: 'arts/maps/multi_player/mesh/s_multi_trap_elevator_down.ab', totalSize: 18240, abSize: 24692, hash: 'd4aab528d725716620629fea0e6cab50', md5: '9f9f1e4a6dafeec8fceb0bedf12eb7a3', note: '升降台装置（下行）网格' },
  { path: 'arts/maps/multi_player/mesh/s_multi_trap_elevator_up.ab', totalSize: 18154, abSize: 24630, hash: 'bd464c17cd9eec8797e87354847132d1', md5: '6e4154bbdc19ee204e8347e7a74033e2', note: '升降台装置（上行）网格' }
];

/** 「建议用途」判据（渲染端已改主方案：官方 grid + Albedo 逐格建面当主方案，
    主题 mesh 只做背景/道具；doss_shore 真值优先） */
function useFor(pk, near) {
  if (!pk) return { use: '不可用', why: '包内 0 个 Mesh，没有可用几何' };
  if (pk.mode === 'official' && near <= 2) {
    return { use: '场景底板', why: '官方已按 1 格 = 100 单位拼好场景，真值 bbox 与最近关卡差 ' + near + ' 格（<=2）' };
  }
  if (near <= 2) {
    return { use: '远景道具', why: 'fit 后尺寸与最近关卡差 ' + near + ' 格（<=2），可当背景/道具件；非官方摆位' };
  }
  return { use: '不可用', why: 'fit 后仍与最近关卡差 ' + near + ' 格（>2），铺满会明显错位，按主方案不用' };
}
/** 视为「已按官方比例拼好场景」的门限：XZ 最大边 >= 该格数就不做 fit */
const OFFICIAL_MIN_TILES = 3;
/** fit 归一化时的高度上限（格）：竖向道具不会被拉成高塔 */
const YCAP_TILES = 6;
/** fit 主题的兜底地图尺寸（取本作 53 关最常见的尺寸） */
const FIT_FALLBACK = { w: 13, h: 9 };

const args = process.argv.slice(2);
const has = (...names) => names.some((n) => args.includes(n));
const RUN_ALL = args.length === 0 || args.includes('--all');

/* ------------------------------------------------------------------ 工具 */
function log(...a) { console.log(...a); }
function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); }
function walk(d, out, pred) {
  out = out || [];
  if (!fs.existsSync(d)) return out;
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out, pred);
    else if (!pred || pred(p)) out.push(p);
  }
  return out;
}
function rel(p) { return path.relative(ROOT, p).replace(/\\/g, '/'); }
function mb(n) { return (n / 1048576).toFixed(2) + ' MB'; }

/* ------------------------------------------------------------------ 1. ZIP */
/* 只读中央目录 + 单条 ExtractToFile 的等价实现（支持 zip64）。 */
function openZip(file) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  const tailLen = Math.min(size, 66 * 1024);
  const tail = Buffer.alloc(tailLen);
  fs.readSync(fd, tail, 0, tailLen, size - tailLen);

  let eocd = -1;
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('不是 zip（找不到 EOCD）：' + file);

  let count = tail.readUInt16LE(eocd + 10);
  let cdSize = tail.readUInt32LE(eocd + 12);
  let cdOff = tail.readUInt32LE(eocd + 16);

  if (count === 0xffff || cdOff === 0xffffffff || cdSize === 0xffffffff) {
    // zip64 EOCD locator 紧贴在 EOCD 之前
    const loc = eocd - 20;
    if (loc >= 0 && tail.readUInt32LE(loc) === 0x07064b50) {
      const z64Off = Number(tail.readBigUInt64LE(loc + 8));
      const hdr = Buffer.alloc(56);
      fs.readSync(fd, hdr, 0, 56, z64Off);
      if (hdr.readUInt32LE(0) !== 0x06064b50) throw new Error('zip64 EOCD 损坏');
      count = Number(hdr.readBigUInt64LE(32));
      cdSize = Number(hdr.readBigUInt64LE(40));
      cdOff = Number(hdr.readBigUInt64LE(48));
    }
  }

  const cd = Buffer.alloc(cdSize);
  fs.readSync(fd, cd, 0, cdSize, cdOff);

  const entries = [];
  let o = 0;
  while (o + 46 <= cd.length && cd.readUInt32LE(o) === 0x02014b50) {
    const method = cd.readUInt16LE(o + 10);
    const compSize = cd.readUInt32LE(o + 20);
    const uncompSize = cd.readUInt32LE(o + 24);
    const nameLen = cd.readUInt16LE(o + 28);
    const extraLen = cd.readUInt16LE(o + 30);
    const commentLen = cd.readUInt16LE(o + 32);
    const localOff = cd.readUInt32LE(o + 42);
    const name = cd.toString('utf8', o + 46, o + 46 + nameLen);
    entries.push({ name, method, compSize, uncompSize, localOff });
    o += 46 + nameLen + extraLen + commentLen;
  }
  return { fd, size, entries };
}
function zipExtract(zip, entry, dest) {
  const lh = Buffer.alloc(30);
  fs.readSync(zip.fd, lh, 0, 30, entry.localOff);
  if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error('local header 损坏：' + entry.name);
  const nameLen = lh.readUInt16LE(26);
  const extraLen = lh.readUInt16LE(28);
  const dataOff = entry.localOff + 30 + nameLen + extraLen;
  const raw = Buffer.alloc(entry.compSize);
  fs.readSync(zip.fd, raw, 0, entry.compSize, dataOff);
  const data = entry.method === 0 ? raw
    : entry.method === 8 ? zlib.inflateRawSync(raw)
      : (() => { throw new Error('不支持的 zip 压缩法 ' + entry.method); })();
  ensureDir(path.dirname(dest));
  fs.writeFileSync(dest, data);
}

/* --------------------------------------------------- 2. typetree / obj 解析 */
function loadTT(file) {
  // AssetStudio 的 dump 里会出现裸 Infinity / NaN，不是合法 JSON
  let s = fs.readFileSync(file, 'utf8');
  // 注意 -Infinity 前面不能加 \b（'-' 与前面的空格之间不是词边界，会导致只剩 '-null'）
  s = s.replace(/("(?:[^"\\]|\\.)*")|-?Infinity|-?NaN/g, (m, str) => (str ? str : 'null'));
  return JSON.parse(s);
}
function numKey(k) { try { return BigInt(k); } catch (e) { return null; } }

/** PathID 索引：JSON 里 int64 被写成数字，JS 解析成 double 会丢低位，故按 ±4096 容差匹配 */
function makeIndex(A) {
  const arr = [];
  for (const k of Object.keys(A)) {
    const b = numKey(k);
    if (b !== null) arr.push({ k, b, o: A[k] });
  }
  arr.sort((a, b) => (a.b < b.b ? -1 : a.b > b.b ? 1 : 0));
  function find(v) {
    if (v == null) return null;
    const n = typeof v === 'number' ? v : Number(v);
    if (!isFinite(n) || n === 0) return null;
    let target;
    try { target = BigInt(Math.round(n)); } catch (e) { return null; }
    let lo = 0, hi = arr.length - 1, best = null, bestD = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const d = arr[mid].b - target;
      const ad = d < 0n ? -d : d;
      if (bestD === null || ad < bestD) { bestD = ad; best = arr[mid]; }
      if (d === 0n) break;
      if (d < 0n) lo = mid + 1; else hi = mid - 1;
    }
    if (!best || bestD > 4096n) return null;
    return best;
  }
  return { find, size: arr.length };
}
function classOf(o) {
  if (o.m_SubMeshes) return 'Mesh';
  if (o.m_TextureFormat !== undefined && o.m_Width !== undefined) return 'Texture2D';
  if (o.m_Shader !== undefined) return 'Material';
  if (o.m_LocalPosition && o.m_Children) return 'Transform';
  if (o.m_Component) return 'GameObject';
  if (o.m_Mesh && o.m_Mesh.m_PathID !== undefined) return 'MeshFilter';
  if (o.m_Materials) return 'Renderer';
  return 'other';
}
/* 列主序 4x4（与 three.js 一致） */
function matTRS(t) {
  const p = t.m_LocalPosition || { x: 0, y: 0, z: 0 };
  const q = t.m_LocalRotation || { x: 0, y: 0, z: 0, w: 1 };
  const s = t.m_LocalScale || { x: 1, y: 1, z: 1 };
  const x = q.x, y = q.y, z = q.z, w = q.w;
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  return [
    (1 - (yy + zz)) * s.x, (xy + wz) * s.x, (xz - wy) * s.x, 0,
    (xy - wz) * s.y, (1 - (xx + zz)) * s.y, (yz + wx) * s.y, 0,
    (xz + wy) * s.z, (yz - wx) * s.z, (1 - (xx + yy)) * s.z, 0,
    p.x, p.y, p.z, 1
  ];
}
function matMul(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let v = 0;
      for (let k = 0; k < 4; k++) v += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = v;
    }
  }
  return o;
}
function matApply(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14]
  ];
}
function matApplyDir(m, x, y, z) {
  const r = [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
  const l = Math.hypot(r[0], r[1], r[2]) || 1;
  return [r[0] / l, r[1] / l, r[2] / l];
}
function parseObj(file) {
  const txt = fs.readFileSync(file, 'utf8');
  const pos = [], uv = [], norm = [], faces = [];
  for (const raw of txt.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const c = line[0];
    if (c === 'v' && line[1] === ' ') {
      const a = line.slice(2).trim().split(/\s+/);
      pos.push(+a[0], +a[1], +a[2]);
    } else if (c === 'v' && line[1] === 't') {
      const a = line.slice(3).trim().split(/\s+/);
      uv.push(+a[0], a[1] !== undefined ? +a[1] : 0);
    } else if (c === 'v' && line[1] === 'n') {
      const a = line.slice(3).trim().split(/\s+/);
      norm.push(+a[0], +a[1], +a[2]);
    } else if (c === 'f' && line[1] === ' ') {
      const parts = line.slice(2).trim().split(/\s+/);
      const idx = parts.map((s) => {
        const q = s.split('/');
        return [(+q[0]) - 1, q[1] ? (+q[1]) - 1 : -1, q[2] ? (+q[2]) - 1 : -1];
      });
      for (let i = 1; i + 1 < idx.length; i++) faces.push([idx[0], idx[i], idx[i + 1]]);
    }
  }
  return { pos, uv, norm, faces };
}

/* --------------------------------------------------------- 3. 步骤：抽取 AB */
function stepExtract() {
  if (!fs.existsSync(APK)) throw new Error('找不到 APK：' + rel(APK));
  log('[extract] 读 APK 中央目录 …', rel(APK));
  if (fs.existsSync(SRCDIR)) fs.rmSync(SRCDIR, { recursive: true, force: true });
  const zip = openZip(APK);
  const hits = zip.entries.filter((e) => /^assets\/AB\/Android\/arts\/maps\//.test(e.name) && e.uncompSize > 0);
  log('[extract] 命中 arts/maps/** =', hits.length, '条');
  for (const e of hits) {
    const r = e.name.replace(/^assets\/AB\/Android\//, '');
    zipExtract(zip, e, path.join(SRCDIR, r));
  }
  fs.closeSync(zip.fd);
  log('[extract] 落地 →', rel(SRCDIR));
}

/* ------------------------------------------------------- 4. 步骤：ArkUnpacker */
function stepUnpack() {
  if (!fs.existsSync(ARKUNPACKER)) throw new Error('找不到 ArkUnpacker：' + rel(ARKUNPACKER));
  // 镜像成 arts/maps/<theme>/<sub>/<ab>.ab，让 ArkUnpacker 的 -g 分组直接落到目标目录
  if (fs.existsSync(STAGEDIR)) fs.rmSync(STAGEDIR, { recursive: true, force: true });
  /* 只暂存「主题地图网格」需要的包，不把 common/trap/**（150+ 个陷阱 prefab）也塞进去：
       <theme>/res.ab、<theme>/mesh/*.ab、<theme>/background_mesh/*.ab、common/meshes/*.ab */
  const NEED = (r) => {
    const s = r.replace(/\\/g, '/');
    if (/^arts\/maps\/[^/]+\/res\.ab$/.test(s)) return true;
    if (/^arts\/maps\/[^/]+\/(mesh|background_mesh)\/[^/]+\.ab$/.test(s)) return true;
    if (/^arts\/maps\/common\/meshes\/[^/]+\.ab$/.test(s)) return true;
    return false;
  };
  const abs = walk(SRCDIR, [], (f) => f.toLowerCase().endsWith('.ab') && NEED(path.relative(SRCDIR, f)));
  for (const f of abs) {
    const r = path.relative(SRCDIR, f);
    const dst = path.join(STAGEDIR, r);
    ensureDir(path.dirname(dst));
    fs.copyFileSync(f, dst);
  }
  log('[unpack] 暂存', abs.length, '个 AB →', rel(STAGEDIR));
  /* co-op 的 4 个场景件不在 APK 里（来源见 COOP_AB / _SOURCE.txt），单独追加进同一棵暂存树，
     让 ArkUnpacker 的 -g 分组一样落到 素材工程/map_theme_mesh/arts/maps/multi_player/** */
  let coopN = 0;
  for (const it of COOP_AB) {
    const src = path.join(MP_AB_DIR, it.path.replace(/\//g, path.sep));
    if (!fs.existsSync(src)) { log('[unpack] co-op 缺件（跳过）：' + it.path); continue; }
    const si = fs.statSync(src);
    if (si.size !== it.abSize) log('[unpack] ⚠ co-op 尺寸与清单不符：' + it.path + ' ' + si.size + ' != ' + it.abSize);
    const dst = path.join(STAGEDIR, it.path.replace(/\//g, path.sep));
    ensureDir(path.dirname(dst));
    fs.copyFileSync(src, dst);
    coopN++;
  }
  log('[unpack] 追加 co-op 场景件', coopN + '/' + COOP_AB.length, '→ arts/maps/multi_player/**');
  const r = cp.spawnSync(ARKUNPACKER,
    ['-m', 'ab', '-i', STAGEDIR, '-o', MESHROOT, '-g', '--image', '--mesh', '--typetree', '-l', '2'],
    { encoding: 'utf8', maxBuffer: 1 << 28 });
  // ArkUnpacker 退出码 1 是 pydub 找不到 ffmpeg 的噪声（与解包无关，见文档 89 §1.3）
  const out = ((r.stdout || '') + (r.stderr || '')).replace(/\s+$/, '');
  if (!fs.existsSync(ARTS)) throw new Error('ArkUnpacker 未产出 ' + rel(ARTS) + '\n' + out.slice(-2000));
  log('[unpack] 完成（退出码 ' + r.status + '，pydub 噪声属已知）→', rel(ARTS));
  fs.rmSync(STAGEDIR, { recursive: true, force: true });
}

/* ------------------------------------------------ 5. 打包：tt 场景 → 网格 */
function loadBundles() {
  const ttFiles = walk(ARTS, [], (p) => /\/TT_.*\.json$/.test(p.replace(/\\/g, '/')));
  const list = [];
  for (const p of ttFiles) {
    const j = loadTT(p);
    const bn = Object.keys(j)[0];
    const A = j[bn];
    const dir = path.dirname(p);
    const r = path.relative(ARTS, p).replace(/\\/g, '/');
    const theme = r.split('/')[0];
    const sub = r.split('/').slice(1, -1).join('/');
    const b = { file: p, dir, rel: r, theme, sub, bn, A, idx: makeIndex(A), objs: {}, objList: [] };
    for (const f of fs.readdirSync(dir)) {
      if (!/\.obj$/i.test(f)) continue;
      b.objList.push(f);
      const base = f.replace(/\.obj$/i, '').replace(/\$\d+$/, '');
      (b.objs[base] = b.objs[base] || []).push(f);
    }
    list.push(b);
  }
  return list;
}
function findTextureFile(bundle, texName) {
  // ArkUnpacker 用纹理名做文件名，重名加 $N
  const dirs = [bundle.dir];
  for (const d of walk(path.dirname(bundle.dir), [], () => true)) { /* noop */ }
  for (const d of dirs) {
    if (!fs.existsSync(d)) continue;
    const cand = fs.readdirSync(d).filter((f) => f.toLowerCase().endsWith('.png'));
    const exact = cand.find((f) => f.replace(/\.png$/i, '').replace(/\$\d+$/, '') === texName);
    if (exact) return path.join(d, exact);
  }
  return null;
}
function decodePropColor(mat) {
  const props = mat.m_SavedProperties;
  if (!props) return null;
  const f = (props.m_Floats || []).find((x) => x[0] === '_Color' || x[0] === '_BaseColor');
  if (f) return null; // 颜色在 _Color 里通常是 Color 类型，dump 里不一定在 m_Floats
  const cols = props.m_Colors || props.m_Color || null;
  if (!cols) return null;
  const c = (cols.find ? cols.find((x) => x[0] === '_Color' || x[0] === '_BaseColor') : null);
  if (!c) return null;
  const v = c[1];
  const to = (n) => Math.max(0, Math.min(255, Math.round((n || 0) * 255)));
  return (to(v.r) << 16) | (to(v.g) << 8) | to(v.b);
}

function packTheme(theme, bundles, globalResolve, tileTarget) {
  const tb = bundles.filter((b) => b.theme === theme);
  if (!tb.length) return null;
  const geoCache = new Map();
  function geoFor(b, meshName, vc) {
    const cands = b.objs[meshName] || b.objs[meshName.replace(/\$\d+$/, '')] || [];
    let pick = null;
    for (const f of cands) {
      const p = path.join(b.dir, f);
      let g = geoCache.get(p);
      if (!g) { g = parseObj(p); geoCache.set(p, g); }
      if (!pick) pick = { file: f, p, g };
      if (vc && g.pos.length / 3 === vc) { pick = { file: f, p, g }; break; }
    }
    return pick;
  }

  const insts = [];
  for (const b of tb) {
    const A = b.A;
    const transIds = Object.keys(A).filter((k) => classOf(A[k]) === 'Transform');
    const wm = {};
    const wmOf = (id, depth) => {
      if (wm[id]) return wm[id];
      if (depth > 40) return matTRS(A[id]);
      const t = A[id];
      const local = matTRS(t);
      let m = local;
      const f = t.m_Father && t.m_Father.m_PathID;
      if (f) {
        const r = b.idx.find(f);
        if (r) {
          const pid = Object.keys(A).find((kk) => A[kk] === r.o);
          if (pid && pid !== id) m = matMul(wmOf(pid, depth + 1), local);
        }
      }
      wm[id] = m;
      return m;
    };
    for (const id of transIds) wmOf(id, 0);

    const byGo = (objs, key) => {
      const map = {};
      for (const id of Object.keys(objs)) {
        const o = objs[id];
        const g = o.m_GameObject && o.m_GameObject.m_PathID;
        if (g == null) continue;
        map[String(Math.round(g / 4096))] = { o, id };
      }
      return (g) => {
        for (let d = -1; d <= 1; d++) {
          const x = map[String(Math.round(g / 4096) + d)];
          if (x) return x;
        }
        return null;
      };
    };
    const goLookup = byGo(Object.fromEntries(transIds.map((k) => [k, A[k]])), 'trans');
    const mfObjs = {};
    for (const id of Object.keys(A)) if (classOf(A[id]) === 'MeshFilter') mfObjs[id] = A[id];
    const mfLookup = byGo(mfObjs, 'mf');

    for (const id of Object.keys(A)) {
      const r = A[id];
      if (classOf(r) !== 'Renderer') continue;
      const g = r.m_GameObject && r.m_GameObject.m_PathID;
      if (g == null) continue;
      const mf = mfLookup(g);
      if (!mf) continue;
      const meshR = b.idx.find(mf.o.m_Mesh.m_PathID);
      if (!meshR || !meshR.o.m_SubMeshes) continue;
      const mesh = meshR.o;
      const tid = goLookup(g);
      const M = tid ? wm[tid.id] : matTRS({});
      // 材质 → 贴图
      let matName = null, texName = null, texBundle = null, color = null;
      const mref = (r.m_Materials || [])[0];
      if (mref) {
        const got = globalResolve(b, mref, 'Material');
        const found = got ? { o: got.o } : null, srcB = got ? got.b : b;
        if (found && found.o) {
          matName = found.o.m_Name || null;
          if (found.o.m_Shader) {
            const tx = (found.o.m_SavedProperties && found.o.m_SavedProperties.m_TexEnvs) || [];
            const pri = tx.find((t) => /^_MainTex$|^_BaseMap$|^_BaseColorMap$|^_AlbedoTex$|^_DiffuseTex$/i.test(t[0]))
              || tx.find((t) => !/Bump|Normal|_M$|_E$|_N$|Mask|Noise|Caustics|Skybox|Ramp|Distort|Alpha/i.test(t[0]))
              || tx[0];
            if (pri) {
              const got2 = globalResolve(srcB, pri[1].m_Texture, 'Texture2D');
              if (got2) { texName = got2.o.m_Name; texBundle = got2.b; }
            }
          }
        }
      }
      const vc = (mesh.m_VertexData || {}).m_VertexCount || 0;
      const gp = geoFor(b, mesh.m_Name, vc);
      if (!gp) continue;
      insts.push({ bundle: b, name: mesh.m_Name, mesh, M, g: gp.g, matName, texName, texBundle });
    }
  }
  if (!insts.length) return null;

  /* ---- 包围盒（Unity 单位） ---- */
  const bb = { min: [1e30, 1e30, 1e30], max: [-1e30, -1e30, -1e30] };
  for (const it of insts) {
    for (let i = 0; i < it.g.pos.length; i += 3) {
      const p = matApply(it.M, it.g.pos[i], it.g.pos[i + 1], it.g.pos[i + 2]);
      for (let k = 0; k < 3; k++) { if (p[k] < bb.min[k]) bb.min[k] = p[k]; if (p[k] > bb.max[k]) bb.max[k] = p[k]; }
    }
  }
  const sizeU = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
  const ctrU = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
  const xzU = Math.max(sizeU[0], sizeU[2]);

  /* ---- 归一化 ----
     official：XZ >= OFFICIAL_MIN_TILES 格 ⇒ 按 S=100 直接换算，中心平移到原点
     fit     ：官方按道具单独导出的（各自一个独立尺度）⇒ 缩放到该主题的地图尺寸 */
  let mode = 'official', factor = 1 / SCALE;
  if (xzU / SCALE >= OFFICIAL_MIN_TILES) {
    // 官方已按 100 单位/格 拼好场景（doss_shore 的水面群）：直接用真值
  } else {
    /* 包里是各自独立尺度的背景/道具件，官方由代码各自摆放，没有可读的拼装数据。
       为了渲染端「能看见」按目标尺寸归一化，但**统一缩放 + 高度封顶**，不各向异性拉伸：
         factor = min(目标XZ / 实际XZ, YCAP / 实际Y)
       YCAP 触顶时横向铺不满 —— 该主题本来就是竖向道具，如实记录（W/H 按实际覆盖算）。 */
    mode = 'fit';
    const tw = tileTarget.w, th = tileTarget.h;
    factor = Math.min(Math.max(tw, th) / (xzU || 1), YCAP_TILES / (sizeU[1] || 1));
  }
  const W = Math.max(1, Math.round(sizeU[0] * factor));
  const H = Math.max(1, Math.round(sizeU[2] * factor));

  /* ---- 合并（按材质名 + 贴图名）---- */
  const groups = new Map();
  let tris = 0;
  for (const it of insts) {
    const key = (it.matName || '(no material)') + '|' + (it.texName || '');
    let g = groups.get(key);
    if (!g) { g = { name: it.matName || '(no material)', mat: it.matName || null, tex: it.texName, texBundle: it.texBundle, pos: [], norm: [], uv: [], idx: [], n: 0 }; groups.set(key, g); }
    const src = it.g;
    const base = g.n;
    const nv = src.pos.length / 3;
    for (let i = 0; i < nv; i++) {
      const p = matApply(it.M, src.pos[i * 3], src.pos[i * 3 + 1], src.pos[i * 3 + 2]);
      // 世界 → 网格单位：x/z 减中心再缩放；y 以最低点为 0
      g.pos.push(
        (p[0] - ctrU[0]) * factor,
        (p[1] - bb.min[1]) * factor,
        (p[2] - ctrU[2]) * factor
      );
      if (src.norm.length >= nv * 3) {
        const n = matApplyDir(it.M, src.norm[i * 3], src.norm[i * 3 + 1], src.norm[i * 3 + 2]);
        g.norm.push(n[0], n[1], n[2]);
      } else g.norm.push(0, 1, 0);
      if (src.uv.length >= nv * 2) g.uv.push(src.uv[i * 2], src.uv[i * 2 + 1]);
      else g.uv.push(0, 0);
    }
    for (const f of src.faces) {
      g.idx.push(base + f[0], base + f[1], base + f[2]);
      tris++;
    }
    g.n += nv;
  }

  return { theme, mode, factor, W, H, bb, sizeU, ctrU, insts: insts.length, tris, groups: [...groups.values()] };
}

/* ------------------------------------------------------------ 6. 输出 js */
function b64Float32(arr) { return Buffer.from(new Float32Array(arr).buffer).toString('base64'); }
function b64Uint(arr, use16) {
  const a = use16 ? new Uint16Array(arr) : new Uint32Array(arr);
  return Buffer.from(a.buffer).toString('base64');
}
function emitMapMesh(packets, texCopies) {
  const lines = [];
  lines.push('/* 促融共竞 · 官方地图主题 mesh（构建/build_map_mesh.js 生成，勿手改）');
  lines.push(' *');
  lines.push(' * 口径（与 js/battle/scene3d.js world() 逐字一致）：');
  lines.push(' *   x = gx - W/2 ,  y = 0.4*L（L=高度档，y 向上）,  z = H/2 - gy');
  lines.push(' *   ⇒ 1 单位 = 1 格；地图中心在原点；+X 向右；+Y 向上；+Z 远离相机（屏幕上方）。');
  lines.push(' *   ⚠ 任务书写的「+Z 向屏幕下」与 scene3d.js 的 z = H/2 - gy 相反；本文件按代码实现。');
  lines.push(' *');
  lines.push(' * 坐标系换算式：');
  lines.push(' *   Unity 世界（米）→ 本文件（格）');
  lines.push(' *     official 类（水面/已拼好场景）： factor = 1/100（1 格 = 100 Unity 单位）');
  lines.push(' *     fit 类（独立导出的背景/道具件）：factor = max(W,H) / XZ 包围盒最大边');
  lines.push(' *     两者都再做：x,z 减包围盒中心；y 减包围盒最低点（落地 y=0）');
  lines.push(' *');
  lines.push(' * 数据编码：pos/norm/uv = Float32Array 的 base64；idx = Uint16/Uint32Array 的 base64（按需）。');
  lines.push(' *           运行时由本文件自己解码成 TypedArray，直接喂 THREE.Float32BufferAttribute。');
  lines.push(' * UV：保持 Unity/OBJ 原始 v（原点左下）；渲染端 flipY = true 即可，未做翻转。');
  lines.push(' */');
  lines.push('(function (w) {');
  lines.push("  'use strict';");
  lines.push('  function f32(b64) {');
  lines.push('    var s = w.atob(b64), n = s.length, u = new Uint8Array(n);');
  lines.push('    for (var i = 0; i < n; i++) u[i] = s.charCodeAt(i);');
  lines.push('    return new Float32Array(u.buffer, 0, n >> 2);');
  lines.push('  }');
  lines.push('  function u32(b64) {');
  lines.push('    var s = w.atob(b64), n = s.length, u = new Uint8Array(n);');
  lines.push('    for (var i = 0; i < n; i++) u[i] = s.charCodeAt(i);');
  lines.push('    return new Uint32Array(u.buffer, 0, n >> 2);');
  lines.push('  }');
  lines.push('  function u16(b64) {');
  lines.push('    var s = w.atob(b64), n = s.length, u = new Uint8Array(n);');
  lines.push('    for (var i = 0; i < n; i++) u[i] = s.charCodeAt(i);');
  lines.push('    return new Uint16Array(u.buffer, 0, n >> 1);');
  lines.push('  }');
  lines.push('  var RAW = {');
  const seen = new Set();
  for (const pk of packets) {
    const meshes = [];
    for (const g of pk.groups) {
      const maxIdx = Math.max.apply(null, g.idx);
      const use16 = maxIdx < 65536;
      meshes.push({
        name: g.name,
        mat: g.mat,
        map: g.tex ? ('assets/maps/mesh/' + pk.theme + '/' + g.tex + '.png') : null,
        pos: b64Float32(g.pos), norm: b64Float32(g.norm), uv: b64Float32(g.uv),
        idx: b64Uint(g.idx, use16), u16: use16
      });
    }
    const key = pk.theme;
    lines.push('    ' + JSON.stringify(key) + ': {');
    const mainTex = (pk.groups.find((g) => g.tex) || {}).tex;
    lines.push('      W: ' + pk.W + ', H: ' + pk.H + ', mode: ' + JSON.stringify(pk.mode) + ',');
    lines.push('      unit: ' + (1) + ', scale: ' + JSON.stringify(('1 grid = 100 unity; factor ' + pk.factor.toPrecision(6))) + ',');
    lines.push('      tex: ' + (mainTex ? JSON.stringify({ path: 'assets/maps/mesh/' + pk.theme + '/' + mainTex + '.png' }) : 'null') + ',');
    lines.push('      meshes: [');
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i];
      lines.push('        { name: ' + JSON.stringify(m.name) + ',');
      lines.push('          mat: { color: 0xffffff' + (m.map ? ', map: ' + JSON.stringify(m.map) : '') + ' },');
      lines.push('          pos: ' + JSON.stringify(m.pos) + ',');
      lines.push('          norm: ' + JSON.stringify(m.norm) + ',');
      lines.push('          uv: ' + JSON.stringify(m.uv) + ',');
      lines.push('          idx: ' + JSON.stringify(m.idx) + ',');
      lines.push('          u16: ' + (m.u16 ? 'true' : 'false') + ' }' + (i + 1 < meshes.length ? ',' : ''));
    }
    lines.push('      ]');
    lines.push('    }' + (pk === packets[packets.length - 1] ? '' : ','));
  }
  lines.push('  };');
  lines.push('  w.CR_MAP_MESH = {};');
  lines.push('  for (var k in RAW) {');
  lines.push('    var t = RAW[k];');
  lines.push('    for (var i = 0; i < t.meshes.length; i++) {');
  lines.push('      var m = t.meshes[i];');
  lines.push('      m.pos = f32(m.pos); m.norm = f32(m.norm); m.uv = f32(m.uv);');
  lines.push('      m.idx = m.u16 ? u16(m.idx) : u32(m.idx);');
  lines.push('      m.count = m.pos.length / 3;');
  lines.push('    }');
  lines.push('    w.CR_MAP_MESH[k] = t;');
  lines.push('  }');
  lines.push("  if (typeof console !== 'undefined' && w.CR_MAP_MESH_VERBOSE) {");
  lines.push("    var tot = 0;");
  lines.push("    for (var kk in w.CR_MAP_MESH) tot += w.CR_MAP_MESH[kk].meshes.length;");
  lines.push("    console.log('[map-mesh] themes=' + Object.keys(w.CR_MAP_MESH).length + ' meshes=' + tot);");
  lines.push('  }');
  lines.push('})(window);');
  ensureDir(path.dirname(OUT_JS));
  fs.writeFileSync(OUT_JS, lines.join('\n') + '\n', 'utf8');
  return fs.statSync(OUT_JS).size;
}

/* ------------------------------------------------- 7. 全局 PathID 解析（跨包） */
/* 材质/贴图常常不在 mesh 所在的包里（例如 doss 的水面材质引用 common/res.ab 的贴图），
   而 typetree 里只有 m_FileID + m_PathID、没有包路径 ⇒ 建一个全局 PathID → 对象 索引，
   同包优先、类型匹配优先、再全局。 */
function makeGlobalResolver(bundles) {
  function same(b, ref, wantType) {
    const hit = b.idx.find(ref.m_PathID);
    if (!hit) return null;
    if (wantType && classOf(hit.o) !== wantType) return null;
    return { b, o: hit.o };
  }
  function ext(b, ref, wantType) {
    const n = Number(ref.m_PathID);
    const themes = b.theme === 'common' ? ['common'] : [b.theme, 'common'];
    let best = null, bestD = null;
    for (const t of themes) {
      for (const b2 of bundles) {
        if (b2.theme !== t) continue;
        const hit = b2.idx.find(ref.m_PathID);
        if (!hit) continue;
        const d = Math.abs(Number(hit.b) - n);
        if (d > 512) continue;
        if (wantType && classOf(hit.o) !== wantType) continue;
        if (bestD === null || d < bestD) { bestD = d; best = { b: b2, o: hit.o }; }
      }
      if (best && bestD === 0) break;
    }
    return best;
  }
  return function resolve(bundle, ref, wantType) {
    if (!ref || ref.m_PathID == null) return null;
    if (ref.m_FileID === 0) return same(bundle, ref, wantType);
    return ext(bundle, ref, wantType);
  };
}

/* --------------------------------------------------------- 8. 贴图落地 */
function findTextureFile(bundle, texName) {
  // ArkUnpacker 用纹理名做文件名，重名加 $N；纹理可能不在 mesh 包内 ⇒ 全库按名找
  const cands = walk(ARTS, [], (p) => /\.png$/i.test(p));
  let hit = null;
  for (const p of cands) {
    const base = path.basename(p).replace(/\.png$/i, '').replace(/\$\d+$/, '');
    if (base !== texName) continue;
    if (bundle && p.startsWith(bundle.dir)) return p;
    if (!hit) hit = p;
  }
  return hit;
}

/* ------------------------------------------------------- 9. 关卡 → 主题 */
/* 官方数据里**没有**「关卡 → 地图主题」字段：
     · gd-levels.js 53 关只有 id/w/h/grid/tileBB
     · levels-meta.js 76 关有 id(IG-x) 与 code(act2multi_xx)，没有主题
     · APK levels/*.json 的 mapId 为 null
   所以本表是**按关卡地块构成投票反推**的推断值（official 全为 false）。
   证据表 TILE_THEME_VOTE 的每个 tileKey 都来自 文档/89-官方主题地图解包与地块保真.md §3
   的「取图来源」列 —— 即该 tileKey 的官方贴图确实取自哪个主题包。 */
const STRONG_TILE = {
  // 本主题专属特征：只要出现 1 格就足以指向该主题
  codpsea: 'map_lungmen', deepwater: 'map_lungmen',
  icestr: 'map_chernobog_ice', icetur_rt: 'map_chernobog_ice',
  icetur_lt: 'map_chernobog_ice', icetur_rb: 'map_chernobog_ice',
  icetur_lb: 'map_chernobog_ice',
  volcano: 'map_volcano', volspread: 'map_volcano',
  creep: 'map_wild', creepf: 'map_wild',
  healing: 'map_mgcity', defup: 'map_mgcity',
  infection: 'map_chernobog_a'
};
/* 弱特征只做「同分时的偏向」，单独出现**不足以**判主题（避免 30 格烂泥就把整关判成 doss） */
const WEAK_TILE = {
  deepsea: 'map_lungmen', merope: 'map_doss_shore', sandrope_2: 'map_doss_shore',
  quicksand: 'map_doss_shore', mire: 'map_doss_shore', reed: 'map_doss_shore',
  reedf: 'map_doss_shore', reedw: 'map_doss_shore', smog: 'map_chernobog_a'
};
/** tile-atlas 的 dock 主题（官方木栈道地面）→ 归到 doss_shore 木栈道包 */
const ATLAS_THEME_MAP = { dock: 'map_doss_shore' };
/** 判为主题所需的最小强特征格数 */
const VOTE_MIN_STRONG = 1;

function loadWindow(file) {
  const vm = require('vm');
  const code = fs.readFileSync(file, 'utf8');
  const sb = { window: {}, console: console };
  vm.createContext(sb);
  vm.runInContext(code, sb);
  return sb.window;
}

function buildLevelTheme() {
  const gd = loadWindow(P('游戏/data/gd-levels.js')).GD_LEVELS || [];
  let meta = [];
  try { meta = loadWindow(P('游戏/data/levels-meta.js')).CR_LEVELS || []; } catch (e) { log('[levels] levels-meta.js 读取失败：' + e.message); }
  let atlas = {};
  try { atlas = JSON.parse(fs.readFileSync(P('游戏/data/tile-atlas.json'), 'utf8')); } catch (e) { }

  const byId = {};
  for (const l of gd) byId[l.id] = l;

  /* 用 grid 投票推断某个 gd 关卡的主题 */
  function voteFor(lv) {
    const strong = {}, weak = {}, nKey = {};
    let cells = 0;
    for (const row of lv.grid || []) {
      for (const c of row || []) {
        if (!c) continue;
        cells++;
        const key = Array.isArray(c) ? c[0] : (c.key || c.k);
        if (!key) continue;
        if (STRONG_TILE[key]) {
          strong[STRONG_TILE[key]] = (strong[STRONG_TILE[key]] || 0) + 1;
          nKey[key] = (nKey[key] || 0) + 1;
        } else if (WEAK_TILE[key]) {
          weak[WEAK_TILE[key]] = (weak[WEAK_TILE[key]] || 0) + 1;
        }
      }
    }
    const ranked = Object.keys(strong).sort((a, b) => strong[b] - strong[a]);
    const info = { strong, weak, keys: nKey, cells };
    if (!ranked.length) return Object.assign({ theme: null, via: 'no-strong-key' }, info);
    const top = ranked[0];
    if (strong[top] < VOTE_MIN_STRONG) return Object.assign({ theme: null, via: 'strong-too-few' }, info);
    return Object.assign({ theme: top, via: 'strong-tile', strongScore: strong[top] }, info);
  }

  /* 1) 53 个 gd 关卡各自推断 */
  const gdTheme = {};
  const gdInfo = {};
  for (const lv of gd) {
    const atlasTheme = atlas.levelTheme && atlas.levelTheme[lv.id];
    if (atlasTheme && ATLAS_THEME_MAP[atlasTheme]) {
      gdTheme[lv.id] = ATLAS_THEME_MAP[atlasTheme];
      gdInfo[lv.id] = { theme: gdTheme[lv.id], via: 'atlas:' + atlasTheme, atlasOfficial: true };
      continue;
    }
    const v = voteFor(lv);
    if (v.theme) {
      gdTheme[lv.id] = v.theme;
      gdInfo[lv.id] = { theme: v.theme, via: v.via, strongKeys: v.keys, weak: v.weak, cells: v.cells };
    } else {
      gdTheme[lv.id] = 'common';
      gdInfo[lv.id] = { theme: 'common', via: v.via, weak: v.weak, cells: v.cells };
    }
  }

  /* 2) 76 个 meta 关卡（id=IG-x, code=act2multi_xx）通过 code 别名继承 */
  const levelTheme = {};
  const detail = {};
  for (const id of Object.keys(gdTheme)) { levelTheme[id] = gdTheme[id]; detail[id] = Object.assign({ official: false }, gdInfo[id]); }
  let aliased = 0;
  for (const m of meta) {
    if (!m || !m.id) continue;
    const src = (m.code && gdTheme[m.code]) ? m.code : (gdTheme[m.id] ? m.id : null);
    if (src) {
      levelTheme[m.id] = gdTheme[src];
      detail[m.id] = Object.assign({ official: false, aliasOf: src }, gdInfo[src]);
      aliased++;
    } else {
      const atlasTheme = atlas.levelTheme && atlas.levelTheme[m.id];
      if (atlasTheme && ATLAS_THEME_MAP[atlasTheme]) {
        levelTheme[m.id] = ATLAS_THEME_MAP[atlasTheme];
        detail[m.id] = { theme: levelTheme[m.id], via: 'atlas:' + atlasTheme, official: false, atlasOfficial: true };
      } else {
        levelTheme[m.id] = 'common';
        detail[m.id] = { theme: 'common', via: 'no-grid', official: false };
      }
    }
  }

  const unknown = Object.keys(levelTheme).filter((id) => levelTheme[id] === 'common');
  const counts = {};
  for (const id of Object.keys(levelTheme)) counts[levelTheme[id]] = (counts[levelTheme[id]] || 0) + 1;

  const out = [];
  out.push('/* 促融共竞 · 关卡 → 官方地图主题（构建/build_map_mesh.js --levels 生成，勿手改）');
  out.push(' *');
  out.push(' * ⚠ 官方数据里**不存在**这个字段：gd-levels.js(53 关) 只有 w/h/grid；levels-meta.js(76 关)');
  out.push(' *   有 id(IG-x)/code(act2multi_xx) 但没有主题；APK levels/*.json 的 mapId = null。');
  out.push(' *   所以本表是**推断值**（detail.official 全为 false），依据两件事：');
  out.push(' *     a) tile-atlas.json 的 levelTheme(dock) —— 该表自身是官方木栈道地面取图结论，可直接采信；');
  out.push(' *     b) 关卡 grid 里 tileKey 的构成投票（TILE_THEME_VOTE，每个 key 的官方来源见 文档/89 §3）。');
  out.push(' *   兜底：投不出强特征 → common。');
  out.push(' *');
  out.push(' * ⚠ 另一件必须知道的：本作 53 张 cooperative 关卡官方真正使用的整套战斗场景是');
  out.push(' *   arts/maps/multi_player/（热更包，已解在 素材工程/maps_mp_unpack/），');
  out.push(' *   并不在 map_theme_* 这 12 个主题包里；12 个主题包对促融共竞的直接作用是「地块贴图来源」。');
  out.push(' *');
  out.push(' * 覆盖：' + Object.keys(levelTheme).length + ' 个 id（53 gd + 76 meta，含重叠与别名）');
  out.push(' *   其中 ' + aliased + ' 个 meta id 由 code 别名继承 gd 关卡的推断结果');
  out.push(' *   兜底 common：' + unknown.length + ' 个');
  out.push(' */');
  out.push('window.CR_LEVEL_THEME = ' + JSON.stringify(levelTheme) + ';');
  out.push('window.CR_LEVEL_THEME_DETAIL = ' + JSON.stringify(detail) + ';');
  out.push('window.CR_LEVEL_THEME_UNKNOWN = ' + JSON.stringify(unknown) + ';');
  out.push('window.CR_LEVEL_THEME_COUNTS = ' + JSON.stringify(counts) + ';');
  ensureDir(path.dirname(OUT_LV));
  fs.writeFileSync(OUT_LV, out.join('\n') + '\n', 'utf8');

  /* 覆盖率统计（76 个 meta 关卡里多少能对上非 common 主题） */
  const metaMapped = meta.filter((m) => m && m.id && levelTheme[m.id] && levelTheme[m.id] !== 'common').length;
  log('[levels] 写出 ' + rel(OUT_LV));
  log('[levels] id 总数 ' + Object.keys(levelTheme).length + '（53 gd + 76 meta，重叠 ' +
    (meta.filter((m) => byId[m.id]).length) + '）+ meta 别名 ' + aliased);
  log('[levels] 主题分布 ' + JSON.stringify(counts));
  log('[levels] 76 个 meta 关卡里对上非 common 主题的：' + metaMapped + ' / ' + meta.length
    + '（其余 strict 兜底 common）');
  return { levelTheme, detail, unknown, meta, gd, metaMapped, aliased, counts };
}

/* ------------------------------------------------------------ 10. 校验 */
function modeOf(arr) { const m = {}; let best = null, bc = -1; for (const v of arr) { m[v] = (m[v] || 0) + 1; if (m[v] > bc) { bc = m[v]; best = v; } } return best; }
function medianOf(arr) { const a = arr.slice().sort((x, y) => x - y); return a[a.length >> 1]; }

function verify(packets, levelInfo) {
  const gd = levelInfo.gd || [];
  const byId = {}; for (const l of gd) byId[l.id] = l;
  const themeToGd = {};
  for (const id of Object.keys(levelInfo.levelTheme)) {
    const lv = byId[id];
    if (!lv) continue;
    const t = levelInfo.levelTheme[id];
    (themeToGd[t] = themeToGd[t] || new Map()).set(id, lv);
  }
  const allSizes = gd.map((l) => ({ id: l.id, w: l.w, h: l.h }));
  const rows = [];
  for (const theme of THEMES) {
    const pk = packets.find((p) => p.theme === theme);
    const lvs = themeToGd[theme] ? [...themeToGd[theme].values()] : [];
    if (!pk) {
      const mm = Object.assign({ theme, missing: true, levels: lvs.length }, useFor(null, 99));
      if (theme === 'multi_player') { mm.use = '缺件'; mm.useWhy = 'co-op 官方 4 个 mesh AB 未取得（见 stats 的 coopAb[].present）'; }
      rows.push(mm);
      continue;
    }
    const row = { theme, mode: pk.mode, W: pk.W, H: pk.H, tris: pk.tris, levels: lvs.length };
    if (lvs.length) {
      row.modeW = modeOf(lvs.map((l) => l.w));
      row.modeH = modeOf(lvs.map((l) => l.h));
      row.medW = medianOf(lvs.map((l) => l.w));
      row.medH = medianOf(lvs.map((l) => l.h));
      row.errMode = Math.max(Math.abs(pk.W - row.modeW), Math.abs(pk.H - row.modeH));
      row.errMed = Math.max(Math.abs(pk.W - row.medW), Math.abs(pk.H - row.medH));
      row.errMax = Math.max.apply(null, lvs.map((l) => Math.max(Math.abs(pk.W - l.w), Math.abs(pk.H - l.h))));
    }
    // 最近关卡尺寸（不看映射，纯几何）
    let near = null;
    for (const s of allSizes) {
      const e = Math.max(Math.abs(pk.W - s.w), Math.abs(pk.H - s.h));
      if (!near || e < near.err) near = { id: s.id, w: s.w, h: s.h, err: e };
    }
    row.near = near;
    row.pass = near.err <= 2;
    if (pk.mode === 'official') {
      row.verdict = (row.pass ? 'PASS' : 'FAIL') + '（真值校验：最近关卡 Δ' + near.err + ' 格）';
    } else if (row.pass) {
      row.verdict = 'PASS(fit)：最近关卡 Δ' + near.err + ' 格';
    } else {
      row.verdict = 'N/A：包内只有道具/背景件，非地图级网格（最近关卡 Δ' + near.err + ' 格）';
    }
    const u = useFor(pk, near.err);
    row.use = u.use;
    row.useWhy = u.why;
    if (theme === 'multi_player') {
      // co-op 件不是地图底板：官方由代码按关卡摆放，这里只报「可用 + 实际几何规模」
      row.coop = true;
      row.verdict = 'N/A：co-op 道具/场景件，非地图级底板（最近关卡 Δ' + near.err + ' 格）';
      row.use = '可用';
      row.useWhy = 'co-op 官方场景件：' + pk.groups.length + ' 个材质分组 / ' + pk.insts
        + ' 个实例，可当竞技场背景板、体积光雾片、升降台装置（需渲染端按关卡自行摆放）';
    }
    rows.push(row);
  }

  log('');
  log('| 主题 | 归一化 | 网格 W×H | 三角面 | 对应关卡 | 关卡众数 | 误差(众数) | 最近关卡尺寸 | 判定 | 建议用途 |');
  log('|---|---|---|---|---|---|---|---|---|---|');
  for (const r of rows) {
    if (r.missing) { log('| ' + r.theme + ' | — | — | 0 | ' + r.levels + ' | — | — | — | 无 mesh（包内没有网格资产） | ' + r.use + ' |'); continue; }
    log('| ' + [r.theme, r.mode, r.W + '×' + r.H, r.tris, r.levels,
      r.levels ? (r.modeW + '×' + r.modeH) : '—',
      r.levels ? (r.errMode + ' 格') : '—',
      r.near ? (r.near.w + '×' + r.near.h + '(' + r.near.id + ', Δ' + r.near.err + ')') : '—',
      r.verdict, r.use].join(' | ') + ' |');
  }
  log('');
  log('[用途统计] ' + ['场景底板', '远景道具', '不可用'].map((u) => u + '=' + rows.filter((x) => x.use === u).length).join('  '));
  return rows;
}

/* ------------------------------------------------------------ 11. 主流程 */
function main() {
  log('=== build_map_mesh.js ===');
  if (RUN_ALL || has('--extract')) stepExtract();
  if (RUN_ALL || has('--unpack')) stepUnpack();

  if (RUN_ALL || has('--pack') || has('--levels') || has('--verify')) {
    const bundles = loadBundles();
    log('[pack] typetree 包数 = ' + bundles.length);
    const resolve = makeGlobalResolver(bundles);

    const levelInfo = buildLevelTheme();
    const byThemeLevels = {};
    for (const id of Object.keys(levelInfo.levelTheme)) {
      const lv = levelInfo.gd.find((x) => x.id === id);
      if (!lv) continue;
      const t = levelInfo.levelTheme[id];
      (byThemeLevels[t] = byThemeLevels[t] || []).push(lv);
    }
    function targetFor(theme) {
      const lvs = byThemeLevels[theme] || [];
      if (!lvs.length) return FIT_FALLBACK;
      return { w: modeOf(lvs.map((x) => x.w)), h: modeOf(lvs.map((x) => x.h)) };
    }

    const packets = [];
    for (const theme of THEMES) {
      let pk = null;
      try { pk = packTheme(theme, bundles, resolve, targetFor(theme)); }
      catch (e) { log('[pack] ' + theme + ' 失败：' + e.message); }
      if (!pk) { log('[pack] ' + theme.padEnd(18) + ' 无 mesh'); continue; }
      packets.push(pk);
      log('[pack] ' + theme.padEnd(18) + ' mode=' + pk.mode.padEnd(8) + ' inst=' + String(pk.insts).padStart(4)
        + ' tris=' + String(pk.tris).padStart(6) + ' mat=' + String(pk.groups.length).padStart(3)
        + ' W×H=' + pk.W + '×' + pk.H
        + ' unitySize=' + pk.sizeU.map((v) => v.toFixed(1)).join('x'));
    }

    /* 贴图落地（只落地真正被引用到的 albedo） */
    const texDir = OUT_TEX;
    if (fs.existsSync(texDir)) fs.rmSync(texDir, { recursive: true, force: true });
    ensureDir(texDir);
    const texSeen = new Set();
    let texCount = 0;
    for (const pk of packets) {
      const dir = path.join(texDir, pk.theme);
      for (const g of pk.groups) {
        if (!g.tex) continue;
        const key = pk.theme + '/' + g.tex;
        if (texSeen.has(key)) continue;
        const src = findTextureFile(g.texBundle, g.tex);
        if (!src) { g.tex = null; continue; }
        ensureDir(dir);
        fs.copyFileSync(src, path.join(dir, g.tex + '.png'));
        texSeen.add(key);
        texCount++;
      }
    }
    const texBytes = walk(texDir, [], (p) => /\.png$/i.test(p)).reduce((a, p) => a + fs.statSync(p).size, 0);
    log('[tex] albedo 贴图 ' + texCount + ' 张 → ' + rel(texDir) + '（' + mb(texBytes) + '）');

    const jsBytes = emitMapMesh(packets);
    log('[js] ' + rel(OUT_JS) + ' = ' + mb(jsBytes));
    log('[sum] map-mesh.js ' + mb(jsBytes) + ' + 贴图 ' + mb(texBytes) + ' = ' + mb(jsBytes + texBytes)
      + '（预算 25 MB）');

    let rows = [];
    if (RUN_ALL || has('--verify')) rows = verify(packets, levelInfo);

    const stats = packets.map((pk) => {
      const vr = rows.find((x) => x.theme === pk.theme);
      const u = (vr && vr.use) ? { use: vr.use, why: vr.useWhy } : useFor(pk, (vr && vr.near) ? vr.near.err : 99);
      return {
        theme: pk.theme, mode: pk.mode, W: pk.W, H: pk.H, tris: pk.tris, insts: pk.insts,
        materials: pk.groups.length,
        textures: new Set(pk.groups.filter((g) => g.tex).map((g) => g.tex)).size,
        unitySize: pk.sizeU.map((v) => +v.toFixed(2)),
        unityCenter: pk.ctrU.map((v) => +v.toFixed(2)),
        factor: pk.factor,
        use: u.use, useWhy: u.why,
        verifyDeltaToNearestLevel: (vr && vr.near) ? vr.near.err : null
      };
    });
    /* 没有 mesh 的主题也补一行，让 stats 的行齐（12 个 APK 主题 + multi_player） */
    for (const theme of THEMES) {
      if (stats.find((s) => s.theme === theme)) continue;
      stats.push({ theme, mode: null, W: 0, H: 0, tris: 0, insts: 0, materials: 0, textures: 0,
        unitySize: null, unityCenter: null, factor: null,
        use: '不可用', useWhy: '包内 0 个 Mesh，没有可用几何', verifyDeltaToNearestLevel: null });
    }
    const useCount = {};
    for (const s of stats) useCount[s.use] = (useCount[s.use] || 0) + 1;
    fs.writeFileSync(OUT_STATS, JSON.stringify({
      generatedAt: new Date().toISOString(), scale: SCALE, themes: stats,
      useCount,
      verify: rows, metaMapped: levelInfo.metaMapped, metaTotal: levelInfo.meta.length,
      coopAb: COOP_AB.map((x) => {
        const f = path.join(MP_AB_DIR, x.path.replace(/\//g, path.sep));
        const st = fs.existsSync(f) ? fs.statSync(f) : null;
        return { path: x.path, totalSize: x.totalSize, abSize: x.abSize, hash: x.hash, md5: x.md5,
          present: !!(st && st.size === x.abSize), note: x.note };
      }),
      coopAbNote: '这 4 个是促融共竞 co-op 官方真正的场景件，只在官方打包热更包 lpack_lart1 里（APK 与旧整包热更都没有）。'
        + '取法见 COOP_AB 注释与 素材工程/maps_mp_ab/_SOURCE.txt。present=true 表示 .ab 已在 素材工程/maps_mp_ab/ 且大小 = 清单 abSize（md5 亦已核对）。',
      missingAb: COOP_AB.filter((x) => !fs.existsSync(path.join(MP_AB_DIR, x.path.replace(/\//g, path.sep)))
        || fs.statSync(path.join(MP_AB_DIR, x.path.replace(/\//g, path.sep))).size !== x.abSize).map((x) => x.path),
      jsBytes, texBytes, totalBytes: jsBytes + texBytes
    }, null, 1), 'utf8');
    log('[stats] ' + rel(OUT_STATS));
  }
  log('=== done ===');
}
main();
