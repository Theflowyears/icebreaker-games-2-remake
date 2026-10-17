
# -*- coding: utf-8 -*-
"""促融共竞 · 战场地面贴图格阵配准  (构建/reg_grid.py)  —— 最终版

产物
  游戏/assets/maps/grid.json                （每关卡 + 每张图 的贴图/原点/格向量/W×H/残差）
  文档/shots/map_grid_ov_<图>.png            （格阵叠回官方缩略图的目视核对图）

模型   u = ox + gx*px ,  v = oy + gy*py      （缩略图像素；HD 贴图 = 4×）

方法（经 52 张实测选定）
 1. 结构张量主方向：52/52 张落在 0°/90°（相干度 0.41~0.72）→ 格阵轴对齐，用 4 参数仿射即可。
 2. 格距 px/py：逐行（逐列）归一化自相关的局部极大（= 连通域尺寸统计），
    再用 |W*px - 图宽| 作为"官方预览把 W×H 格阵铺满画幅"的相容性罚项挑选基频，
    以排除 2p/3p 谐波解。
 3. 相位 ox/oy：以"格阵在画幅内居中"为初值，在 ±p/2 内做梳状对比度
    contrast = mean(梯度@格线) - mean(梯度@格心) 的局部搜索；记录的 (o-o0)/p 即
    "居中假设的残差"，越小说明该图的格距/格数解释越可信。
 4. 逐条格线吸附到 ±p/4 内最近的实测梯度极大 → 残差 std / max（单位：格）。
 5. 障碍漂航（40×40 全海面 + 12 格甲板）另走"甲板对齐"：用甲板(road)格在网格里的
    外接框去对齐图里木质甲板的外接框。
"""
import os, sys, json, glob, re, math, collections
import numpy as np, cv2
from PIL import Image

BASE = r'F:\DSHtemporary\促融共竞复刻'
SRC  = os.path.join(BASE, '文档', 'shots', '_work', 'orig')
OUTD = os.path.join(BASE, '文档', 'shots', '_work', 'grid')
SHOT = os.path.join(BASE, '文档', 'shots')
GAME = os.path.join(BASE, '游戏')
os.makedirs(OUTD, exist_ok=True)

def loadjs(p):
    s = open(p, encoding='utf-8').read()
    i = s.index('['); j = s.index('];', i)
    return json.loads(s[i:j+1])

META = loadjs(os.path.join(GAME, 'data', 'levels-meta.js'))
GD   = {l['id']: l for l in loadjs(os.path.join(GAME, 'data', 'gd-levels.js'))}
RAFT = {l['id']: l for l in loadjs(os.path.join(GAME, 'data', 'gd-raft.js'))}
IMGS = sorted(os.path.basename(p)[:-4] for p in glob.glob(os.path.join(SRC, 'multi_v3_*.png')))
IMGSET = set(IMGS)

def image_of(code, mid):
    m = re.match(r'^act(\d)multi_(.+)$', code or '')
    if not m: return None
    season = '02' if m.group(1) == '2' else '01'
    suf = m.group(2); cands = [suf]
    if suf.startswith('rm-ex'): cands.append('rm' + suf[5:])
    elif suf.startswith('fortress-ex-'): cands.append('fortress-' + suf[11:])
    elif suf.startswith('ex-'): cands.append(suf[3:])
    elif suf.startswith('ex'): cands.append(suf[2:])
    if suf.startswith('raft_tr'):
        mt = re.match(r'^IG-TR-(\d+)$', mid or '')
        if mt: cands.append('tr0' + mt.group(1))
    if suf.startswith('raft_'):
        if 'hard' in suf: cands.append('hard-raft')
        cands.append('raft')
    if suf.startswith('fortress-ex-'): cands.append(suf.replace('fortress-ex-', 'fortress-'))
    if 'football' in suf: cands.append('football')
    for c in cands:
        k = 'multi_v3_%s-%s' % (season, c)
        if k in IMGSET: return k
    return None

def raw_of(code):
    r = GD.get(code) or GD.get(code.replace('-', '_'))
    if r: return r
    r = RAFT.get(code) or RAFT.get(code.replace('-', '_'))
    if r: return r
    # 障碍漂航分段：官方 gd-raft 只给 4 个基础段，按名字归并
    if 'raft' in code:
        key = ('act2multi_raft_tr_basic' if 'raft_tr' in code else
               'act2multi_raft_hard_basic' if 'hard' in code else
               'act2multi_raft_ex_basic' if '_ex' in code or 'ex_' in code or 'ex-' in code else
               'act2multi_raft_normal_basic')
        return RAFT.get(key)
    return None

LEVELS = []
for m in META:
    code = m.get('code') or ''
    raw = raw_of(code)
    LEVELS.append(dict(id=m['id'], code=code, image=image_of(code, m.get('id')),
                       W=(raw['w'] if raw else None), H=(raw['h'] if raw else None),
                       rawid=(raw['id'] if raw else None)))

# ------------------------------------------------------------------ 基础工具
def profiles(rgb):
    g = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    g = cv2.GaussianBlur(g, (3, 3), 0)
    return (np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3)),
            np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)))

def rowac(d, axis, lo=9, hi=110):
    H, W = d.shape
    lines = ([d[y] for y in range(int(H * 0.12), int(H * 0.88))] if axis == 'x'
             else [d[:, x] for x in range(int(W * 0.12), int(W * 0.88))])
    acc = np.zeros(hi + 2); cnt = 0
    for ln in lines:
        s = ln - ln.mean()
        if s.std() < 1e-3: continue
        cnt += 1
        for lag in range(lo, hi + 1):
            a = s[:-lag]; b = s[lag:]
            acc[lag] += float((a * b).sum() / math.sqrt((a * a).sum() * (b * b).sum() + 1e-9))
    acc /= max(cnt, 1)
    pk = [(l, float(acc[l])) for l in range(lo + 1, hi) if acc[l] > acc[l - 1] and acc[l] >= acc[l + 1]]
    pk.sort(key=lambda t: -t[1])
    return pk

def pick_pitch(peaks, ncell, imgsize, ref=None, lo=9.0, hi=140.0):
    """基频 = max( 自相关强度 × 铺满相容性 )；ref 给定时（另一个轴已定）再夹一个方砖先验。
       约束：0.42 <= ncell*p/imgsize <= 1.85  （格阵大致铺满画幅）"""
    if not peaks: return (ref if ref else imgsize / ncell * 0.92), 0.0
    lo_r = 0.42 * imgsize / ncell
    hi_r = 1.85 * imgsize / ncell
    best = None
    for l, v in peaks[:10]:
        if v <= 0: continue
        if not (lo <= l <= hi): continue
        if not (lo_r <= l <= hi_r): continue
        if ref is not None and not (0.58 * ref <= l <= 1.62 * ref): continue
        ratio = abs(ncell * l - imgsize) / float(imgsize)
        s = v / (1.0 + 2.0 * ratio * ratio)
        if best is None or s > best[0]: best = (s, float(l))
    if best is None:
        return (ref if ref else imgsize / ncell * 0.92), 0.0
    return best[1], best[0]

def sample(sig, xs):
    n = len(sig); xs = np.clip(np.asarray(xs, float), 0, n - 1)
    i0 = np.floor(xs).astype(int); i1 = np.minimum(i0 + 1, n - 1); f = xs - i0
    return sig[i0] * (1 - f) + sig[i1] * f

def contrast_rect(sig, p, o, ncell):
    n = len(sig); ks = np.arange(0, ncell + 1)
    L = o + ks * p; M = o + (ks[:-1] + 0.5) * p
    L = L[(L >= 0) & (L <= n - 1)]; M = M[(M >= 0) & (M <= n - 1)]
    if len(L) < 3 or len(M) < 2: return -1e9
    return float(sample(sig, L).mean() - sample(sig, M).mean())

def fit_phase(sig, p, ncell, imgsize):
    o0 = imgsize / 2.0 - ncell * p / 2.0
    best = (-1e9, o0)
    for o in np.arange(o0 - p * 0.5, o0 + p * 0.5 + 1e-9, max(0.05, p / 120.0)):
        c = contrast_rect(sig, p, o, ncell)
        if c > best[0]: best = (c, float(o))
    return best[1], (best[1] - o0) / p, best[0]

def residuals(sig, p, o, ncell):
    n = len(sig)
    s = cv2.GaussianBlur(sig.reshape(1, -1), (0, 0), 1.0).ravel()
    res = []
    for k in range(ncell + 1):
        x = o + k * p
        if x < 2 or x > n - 3: continue
        a = int(max(0, x - p / 4)); b = int(min(n, x + p / 4 + 1))
        j = a + int(np.argmax(s[a:b]))
        res.append((j - x) / p)
    if not res: return None
    r = np.array(res)
    return dict(n=len(r), std=round(float(r.std()), 4), max=round(float(np.abs(r).max()), 4))

# ------------------------------------------------------------------ 逐图配准
def register_image(name, W, H):
    rgb = np.array(Image.open(os.path.join(SRC, name + '.png')).convert('RGB'))
    ih, iw = rgb.shape[:2]
    gx, gy = profiles(rgb)
    pkx = rowac(gx, 'x'); pky = rowac(gy, 'y')
    colsig = gx[int(ih * 0.15):int(ih * 0.85), :].sum(axis=0)
    rowsig = gy[:, int(iw * 0.15):int(iw * 0.85)].sum(axis=1)
    px, sx = pick_pitch(pkx, W, iw)
    py, sy = pick_pitch(pky, H, ih, ref=px)
    if py <= 0: py = px
    ox, dx, cx = fit_phase(colsig, px, W, iw)
    oy, dy, cy = fit_phase(rowsig, py, H, ih)
    return dict(iw=iw, ih=ih, px=px, py=py, ox=ox, oy=oy, dx=dx, dy=dy,
                score=[round(sx, 4), round(sy, 4)], contrast=[round(cx, 1), round(cy, 1)],
                res_x=residuals(colsig, px, ox, W), res_y=residuals(rowsig, py, oy, H),
                ac_x=[(l, round(v, 3)) for l, v in pkx[:4]],
                ac_y=[(l, round(v, 3)) for l, v in pky[:4]])

def deck_register(name, W, H, deck_cells):
    """障碍漂航：40×40 海面，唯一结构是甲板 → 用甲板外接框对齐"""
    rgb = np.array(Image.open(os.path.join(SRC, name + '.png')).convert('RGB'))
    ih, iw = rgb.shape[:2]
    r = rgb[:, :, 0].astype(int); g = rgb[:, :, 1].astype(int); b = rgb[:, :, 2].astype(int)
    wood = ((r > 110) & (r > b + 25) & (g > 80) & (r >= g)).astype(np.uint8)
    wood = cv2.morphologyEx(wood, cv2.MORPH_CLOSE, np.ones((13, 13), np.uint8))
    wood = cv2.morphologyEx(wood, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
    nlab, lab, st, _ = cv2.connectedComponentsWithStats(wood, 8)
    if nlab <= 1:
        return register_image(name, W, H)
    k = 1 + int(np.argmax(st[1:, 4]))
    x0, y0, bw, bh = int(st[k, 0]), int(st[k, 1]), int(st[k, 2]), int(st[k, 3])
    if bw < 40 or bh < 30:
        return register_image(name, W, H)
    x1, y1 = x0 + bw, y0 + bh
    dxs = [c[0] for c in deck_cells]; dys = [c[1] for c in deck_cells]
    gx0, gx1, gy0, gy1 = min(dxs), max(dxs) + 1, min(dys), max(dys) + 1
    px = (x1 - x0) / float(gx1 - gx0); py = (y1 - y0) / float(gy1 - gy0)
    ox = x0 - gx0 * px; oy = y0 - gy0 * py
    colsig = np.abs(cv2.Sobel(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32), cv2.CV_32F, 1, 0, 3))[int(ih*0.15):int(ih*0.85), :].sum(axis=0)
    rowsig = np.abs(cv2.Sobel(cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32), cv2.CV_32F, 0, 1, 3))[:, int(iw*0.15):int(iw*0.85)].sum(axis=1)
    return dict(iw=iw, ih=ih, px=px, py=py, ox=ox, oy=oy, dx=0.0, dy=0.0,
                score=[0, 0], contrast=[0, 0],
                res_x=residuals(colsig, px, ox, W), res_y=residuals(rowsig, py, oy, H),
                ac_x=[], ac_y=[], mode='deck')

# ------------------------------------------------------------------ 主流程
if __name__ == '__main__':
    # 每张图的使用者（同图多关卡时取第一个；残差按该关卡的 W/H 计）
    use = {}
    for L in LEVELS:
        if L['image'] and L['W']:
            use.setdefault(L['image'], []).append(L)
    deckcells = None
    res = {}
    for name in IMGS:
        ls = use.get(name, [])
        if ls and ls[0]['W'] == 40 and ls[0]['H'] == 40:
            if deckcells is None:
                g0 = raw_of(ls[0]['code'])['grid']
                deckcells = [(x, y) for y in range(40) for x in range(40) if g0[y][x][0] == 'road']
            W = H = 40
            g = deck_register(name, W, H, deckcells)
        else:
            W = ls[0]['W'] if ls else 12
            H = ls[0]['H'] if ls else 8
            g = register_image(name, W, H)
        g['W'] = W; g['H'] = H
        g['levels'] = [l['id'] for l in ls]
        res[name] = g
        rx = g['res_x'] or {}; ry = g['res_y'] or {}
        print('%-30s %-14s %2dx%-2d p=(%6.2f,%6.2f) o=(%7.2f,%7.2f) 居中残差=(%6.3f,%6.3f)格  格线残差 x=%s y=%s  尺寸 %dx%d / %dx%d' % (
            name, ','.join(g['levels']) or '-', W, H, g['px'], g['py'], g['ox'], g['oy'], g['dx'], g['dy'],
            (str(rx.get('std')) + '/' + str(rx.get('max'))) if rx else '-',
            (str(ry.get('std')) + '/' + str(ry.get('max'))) if ry else '-',
            round(W * g['px']), round(H * g['py']), g['iw'], g['ih']))
    json.dump(res, open(os.path.join(OUTD, 'reg_grid_raw.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

    # ---- 目视核对图（格阵叠回官方缩略图） ----
    tiles = []
    for name in IMGS:
        g = res[name]
        rgb = np.array(Image.open(os.path.join(SRC, name + '.png')).convert('RGB'))
        vis = rgb.copy(); h, w = vis.shape[:2]
        px, ox, py, oy, W, H = g['px'], g['ox'], g['py'], g['oy'], g['W'], g['H']
        for k in range(-3, int(w / px) + 6):
            x = ox + k * px
            if 0 <= x < w:
                cv2.line(vis, (int(round(x)), 0), (int(round(x)), h - 1),
                         (255, 0, 255) if 0 <= k <= W else (110, 0, 110), 1)
        for k in range(-3, int(h / py) + 6):
            y = oy + k * py
            if 0 <= y < h:
                cv2.line(vis, (0, int(round(y))), (w - 1, int(round(y))),
                         (0, 255, 0) if 0 <= k <= H else (0, 110, 0), 1)
        for j in range(H):
            for i in range(W):
                x = ox + (i + .5) * px; y = oy + (j + .5) * py
                if 0 <= x < w and 0 <= y < h:
                    cv2.circle(vis, (int(round(x)), int(round(y))), 2, (0, 210, 255), -1)
        Image.fromarray(vis).save(os.path.join(SHOT, 'map_grid_ov_' + name.replace('multi_v3_', '') + '.png'))
        s = cv2.resize(vis, (456, 256))
        cv2.putText(s, name.replace('multi_v3_', ''), (4, 14), cv2.FONT_HERSHEY_SIMPLEX, 0.42, (255, 255, 255), 1)
        tiles.append(s)
    cols = 4; rows = (len(tiles) + cols - 1) // cols
    canvas = np.zeros((rows * 256, cols * 456, 3), np.uint8)
    for i, t in enumerate(tiles):
        r, c = divmod(i, cols)
        canvas[r * 256:(r + 1) * 256, c * 456:(c + 1) * 456] = t
    Image.fromarray(canvas).save(os.path.join(OUTD, 'montage_grid_ov.png'))
    print('saved overlay montage', canvas.shape)

    # ---- grid.json ----
    S = 4
    out = dict(version=1,
               generated='构建/reg_grid.py',
               method=('轴对齐仿射 u=ox+gx*px, v=oy+gy*py；px/py 由逐行(逐列)归一化自相关的基频给出，'
                       '并用 |n*p/img| 铺满相容性排除谐波；相位以"格阵居中"为初值、在 ±p/2 内按'
                       '梳状对比度(梯度@格线 − 梯度@格心)精调；残差为逐条格线吸附到 ±p/4 内最近梯度极大的 std/max（单位：格）'),
               coord='texture pixels (origin/e1/e2 均为 HD 贴图像素；preview 像素 = 该值 / texScale)',
               texScale=S,
               images={}, levels={})
    for name in IMGS:
        g = res[name]
        key = name.replace('multi_v3_', '')
        e = dict(key=key,
                 preview='assets/ui/multi/%s_preview.png' % name,
                 texture='assets/maps/hd/%s.png' % name,
                 W=g['W'], H=g['H'], pitch=[g['px'], g['py']],
                 origin=[g['ox'] * S, g['oy'] * S],
                 e1=[g['px'] * S, 0.0], e2=[0.0, g['py'] * S],
                 centerResidual=[round(g['dx'], 4), round(g['dy'], 4)],
                 residual=dict(x=g['res_x'], y=g['res_y']),
                 ac=dict(x=g['ac_x'], y=g['ac_y']),
                 levels=g['levels'])
        out['images'][key] = e
    for L in LEVELS:
        if not (L['image'] and L['W']):
            continue
        g = res[L['image']]; key = L['image'].replace('multi_v3_', '')
        out['levels'][L['code']] = dict(
            id=L['id'], code=L['code'], raw=L['rawid'], image=key,
            texture='assets/maps/hd/%s.png' % L['image'],
            W=L['W'], H=L['H'],
            origin=[g['ox'] * S, g['oy'] * S],
            e1=[g['px'] * S, 0.0], e2=[0.0, g['py'] * S],
            residual=dict(x=g['res_x'], y=g['res_y']),
            centerResidual=[round(g['dx'], 4), round(g['dy'], 4)])
    dst = os.path.join(GAME, 'assets', 'maps', 'grid.json')
    json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('WROTE', dst, ' images=%d levels=%d' % (len(out['images']), len(out['levels'])))
