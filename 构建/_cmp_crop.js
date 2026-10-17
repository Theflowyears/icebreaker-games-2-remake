const png=require('F:/DSHtemporary/促融共竞复刻/游戏/_dev/_png.js');
function crop(img,x,y,w,h){const out=Buffer.alloc(w*h*4);for(let j=0;j<h;j++){const si=((y+j)*img.W+x)*4, di=j*w*4; img.rgba.copy(out,di,si,si+w*4);} return {W:w,H:h,rgba:out};}
const A=png.decode('F:/DSHtemporary/促融共竞复刻/_out_3d/ab_IG-1_2d.png');
const B=png.decode('F:/DSHtemporary/促融共竞复刻/_out_3d/ab_IG-1_3d.png');
const X=+process.argv[2]||620, Y=+process.argv[3]||330, W=+process.argv[4]||340, H=+process.argv[5]||220;
const a=crop(A,X,Y,W,H), b=crop(B,X,Y,W,H);
const gap=6, OW=W*2+gap, out=Buffer.alloc(OW*H*4);
for(let j=0;j<H;j++){ a.rgba.copy(out,(j*OW)*4,(j*W)*4,(j*W)*4+W*4); const off=(j*OW+W+gap)*4; b.rgba.copy(out,off,0,0); b.rgba.copy(out,off,(j*W)*4,(j*W)*4+W*4); }
// 放大 2 倍
const sc=png.scale({W:OW,H:H,rgba:out}, 2);
png.write('F:/DSHtemporary/促融共竞复刻/_out_3d/_crop_cmp.png', sc);
console.log('ok', OW, H);
