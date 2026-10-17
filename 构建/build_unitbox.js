/* 构建/build_unitbox.js —— 量每个官方小人的「站姿（idle）包围盒」，落盘成 游戏/data/chibi-unitbox.json
 *
 * 为什么要它：data/chibi-anims.js 里的 h/w/offY 是 Spine 在**绑定姿势**（setup pose）下
 * getBounds() 量到的，含高举的长枪 / 大盾 / 特效附件。直接拿它当「这个单位多高」的分母，
 * 武器大的干员身体会被缩得很小 —— 就是用户看到的「有的干员立绘大有的小」。
 * 这里改为把每个模型的 idle 片段 apply 到第 0 帧再量一次（= 站姿实高），渲染层用它归一化。
 *
 * 用法：node 构建/build_unitbox.js
 * 产物：游戏/data/chibi-unitbox.json  { v, note, op:{gid:{front:{h,w,offY},back:{...}}}, enemy:{gid:{h,w,offY}} }
 */
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const SP = path.join(ROOT, '素材工程', 'spine') + path.sep;
const OP_SRC = path.join(ROOT, '游戏', 'assets', 'chibi_battle');
const EN_SRC = path.join(ROOT, '游戏', 'assets', 'chibi');
const OUT = path.join(ROOT, '游戏', 'data', 'chibi-unitbox.json');

const src = fs.readFileSync(SP + 'spine-core.js', 'utf8') + '\n' + fs.readFileSync(SP + 'spine-skeleton-binary.js', 'utf8');
const fn = new Function('module', 'exports', src + '\nreturn typeof spine !== "undefined" ? spine : null;');
const sp = fn({ exports: {} }, {});
function fakeTexture() { return { width: 2048, height: 2048, setFilters: function () { }, setWraps: function () { }, dispose: function () { }, getImage: function () { return {}; } }; }

const IDLE = ['Idle', 'Default', 'Relax'];
function pickIdle(anims) {
  for (const c of IDLE) if (anims.indexOf(c) >= 0) return c;
  for (const c of IDLE) { const h = anims.filter(n => n.indexOf(c) === 0)[0]; if (h) return h; }
  return null;
}
function boxOf(skelPath, atlasPath) {
  const atlas = new sp.TextureAtlas(fs.readFileSync(atlasPath, 'utf8'), fakeTexture, false);
  const data = new sp.SkeletonBinary(new sp.AtlasAttachmentLoader(atlas))
    .readSkeletonData(new Uint8Array(fs.readFileSync(skelPath)));
  const anims = data.animations.map(a => a.name);
  const sk = new sp.Skeleton(data);
  sk.setToSetupPose(); sk.updateWorldTransform();
  const o0 = new sp.Vector2(), s0 = new sp.Vector2();
  sk.getBounds(o0, s0);
  const idle = pickIdle(anims);
  let h = s0.y, w = s0.x, offY = o0.y, src = 'setup';
  if (idle) {
    const an = data.findAnimation(idle);
    if (an) {
      sk.setToSetupPose();
      try { an.apply(sk, 0, 0, false, [], 1); } catch (e) { an.apply(sk, 0, false); }
      sk.updateWorldTransform();
      const o1 = new sp.Vector2(), s1 = new sp.Vector2();
      sk.getBounds(o1, s1);
      if (s1.y > 1) { h = s1.y; w = s1.x; offY = o1.y; src = 'idle'; }
    }
  }
  return { h: +h.toFixed(2), w: +w.toFixed(2), offY: +offY.toFixed(2), src: src, anims: anims.length };
}
function findSet(dir) {
  const files = fs.readdirSync(dir);
  const skels = files.filter(f => /\.skel$/.test(f)).sort();
  if (!skels.length) return null;
  const skel = skels[0], stem = skel.replace(/\.skel$/, ''), base = stem.replace(/\$[0-9]+$/, '');
  const atlases = files.filter(f => /\.atlas$/.test(f));
  const atlas = atlases.indexOf(stem + '.atlas') >= 0 ? stem + '.atlas'
    : (atlases.filter(f => f.indexOf(base) === 0)[0] || atlases[0]);
  if (!atlas) return null;
  return { skel: path.join(dir, skel), atlas: path.join(dir, atlas) };
}
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } };

const out = { v: 1, note: '由 构建/build_unitbox.js 生成；h/w/offY = idle 片段第 0 帧的 Spine 包围盒（站姿实高）', op: {}, enemy: {} };
let n = 0, bad = [];
const ratio = [];
fs.readdirSync(OP_SRC).filter(d => isDir(path.join(OP_SRC, d))).forEach(gid => {
  const rec = {};
  for (const side of ['front', 'back']) {
    const dir = path.join(OP_SRC, gid, side);
    if (!isDir(dir)) continue;
    try { const set = findSet(dir); if (!set) continue; rec[side] = boxOf(set.skel, set.atlas); n++; } catch (e) { bad.push(gid + '/' + side + ':' + e.message); }
  }
  if (Object.keys(rec).length) out.op[gid] = rec;
});
if (isDir(EN_SRC)) fs.readdirSync(EN_SRC).filter(d => isDir(path.join(EN_SRC, d))).forEach(gid => {
  const dir = path.join(EN_SRC, gid);
  try { const set = findSet(dir); if (!set) return; out.enemy[gid] = boxOf(set.skel, set.atlas); n++; } catch (e) { bad.push('E:' + gid + ':' + e.message); }
});

/* 统计：idle 站姿高 vs 绑定姿势高 的比值分布（比值偏离 1 越多 = 改前错得越多） */
const CD = (function () { try { const s = fs.readFileSync(path.join(ROOT, '游戏', 'data', 'chibi-anims.js'), 'utf8'); return JSON.parse(s.slice(s.indexOf('{')).replace(/;\s*$/, '')); } catch (e) { return { op: {}, enemy: {} }; } })();
const rows = [];
for (const gid in out.op) for (const side in out.op[gid]) {
  const a = out.op[gid][side];
  const b = CD.op && CD.op[gid] && CD.op[gid][side];
  if (b && b.h > 1 && a.src === 'idle') rows.push({ gid: gid, side: side, setup: b.h, idle: a.h, r: a.h / b.h });
}
rows.sort((x, y) => x.r - y.r);
const rs = rows.map(x => x.r);
const pct = q => rs.length ? rs[Math.min(rs.length - 1, Math.floor(rs.length * q))].toFixed(3) : '-';
console.log('[unitbox] 模型=' + n + ' 失败=' + bad.length);
console.log('[unitbox] idle/setup 比值: n=' + rs.length + ' min=' + (rs[0] || 0).toFixed(3) + ' p05=' + pct(0.05) + ' p25=' + pct(0.25) + ' p50=' + pct(0.5) + ' p75=' + pct(0.75) + ' p95=' + pct(0.95) + ' max=' + (rs[rs.length - 1] || 0).toFixed(3));
console.log('[unitbox] 偏差最大的 12 个（比值最小=改前被缩得最小）:');
rows.slice(0, 12).forEach(x => console.log('   ' + x.gid + '/' + x.side + ' setup=' + x.setup + ' idle=' + x.idle + ' r=' + x.r.toFixed(3)));
console.log('[unitbox] 偏差最大的 6 个（比值最大=改前被放得最大）:');
rows.slice(-6).forEach(x => console.log('   ' + x.gid + '/' + x.side + ' setup=' + x.setup + ' idle=' + x.idle + ' r=' + x.r.toFixed(3)));
if (bad.length) console.log('[unitbox] 首批失败: ' + bad.slice(0, 6).join(' | '));
fs.writeFileSync(OUT, JSON.stringify(out), 'utf8');
console.log('[unitbox] ' + OUT + '  ' + (fs.statSync(OUT).size / 1024).toFixed(0) + ' KB');
