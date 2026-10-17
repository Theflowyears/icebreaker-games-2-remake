/* 构建/build_device_art.js —— 装置 / 装饰的官方贴图管线
 * ==========================================================================
 * 为什么会存在这个脚本（用户口径，第 6 轮第 3 条）：
 *   「场上充斥着各种奇怪的立方体和东西，重新找素材啊！绘制贴图，重新填充！」
 * 改前：render.js 的 drawDevices / drawDecor 用 markBox() 现场画一个**轴对齐立方体**
 *       （顶面 + 两个侧面 + 描边），颜色是手写死的灰 / 木色 —— 于是满地图都是方块。
 *
 * 现在：本脚本把 素材工程/tile_out/res/ 里**官方 3D 场景的 Albedo 贴图**裁成
 *       材质片（wood / stone / moss / steel / hazard / crystal / mud / concrete），
 *       再用这些材质拼成一组**正对镜头的贴图精灵（billboard sprite）**：
 *         · 只用轴对齐的矩形 / 椭圆 / 上下边水平的梯形，**不做任何旋转**（战场轴对齐铁律）；
 *         · 每张精灵自带「顶面提亮 + 正面中性 + 底部压暗」的三段明暗，
 *           所以贴到格子上仍然读得出体积，但不再是线框立方体。
 *       产物：assets/maps/dev/device-atlas.png（4 列图集，每格 256px）
 *             data/device-art.js（key → 图集区域 / 锚点 / 尺寸，渲染端只读它）
 *
 * **不要手改 data/device-art.js**：改这里再跑 node 构建/build_device_art.js。
 *
 * 用法：node 构建/build_device_art.js
 * 依赖：零依赖（自带 PNG 解码 / 编码，与 游戏/_dev/__pngstats.js 同源的纯 Node 实现）
 * ========================================================================== */
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..');
const RES = path.join(ROOT, '素材工程', 'tile_out', 'res') + path.sep;
const TEX = path.join(ROOT, '游戏', 'assets', 'maps', 'tex') + path.sep;
const ATLAS_DIR = path.join(ROOT, '游戏', 'data', 'tile-atlas') + path.sep;
const OUT_PNG = path.join(ROOT, '游戏', 'assets', 'maps', 'dev', 'device-atlas.png');
const OUT_JS = path.join(ROOT, '游戏', 'data', 'device-art.js');

/* ---------------- 最小 PNG 读写（RGBA，8bit） ---------------- */
function readPNG(file) {
  const buf = fs.readFileSync(file);
  let pos = 8, w = 0, h = 0, bit = 0, ct = 0, pal = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.slice(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bit = data[8]; ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'PLTE') pal = data;
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (bit !== 8) throw new Error('仅支持 8bit PNG：' + file);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const chan = ct === 2 ? 3 : ct === 6 ? 4 : ct === 0 ? 1 : ct === 3 ? 0 : 4;
  const bpp = chan || 1, stride = w * bpp;
  const px = Buffer.alloc(h * stride);
  let off = 0;
  for (let y = 0; y < h; y++) {
    const ft = raw[off++];
    const cur = px.slice(y * stride, (y + 1) * stride);
    const prev = y > 0 ? px.slice((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      let a = raw[off + i];
      const b2 = i >= bpp ? cur[i - bpp] : 0, c = prev ? prev[i] : 0, d = prev && i >= bpp ? prev[i - bpp] : 0;
      if (ft === 1) a = (a + b2) & 255;
      else if (ft === 2) a = (a + c) & 255;
      else if (ft === 3) a = (a + ((b2 + c) >> 1)) & 255;
      else if (ft === 4) { const p = b2 + c - d, pa = Math.abs(p - b2), pb = Math.abs(p - c), pc = Math.abs(p - d); a = (a + (pa <= pb && pa <= pc ? b2 : pb <= pc ? c : d)) & 255; }
      cur[i] = a;
    }
    off += stride;
  }
  const out = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, s = y * stride + x * bpp;
    if (ct === 3) { const idx = px[s]; out[o] = pal[idx * 3]; out[o + 1] = pal[idx * 3 + 1]; out[o + 2] = pal[idx * 3 + 2]; out[o + 3] = 255; }
    else if (chan === 0) { out[o] = out[o + 1] = out[o + 2] = px[s]; out[o + 3] = 255; }
    else { out[o] = px[s]; out[o + 1] = px[s + 1]; out[o + 2] = px[s + 2]; out[o + 3] = chan === 4 ? px[s + 3] : 255; }
  }
  return { w, h, data: out };
}
function writePNG(file, img) {
  const w = img.w, h = img.h, data = img.data, stride = w * 4;
  const raw = Buffer.alloc(h * (stride + 1));
  for (let y = 0; y < h; y++) { raw[y * (stride + 1)] = 0; data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride); }
  const z = zlib.deflateSync(raw, { level: 9 });
  function chunk(type, payload) {
    const len = Buffer.alloc(4); len.writeUInt32BE(payload.length);
    const t = Buffer.from(type, 'ascii'), crcBuf = Buffer.concat([t, payload]);
    let c = ~0;
    for (let i = 0; i < crcBuf.length; i++) { c ^= crcBuf[i]; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
    const crc = Buffer.alloc(4); crc.writeUInt32BE((~c) >>> 0);
    return Buffer.concat([len, t, payload, crc]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', z), chunk('IEND', Buffer.alloc(0))]));
}

/* ==========================================================================
   一、材质片（**全部来自官方 Albedo 贴图**，矩形是人在原图上取的）
   --------------------------------------------------------------------------
   src = 官方 PNG 路径；rect = [x,y,w,h] —— 取该图上颜色 / 明度均匀、没有文字与
   边缘的一块，材质会在精灵内部平铺。
   ========================================================================== */
const MAT = {
  /* 木箱面板：TX_MUSHROOM 底部那段**真正的木板纹理**（TX_icewild_wood 那张其实是冰壳箱，偏冷蓝，不能当木头） */
  wood:     { src: RES + 'TX_MUSHROOM.png', rect: [624, 560, 64, 64] },
  /* 石块：促融共竞主图集里的灰色混凝土（洞穴贴图 TX_cave_stone 太黑，做瓦砾会糊成一团） */
  stone:    { src: ATLAS_DIR + 'TX_Multi_player_A.png', rect: [0, 1280, 256, 256] },
  /* 苔绿：巨蕈贴图里那团绿苔（取在整团的正中，避免带进相邻的粉/白菌盖） */
  moss:     { src: RES + 'TX_MUSHROOM.png', rect: [384, 608, 64, 64] },
  /* 金属：龙门机械贴图里的横向肋条钢板（浅灰、低对比，适合做设施外壳） */
  steel:    { src: RES + 'TX_zhong.png', rect: [576, 832, 128, 128] },
  /* 警示条：航空保障车贴图正中的黄黑斜纹（只作为材质图样，不对它做旋转） */
  hazard:   { src: RES + 'TX_037_airsup.png', rect: [320, 320, 128, 128] },
  /* 源石晶体：红色晶簇贴图里一块纯晶体面（明亮、无边缘） */
  crystal:  { src: RES + 'TX_fire_crystal.png', rect: [624, 800, 64, 64] },
  /* 泥土：多索雷斯海岸的连续泥地 */
  mud:      { src: TEX + 'TX_Doss_shore_sandground_B.png', rect: [384, 640, 256, 256] },
  /* 混凝土：促融共竞主图集里的素水泥块 */
  concrete: { src: ATLAS_DIR + 'TX_Multi_player_A.png', rect: [256, 512, 256, 256] }
};
const MATCACHE = {};
function material(name) {
  if (MATCACHE[name]) return MATCACHE[name];
  const m = MAT[name];
  if (!m) throw new Error('未知材质：' + name);
  const img = readPNG(m.src);
  const x = m.rect[0], y = m.rect[1], w = m.rect[2], h = m.rect[3];
  const out = { w: w, h: h, data: Buffer.alloc(w * h * 4) };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const s = ((y + j) * img.w + (x + i)) * 4, d = (j * w + i) * 4;
    out.data[d] = img.data[s]; out.data[d + 1] = img.data[s + 1]; out.data[d + 2] = img.data[s + 2]; out.data[d + 3] = 255;
  }
  MATCACHE[name] = out;
  return out;
}

/* ---------------- 精灵画布（RGBA，直接操作像素） ---------------- */
const CELL = 256;
const BASE = 246;              // 精灵“脚底”所在的像素行（下面留 10px 给接触阴影）
function newCanvas() { return { w: CELL, h: CELL, data: Buffer.alloc(CELL * CELL * 4) }; }
function pxAdd(cv, x, y, r, g, b, a) {
  x = Math.round(x); y = Math.round(y);
  if (x < 0 || y < 0 || x >= cv.w || y >= cv.h || a <= 0) return;
  const o = (y * cv.w + x) * 4, d = cv.data;
  const sa = Math.min(1, a), da = d[o + 3] / 255, oa = sa + da * (1 - sa);
  if (oa <= 0) return;
  /* clamp 必须做：shade > 1 时通道会 > 255，写进 Buffer 会按 256 取模 ——
     亮橙 (254,80,68) × 1.12 = (284,89,76) 一旦回绕就变成绿色，这就是第一版
     图集里"木箱顶面发绿"的原因，不是材质取错。 */
  const cl = function (v) { return v < 0 ? 0 : (v > 255 ? 255 : Math.round(v)); };
  d[o]     = cl((r * sa + d[o]     * da * (1 - sa)) / oa);
  d[o + 1] = cl((g * sa + d[o + 1] * da * (1 - sa)) / oa);
  d[o + 2] = cl((b * sa + d[o + 2] * da * (1 - sa)) / oa);
  d[o + 3] = cl(oa * 255);
}
/** 材质填充矩形（材质在矩形内平铺）；shade = 明度系数 */
function fillMat(cv, mat, x, y, w, h, shade, alpha) {
  const m = material(mat);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const s = ((j % m.h) * m.w + (i % m.w)) * 4;
    pxAdd(cv, x + i, y + j, m.data[s] * shade, m.data[s + 1] * shade, m.data[s + 2] * shade, alpha == null ? 1 : alpha);
  }
}
/** 纯色矩形（描边 / 高光 / 阴影用） */
function fillCol(cv, x, y, w, h, r, g, b, a) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) pxAdd(cv, x + i, y + j, r, g, b, a);
}
/** 椭圆（土堆 / 草丛 / 瓦砾的基本形）；带球面明暗，圆才读成体积而不是贴纸 */
function fillEllipse(cv, mat, cx, cy, rx, ry, shade, alpha) {
  const m = material(mat);
  for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) {
    const d2 = (i * i) / (rx * rx) + (j * j) / (ry * ry);
    if (d2 > 1) continue;
    const s = ((((cy + j) % m.h) + m.h) % m.h * m.w + ((((cx + i) % m.w) + m.w) % m.w)) * 4;
    const k = shade * (1 + 0.30 * (-(j / ry) * 0.5 - (i / rx) * 0.35)) * (1 - 0.18 * d2);
    pxAdd(cv, cx + i, cy + j, m.data[s] * k, m.data[s + 1] * k, m.data[s + 2] * k, alpha == null ? 1 : alpha);
  }
}
/** 上下边水平的梯形（俯视箱体的正投影轮廓；不含任何旋转） */
function fillTrap(cv, mat, x0, y0, x1, y1, x2, y2, x3, y3, shade) {
  const minY = Math.min(y0, y1, y2, y3), maxY = Math.max(y0, y1, y2, y3);
  const xs0 = [x0, x1, x2, x3], ys0 = [y0, y1, y2, y3];
  const m = material(mat);
  for (let y = minY; y <= maxY; y++) {
    const xs = [];
    for (let e = 0; e < 4; e++) {
      const ax = xs0[e], ay = ys0[e], bx = xs0[(e + 1) % 4], by = ys0[(e + 1) % 4];
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + (bx - ax) * (y - ay) / (by - ay));
    }
    if (xs.length < 2) continue;
    const l = Math.min.apply(null, xs), r = Math.max.apply(null, xs);
    for (let x = Math.round(l); x <= Math.round(r); x++) {
      const s = ((((y % m.h) + m.h) % m.h) * m.w + ((((x % m.w) + m.w) % m.w))) * 4;
      pxAdd(cv, x, y, m.data[s] * shade, m.data[s + 1] * shade, m.data[s + 2] * shade, 1);
    }
  }
}
/** 接触阴影：脚底一圈椭圆暗影（贴图自带，避免“悬空”） */
function footShadow(cv, cx, rx, ry, alpha) {
  const a0 = (alpha == null ? 0.42 : alpha);
  for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) {
    const d2 = (i * i) / (rx * rx) + (j * j) / (ry * ry);
    if (d2 > 1) continue;
    pxAdd(cv, cx + i, BASE + 2 + j, 0, 0, 0, a0 * (1 - d2 * 0.85));
  }
}
/** 正投影箱：顶面条 + 正立面 + 底线（**没有侧面斜投影**，天然轴对齐） */
function blockFront(cv, mat, cx, top, w, h, topH, shadeTop, shadeFront) {
  const x = Math.round(cx - w / 2), y = Math.round(top);
  const ins = Math.max(2, Math.round(w * 0.03));
  fillMat(cv, mat, x + ins, y, w - ins * 2, topH, shadeTop == null ? 1.22 : shadeTop);
  fillMat(cv, mat, x, y + topH, w, h - topH, shadeFront == null ? 0.92 : shadeFront);
  fillCol(cv, x, y + h - 2, w, 2, 0, 0, 0, 0.35);
  fillCol(cv, x, y + topH, w, 1, 255, 255, 255, 0.10);
  fillCol(cv, x + ins, y, w - ins * 2, 1, 255, 255, 255, 0.14);
  return { x: x, y: y, w: w, h: h };
}

/* ==========================================================================
   二、精灵配方（每张 = 一个 256x256 的贴图 + 它在格子里的尺寸）
   --------------------------------------------------------------------------
   wT / hT = 精灵在**格单位**下的宽 / 高；锚点固定 (0.5, BASE/CELL) = 正下沿中点。
   渲染端只做：dw = wT*T、dh = hT*T、dx = x - ax*dw、dy = y - ay*dh（不旋转、不斜切）。
   ========================================================================== */
const SPRITES = {};

/* 木箱（障碍物 / 打光道具 / “宝箱”）：木纹箱体 + 钢包角 + 正面斜撑 */
SPRITES.crate_wood = { wT: 0.66, hT: 0.62, draw: function (cv) {
  const w = 168, h = 128, top = BASE - h, cx = CELL / 2;
  footShadow(cv, cx, Math.round(w * 0.46), 14, 0.40);
  const b = blockFront(cv, 'wood', cx, top, w, h, 26, 1.26, 0.94);
  fillCol(cv, b.x + 6, b.y + 58, b.w - 12, 7, 60, 38, 16, 0.35);
  fillCol(cv, b.x + 6, b.y + 92, b.w - 12, 7, 60, 38, 16, 0.35);
  fillTrap(cv, 'wood', b.x + 14, b.y + 100, b.x + 30, b.y + 32, b.x + 44, b.y + 32, b.x + 28, b.y + 100, 1.30);
  const corners = [[0, 0], [1, 0], [0, 1], [1, 1]];
  for (let i = 0; i < corners.length; i++) {
    const q = corners[i], qx = b.x + q[0] * (b.w - 16), qy = b.y + q[1] * (b.h - 16);
    fillMat(cv, 'steel', qx, qy, 16, 16, 1.15);
    fillCol(cv, qx, qy, 16, 1, 255, 255, 255, 0.20);
  }
} };

/* 混凝土路障 / 城防路障 / 阵地屏障：矮而宽的水泥墩 + 黄黑警示条 */
SPRITES.barrier = { wT: 0.78, hT: 0.44, draw: function (cv) {
  const w = 200, h = 84, top = BASE - h, cx = CELL / 2;
  footShadow(cv, cx, Math.round(w * 0.48), 13, 0.40);
  const b = blockFront(cv, 'concrete', cx, top, w, h, 20, 1.30, 0.96);
  const bandH = Math.round(h * 0.22);
  fillMat(cv, 'hazard', b.x + 1, b.y + 22, b.w - 2, bandH, 1.02);
  fillCol(cv, b.x + 1, b.y + 22, b.w - 2, 2, 0, 0, 0, 0.28);
  fillCol(cv, b.x + 1, b.y + 22 + bandH - 2, b.w - 2, 2, 0, 0, 0, 0.28);
  fillCol(cv, b.x + Math.round(b.w * 0.34), b.y + 22, 2, h - 26, 0, 0, 0, 0.30);
  fillCol(cv, b.x + Math.round(b.w * 0.67), b.y + 22, 2, h - 26, 0, 0, 0, 0.30);
} };

/* 液压式高台 / 水上平台 / 基础浮板：低矮钢平台 + 格栅肋 + 前缘警示条 + 螺栓 */
SPRITES.platform = { wT: 0.92, hT: 0.36, draw: function (cv) {
  const w = 232, h = 70, top = BASE - h, cx = CELL / 2;
  footShadow(cv, cx, Math.round(w * 0.48), 12, 0.36);
  const b = blockFront(cv, 'steel', cx, top, w, h, 22, 1.24, 0.90);
  const n = Math.round(b.w / 26);
  for (let i = 0; i < n; i++) fillCol(cv, b.x + 4 + i * 26, b.y + 3, 12, 2, 0, 0, 0, 0.22);
  fillMat(cv, 'hazard', b.x + 2, b.y + h - 13, b.w - 4, 9, 0.92);
  const bolts = [[6, 8], [b.w - 18, 8], [6, h - 20], [b.w - 18, h - 20]];
  for (let i = 0; i < bolts.length; i++) fillCol(cv, b.x + bolts[i][0], b.y + bolts[i][1], 12, 4, 210, 214, 220, 0.75);
} };

/* 堡垒设施（建筑工具间 / 临时休息舱 / 设施建筑工 / 控制 / 推进器）：
   钢箱 + 更宽的顶檐 + 窗 + 门 + 通风肋 + 指示灯 —— 轮廓和普通箱子明显不同 */
SPRITES.machine = { wT: 0.80, hT: 0.86, draw: function (cv) {
  const w = 186, h = 196, top = BASE - h, cx = CELL / 2;
  footShadow(cv, cx, Math.round(w * 0.46), 14, 0.42);
  const b = blockFront(cv, 'steel', cx, top, w, h, 30, 1.26, 0.90);
  fillMat(cv, 'steel', b.x - 10, b.y - 12, b.w + 20, 16, 1.34);
  fillCol(cv, b.x - 10, b.y - 12, b.w + 20, 1, 255, 255, 255, 0.22);
  fillCol(cv, b.x - 10, b.y + 3, b.w + 20, 2, 0, 0, 0, 0.30);
  fillMat(cv, 'concrete', b.x + 16, b.y + 46, Math.round(b.w * 0.44), 44, 0.70);
  fillCol(cv, b.x + 16, b.y + 46, Math.round(b.w * 0.44), 44, 120, 186, 208, 0.28);   // 冷色玻璃感
  fillCol(cv, b.x + 16, b.y + 46, Math.round(b.w * 0.44), 2, 200, 226, 236, 0.62);
  fillMat(cv, 'steel', b.x + Math.round(b.w * 0.60), b.y + 46, Math.round(b.w * 0.28), 108, 1.06);
  fillCol(cv, b.x + Math.round(b.w * 0.60), b.y + 46, 2, 108, 255, 255, 255, 0.20);
  for (let i = 0; i < 4; i++) fillCol(cv, b.x + 14 + i * 9, b.y + 100, 4, 26, 0, 0, 0, 0.24);
  fillCol(cv, b.x + b.w - 26, b.y + 34, 10, 10, 255, 196, 92, 0.92);
  fillCol(cv, b.x + b.w - 26, b.y + 34, 10, 3, 255, 240, 190, 0.85);
  fillCol(cv, b.x, b.y + h - 4, b.w, 4, 0, 0, 0, 0.35);
} };

/* 坍塌的杂物堆 / 瓦砾：石块椭圆簇 + 灰土底 */
SPRITES.rubble = { wT: 0.72, hT: 0.38, draw: function (cv) {
  const cx = CELL / 2, base = BASE;
  footShadow(cv, cx, 84, 12, 0.34);
  fillEllipse(cv, 'mud', cx, base - 12, 92, 20, 1.00, 0.85);
  const blobs = [[-52, -12, 34, 22], [-14, -20, 40, 26], [30, -14, 36, 24], [60, -8, 24, 16], [-30, -6, 26, 15]];
  for (let i = 0; i < blobs.length; i++) {
    const b = blobs[i];
    fillEllipse(cv, 'stone', cx + b[0], base + b[1], b[2], b[3], i % 2 ? 0.86 : 1.06);
  }
  fillCol(cv, cx - 92, base - 4, 184, 2, 0, 0, 0, 0.30);
} };

/* 土石结构 / 土堆：泥色椭圆堆（官方 drawMound 的语义，换成官方泥地材质） */
SPRITES.mound = { wT: 0.70, hT: 0.32, draw: function (cv) {
  const cx = CELL / 2, base = BASE;
  footShadow(cv, cx, 80, 11, 0.32);
  const pts = [[-44, -8, 44, 18], [8, -12, 46, 20], [46, -6, 30, 13], [-70, -4, 26, 11], [0, -24, 34, 15]];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    fillEllipse(cv, 'mud', cx + p[0], base + p[1], p[2], p[3], i % 2 ? 1.10 : 0.94);
  }
  fillCol(cv, cx - 80, base - 2, 160, 2, 0, 0, 0, 0.26);
} };

/* 草丛 / 汲营枯枝：苔绿圆簇 + 几片直立草叶（圆与上下边水平的梯形，无旋转） */
SPRITES.bush = { wT: 0.72, hT: 0.52, draw: function (cv) {
  const cx = CELL / 2, base = BASE;
  footShadow(cv, cx, 74, 10, 0.30);
  for (let i = 0; i < 5; i++) {
    const bx = cx - 44 + i * 22, hgt = 46 + ((i * 37) % 22), wd = 8;
    fillTrap(cv, 'moss', bx, base - 6, bx + wd - 3, base - 6 - hgt, bx + wd, base - 6 - hgt, bx + 3, base - 6, i % 2 ? 1.06 : 0.86);
  }
  for (let i = 0; i < 6; i++) {
    const bx = cx - 52 + i * 21, by = base - 12 - ((i * 53) % 20), rr = 20 + ((i * 29) % 12);
    fillEllipse(cv, 'moss', bx, by, rr, Math.round(rr * 0.78), i % 2 ? 1.14 : 0.92);
  }
} };

/* 巨蕈：菌柄 + 菌盖 + 盖顶受光，轮廓和草丛明显不同 */
SPRITES.mushroom = { wT: 0.66, hT: 0.66, draw: function (cv) {
  const cx = CELL / 2, base = BASE;
  footShadow(cv, cx, 54, 10, 0.32);
  fillMat(cv, 'concrete', cx - 16, base - 96, 32, 96, 0.94);
  fillCol(cv, cx - 16, base - 96, 4, 96, 255, 255, 255, 0.12);
  fillEllipse(cv, 'moss', cx, base - 96, 78, 40, 1.02);
  fillEllipse(cv, 'moss', cx - 18, base - 104, 34, 16, 1.28);
  fillCol(cv, cx - 78, base - 88, 156, 3, 0, 0, 0, 0.22);
} };

/* 源石祭坛 / 源石冰晶：晶体簇 + 地面辉光 */
SPRITES.crystal = { wT: 0.52, hT: 0.80, draw: function (cv) {
  const cx = CELL / 2, base = BASE;
  footShadow(cv, cx, 46, 9, 0.34);
  const spikes = [[0, 0, 34, 150], [-38, 10, 24, 96], [36, 8, 26, 110]];
  for (let i = 0; i < spikes.length; i++) {
    const s = spikes[i], x = cx + s[0], hgt = s[3], wd = s[2];
    fillTrap(cv, 'crystal', x - wd, base - s[1], x - wd * 0.35, base - s[1] - hgt, x + wd * 0.35, base - s[1] - hgt, x + wd, base - s[1], i === 0 ? 1.12 : 0.86);
    fillCol(cv, x - 2, base - s[1] - hgt, 4, hgt, 255, 255, 255, 0.20);
  }
  fillEllipse(cv, 'crystal', cx, base - 6, 60, 12, 0.80, 0.55);
} };

/* 弩炮 / 巫术弩炮 / 盐坨子炮：炮座 + 水平炮管（矩形，不旋转）+ 弹药箱 */
SPRITES.turret = { wT: 0.80, hT: 0.62, draw: function (cv) {
  const cx = CELL / 2, base = BASE;
  footShadow(cv, cx, 62, 12, 0.34);
  const b = blockFront(cv, 'steel', cx, base - 84, 148, 84, 20, 1.20, 0.92);
  fillMat(cv, 'steel', b.x + 6, b.y + 26, b.w - 12, 22, 1.30);
  fillCol(cv, b.x + 8, b.y + 30, b.w - 16, 3, 255, 255, 255, 0.20);
  fillMat(cv, 'concrete', b.x + b.w - 54, b.y + 20, 62, 16, 0.52);
  fillCol(cv, b.x + b.w + 4, b.y + 20, 6, 16, 90, 96, 104, 0.95);
  fillCol(cv, b.x + b.w - 54, b.y + 22, 62, 2, 255, 255, 255, 0.18);
  fillCol(cv, b.x + 10, b.y + 56, 14, 10, 232, 196, 96, 0.85);
} };

/* 通用小构件（重力 / 沼泽控制 / 城市霓虹等）：低调的深色钢件，**取代原来的灰色立方体** */
SPRITES.block = { wT: 0.46, hT: 0.30, draw: function (cv) {
  const cx = CELL / 2, base = BASE;
  footShadow(cv, cx, 44, 9, 0.34);
  const b = blockFront(cv, 'steel', cx, base - 48, 96, 48, 14, 1.10, 0.78);
  fillCol(cv, b.x + 10, b.y + 22, b.w - 20, 3, 255, 255, 255, 0.10);
  fillCol(cv, b.x + 10, b.y + 32, b.w - 20, 3, 255, 255, 255, 0.08);
} };

/* 装饰 · 碎石（常规关卡道路 / 地板上的小石块） */
SPRITES.stone = { wT: 0.34, hT: 0.20, draw: function (cv) {
  fillEllipse(cv, 'stone', 110, BASE - 10, 30, 18, 1.10);
  fillEllipse(cv, 'stone', 148, BASE - 8, 22, 14, 0.92);
  fillEllipse(cv, 'concrete', 128, BASE - 3, 46, 8, 0.62, 0.55);
} };

/* 装饰 · 草丛（常规关卡硬地上的草簇，颜色取官方苔绿） */
SPRITES.grass = { wT: 0.36, hT: 0.34, draw: function (cv) {
  for (let i = 0; i < 5; i++) {
    const bx = 118 + (i - 2) * 13, hgt = 44 + ((i * 41) % 22);
    fillTrap(cv, 'moss', bx, BASE - 2, bx + 3, BASE - 2 - hgt, bx + 9, BASE - 2 - hgt, bx + 12, BASE - 2, i % 2 ? 1.00 : 0.78);
  }
  fillEllipse(cv, 'mud', 128, BASE - 2, 34, 7, 0.80, 0.45);
} };

/* ==========================================================================
   三、打包 & 写描述
   ========================================================================== */
const ORDER = ['crate_wood', 'barrier', 'platform', 'machine', 'rubble', 'mound', 'bush', 'mushroom',
               'crystal', 'turret', 'block', 'stone', 'grass'];
const COLS = 4, ROWS = Math.ceil(ORDER.length / COLS);
const atlas = { w: COLS * CELL, h: ROWS * CELL, data: Buffer.alloc(COLS * CELL * ROWS * CELL * 4) };

const meta = {};
for (let idx = 0; idx < ORDER.length; idx++) {
  const key = ORDER[idx];
  const cv = newCanvas();
  SPRITES[key].draw(cv);
  const ox = (idx % COLS) * CELL, oy = Math.floor(idx / COLS) * CELL;
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const s = (y * CELL + x) * 4, d = ((oy + y) * atlas.w + (ox + x)) * 4;
    atlas.data[d] = cv.data[s]; atlas.data[d + 1] = cv.data[s + 1]; atlas.data[d + 2] = cv.data[s + 2]; atlas.data[d + 3] = cv.data[s + 3];
  }
  meta[key] = { x: ox, y: oy, w: CELL, h: CELL, ax: 0.5, ay: +(BASE / CELL).toFixed(4), wT: SPRITES[key].wT, hT: SPRITES[key].hT };
}

writePNG(OUT_PNG, atlas);

/* 官方装置 key → 语义角色：按官方**名称**归类（不是按 id 猜），可追溯 */
const ROLE = {
  crate: 'crate_wood', barrier: 'barrier', platform: 'platform', machine: 'machine',
  rubble: 'rubble', mound: 'mound', bush: 'bush', mushroom: 'mushroom',
  crystal: 'crystal', turret: 'turret', block: 'block'
};
const KEYROLE = {
  trap_001_crate: 'crate', trap_020_roadblock: 'crate', trap_172_trbox: 'crate', trap_178_trrbox: 'crate',
  trap_248_crprop: 'crate', trap_097_hstone: 'barrier',
  trap_208_mufrst: 'barrier', trap_154_mugtps: 'barrier', trap_219_fttreant: 'barrier',
  trap_207_mufrwl: 'platform', trap_040_canoe: 'platform', trap_260_murbas: 'platform',
  trap_205_mufrfm: 'machine', trap_206_mufrbk: 'machine', trap_209_mufrbs: 'machine',
  trap_166_muwork: 'machine', trap_179_muctrl: 'machine', trap_259_murjet: 'machine',
  trap_121_gractrl: 'machine', trap_098_mire: 'machine', trap_139_dhtl: 'machine',
  trap_137_winfire: 'machine', trap_096_gflag: 'machine', trap_042_tidectrl: 'machine',
  trap_112_crsbow: 'machine', trap_048_neonlamp: 'machine',
  trap_203_mufrprn: 'rubble',
  trap_032_mound: 'mound',
  trap_015_tree: 'mushroom', trap_086_larva: 'bush',
  trap_011_ore: 'crystal', trap_010_frosts: 'crystal',
  trap_196_cnnon: 'turret', trap_147_spblls: 'turret', trap_007_ballis: 'turret'
};
/* 地块装饰：装饰类型 → 精灵（只保留语义明确的这几类，见 render.js 的 decorPlan） */
const DECO = { crate: 'crate_wood', stone: 'stone', bush: 'bush', grass: 'grass', rubble: 'rubble', mound: 'mound' };

const out = {
  v: 1,
  generatedBy: '构建/build_device_art.js',
  note: '装置 / 装饰的官方材质贴图精灵表。page = 图集 PNG；sprites[key] = { x,y,w,h（图集像素）, ax/ay（锚点比例）, wT/hT（格单位尺寸）}；'
      + 'keys = 官方装置 key → 语义角色；roles = 角色 → 精灵 key；deco = 地块装饰类型 → 精灵 key。'
      + '材质全部裁自 素材工程/tile_out/res 的官方 Albedo 贴图（wood/stone/moss/steel/hazard/crystal/mud/concrete）。'
      + '不要手改本文件，改 构建/build_device_art.js 再重新生成。',
  page: 'assets/maps/dev/device-atlas.png',
  cell: CELL, base: BASE,
  materials: Object.keys(MAT).map(function (k) {
    return { name: k, src: MAT[k].src.split(path.sep).slice(-2).join('/'), rect: MAT[k].rect };
  }),
  sprites: meta,
  roles: ROLE,
  keys: KEYROLE,
  deco: DECO
};
const js = '/* 由 构建/build_device_art.js 生成，勿手改。 */\nwindow.CR_DEVICE_ART = '
  + JSON.stringify(out, null, 1) + ';\n';
fs.writeFileSync(OUT_JS, js);

console.log('[device-art] 图集 ' + path.relative(ROOT, OUT_PNG) + '  ' + atlas.w + 'x' + atlas.h + '  ' + fs.statSync(OUT_PNG).size + ' B');
console.log('[device-art] 描述 ' + path.relative(ROOT, OUT_JS) + '  ' + fs.statSync(OUT_JS).size + ' B');
console.log('[device-art] 精灵 ' + ORDER.length + ' 张：' + ORDER.join(', '));
console.log('[device-art] 官方装置 key 覆盖 ' + Object.keys(KEYROLE).length + ' 个');
