
# -*- coding: utf-8 -*-
"""y 相位判定规则：
  o*   = 梳状对比度(梯度@格线 − 梯度@格心) 的全局极大
  o_d  = 暗缝判据(亮度@格心 − 亮度@格线) 的全局极大        —— 独立判据
  通过条件： (1) 两判据圆周距离 <= 0.12*py
             (2) comb(o*) >= 1.25 * comb(次强局部极大, 与 o* 相隔 >= py/8)
"""
import os, json
import numpy as np, cv2
from PIL import Image
BASE=r'F:\DSHtemporary\促融共竞复刻'
SRC=os.path.join(BASE,'文档','shots','_work','orig'); GAME=os.path.join(BASE,'游戏')
G=json.load(open(os.path.join(GAME,'assets','maps','grid.json'),encoding='utf-8'))
IMGS=['01-tr01','02-03','02-09','02-hard-02','02-rm03']
def sample(sig,xs):
    n=len(sig); xs=np.clip(np.asarray(xs,float),0,n-1)
    i0=np.floor(xs).astype(int); i1=np.minimum(i0+1,n-1); f=xs-i0
    return sig[i0]*(1-f)+sig[i1]*f
def curve(k):
    e=G['images'][k]; name='multi_v3_'+k
    rgb=np.array(Image.open(os.path.join(SRC,name+'.png')).convert('RGB'))
    ih,iw=rgb.shape[:2]
    g=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32); gb=cv2.GaussianBlur(g,(3,3),0)
    gy=np.abs(cv2.Sobel(gb,cv2.CV_32F,0,1,3))
    rowi=g[:,int(iw*0.25):int(iw*0.75)].mean(axis=1)
    rowsig=gy[:,int(iw*0.15):int(iw*0.85)].sum(axis=1)
    px,ox=e['pitch'][0],e['origin'][0]/4.0
    py,oy=e['pitch'][1],e['origin'][1]/4.0
    W,H=e['W'],e['H']; o_c=(ih-H*py)/2.0
    os_=np.arange(0,py,py/600.0)
    comb=np.full(len(os_),-1e9); dark=np.full(len(os_),-1e9)
    for i,o in enumerate(os_):
        ks=np.arange(0,H+1); L=o+ks*py; M=o+(ks[:-1]+0.5)*py
        Lm=L[(L>=0)&(L<=ih-1)]; Mm=M[(M>=0)&(M<=ih-1)]
        if len(Lm)<3 or len(Mm)<2: continue
        comb[i]=sample(rowsig,Lm).mean()-sample(rowsig,Mm).mean()
        dark[i]=sample(rowi,Mm).mean()-sample(rowi,Lm).mean()
    return e,py,o_c,os_,comb,dark
print('%-12s %8s %8s %8s %8s %8s %6s %6s %s'%('image','py','oy*','offset*','oy_d','dist(py)','ratio','darkPk','verdict'))
rule={}
for k in IMGS:
    e,py,o_c,os_,comb,dark=curve(k)
    i_star=int(np.argmax(comb)); o_star=float(os_[i_star])
    i_d=int(np.argmax(dark)); o_d=float(os_[i_d])
    # 次强局部极大
    pk=[(float(comb[i]),float(os_[i])) for i in range(1,len(os_)-1) if comb[i]>comb[i-1] and comb[i]>=comb[i+1] and comb[i]>-1e8]
    pk.sort(reverse=True); second=None
    for v,o in pk:
        d=min(abs(o-o_star), py-abs(o-o_star))
        if d>=py/8: second=(v,o); break
    ratio=comb[i_star]/second[0] if second and second[0]>0 else float('inf')
    dist=min(abs(o_star-o_d), py-abs(o_star-o_d))/py
    ok=(dist<=0.12) and (ratio>=1.25)
    rule[k]=dict(ok=bool(ok),py=py,oy=o_star,offset=(o_star-o_c)/py,oy_dark=o_d,dist=dist,ratio=ratio)
    print('%-12s %8.2f %8.2f %+8.3f %8.2f %8.3f %6.2f %6.1f %s'%(k,py,o_star,(o_star-o_c)/py,o_d,dist,ratio,dark[i_d],'ACCEPT' if ok else 'REJECT'))
json.dump(rule,open(os.path.join(BASE,'文档','shots','_work','grid','rescue_rule.json'),'w'),ensure_ascii=False,indent=1)
