/* =============================================================================
   促融共竞 · 3D 线第一步：官方战斗相机 ↔ three.js 相机 的逐格像素校准探针

   用法：node 构建/probe_3d_calib.mjs [--json out.json]

   做什么：
     1. 用 js/battle/projection.js 里的**现有**官方相机（透视 fovY 40 / 俯角 30° / vy,vz 机位）
        算出「每格四角」的屏幕像素坐标（这是全工程唯一的格子↔屏幕口径）。
     2. 用 js/battle/scene3d.js 里的 camSpec() 建一台 three.js PerspectiveCamera，
        把同一批格四角投到屏幕，逐点比对。
     3. 打印平均 / 最大像素误差表；顺带给出「朴素拟合机位」（lookAt 原点 / pitch 30°）
        与「正交相机」的误差作对照 —— 证明为什么必须用这三组数值。
   不改任何游戏代码。
   ========================================================================== */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = 'F:/DSHtemporary/促融共竞复刻';
const THREE_DIR = ROOT + '/_参考项目/Stronghold-Protocol/node_modules/three/build/three.module.js';

const THREE = await import(pathToFileURL(THREE_DIR).href);

/* ---- 1. 把 projection.js 装进一个假 window 里（它是 IIFE(window)） ---- */
const projSrc = fs.readFileSync(ROOT + '/游戏/js/battle/projection.js', 'utf8');
const fakeWin = {};
new Function('window', projSrc)(fakeWin);
const BP = fakeWin.BProj;

/* ---- 2. 把 scene3d.js 也装进同一个假 window（同一份 camSpec，零重复实现） ---- */
const s3Src = fs.readFileSync(ROOT + '/游戏/js/battle/scene3d.js', 'utf8');
const win2 = { THREE: THREE };
new Function('window', s3Src)(win2);
const S3 = win2.BScene3D;
if (!S3) throw new Error('scene3d.js 没有导出 BScene3D');

/* ---- 3. 造 three 相机并投影 ---- */
function makeThreeCamera(cam) {
  const s = S3.camSpec(cam);
  const c = new THREE.PerspectiveCamera(s.fovDeg, s.aspect, s.near, s.far);
  c.position.set(s.pos[0], s.pos[1], s.pos[2]);
  c.rotation.set(s.rotX, s.rotY || 0, s.rotZ || 0, 'XYZ');
  c.updateMatrixWorld(true);
  c.updateProjectionMatrix();
  return c;
}
/** three 相机 → 画布像素（与 projection.js 的 raw() 同口径：NDC → 视口像素 + rect 偏移） */
function proj3(c, cam, gx, gy, level) {
  const p = S3.world(gx, gy, level, cam.W, cam.H);
  const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(c.matrixWorldInverse)
    .applyMatrix4(c.projectionMatrix);
  return [cam.rect.x + (1 + v.x) / 2 * cam.rect.w, cam.rect.y + (1 - v.y) / 2 * cam.rect.h, v.z];
}

/* ---- 4. 误差统计 ---- */
function stat(cam, mk, levels) {
  let n = 0, sum = 0, max = 0, worst = null, bad = 0;
  for (const lv of levels) {
    for (let y = 0; y <= cam.H; y++) for (let x = 0; x <= cam.W; x++) {
      const a = cam.project(x, y, lv);
      const b = mk(cam, x, y, lv);
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (!isFinite(d)) { bad++; continue; }
      n++; sum += d;
      if (d > max) { max = d; worst = [x, y, lv, +a[0].toFixed(2), +a[1].toFixed(2), +b[0].toFixed(2), +b[1].toFixed(2)]; }
    }
  }
  return { n, avg: n ? sum / n : NaN, max, worst, bad };
}

/* ---- 5. 各种对照机位（证明「朴素做法」不成立） ---- */
function naiveCam(cam) {
  // 朴素：把相机放在官方机位、pitch 30°、lookAt 地图中心
  const k = cam.dist;
  const c = new THREE.PerspectiveCamera(40, cam.rect.w / cam.rect.h, 0.3, 1000);
  const pos = new THREE.Vector3(cam.px, -cam.vz, -cam.vy - cam.py);
  c.position.copy(pos);
  c.lookAt(new THREE.Vector3(cam.px, 0, -cam.py));
  c.updateMatrixWorld(true); c.updateProjectionMatrix();
  return c;
}
function orthoCam(cam) {
  // 纯正交：保持官方视线方向，正交尺寸按地平面装下
  const s = S3.camSpec(cam);
  const hh = Math.max(cam.W, cam.H) * 0.62;
  const c = new THREE.OrthographicCamera(-hh * s.aspect, hh * s.aspect, hh, -hh, -500, 2000);
  c.position.set(s.pos[0], s.pos[1], s.pos[2]);
  c.rotation.set(s.rotX, 0, 0, 'XYZ');
  c.updateMatrixWorld(true); c.updateProjectionMatrix();
  return c;
}

const CASES = [
  { name: 'IG-1     12x8   auto',   W: 12, H: 8,  mode: 'auto',    margin: 0.15, dist: 1 },
  { name: 'IG-1     12x8   auto(pan)', W: 12, H: 8, mode: 'auto', margin: 0.15, dist: 1, px: 1.6, py: -0.9 },
  { name: 'IG-DF-1  24x10  auto',   W: 24, H: 10, mode: 'auto',    margin: 0.15, dist: 1 },
  { name: 'IG-DF-1  24x10  fortress', W: 24, H: 10, mode: 'fortress', span: 34 },
  { name: 'IG-OR-1  40x40  auto',   W: 40, H: 40, mode: 'auto',    margin: 0.15, dist: 1 },
  { name: 'IG-OR-1  40x40  follow', W: 40, H: 40, mode: 'follow',  span: 14 },
  { name: 'IG-OR-1  40x40  fixed',  W: 40, H: 40, mode: 'fixed',   dist: 1.25 },
  { name: 'fit 1280 12x8  ladder',  W: 12, H: 8,  mode: 'ladder',  margin: 0.15, dist: 1.25,
    rect: { x: 20, y: 128, w: 1880, h: 742 } },
];

const ROWS = [];
for (const cs of CASES) {
  const rect = cs.rect || { x: 0, y: 0, w: 1920, h: 1080 };
  const cam = new BP.Camera();
  cam.setup(cs.W, cs.H, rect, { mode: cs.mode, margin: cs.margin, dist: cs.dist, extra: null });
  if (cs.mode === 'follow') { cam.setFollowSpan(cs.span); cam.followTo(cs.W / 2, cs.H / 2); }
  if (cs.mode === 'fortress') { cam.setFollowSpan(cs.span); cam.followTo(cs.W / 2, cs.H / 2); }
  if (cs.px != null) cam.panToRaw(cs.px, cs.py);

  const c3 = makeThreeCamera(cam);
  const ok = stat(cam, (cm, x, y, lv) => proj3(c3, cm, x, y, lv), [0, 1]);
  const nv = stat(cam, (cm, x, y, lv) => proj3(naiveCam(cm), cm, x, y, lv), [0]);
  const oc = stat(cam, (cm, x, y, lv) => proj3(orthoCam(cm), cm, x, y, lv), [0]);
  ROWS.push({ case: cs.name, dist: +cam.dist.toFixed(6), vy: +cam.vy.toFixed(4), vz: +cam.vz.toFixed(4),
    px: +cam.px.toFixed(3), py: +cam.py.toFixed(3),
    calib: { avg: +ok.avg.toFixed(6), max: +ok.max.toFixed(6), n: ok.n, worst: ok.worst },
    naive: { avg: +nv.avg.toFixed(2), max: +nv.max.toFixed(2) },
    ortho: { avg: +oc.avg.toFixed(2), max: +oc.max.toFixed(2) } });
  console.log(cs.name.padEnd(26) +
    ' 校准 avg=' + ok.avg.toFixed(6) + 'px max=' + ok.max.toFixed(6) + 'px' +
    ' | 朴素lookAt avg=' + nv.avg.toFixed(1) + ' max=' + nv.max.toFixed(1) +
    ' | 正交 avg=' + oc.avg.toFixed(1) + ' max=' + oc.max.toFixed(1));
  if (ok.worst) console.log('    最差点 格(' + ok.worst[0] + ',' + ok.worst[1] + ') lv=' + ok.worst[2] +
    '  2D=[' + ok.worst[3] + ',' + ok.worst[4] + ']  3D=[' + ok.worst[5] + ',' + ok.worst[6] + ']');
}
const worstMax = Math.max(...ROWS.map(r => r.calib.max));
console.log('\n==== 汇总：' + ROWS.length + ' 组机位、' + ROWS.reduce((a, r) => a + r.calib.n, 0) +
  ' 个格角点，最大误差 ' + worstMax.toFixed(6) + 'px ====');

const jp = process.argv.indexOf('--json');
if (jp > 0 && process.argv[jp + 1]) {
  fs.writeFileSync(process.argv[jp + 1], JSON.stringify({ rows: ROWS, worstMax }, null, 1));
  console.log('已写出 ' + process.argv[jp + 1]);
}
if (!(worstMax <= 1)) { console.error('FAIL: 最大误差 > 1px'); process.exit(1); }
