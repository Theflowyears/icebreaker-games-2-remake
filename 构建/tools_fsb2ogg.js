/* 促融共竞 · UnityFS + FSB5(Vorbis) → Ogg 重封装（零依赖）
   用法：node 构建/tools_fsb2ogg.js <bundle.ab> <输出目录>
   规格依据：FMOD FSB5（mode = SoundFormat 枚举，15 = VORBIS；头部 60 字节；
             样本头 u64 位域；音频数据为 [u16 长度][包体] 序列）
            + HearthSim/python-fsb5 的 Ogg 重封装流程（setup 头按 VORBISDATA 的 crc32 查表）
   ========================================================================= */
const fs=require('fs'), path=require('path');
function lz4(src,outSize){const dst=Buffer.alloc(outSize);let s=0,d=0;
  while(s<src.length&&d<outSize){const tk=src[s++];let lit=tk>>>4;
    if(lit===15){let b;do{b=src[s++];lit+=b;}while(b===255);}
    for(let i=0;i<lit&&d<outSize;i++)dst[d++]=src[s++];
    if(d>=outSize)break;if(s+2>src.length)break;
    const off=src[s]|(src[s+1]<<8);s+=2;let ml=tk&15;
    if(ml===15){let b;do{b=src[s++];ml+=b;}while(b===255);}ml+=4;
    let mp=d-off;if(mp<0)throw new Error('LZ4 offset');
    for(let i=0;i<ml&&d<outSize;i++)dst[d++]=dst[mp++];}
  return dst.slice(0,d);}
function cstr(b,o){let s='';while(b[o]!==0){s+=String.fromCharCode(b[o]);o++;}return{s:s,n:o+1};}
function unityfs(buf){let p=12;let r=cstr(buf,p);p=r.n;r=cstr(buf,p);p=r.n;p+=8;
  const cbi=buf.readUInt32BE(p);p+=4;const ubi=buf.readUInt32BE(p);p+=4;const flags=buf.readUInt32BE(p);p+=4;
  const comp=flags&0x3f,pad=!!(flags&0x200);let biOff=p;if(pad)biOff=(p+15)&~15;
  const bi=comp===0?buf.slice(biOff,biOff+cbi):lz4(buf.slice(biOff,biOff+cbi),ubi);
  let q=16;const bc=bi.readUInt32BE(q);q+=4;const blocks=[];
  for(let i=0;i<bc;i++){const u=bi.readUInt32BE(q);q+=4;const c=bi.readUInt32BE(q);q+=4;const f=bi.readUInt16BE(q);q+=2;blocks.push({u:u,c:c,f:f});}
  const nc=bi.readUInt32BE(q);q+=4;const nodes=[];
  for(let i=0;i<nc;i++){const off=Number(bi.readBigInt64BE(q));q+=8;const size=Number(bi.readBigInt64BE(q));q+=8;q+=4;const pr=cstr(bi,q);q=pr.n;nodes.push({off:off,size:size,path:pr.s});}
  /* 数据区起点**16 字节对齐**（实测），且每块必须产出恰好 b.u 字节，否则后续节点偏移整体错位 */
  let dataOff=(biOff+cbi+15)&~15;const chunks=[];const bad=[];
  for(let idx=0;idx<blocks.length;idx++){const b=blocks[idx];const f=b.f&0x3f;const raw=buf.slice(dataOff,Math.min(buf.length,dataOff+b.c));dataOff+=b.c;
    if(f===0){chunks.push(raw.length===b.u?raw:Buffer.concat([raw,Buffer.alloc(Math.max(0,b.u-raw.length))]).slice(0,b.u));}
    else if(f===1||f===2||f===3){let o=null;try{o=lz4(raw,b.u);}catch(e){o=null;}
      if(o&&o.length===b.u)chunks.push(o);else{bad.push({idx:idx,f:f,u:b.u,c:b.c,got:o?o.length:0});chunks.push(Buffer.alloc(b.u));}}
    else{bad.push({idx:idx,f:f,u:b.u,c:b.c,got:0});chunks.push(Buffer.alloc(b.u));}
    if(dataOff>=buf.length)break;}
  const data=Buffer.concat(chunks);
  if(bad.length)console.log('[unityfs] '+bad.length+' 个块为私有编码/解压失败，已等长零填充：'+JSON.stringify(bad));
  return nodes.map(n=>({path:n.path,data:data.slice(n.off,Math.min(data.length,n.off+n.size))}));}
function loadSetupTable(pyPath){const t=fs.readFileSync(pyPath,'utf8');const out={};
  /* 表里的字节串**单双引号混用**（b'...' 与 b"..."），两种都要匹配，否则 setup 头会被截断 */
  const re=/(\d+):\s*((?:(?:b'(?:[^'\\]|\\.)*'|b"(?:[^"\\]|\\.)*")\s*)+)/g;let m;
  while((m=re.exec(t))){let buf=Buffer.alloc(0);
    const ps=m[2].match(/b'(?:[^'\\]|\\.)*'|b"(?:[^"\\]|\\.)*"/g)||[];
    ps.forEach(pp=>{const body=pp.slice(2,-1);const bytes=[];
      for(let i=0;i<body.length;){if(body[i]==='\\'){const c=body[i+1];
        if(c==='x'){bytes.push(parseInt(body.substr(i+2,2),16));i+=4;}
        else if(c==='n'){bytes.push(10);i+=2;}else if(c==='t'){bytes.push(9);i+=2;}
        else if(c==='r'){bytes.push(13);i+=2;}else if(c==='\\'){bytes.push(92);i+=2;}
        else if(c==="'"){bytes.push(39);i+=2;}else{bytes.push(c.charCodeAt(0));i+=2;}}
        else{bytes.push(body.charCodeAt(i));i++;}}
      buf=Buffer.concat([buf,Buffer.from(bytes)]);});out[Number(m[1])]=buf;}
  return out;}
const CRCT=(function(){const T=new Uint32Array(256);for(let i=0;i<256;i++){let r=i<<24;for(let j=0;j<8;j++)r=(r&0x80000000)?((r<<1)^0x04c11db7):(r<<1);T[i]=r>>>0;}return T;})();
function oggCrc(b){let c=0;for(let i=0;i<b.length;i++){c=((c<<8)>>>0)^CRCT[((c>>>24)&0xff)^b[i]];c=c>>>0;}return c>>>0;}
function bits(v,s,l){const r=v&((1n<<BigInt(s+l))-1n);return Number(r>>BigInt(s));}
function idHeader(ch,rate){
  const w=[];let acc=0,nb=0;
  const put=(val,n)=>{for(let i=0;i<n;i++){if((val>>i)&1)acc|=(1<<nb);nb++;if(nb===8){w.push(acc);acc=0;nb=0;}}};
  put(1,8);'vorbis'.split('').forEach(c=>put(c.charCodeAt(0),8));
  put(0,32);put(ch,8);put(rate,32);put(0,32);put(0,32);put(0,32);
  put(8,4);put(11,4);put(1,1);   // 短块 2^8 先写（低半字节）、长块 2^11 后写（高半字节）
  if(nb)w.push(acc);
  return Buffer.from(w);}
function commentHeader(){
  const v=Buffer.from('fsb5','utf8');
  const b=Buffer.alloc(7+4+v.length+4+1);
  b[0]=3;'vorbis'.split('').forEach((c,i)=>b[1+i]=c.charCodeAt(0));
  b.writeUInt32LE(v.length,7);v.copy(b,11);b.writeUInt32LE(0,11+v.length);b[11+v.length+4]=1;
  return b;}
function buildPages(packets, serial, totalSamples){
  const pages=[];let seq=0;
  const push=(list,type,granule)=>{
    const segs=[];const body=[];
    list.forEach(p=>{let off=0;while(p.length-off>=255){segs.push(255);body.push(p.slice(off,off+255));off+=255;}
      segs.push(p.length-off);body.push(p.slice(off));});
    const bodyBuf=Buffer.concat(body);
    const hdr=Buffer.alloc(27+segs.length);
    hdr.write('OggS',0);hdr[4]=0;hdr[5]=type;
    hdr.writeBigInt64LE(BigInt(granule),6);hdr.writeUInt32LE(serial,14);hdr.writeUInt32LE(seq++,18);
    hdr.writeUInt32LE(0,22);hdr[26]=segs.length;
    segs.forEach((s,i)=>hdr[27+i]=s);
    const page=Buffer.concat([hdr,bodyBuf]);
    page.writeUInt32LE(oggCrc(page),22);
    pages.push(page);};
  push([packets[0]],2,0);
  push([packets[1],packets[2]],0,0);
  let cur=[],segs=0;
  for(let i=3;i<packets.length;i++){const p=packets[i];
    const s=Math.floor(p.length/255)+1;
    if(segs+s>255||cur.length>64){push(cur,0,0);cur=[];segs=0;}
    cur.push(p);segs+=s;}
  if(cur.length)push(cur,4,totalSamples);
  return Buffer.concat(pages);}
function fsb2ogg(seg,off,setupTable){
  const mode=seg.readUInt32LE(off+24);if(mode!==15)return null;
  const shs=seg.readUInt32LE(off+12),nts=seg.readUInt32LE(off+16),ds=seg.readUInt32LE(off+20);
  let p=off+60;const raw=seg.readBigUInt64LE(p);p+=8;
  let nc=bits(raw,0,1);const fi=bits(raw,1,4),ch=bits(raw,5,1)+1,smps=bits(raw,34,30);
  const FREQ={1:8000,2:11000,3:11025,4:16000,5:22050,6:24000,7:32000,8:44100,9:48000};
  let crc=0;
  while(nc){const cr=seg.readUInt32LE(p);p+=4;const next=bits(BigInt(cr),0,1),sz=bits(BigInt(cr),1,24),ty=bits(BigInt(cr),25,7);
    if(ty===11)crc=seg.readUInt32LE(p);p+=sz;nc=next;}
  const setup=setupTable[crc];if(!setup)return {err:'setup 表里没有 crc32='+crc};
  const dstart=off+60+shs+nts;
  const packets=[idHeader(ch,FREQ[fi]||44100),commentHeader(),setup];
  let q=dstart;const end=Math.min(seg.length,dstart+ds);
  while(q+2<=end){const len=seg.readUInt16LE(q);q+=2;if(!len)break;packets.push(seg.slice(q,q+len));q+=len;}
  return {buf:buildPages(packets,1,smps),ch:ch,rate:FREQ[fi]||44100,samples:smps,packets:packets.length-3,crc:crc};
}
if(require.main===module){
  const src=process.argv[2],outDir=process.argv[3]||'.';
  const table=loadSetupTable('F:/DSHtemporary/促融共竞复刻/_临时/vorbis_headers.py');
  console.log('setup 头表 '+Object.keys(table).length+' 项');
  fs.mkdirSync(outDir,{recursive:true});
  unityfs(fs.readFileSync(src)).forEach(n=>{
    const hits=[];let k=0;while(true){const j=n.data.indexOf('FSB5',k,'latin1');if(j<0)break;hits.push(j);k=j+4;}
    hits.forEach((h,i)=>{
      const r=fsb2ogg(n.data,h,table);
      if(!r){console.log('  ['+n.path+' #'+i+'] 非 Vorbis，跳过');return;}
      if(r.err){console.log('  ['+n.path+' #'+i+'] '+r.err);return;}
      const out=path.join(outDir,n.path.replace(/[\\/:*?"<>|]/g,'_')+'.'+i+'.ogg');
      fs.writeFileSync(out,r.buf);
      console.log('  写出 '+path.basename(out)+'  '+(r.buf.length/1024).toFixed(0)+' KB  '+r.rate+'Hz '+r.ch+'ch  '+(r.samples/r.rate).toFixed(2)+'s  音频包='+r.packets+'  crc='+r.crc);
    });
  });
}
module.exports={unityfs:unityfs,loadSetupTable:loadSetupTable,fsb2ogg:fsb2ogg,buildPages:buildPages};