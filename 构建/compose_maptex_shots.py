
# -*- coding: utf-8 -*-
"""把战场贴图渲染结果与官方缩略图并排合成 → 文档/shots/map_tex_*.png"""
import os, json, re
import numpy as np, cv2
from PIL import Image
BASE=r'F:\DSHtemporary\促融共竞复刻'
SHOT=os.path.join(BASE,'文档','shots'); WORK=os.path.join(SHOT,'_work')
SRC=os.path.join(WORK,'orig'); BAT=os.path.join(WORK,'mapshot')
G=json.load(open(os.path.join(BASE,'游戏','assets','maps','grid.json'),encoding='utf-8'))
def loadjs(p):
    s=open(p,encoding='utf-8').read(); i=s.index('['); j=s.index('];',i); return json.loads(s[i:j+1])
M={m['id']:m for m in loadjs(os.path.join(BASE,'游戏','data','levels-meta.js'))}
IMGS=set(os.path.basename(p)[:-4] for p in __import__('glob').glob(os.path.join(SRC,'multi_v3_*.png')))
def image_of(code, mid):
    mm=re.match(r'^act(\d)multi_(.+)$',code or '')
    if not mm: return None
    season='02' if mm.group(1)=='2' else '01'; suf=mm.group(2); cands=[suf]
    if suf.startswith('ex-'): cands.append(suf[3:])
    elif suf.startswith('ex'): cands.append(suf[2:])
    if suf.startswith('raft_tr'):
        mt=re.match(r'^IG-TR-(\d+)$',mid or '')
        if mt: cands.append('tr0'+mt.group(1))
    if suf.startswith('raft_'): cands.append('raft')
    if suf.startswith('fortress-ex-'): cands.append(suf.replace('fortress-ex-','fortress-'))
    if 'football' in suf: cands.append('football')
    for c in cands:
        k='multi_v3_%s-%s'%(season,c)
        if k in IMGS: return k
    return None

pairs=[]
BAT2=os.path.join(WORK,'mapshot2')
files=[]
for d in (BAT,BAT2):
    if os.path.isdir(d):
        files += [os.path.join(d,f) for f in sorted(os.listdir(d)) if f.startswith('battle_')]
for bp in files:
    f=os.path.basename(bp)
    if not f.startswith('battle_'): continue
    lid=f[len('battle_'):-4]
    m=M.get(lid); 
    if not m: continue
    img=image_of(m['code'], lid)
    pairs.append((lid, m, img, bp))
rows=[]
for lid,m,img,bp in pairs:
    b=np.array(Image.open(bp).convert('RGB'))
    # 战场区域：顶部 128 + 底部 210 是 HUD，取中间
    H,W=b.shape[:2]
    field=b[128:H-210, 20:W-20]
    if img:
        o=np.array(Image.open(os.path.join(SRC,img+'.png')).convert('RGB'))
        ow=field.shape[1]
        oh=int(o.shape[0]*ow/o.shape[1])
        o=cv2.resize(o,(ow,oh),interpolation=cv2.INTER_AREA)
    else:
        o=np.zeros((80,field.shape[1],3),np.uint8)
    pad=8
    gap=np.full((pad,field.shape[1],3),40,np.uint8)
    canvas=np.vstack([field,gap,o])
    lab=np.full((30,field.shape[1],3),20,np.uint8)
    cv2.putText(lab,('%s / %s   %s'%(lid,m['code'],img or '-')).encode('ascii','ignore').decode(),(6,21),cv2.FONT_HERSHEY_SIMPLEX,0.55,(255,255,255),1)
    canvas=np.vstack([lab,canvas])
    Image.fromarray(canvas).save(os.path.join(SHOT,'map_tex_%s.png'%lid))
    print('map_tex_%s.png  %s  field=%dx%d'%(lid,img,field.shape[1],field.shape[0]))
