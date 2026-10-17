
# -*- coding: utf-8 -*-
"""候选相位的独立判据：
   (a) 暗缝判据：砖缝是细暗线 → 正确相位下 mean(亮度@格心) - mean(亮度@格线) 最大
   (b) 关卡数据交叉校验：逐行"非地面比例"（void/空地行偏暗）与图片逐行亮度剖面做相关
"""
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
def sample(sig,xs):
    n=len(sig); xs=np.clip(np.asarray(xs,float),0,n-1)
    i0=np.floor(xs).astype(int); i1=np.minimum(i0+1,n-1); f=xs-i0
    return sig[i0]*(1-f)+sig[i1]*f
for k in IMGS:
    e=G['images'][k]; name='multi_v3_'+k
    rgb=np.array(Image.open(os.path.join(SRC,name+'.png')).convert('RGB'))
    ih,iw=rgb.shape[:2]
    g=cv2.cvtColor(rgb,cv2.COLOR_RGB2GRAY).astype(np.float32)
    gb=cv2.GaussianBlur(g,(3,3),0)
    gy=np.abs(cv2.Sobel(gb,cv2.CV_32F,0,1,3))
    rowi=g[:,int(iw*0.25):int(iw*0.75)].mean(axis=1)      # 逐行亮度
    rowsig=gy[:,int(iw*0.15):int(iw*0.85)].sum(axis=1)
    px,ox=e['pitch'][0],e['origin'][0]/4.0
    py,oy=e['pitch'][1],e['origin'][1]/4.0
    W,H=e['W'],e['H']
    o_c=(ih-H*py)/2.0
    # 战斗关卡数据（用该图第一个关卡）
    lid=e['levels'][0] if e['levels'] else None
    raw=None
    for v in GD.values():
        if v['id']==lid: raw=v; break
    voidp=None
    if raw:
        gg=raw['grid']; hh=raw['h']; ww=raw['w']
        VOID={'empty','hole'}
        voidp=np.array([sum(1 for x in range(ww) if gg[y][x][0] in VOID)/float(ww) for y in range(hh)])
    print('=== %s  居中oy=%.2f py=%.2f  void行比例=%s'%(k,o_c,py, None if voidp is None else np.round(voidp,2).tolist()))
    os_=np.arange(0,py,py/400.0)
    rows=[]
    for o in os_:
        ks=np.arange(0,H+1); L=o+ks*py; M=o+(ks[:-1]+0.5)*py
        Lm=L[(L>=0)&(L<=ih-1)]; Mm=M[(M>=0)&(M<=ih-1)]
        if len(Lm)<3 or len(Mm)<2: continue
        dark=float(sample(rowi,Mm).mean()-sample(rowi,Lm).mean())
        comb=float(sample(rowsig,Lm).mean()-sample(rowsig,Mm).mean())
        # 交叉校验：逐行亮度剖面按相位重采样到 H 个格心 → 与 void 比例相关（void 多 → 暗）
        cent=o+(np.arange(H)+0.5)*py
        ok=(cent>=0)&(cent<=ih-1)
        cc=None
        if voidp is not None and ok.sum()>=4 and voidp[ok].std()>1e-6:
            v=sample(rowi,cent[ok]); cc=float(np.corrcoef(v, -voidp[ok])[0,1])
        rows.append((o,dark,comb,cc))
    rows.sort(key=lambda t:-t[1])
    print('   按"暗缝判据"前5：')
    for o,d,c,cc in rows[:5]:
        print('      oy=%7.2f 偏移%+0.3f格 暗缝=%+6.2f comb=%7.0f voidCorr=%s'%(o,(o-o_c)/py,d,c,'-' if cc is None else round(cc,2)))
    rows2=sorted(rows,key=lambda t:-(t[3] if t[3] is not None else -9))
    if voidp is not None and voidp.std()>1e-6:
        print('   按"void 交叉校验"前5：')
        for o,d,c,cc in rows2[:5]:
            print('      oy=%7.2f 偏移%+0.3f格 voidCorr=%+0.2f 暗缝=%+6.2f comb=%7.0f'%(o,(o-o_c)/py,cc,d,c))
