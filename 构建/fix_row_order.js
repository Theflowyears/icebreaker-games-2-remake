/* 把现有产物按修正后的行序重写：gd-levels.js 的 grid 行倒序；level-goals.js 的 y 取 H-1-y */
/* ============================================================================
   ★★★ 本脚本已废弃：build_levels.js 已内含行序翻转，再执行会把地图上下颠倒 ★★★
   现行构建（构建/build_levels.js 的 rowsTopDown=reverse）已经输出正确行序，
   再跑这个脚本会把 游戏/data/gd-levels.js 与 游戏/data/level-goals.js 再翻一次。
   确实需要（例如修复历史产物）时，显式放行：
     PowerShell: $env:CR_ALLOW_FIX_ROWORDER=1; node 构建/fix_row_order.js
     cmd:        set CR_ALLOW_FIX_ROWORDER=1 && node 构建/fix_row_order.js
   ============================================================================ */
if (process.env.CR_ALLOW_FIX_ROWORDER !== '1') {
  console.error('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
  console.error('!! 本脚本已废弃：build_levels.js 已内含行序翻转，再执行会把地图上下颠倒');
  console.error('!! 若确需执行，请显式设置环境变量 CR_ALLOW_FIX_ROWORDER=1 后重跑。');
  console.error('!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!');
  process.exit(1);
}
const fs=require('fs');
const G='F:/DSHtemporary/促融共竞复刻/游戏/data/';
/* 1) 关卡 grid */
const w={}; new Function('window', fs.readFileSync(G+'gd-levels.js','utf8'))(w);
const LV=w.GD_LEVELS||{};
let n=0, flipped=0;
const HF={};
Object.keys(LV).forEach(k=>{
  const it=LV[k]; if(!it||!it.grid) return;
  n++;
  it.grid=it.grid.slice().reverse();
  flipped++;
  HF[it.id]=it.grid.length;
});
fs.writeFileSync(G+'gd-levels.js','window.GD_LEVELS='+JSON.stringify(LV)+';'+String.fromCharCode(10));
console.log('gd-levels: '+flipped+' / '+n+' 张关卡 grid 行序已翻转');
/* 2) 目标点 */
const w2={}; new Function('window', fs.readFileSync(G+'level-goals.js','utf8'))(w2);
const GO=w2.CR_GOALS||{};
let g2=0;
Object.keys(GO).forEach(code=>{
  const H=HF[code]; if(!H) return;
  ['A','B'].forEach(s=>{ if(!GO[code][s]) return;
    GO[code][s]=GO[code][s].map(function(p){ return [p[0], H-1-p[1]]; }); });
  g2++;
});
fs.writeFileSync(G+'level-goals.js','window.CR_GOALS='+JSON.stringify(GO)+';'+String.fromCharCode(10));
console.log('level-goals: '+g2+' 张关卡目标点 y 已翻转');
console.log('样例 act2multi_01 = '+JSON.stringify(GO['act2multi_01'])+'   官方 end_cooperate 在 (r1,c11)/(r6,c0)');
