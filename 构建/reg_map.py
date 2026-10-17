# -*- coding: utf-8 -*-
"""官方地图缩略图 → 格阵配准（输出 游戏/assets/maps/grid.json）

模型：仿射格阵  (gx,gy) → 图像像素  u = ox + sx*gx,  v = oy + sy*gy
      （官方 preview 是近似俯视的 3D 渲染；先按 2x2 仿射粗配，再用 seam 能量精修 + 单应微调）

目标函数（两项）：
  A) 分类可分性：同 tileKey 的格子在图上应长得像，不同 tileKey 应明显不同 → SB/SW
  B) 缝隙能量  ：格线应压在图像梯度/暗缝上
约束：四边形必须落在图内、面积占比 ≥45%、重心接近图心（排除退化解）。
"""
import numpy as np, cv2, os, json, sys, math
R = 'F:/DSHtemporary/促融共竞复刻'

def imread_u(p, flags=cv2.IMREAD_COLOR):
    return cv2.imdecode(np.fromfile(p, dtype=np.uint8), flags)
def imwrite_u(p, im):
    cv2.imencode(os.path.splitext(p)[1], im)[1].tofile(p)

# ---------------------------------------------------------------- 目标
K = 14
def feats(img, sx, sy, ox, oy, w, h):
    src = np.array([[ox,oy],[ox+w*sx,oy],[ox+w*sx,oy+h*sy],[ox,oy+h*sy]], np.float32)
    dst = np.array([[0,0],[w*K,0],[w*K,h*K],[0,h*K]], np.float32)
    M = cv2.getPerspectiveTransform(dst, src)
    rect = cv2.warpPerspective(img, M, (w*K, h*K), flags=cv2.INTER_LINEAR)
    a=int(K*0.25); b=int(K*0.75)
    return rect.reshape(h,K,w,K,3)[:,a:b,:,a:b,:].reshape(h*w,-1,3).astype(np.float32).mean(axis=1)

def sep_score(F, inv, ncls):
    gm = F.mean(axis=0); SB=0.0; SW=0.0
    for c in range(ncls):
        m = (inv==c)
        if not m.any(): continue
        mu = F[m].mean(axis=0)
        SB += m.sum()*float(((mu-gm)**2).sum())
        SW += float(((F[m]-mu)**2).sum())
    return SB/(SW/len(F)+6.0)

def seam_score(gm_map, sx, sy, ox, oy, w, h):
    """格线采样：在 ±0.14 格内取最大响应（容忍几像素误差）"""
    H,W = gm_map.shape
    tot=0.0; n=0
    for k in range(w+1):
        x = ox + sx*k
        xs = np.clip(np.round(x + np.arange(-2,3)).astype(int), 0, W-1)
        ys = np.clip(np.arange(0, H), 0, H-1)
        col = gm_map[np.ix_(ys, xs)].max(axis=1)
        tot += col.mean(); n+=1
    for m in range(h+1):
        y = oy + sy*m
        ys = np.clip(np.round(y + np.arange(-2,3)).astype(int), 0, H-1)
        xs = np.clip(np.arange(0, W), 0, W-1)
        row = gm_map[np.ix_(ys, xs)].max(axis=0)
        tot += row.mean(); n+=1
    return tot/n

def make_feature(img):
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    gb = cv2.GaussianBlur(g,(3,3),0)
    gx = np.abs(cv2.Sobel(gb, cv2.CV_32F,1,0,ksize=3))
    gy = np.abs(cv2.Sobel(gb, cv2.CV_32F,0,1,ksize=3))
    f = np.maximum(gx,gy)
    return np.minimum(f, np.percentile(f, 97))

def search(img, w, h, coarse=True):
    H_,W_ = img.shape[:2]
    gm = make_feature(img)
    imgA = W_*H_
    best=[]
    step = 2.0 if coarse else 1.0
    off  = 8  if coarse else 4
    for sx in np.arange(30, 72, step):
        if w*sx > W_: break
        for sy in np.arange(20, 56, step):
            if h*sy > H_: break
            if w*sx*h*sy < 0.45*imgA: continue
            cx0 = (W_-w*sx)/2.0; cy0 = (H_-h*sy)/2.0
            for ox in np.arange(max(0,cx0-off), min(W_-w*sx, cx0+off)+0.1, step*2):
                for oy in np.arange(max(0,cy0-off), min(H_-h*sy, cy0+off)+0.1, step*2):
                    best.append((sx,sy,ox,oy))
    return best

def evaluate(img, gm, w, h, inv, ncls, cands, use_seam=True):
    out=[]
    for sx,sy,ox,oy in cands:
        F = feats(img, sx, sy, ox, oy, w, h)
        s = sep_score(F, inv, ncls)
        if use_seam:
            s = s * (1.0 + 0.002*seam_score(gm, sx, sy, ox, oy, w, h))
        out.append((s, sx, sy, ox, oy))
    out.sort(reverse=True)
    return out

def register(fname, code, lv, verbose=True):
    g = lv['grid']; h=len(g); w=len(g[0])
    cls = np.array([g[y][x][0] for y in range(h) for x in range(w)])
    u, inv = np.unique(cls, return_inverse=True)
    img = imread_u(R+'/游戏/assets/ui/multi/'+fname).astype(np.float32)
    img = cv2.GaussianBlur(img,(0,0),0.7)
    gm = make_feature(img)
    c1 = search(img, w, h, True)
    r1 = evaluate(img, gm, w, h, inv, len(u), c1)[:6]
    c2=[]
    for _,sx,sy,ox,oy in r1:
        for dsx in np.arange(-2,2.5,1.0):
            for dsy in np.arange(-2,2.5,1.0):
                for dox in np.arange(-4,4.5,2.0):
                    for doy in np.arange(-4,4.5,2.0):
                        c2.append((sx+dsx, sy+dsy, ox+dox, oy+doy))
    r2 = evaluate(img, gm, w, h, inv, len(u), c2)[:1]
    s,sx,sy,ox,oy = r2[0]
    if verbose:
        print('  %s -> sx=%.1f sy=%.1f ox=%.1f oy=%.1f  score=%.3f'%(fname,sx,sy,ox,oy,s))
    return dict(file=fname, sx=float(sx), sy=float(sy), ox=float(ox), oy=float(oy),
                w=w, h=h, score=float(s))

if __name__ == '__main__':
    LV = json.load(open(R+'/_临时/levels_dump.json','r',encoding='utf-8'))
    META = json.load(open(R+'/_临时/meta_dump.json','r',encoding='utf-8'))
    tests = [('multi_v3_01-01_preview.png','act1multi_01'),
             ('multi_v3_02-01_preview.png','act2multi_01'),
             ('multi_v3_02-rm02_preview.png','act2multi_rm02'),
             ('multi_v3_01-tr01_preview.png','act1multi_tr01')]
    for f,c in tests:
        lv = [x for x in LV if x['id']==c][0]
        register(f, c, lv)
