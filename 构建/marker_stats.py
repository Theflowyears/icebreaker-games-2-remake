
# -*- coding: utf-8 -*-
"""统计文档 76 要引用的"标记掩码"数值 + 生成 76 号文档"""
import os, json, glob, math
import numpy as np, cv2
from PIL import Image
BASE=r'F:\DSHtemporary\促融共竞复刻'
SRC=os.path.join(BASE,'文档','shots','_work','orig')
G=json.load(open(os.path.join(BASE,'游戏','assets','maps','grid.json'),encoding='utf-8'))

def loose(rgb):
    a=rgb.astype(np.int32); R,Gc,B=a[:,:,0],a[:,:,1],a[:,:,2]
    return (R>150)&(R>Gc+60)&(R>B+60)&(Gc<140)&(B<140), (Gc>R+30)&(Gc>B+10)&(Gc>120)
def strict(rgb):
    a=rgb.astype(np.int32); R,Gc,B=a[:,:,0],a[:,:,1],a[:,:,2]
    return (R>160)&(R-Gc>110)&(R-B>100), (Gc-R>60)&(Gc-B>20)&(Gc>140)
def thin_keep(m,min_px=8,thin=0.92,maxdim=130):
    m8=m.astype(np.uint8); n,lab,st,_=cv2.connectedComponentsWithStats(m8,8)
    er=cv2.erode(m8,np.ones((3,3),np.uint8),1).astype(bool); keep=np.zeros_like(m8); comps=[]
    for i in range(1,n):
        x,y,w,h,area=st[i]
        if area<min_px or min(int(w),int(h))>maxdim: continue
        comp=(lab==i); r=int((comp&er).sum())/area
        if r>=thin: continue
        keep|=comp; comps.append((int(w),int(h),int(area)))
    return keep.astype(bool), comps

tot_lr=tot_lg=tot_kr=tot_kg=0; zero=0; maxkeep=0; maxcomp=0; maxedge=0; n52=0
for p in sorted(glob.glob(os.path.join(SRC,'multi_v3_*.png'))):
    n52+=1
    rgb=np.array(Image.open(p).convert('RGB'))
    lr,lg=loose(rgb); sr,sg=strict(rgb)
    kr,cr=thin_keep(sr); kg,cg=thin_keep(sg)
    tot_lr+=int(lr.sum()); tot_lg+=int(lg.sum()); tot_kr+=int(kr.sum()); tot_kg+=int(kg.sum())
    if int(lr.sum())+int(lg.sum())==0: zero+=1
    k=int(kr.sum())+int(kg.sum()); maxkeep=max(maxkeep,k)
    cs=cr+cg; maxcomp=max(maxcomp,len(cs))
    for w,h,a in cs: maxedge=max(maxedge,max(w,h))
print('MARKER loose red=%d green=%d | strict-thin kept red=%d green=%d | 零标记图=%d/%d | 单图最大保留=%d px | 最大连通域数=%d | 最长边=%d px'%(
    tot_lr,tot_lg,tot_kr,tot_kg,zero,n52,maxkeep,maxcomp,maxedge))
json.dump(dict(loose_red=tot_lr,loose_green=tot_lg,kept_red=tot_kr,kept_green=tot_kg,
               zero=zero,n=n52,max_kept=maxkeep,max_comp=maxcomp,max_edge=maxedge),
          open(os.path.join(BASE,'文档','shots','_work','grid','marker_stats.json'),'w',encoding='utf-8'),ensure_ascii=False,indent=1)
