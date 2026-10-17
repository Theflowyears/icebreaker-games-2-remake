/* 促融共竞 · UnityFS 容器解包工具（零依赖）
   用途：把 ak.hycdn.cn 的音频包（UnityFS v8 / LZ4HC / padding）拆成节点文件。
   用法：node 构建/tools_unityfs.js <bundle.ab> <输出目录>
   
   结构（本工具实测确认，全部**大端**）：
     [8]  签名 "UnityFS\0" + u32 版本
     [..] unityVersion / unityRevision（C 串）
     [8]  i64 文件大小
     [4]  u32 blocksInfo 压缩后大小 (cbi)
     [4]  u32 blocksInfo 解压后大小 (ubi)
     [4]  u32 flags（0x200=padding 对齐、0x40=块与目录合并、0x3f=压缩方式 3=LZ4HC）
     [..] blocksInfo：若 flags&0x200 则**先对齐到 16 字节**，再 LZ4 解压
     blocksInfo 解压后：[16 字节保留][u32 块数][块记录 × 块数: u32 解压后 / u32 压缩后 / u16 flags]
                       [u32 节点数][节点 × 节点数: u64 offset / u64 size / u32 flags / C 串路径]
     [..] 数据区：各块顺序排列（flags&0x3f==0 原样，否则 LZ4）
   ========================================================================= */
const fs=require('fs'), path=require('path');
function lz4(src, outSize){
  const dst=Buffer.alloc(outSize); let s=0,d=0;
  while(s<src.length && d<outSize){
    const token=src[s++]; let lit=token>>>4;
    if(lit===15){ let b; do{ b=src[s++]; lit+=b; }while(b===255); }
    for(let i=0;i<lit && d<outSize;i++) dst[d++]=src[s++];
    if(d>=outSize) break; if(s+2>src.length) break;
    const off=src[s]|(src[s+1]<<8); s+=2;
    let ml=token&15; if(ml===15){ let b; do{ b=src[s++]; ml+=b; }while(b===255); } ml+=4;
    let mp=d-off; if(mp<0) throw new Error('LZ4 偏移越界 @'+d);
    for(let i=0;i<ml && d<outSize;i++) dst[d++]=dst[mp++];
  }
  return dst.slice(0,d);
}
function cstr(b,o){ let s=''; while(b[o]!==0){ s+=String.fromCharCode(b[o]); o++; } return {s:s, n:o+1}; }
const file=process.argv[2], outDir=process.argv[3]||'.';
const buf=fs.readFileSync(file);
let p=0;
const sig=buf.slice(0,8).toString('latin1');
if(sig.indexOf('UnityFS')!==0) throw new Error('不是 UnityFS 包: '+JSON.stringify(sig));
p=8;
const ver=buf.readUInt32BE(p); p+=4;
let r=cstr(buf,p); const unityVer=r.s; p=r.n;
r=cstr(buf,p); const unityRev=r.s; p=r.n;
const fsize=Number(buf.readBigInt64BE(p)); p+=8;
const cbi=buf.readUInt32BE(p); p+=4;
const ubi=buf.readUInt32BE(p); p+=4;
const flags=buf.readUInt32BE(p); p+=4;
const comp=flags&0x3f, pad=!!(flags&0x200), combined=!!(flags&0x40);
let biOff=p;
if(pad) biOff=(p+15)&~15;
console.log('UnityFS v'+ver+'  unity='+unityVer+'/'+unityRev+'  文件='+fsize+'  cbi='+cbi+' ubi='+ubi+' flags=0x'+flags.toString(16));
console.log('  压缩='+comp+' padding='+pad+' 块与目录合并='+combined+'  blocksInfo@'+biOff);
let bi=lz4(buf.slice(biOff, biOff+cbi), ubi);
console.log('  blocksInfo 解压 '+bi.length+' / 期望 '+ubi);
let q=16;                                  // 前 16 字节保留
const blockCount=bi.readUInt32BE(q); q+=4;
const blocks=[];
for(let i=0;i<blockCount;i++){ const u=bi.readUInt32BE(q); q+=4; const c=bi.readUInt32BE(q); q+=4; const ff=bi.readUInt16BE(q); q+=2; blocks.push({u:u,c:c,f:ff}); }
const nodeCount=bi.readUInt32BE(q); q+=4;
const nodes=[];
for(let i=0;i<nodeCount;i++){
  const off=Number(bi.readBigInt64BE(q)); q+=8;
  const size=Number(bi.readBigInt64BE(q)); q+=8;
  const fl=bi.readUInt32BE(q); q+=4;
  const pr=cstr(bi,q); q=pr.n;
  nodes.push({off:off,size:size,flags:fl,path:pr.s});
}
console.log('  块数='+blockCount+'  节点数='+nodeCount);
blocks.slice(0,3).forEach((b,i)=>console.log('    块'+i+': 解压='+b.u+' 压缩='+b.c+' flags='+b.f));
if(blockCount>3) console.log('    …共 '+blockCount+' 块');
nodes.forEach(n=>console.log('    节点: '+n.path+'  offset='+n.off+' size='+n.size+' flags='+n.flags));
// 数据区
/* 数据区起点必须**对齐到 16 字节**：实测 btl_snd_*.ab 的 biOff+cbi 为 168/171，真实数据区从 176 开始；
   不对齐会让每个块整体错位 5~8 字节（旧版本因此静默产出损坏的 block0）。
   每个块**必须**产出恰好 b.u 字节，否则后续所有节点偏移都会错位。 */
let dataOff=(biOff+cbi+15)&~15;
const parts=[]; const bad=[];
for(let idx=0; idx<blocks.length; idx++){
  const b=blocks[idx];
  const f=b.f&0x3f;
  const raw=buf.slice(dataOff, Math.min(buf.length, dataOff+b.c)); dataOff+=b.c;
  if(f===0){
    parts.push(raw.length===b.u?raw:Buffer.concat([raw, Buffer.alloc(Math.max(0,b.u-raw.length))]).slice(0,b.u));
  } else if(f===1||f===2||f===3){
    let out=null; try{ out=lz4(raw, b.u); }catch(e){ out=null; }
    if(out && out.length===b.u) parts.push(out);
    else { bad.push({idx:idx, flag:b.f, u:b.u, c:b.c, got:out?out.length:0}); parts.push(Buffer.alloc(b.u)); }
  } else {
    /* 未知压缩标志：鹰角音频包的 block0 就是 4，已实测排除 LZ4/LZ4HC/LZMA/LZHAM/zlib，属私有编码 */
    bad.push({idx:idx, flag:b.f, u:b.u, c:b.c, got:0});
    parts.push(Buffer.alloc(b.u));
  }
  if(dataOff>=buf.length) break;
}
if(bad.length){
  console.log('  [!] '+bad.length+' 个块无法解压，已用等长零填充占位（保持节点偏移正确）：');
  bad.forEach(x=>console.log('      块#'+x.idx+' flags='+x.flag+' 应解压='+x.u+' 实得='+x.got));
}
const data=Buffer.concat(parts);
console.log('  数据区 '+data.length+' 字节');
fs.mkdirSync(outDir, {recursive:true});
nodes.forEach((n,i)=>{
  const seg=data.slice(n.off, Math.min(data.length, n.off+n.size));
  const safe=n.path.replace(/[\\/:*?"<>|]/g,'_');
  const out=path.join(outDir, safe);
  fs.writeFileSync(out, seg);
  // 顺带找出里面的 FSB5 载荷
  const hits=[]; let k=0;
  while(true){ const j=seg.indexOf('FSB5', k, 'latin1'); if(j<0) break; hits.push(j); k=j+4; if(hits.length>8) break; }
  console.log('  写出 '+safe+' ('+seg.length+' 字节)'+(hits.length?('  内含 FSB5 @ '+hits.join(',')):''));
  hits.forEach(j=>{
    if(j+48>seg.length) return;   // 表头不完整（例如落在字符串里）就跳过
    const v=seg.readUInt32LE(j+4), ns=seg.readUInt32LE(j+8), shs=seg.readUInt32LE(j+12), nts=seg.readUInt32LE(j+16), dsz=seg.readUInt32LE(j+20), mode=seg.readUInt32LE(j+24);
    console.log('     FSB5: version='+v+' numSamples='+ns+' sampleHeadersSize='+shs+' nameTableSize='+nts+' dataSize='+dsz+' mode=0x'+mode.toString(16));
  });
});
