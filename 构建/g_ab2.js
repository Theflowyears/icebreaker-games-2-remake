(function(){
  var g=window.__game,R=g&&g.R,b=g&&g.b, log=[];
  function T(s){ log.push(s+':'+Math.round(performance.now())); }
  if(!R||!b||!window.BScene3D) return 'no scene';
  var W=R.cv.width,H=R.cv.height;
  function mk(){var c=document.createElement('canvas');c.width=W;c.height=H;return c;}
  function draw(use3d,n,force){
    var c=mk(),ctx=c.getContext('2d'),arr=[],i,t;
    window.BScene3D.setOn(use3d);
    R.drawGround(ctx,b); T('warm'+(use3d?3:2));
    for(i=0;i<n;i++){ if(force){window.BScene3D.invalidate(); if(!use3d)R._tex=null;} ctx.clearRect(0,0,W,H); t=performance.now(); R.drawGround(ctx,b); arr.push(+(performance.now()-t).toFixed(2)); }
    T('draw'+(use3d?3:2)+'x'+n);
    return {c:c,arr:arr,avg:arr.reduce(function(a,b2){return a+b2;},0)/arr.length};
  }
  var d2=draw(false,4,false); var d3=draw(true,4,false);
  T('a');
  var r2=draw(false,2,true); var r3=draw(true,2,true);
  T('b');
  var a=d2.c.getContext('2d').getImageData(0,0,W,H).data; T('gid2');
  var e=d3.c.getContext('2d').getImageData(0,0,W,H).data; T('gid3');
  var sum=0,max=0,n=0;
  for(var i=0;i<a.length;i+=4){var d=0;for(var cc=0;cc<3;cc++){var v=Math.abs(a[i+cc]-e[i+cc]);if(v>d)d=v;} sum+=d;n++;if(d>max)max=d;}
  T('diff');
  var u=d3.c.toDataURL('image/png').length; T('url3');
  return JSON.stringify({log:log, ms2d:+d2.avg.toFixed(2), ms3d:+d3.avg.toFixed(2), ms2dR:+r2.avg.toFixed(2), ms3dR:+r3.avg.toFixed(2), avg:+(sum/n).toFixed(3), max:max, urlLen:u});
})()