
# -*- coding: utf-8 -*-
"""5 张 y 相位失控图的候选枚举 + 目视核对图  (构建/rescue_yphase.py)"""
import os, json, math
import numpy as np, cv2
from PIL import Image
BASE=r'F:\DSHtemporary\促融共竞复刻'
SRC=os.path.join(BASE,'文档','shots','_work','orig')
OUT=os.path.join(BASE,'文档','shots','_work','grid')
GAME=os.path.join(BASE,'游戏')
G=json.load(open(os.path.join(GAME,'assets','maps','grid.json'),encoding='utf-8'))
IMGS=['01-tr01','02-03','02-09','02-hard-02','02-rm03']

def loadjs(p):
    s=open(p,encoding='utf-8').read(); i=s.index('['); j=s.index('];',i); return json.loads(s[i:j+1])
GD={l['id']:l for l in loadjs(os.path.join(GAME,'data','gd-levels.js'))}
GD.update({l['id']:l for l in loadjs(os.path.join(GAME,'data','gd-raft.js'))})

def prof(rgb):
    g=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32); g=cv2.GaussianBlur(g,(3,3),0)
    return np.abs(cv2.Sobel(g,cv2.CV_32F,1,0,3)), np.abs(cv2.Sobel(g,cv2.CV_32F,0,1,3))

def sample(sig,xs):
    n=len(sig); xs=np.clip(np.asarray(xs,float),0,n-1)
    i0=np.floor(xs).astype(int); i1=np.minimum(i0+1,n-1); f=xs-i0
    return sig[i0]*(1-f)+sig[i1]*f

def comb(rowsig,p,o,ncell):
    n=len(rowsig); ks=np.arange(0,ncell+1)
    L=o+ks*p; M=o+(ks[:-1]+0.5)*p
    L=L[(L>=0)&(L<=n-1)]; M=M[(M>=0)&(M<=n-1)]
    if len(L)<3 or len(M)<2: return -1e9
    return float(sample(rowsig,L).mean()-sample(rowsig,M).mean())

def candidates(rowsig,p,ncell,ih,H):
    o_c=(ih-H*p)/2.0
    os_=np.arange(0,p,p/240.0)
    C=np.array([comb(rowsig,p,o,ncell) for o in os_])
    pk=[]
    for i in range(1,len(C)-1):
        if C[i]>C[i-1] and C[i]>=C[i+1]: pk.append((float(C[i]),float(os_[i])))
    pk.sort(reverse=True)
    top=[]
    for v,o in pk:
        if all(min(abs(o-q[1]), p-abs(o-q[1]))>p/8 for q in top): top.append((v,o))
        if len(top)>=3: break
    # 显式加上 ±半格（居中相位）
    for d in (0.5,-0.5):
        o=(o_c+d*p)%p
        top.append((comb(rowsig,p,o,ncell),o))
    # 去重（保留先出现的）
    seen=[]; 
    for v,o in top:
        if all(min(abs(o-q[1]), p-abs(o-q[1]))>p/16 for q in seen): seen.append((v,o,((o-o_c)/p)))
    return o_c, seen, os_, C

for k in IMGS:
    e=G['images'][k]
    name='multi_v3_'+k
    rgb=np.array(Image.open(os.path.join(SRC,name+'.png')).convert('RGB'))
    ih,iw=rgb.shape[:2]
    gx,gy=prof(rgb)
    px,ox=e['pitch'][0],e['origin'][0]/4.0
    py,oy=e['pitch'][1],e['origin'][1]/4.0
    W,H=e['W'],e['H']
    rowsig=gy[:,int(iw*0.15):int(iw*0.85)].sum(axis=1)
    o_c,cands,os_,C=candidates(rowsig,py,H,ih,H)
    print('=== %s  W%d H%d  px=%.2f py=%.2f 欧居中oy=%.2f 当前oy=%.2f'%(k,W,H,px,py,o_c,oy))
    for v,o,dr in cands:
        print('    cand oy=%7.2f  (居中偏移 %+0.3f 格)  comb=%.1f'%(o,dr,v))
    # 逐行亮度剖面 vs 关卡 void 比例（交叉校验）
    gv=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32)
    rowb=gv[:,int(iw*0.25):int(iw*0.75)].mean(axis=1)
    lidx=[l['id'] for l in GD.values() if l.get('id')==e['levels'][0] if False]
    print('    (交叉校验见下)')
    # 候选 overlay
    tiles=[]
    for ci,(v,o,dr) in enumerate(cands):
        vis=rgb.copy()
        for kx in range(-3,int(iw/px)+6):
            x=ox+kx*px
            if 0<=x<iw: cv2.line(vis,(int(round(x)),0),(int(round(x)),ih-1),(150,0,150),1)
        for ky in range(-3,int(ih/py)+6):
            y=o+ky*py
            if 0<=y<ih:
                col=(0,255,0) if 0<=ky<=H else (0,110,0)
                cv2.line(vis,(0,int(round(y))),(iw-1,int(round(y))),col,1)
                cv2.putText(vis,str(ky),(2,max(10,int(round(y))-2)),cv2.FONT_HERSHEY_SIMPLEX,0.32,(0,255,255),1)
        vis=cv2.resize(vis,None,fx=1.5,fy=1.5,interpolation=cv2.INTER_NEAREST)
        lab=np.full((24,vis.shape[1],3),20,np.uint8)
        cv2.putText(lab,('c%d  oy=%.1f  居中偏移%+.3f格  comb=%.0f'%(ci,o,dr,v)).encode('ascii','replace').decode(),(6,17),cv2.FONT_HERSHEY_SIMPLEX,0.5,(255,255,255),1)
        tiles.append(np.vstack([lab,vis]))
    canvas=np.vstack(tiles)
    Image.fromarray(canvas).save(os.path.join(OUT,'rescue_%s.png'%k))
    print('    saved rescue_%s.png %s'%(k,canvas.shape))
