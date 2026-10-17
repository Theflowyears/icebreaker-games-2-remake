const png=require('F:/DSHtemporary/促融共竞复刻/游戏/_dev/_png.js');
const A=png.decode('F:/DSHtemporary/促融共竞复刻/_out_3d/ab_IG-1_2d.png'), B=png.decode('F:/DSHtemporary/促融共竞复刻/_out_3d/ab_IG-1_3d.png');
function px(o,x,y){const i=(y*o.W+x)*4;return [o.rgba[i],o.rgba[i+1],o.rgba[i+2]];}
const pts=[[960,560],[960,700],[500,750],[300,900],[1400,300],[600,200],[1000,300],[700,420],[1100,500],[400,500],[960,150],[1500,700]];
for(const p of pts) console.log(p.join(','), '2d', px(A,p[0],p[1]).join('/'), ' 3d', px(B,p[0],p[1]).join('/'));
// 找 3d 里"纯黑"的比例
let blk=0,n=0; for(let y=0;y<A.H;y+=3)for(let x=0;x<A.W;x+=3){const i=(y*A.W+x)*4;n++;if(B.rgba[i]<6&&B.rgba[i+1]<6&&B.rgba[i+2]<6)blk++;}
console.log('3d 纯黑占比', (blk/n*100).toFixed(1)+'%');
let blk2=0; for(let y=0;y<A.H;y+=3)for(let x=0;x<A.W;x+=3){const i=(y*A.W+x)*4;if(A.rgba[i]<6&&A.rgba[i+1]<6&&A.rgba[i+2]<6)blk2++;}
console.log('2d 纯黑占比', (blk2/n*100).toFixed(1)+'%');
