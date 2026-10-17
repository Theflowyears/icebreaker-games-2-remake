
# -*- coding: utf-8 -*-
"""候选相位目视核对图（裁中央带 + 放大，便于看水平格线是否落在砖缝）"""
import os, json
import numpy as np, cv2
from PIL import Image
BASE=r'F:\DSHtemporary\促融共竞复刻'
SRC=os.path.join(BASE,'文档','shots','_work','orig'); OUT=os.path.join(BASE,'文档','shots','_work','grid')
GAME=os.path.join(BASE,'游戏')
G=json.load(open(os.path.join(GAME,'assets','maps','grid.json'),encoding='utf-8'))
IMGS=['01-tr01','02-03','02-09','02-hard-02','02-rm03']
# 候选来自 rescue_yphase.py 的 comb 前 3 + 显式 ±半格（与上一步一致，这里重新算一遍 comb 排序）
def prof(rgb):
    g=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32); g=cv2.GaussianBlur(g,(3,3),0)
    return np.abs(cv2.Sobel(g,cv2.CV_32F,0,1,3))
def sample(sig,xs):
    n=len(sig); xs=np.clip(np.asarray(xs,float),0,n-1)
    i0=np.floor(xs).astype(int); i1=np.minimum(i0+1,n-1); f=xs-i0
    return sig[i0]*(1-f)+sig[i1]*f
def comb(rowsig,p,o,H,ih):
    ks=np.arange(0,H+1); L=o+ks*p; M=o+(ks[:-1]+0.5)*p
    L=L[(L>=0)&(L<=ih-1)]; M=M[(M>=0)&(M<=ih-1)]
    if len(L)<3 or len(M)<2: return -1e9
    return float(sample(rowsig,L).mean()-sample(rowsig,M).mean())
for k in IMGS:
    e=G['images'][k]; name='multi_v3_'+k
    rgb=np.array(Image.open(os.path.join(SRC,name+'.png')).convert('RGB'))
    ih,iw=rgb.shape[:2]
    gy=prof(rgb); rowsig=gy[:,int(iw*0.15):int(iw*0.85)].sum(axis=1)
    px,ox=e['pitch'][0],e['origin'][0]/4.0
    py,oy=e['pitch'][1],e['origin'][1]/4.0
    W,H=e['W'],e['H']; o_c=(ih-H*py)/2.0
    os_=np.arange(0,py,py/240.0); C=np.array([comb(rowsig,py,o,H,ih) for o in os_])
    pk=[(float(C[i]),float(os_[i])) for i in range(1,len(C)-1) if C[i]>C[i-1] and C[i]>=C[i+1]]
    pk.sort(reverse=True); top=[]
    for v,o in pk:
        if all(min(abs(o-q[1]),py-abs(o-q[1]))>py/8 for q in top): top.append((v,o))
        if len(top)>=3: break
    for d in (0.5,-0.5): top.append((comb(rowsig,py,(o_c+d*py)%py,H,ih),(o_c+d*py)%py))
    cands=[]
    for v,o in top:
        if all(min(abs(o-q[1]),py-abs(o-q[1]))>py/16 for q in cands): cands.append((v,o))
    y0=int(ih*0.22); y1=int(ih*0.78)
    tiles=[]
    for ci,(v,o) in enumerate(cands):
        sub=rgb[y0:y1].copy()
        for kx in range(-3,int(iw/px)+6):
            x=ox+kx*px
            if 0<=x<iw: cv2.line(sub,(int(round(x)),0),(int(round(x)),y1-y0-1),(150,0,150),1)
        for ky in range(-6,int(ih/py)+8):
            y=o+ky*py
            if y0<=y<=y1:
                cv2.line(sub,(0,int(round(y))-y0),(iw-1,int(round(y))-y0),(0,255,0),1)
                cv2.putText(sub,str(ky),(3,max(11,int(round(y))-y0-2)),cv2.FONT_HERSHEY_SIMPLEX,0.36,(0,255,255),1)
        big=cv2.resize(sub,None,fx=1.25,fy=1.25,interpolation=cv2.INTER_NEAREST)
        lab=np.full((22,big.shape[1],3),20,np.uint8)
        cv2.putText(lab,('c%d oy=%.1f offset%+.3f tile comb=%.0f'%(ci,o,(o-o_c)/py,v)).encode(),(5,16),cv2.FONT_HERSHEY_SIMPLEX,0.46,(255,255,255),1)
        tiles.append(np.vstack([lab,big]))
    canvas=np.vstack(tiles)
    Image.fromarray(canvas).save(os.path.join(OUT,'rescuev_%s.png'%k))
    print('rescuev_%s.png'%k, canvas.shape, [ (round(o,2),round((o-o_c)/py,3)) for v,o in cands])
