
# -*- coding: utf-8 -*-
"""第三判据：格内材质一致性（用关卡 tileKey 当类别标签）
   对候选 oy，把图像按 H 行切成格，取每格中心 60% 的平均 RGB 作特征，
   用 tileKey 分类算 Fisher 比 SB/(SW/n)。正确相位应让同类格长得像。
   预览图与关卡行序可能上下相反 → 两种朝向都算，取大者。"""
import os, json
import numpy as np, cv2
from PIL import Image
BASE=r'F:\DSHtemporary\促融共竞复刻'
SRC=os.path.join(BASE,'文档','shots','_work','orig'); GAME=os.path.join(BASE,'游戏')
G=json.load(open(os.path.join(GAME,'assets','maps','grid.json'),encoding='utf-8'))
def loadjs(p):
    s=open(p,encoding='utf-8').read(); i=s.index('['); j=s.index('];',i); return json.loads(s[i:j+1])
GD={l['id']:l for l in loadjs(os.path.join(GAME,'data','gd-levels.js'))}
GD.update({l['id']:l for l in loadjs(os.path.join(GAME,'data','gd-raft.js'))})
IMGS=['01-tr01','02-03','02-09','02-hard-02','02-rm03']
BYID={}
for kk,vv in G['levels'].items(): BYID.setdefault(vv['id'],vv)
for k in IMGS:
    e=G['images'][k]; name='multi_v3_'+k
    lid=e['levels'][0] if e['levels'] else None
    lent=BYID.get(lid); raw=None
    if lent:
        for cand in (lent['code'], lent['code'].replace('-','_')):
            if cand in GD: raw=GD[cand]; break
        if raw is None and 'raft' in (lent['code'] or ''):
            for key in ('act2multi_raft_tr_basic','act2multi_raft_hard_basic','act2multi_raft_normal_basic'):
                if key in GD: raw=GD[key]; break
    if raw is None:
        print('%-12s 无关卡数据，跳过'%k); continue
    rgb=np.array(Image.open(os.path.join(SRC,name+'.png')).convert('RGB')).astype(np.float32)
    ih,iw=rgb.shape[:2]
    px,ox=e['pitch'][0],e['origin'][0]/4.0
    py=e['pitch'][1]; W,H=raw['w'],raw['h']; grid=raw['grid']
    best=None
    for o in np.arange(0,py,py/160.0):
        for flip in (0,1):
            F=[];C=[]
            for j in range(H):
                y=o+(j+0.5)*py
                jj=(H-1-j) if flip else j
                for i in range(W):
                    x=ox+(i+0.5)*px
                    x0=int(x-px*0.3); x1=int(x+px*0.3); y0=int(y-py*0.3); y1=int(y+py*0.3)
                    if x0<0 or y0<0 or x1>=iw or y1>=ih or x1<=x0 or y1<=y0: continue
                    F.append(rgb[y0:y1,x0:x1].reshape(-1,3).mean(axis=0)); C.append(grid[jj][i][0])
            if len(F)<8: continue
            F=np.array(F); C=np.array(C); gm=F.mean(axis=0); SB=0.0; SW=0.0
            for c in set(C.tolist()):
                m=(C==c); mu=F[m].mean(axis=0)
                if m.sum()>=2: SB+=m.sum()*float(((mu-gm)**2).sum())
                SW+=float(((F[m]-mu)**2).sum())
            s=SB/(SW/len(F)+1e-6)
            if best is None or s>best[0]: best=(s,o,flip)
    print('%-12s 材质一致性: oy=%.2f (flip=%d) score=%.2f  py=%.2f  W%d H%d'%(k,best[1],best[2],best[0],py,W,H))
