#!/usr/bin/env node
/* 促融共竞 #2 · Q版小人素材导入
   用法：node tools/import_chibi.js [--size 256]
   扫描 assets/chibi/<单位id>/<动画名>/frame_*.png，生成 manifest.json，
   渲染层检测到 manifest 后自动切换为 Q版小人动画。 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'assets', 'chibi');
const OUT = path.join(ROOT, 'manifest.json');
const args = process.argv.slice(2);
const SIZE = (() => { const i = args.indexOf('--size'); return i >= 0 ? parseInt(args[i + 1], 10) : 256; })();

function pngSize(buf) {              // 读 PNG 宽高（IHDR）
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function listAnimDirs(dirp) {
  const out = [];
  for (const d of fs.readdirSync(dirp, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const ad = path.join(dirp, d.name);
    let frames = fs.readdirSync(ad).filter(f => /\.png$/i.test(f)).sort();
    if (!frames.length) continue;
    const first = pngSize(fs.readFileSync(path.join(ad, frames[0]))) || { w: SIZE, h: SIZE };
    out.push({ anim: d.name, count: frames.length, w: first.w, h: first.h, dir: path.posix.join(d.name) });
  }
  return out;
}
function main() {
  if (!fs.existsSync(ROOT)) {
    console.log('[chibi] 未找到 ' + ROOT);
    console.log('        请按「抓小人素材-操作手册.md」把导出的帧放进去。');
    console.log('        渲染层会继续使用站立立绘（不受影响）。');
    return;
  }
  const manifest = { version: 1, size: SIZE, units: {}, generatedAt: new Date().toISOString() };
  let n = 0, frames = 0;
  for (const d of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const id = d.name;
    const anims = listAnimDirs(path.join(ROOT, id));
    if (!anims.length) continue;
    const map = {};
    anims.forEach(a => { map[a.anim] = { dir: a.dir, frames: a.count, w: a.w, h: a.h }; });
    // 统一尺寸提醒
    const sizes = new Set(anims.map(a => a.w + 'x' + a.h));
    manifest.units[id] = { anims: map, sizes: [...sizes] };
    if (sizes.size > 1) console.log('  [提示] ' + id + ' 的动画尺寸不一致：' + [...sizes].join(' / ') + '（我会按最大尺寸对齐）');
    n++; frames += anims.reduce((a, x) => a + x.count, 0);
  }
  fs.writeFileSync(OUT, JSON.stringify(manifest, null, 1));
  console.log('');
  console.log('  chibi 素材导入完成');
  console.log('  ─────────────────────────────');
  console.log('  单位数 : ' + n);
  console.log('  总帧数 : ' + frames);
  console.log('  清单   : ' + OUT);
  console.log('');
  if (!n) console.log('  （没扫到任何单位，确认目录结构是 assets/chibi/<单位id>/<动画名>/*.png）');
  else console.log('  刷新页面即可看到 Q版小人。未提供的单位仍使用站立立绘。');
}
main();
