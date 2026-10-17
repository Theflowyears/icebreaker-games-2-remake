/* ==========================================================================
   构建：解析全部官方小人 .skel
     · 干员：游戏/assets/chibi_battle/<charId>/{front,back}/  （fexli 官方战斗小人）
     · 敌人：游戏/assets/chibi/<enemyId>/                     （Ark-Models 敌人战斗小人）
   产物：游戏/data/chibi-anims.js → window.CR_CHIBI = { op:{}, enemy:{} }
   运行期只做 has(role)/dur(role)，零名字猜测。
   注意：资产目录里 atlas 有时叫 <stem>$0.atlas，必须按目录内容解析而不是拼文件名。
   ========================================================================== */
const fs = require('fs'), path = require('path');
const ROOT = 'F:/DSHtemporary/促融共竞复刻';
const SP = ROOT + '/素材工程/spine/';
const OP_SRC = ROOT + '/游戏/assets/chibi_battle';
const EN_SRC = ROOT + '/游戏/assets/chibi';
const OUT = ROOT + '/游戏/data/chibi-anims.js';

const src = fs.readFileSync(SP + 'spine-core.js', 'utf8') + '\n' + fs.readFileSync(SP + 'spine-skeleton-binary.js', 'utf8');
const fn = new Function('module', 'exports', src + '\nreturn typeof spine !== "undefined" ? spine : null;');
const sp = fn({ exports: {} }, {});
function fakeTexture() { return { width: 2048, height: 2048, setFilters: function () { }, setWraps: function () { }, dispose: function () { }, getImage: function () { return {}; } }; }

var ROLES = {
  idle:   ['Idle', 'Default', 'Relax'],
  move:   ['Move', 'Run', 'Move_Loop', 'Walk'],
  attack: ['Attack', 'Attack_Loop', 'Attack_Begin', 'Attack_End'],
  skill:  ['Skill_3_Loop', 'Skill_3_Begin', 'Skill_2_Loop', 'Skill_2_Begin', 'Skill_1_Loop', 'Skill_1_Begin', 'Skill', 'Skill_Loop', 'Skill_Begin', 'Skill_Down'],
  die:    ['Die', 'Death', 'Die_Loop'],
  start:  ['Start', 'Appear', 'Deploy'],
  stun:   ['Stun', 'Stun_Begin']
};
function pickRole(anims, cands) {
  for (var i = 0; i < cands.length; i++) if (anims.indexOf(cands[i]) >= 0) return cands[i];
  for (var j = 0; j < cands.length; j++) {
    var hit = anims.filter(function (n) { return n.indexOf(cands[j]) === 0; })[0];
    if (hit) return hit;
  }
  return null;
}
/* 在一个目录里找 skel + 配对 atlas（支持 $0 变体命名） */
function findSet(dir) {
  var files = fs.readdirSync(dir);
  var skels = files.filter(function (f) { return /\.skel$/.test(f); }).sort();
  if (!skels.length) return null;
  var skel = skels[0];
  var stem = skel.replace(/\.skel$/, '');
  var base = stem.replace(/\$[0-9]+$/, '');
  var atlases = files.filter(function (f) { return /\.atlas$/.test(f); });
  var atlas = atlases.indexOf(stem + '.atlas') >= 0 ? stem + '.atlas'
            : (atlases.filter(function (f) { return f.indexOf(base) === 0; })[0] || atlases[0]);
  if (!atlas) return null;
  // PNG 也可能与 skel 不同名（$0 变体），必须单独找
  var pngs = files.filter(function (f) { return /\.png$/.test(f); });
  var png = pngs.filter(function (f) { return f.indexOf(stem) === 0; })[0]
         || pngs.filter(function (f) { return f.indexOf(atlas.replace(/\.atlas$/, '')) === 0; })[0]
         || pngs[0];
  if (!png) return null;
  return { skel: skel, stem: stem, atlas: atlas, png: png };
}
function parseDir(dir) {
  var set = findSet(dir);
  if (!set) throw new Error('无 skel/atlas');
  var atlas = new sp.TextureAtlas(fs.readFileSync(path.join(dir, set.atlas), 'utf8'), fakeTexture, false);
  var data = new sp.SkeletonBinary(new sp.AtlasAttachmentLoader(atlas))
    .readSkeletonData(new Uint8Array(fs.readFileSync(path.join(dir, set.skel))));
  var anims = data.animations.map(function (a) { return a.name; });
  var durs = {};
  data.animations.forEach(function (a) { durs[a.name] = +a.duration.toFixed(3); });
  var roles = {};
  Object.keys(ROLES).forEach(function (r) { var p = pickRole(anims, ROLES[r]); if (p) roles[r] = p; });
  var sk = new sp.Skeleton(data); sk.setToSetupPose(); sk.updateWorldTransform();
  var off = new sp.Vector2(), size = new sp.Vector2();
  sk.getBounds(off, size);
  return { stem: set.stem, skel: set.skel, atlas: set.atlas, png: set.png,
           anims: anims, dur: durs, roles: roles,
           offY: +off.y.toFixed(2), h: +size.y.toFixed(2), w: +size.x.toFixed(2) };
}

var result = { op: {}, enemy: {} };
var okN = 0, fail = [];
function isDir(p) { try { return fs.statSync(p).isDirectory(); } catch (e) { return false; } }

/* 干员战斗小人（front/back） */
fs.readdirSync(OP_SRC).filter(function (d) { return isDir(path.join(OP_SRC, d)); }).forEach(function (gid) {
  var rec = {};
  ['front', 'back'].forEach(function (side) {
    var dir = path.join(OP_SRC, gid, side);
    if (!isDir(dir)) return;
    try { rec[side] = parseDir(dir); okN++; } catch (e) { fail.push(gid + '/' + side + ': ' + e.message); }
  });
  if (rec.front || rec.back) result.op[gid] = rec;
});
/* 敌人战斗小人（assets/chibi 下 enemy_* 目录；char_* 是旧的基建小人，不需要） */
fs.readdirSync(EN_SRC).filter(function (d) { return d.indexOf('enemy_') === 0 && isDir(path.join(EN_SRC, d)); }).forEach(function (gid) {
  try { result.enemy[gid] = parseDir(path.join(EN_SRC, gid)); okN++; }
  catch (e) { fail.push(gid + ': ' + e.message); }
});

var js = '/* 自动生成，请勿手改：由 构建/build_chibi.js 解析官方 .skel 得到 */\n' +
  'window.CR_CHIBI=' + JSON.stringify(result) + ';\n';
fs.writeFileSync(OUT, js);
console.log('干员 ' + Object.keys(result.op).length + '  敌人 ' + Object.keys(result.enemy).length +
  '  解析成功 ' + okN + '  失败 ' + fail.length + '  产物 ' + (js.length / 1024).toFixed(0) + ' KB');
if (fail.length) console.log('失败样例: ' + fail.slice(0, 5).join(' | '));
