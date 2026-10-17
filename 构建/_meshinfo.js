const fs=require('fs');
const t=fs.readFileSync('F:/DSHtemporary/促融共竞复刻/游戏/data/map-mesh.js','utf8');
const win={atob:(b)=>Buffer.from(b,'base64').toString('binary')};
new Function('window', t)(win);
const M=win.CR_MAP_MESH;
console.log('themes:', Object.keys(M).join(', '));
for(const k of Object.keys(M)){
  const v=M[k];
  console.log('---',k,'W',v.W,'H',v.H,'mode',v.mode,'tex',v.tex&&v.tex.path,'scale',v.scale);
  for(const m of v.meshes){
    const p=m.pos||[];
    let x0=1e9,y0=1e9,z0=1e9,x1=-1e9,y1=-1e9,z1=-1e9;
    for(let i=0;i<p.length;i+=3){const x=p[i],y=p[i+1],z=p[i+2];
      if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; if(z<z0)z0=z; if(z>z1)z1=z;}
    console.log('   ', JSON.stringify(m.name), 'verts',p.length/3,'idx',(m.idx||[]).length,'mat',JSON.stringify(m.mat),
      'bbox', [x0.toFixed(2),y0.toFixed(2),z0.toFixed(2),'->',x1.toFixed(2),y1.toFixed(2),z1.toFixed(2)].join(' '),
      'uv', !!m.uv, 'norm', !!m.norm);
  }
}
