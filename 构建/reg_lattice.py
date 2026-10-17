# -*- coding: utf-8 -*-
"""官方地图缩略图 / HD 底图 —— 格阵配准（粗到细，4 参数：ox,oy,sx,sy）

思路：
  1) 灰度 → Sobel 梯度 → 列和 colsum(x) / 行和 rowsum(y)（地砖缝隙在梯度上有峰）。
  2) 已知关卡 W/H（格数），对 (s,o) 做梳状滤波：E(s,o) = mean_k signal[o + k*s]。
  3) 取 x/y 各前 K 个候选做联合打分，再用真实网格跨度做局部精修（±4px）。
  4) 逐条格线在 ±s/4 内找局部峰做最小二乘，输出残差（判断是否需要透视项）。
"""
import numpy as np, cv2, os, json, sys, math

R = 'F:/DSHtemporary/促融共竞复刻'

def imread_u(p, flags=cv2.IMREAD_COLOR):
    return cv2.imdecode(np.fromfile(p, dtype=np.uint8), flags)

def imwrite_u(p, im):
    ok, buf = cv2.imencode(os.path.splitext(p)[1], im)
    buf.tofile(p)

def gradients(path):
    im = imread_u(path)
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
    g = cv2.GaussianBlur(g, (3, 3), 0)
    gx = np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3))
    gy = np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3))
    return im, g, gx, gy

def comb_candidates(sig, n_lines, lo, hi, span_limit, topk=40):
    """sig: 1D 能量; n_lines: 格线数 = 格数+1 ; 返回 [(score,s,o), ...]"""
    L = len(sig)
    out = []
    ss = np.arange(lo, hi + 1)
    lim = span_limit - 1
    for s in ss:
        span = (n_lines - 1) * s
        if span > lim:               # 整张地图必须装得下
            continue
        o_max = lim - span
        # 向量化：每个 o 在 [0, min(s, o_max+1))
        omax = min(s - 1, o_max)
        if omax < 0:
            continue
        idx = np.arange(n_lines) * s
        cand = np.arange(0, omax + 1)
        M = sig[cand[:, None] + idx[None, :]]
        sc = M.mean(axis=1)
        j = int(np.argmax(sc))
        out.append((float(sc[j]), int(s), int(cand[j])))
    out.sort(reverse=True)
    # 去重：s 差别 <2 且 o 差别 <2 的合并
    ded = []
    for e in out:
        if all(abs(e[1] - d[1]) > 1 or abs(e[2] - d[2]) > 2 for d in ded):
            ded.append(e)
        if len(ded) >= topk:
            break
    return ded

def joint_score(gx, gy, sx, ox, sy, oy, w, h):
    """联合打分：网格线上（限定在整块地图跨度内）的平均梯度"""
    x0, x1 = int(round(ox)), int(round(ox + w * sx))
    y0, y1 = int(round(oy)), int(round(oy + h * sy))
    H, W = gx.shape
    x0 = max(0, x0); x1 = min(W - 1, x1); y0 = max(0, y0); y1 = min(H - 1, y1)
    if x1 <= x0 or y1 <= y0:
        return -1.0
    xs = np.clip(np.round(ox + sx * np.arange(w + 1)).astype(int), x0, x1)
    ys = np.clip(np.round(oy + sy * np.arange(h + 1)).astype(int), y0, y1)
    band = gy[y0:y1 + 1, :]
    ev = band[:, xs].mean()
    band2 = gx[:, x0:x1 + 1]
    eh = band2[ys, :].mean()
    return float(ev + eh)

def refine(gx, gy, sx, ox, sy, oy, w, h, rng=5):
    best = (joint_score(gx, gy, sx, ox, sy, oy, w, h), sx, ox, sy, oy)
    for _ in range(3):
        sc0, sx0, ox0, sy0, oy0 = best
        for dsx in np.arange(-rng, rng + 0.5, 0.5):
            for dox in np.arange(-rng, rng + 0.5, 0.5):
                for dsy in np.arange(-rng, rng + 0.5, 0.5):
                    for doy in np.arange(-rng, rng + 0.5, 0.5):
                        cand = (sx0 + dsx, ox0 + dox, sy0 + dsy, oy0 + doy)
                        if cand[0] < 10 or cand[2] < 10: continue
                        s = joint_score(gx, gy, cand[0], cand[1], cand[2], cand[3], w, h)
                        if s > best[0]: best = (s, cand[0], cand[1], cand[2], cand[3])
    return best

def line_residual(sig, s, o, n_lines, win):
    """逐条格线找局部峰 → 线性拟合 → 残差 std（判断纯格阵是否够用）"""
    pos = []
    for k in range(n_lines):
        c = o + s * k
        a = max(0, int(c - win)); b = min(len(sig), int(c + win + 1))
        if b - a < 3: continue
        seg = sig[a:b]
        # 抛物线插值取亚像素峰
        j = int(np.argmax(seg))
        if 0 < j < len(seg) - 1:
            y0, y1, y2 = seg[j - 1], seg[j], seg[j + 1]
            d = (y0 - y2) / (2 * (y0 - 2 * y1 + y2)) if (y0 - 2 * y1 + y2) != 0 else 0
            pos.append((k, a + j + d))
        else:
            pos.append((k, a + j))
    if len(pos) < 4: return s, o, 999.0
    ks = np.array([p[0] for p in pos], float); ps = np.array([p[1] for p in pos], float)
    A = np.stack([ks, np.ones_like(ks)], 1)
    sol, *_ = np.linalg.lstsq(A, ps, rcond=None)
    res = ps - A @ sol
    return float(sol[0]), float(sol[1]), float(res.std())

def register(path, w, h, verbose=False):
    im, g, gx, gy = gradients(path)
    H, W = g.shape
    colsum = gx.sum(axis=0); rowsum = gy.sum(axis=1)
    # 逐格跨度粗估：图像边长 / 格数 * 1.6 ~ 0.95 倍
    lo_x = max(20, int(W / w * 0.55)); hi_x = int(W / w * 1.05)
    lo_y = max(20, int(H / h * 0.55)); hi_y = int(H / h * 1.05)
    cx = comb_candidates(colsum, w + 1, lo_x, hi_x, W)
    cy = comb_candidates(rowsum, h + 1, lo_y, hi_y, H)
    if not cx or not cy: return None
    best = None
    for _, sx, ox in cx[:12]:
        for _, sy, oy in cy[:12]:
            s = joint_score(gx, gy, sx, ox, sy, oy, w, h)
            if best is None or s > best[0]:
                best = (s, float(sx), float(ox), float(sy), float(oy))
    sc, sx, ox, sy, oy = refine(gx, gy, best[1], best[2], best[3], best[4], w, h, 5)
    sc, sx, ox, sy, oy = refine(gx, gy, sx, ox, sy, oy, w, h, 1.5)
    # 残差
    sx2, ox2, rx = line_residual(colsum, sx, ox, w + 1, max(3, int(sx * 0.25)))
    sy2, oy2, ry = line_residual(rowsum, sy, oy, h + 1, max(3, int(sy * 0.25)))
    info = dict(file=os.path.basename(path), w=w, h=h, ox=ox, oy=oy, sx=sx, sy=sy,
                score=sc, res_x=rx, res_y=ry, sx_ls=sx2, ox_ls=ox2, sy_ls=sy2, oy_ls=oy2,
                W=W, H=H)
    if verbose:
        print(json.dumps(info, ensure_ascii=False))
        print('x cands', [(round(c[0]), c[1], c[2]) for c in cx[:8]])
        print('y cands', [(round(c[0]), c[1], c[2]) for c in cy[:8]])
    return info, (im, gx, gy)

def draw_overlay(im, info, out, lv=None):
    vis = im.copy()
    ox, oy, sx, sy, w, h = info['ox'], info['oy'], info['sx'], info['sy'], info['w'], info['h']
    for k in range(w + 1):
        x = int(round(ox + sx * k)); cv2.line(vis, (x, 0), (x, vis.shape[0] - 1), (0, 0, 255), 2)
    for k in range(h + 1):
        y = int(round(oy + sy * k)); cv2.line(vis, (0, y), (vis.shape[1] - 1, y), (0, 255, 0), 2)
    # 每格中心点
    for j in range(h):
        for i in range(w):
            c = (int(round(ox + sx * (i + .5))), int(round(oy + sy * (j + .5))))
            cv2.circle(vis, c, 4, (255, 0, 255), -1)
    imwrite_u(out, vis)

if __name__ == '__main__':
    info, _ = register(R + '/游戏/assets/maps/hd/multi_v3_02-01.png', 12, 8, verbose=True)
    im = imread_u(R + '/游戏/assets/maps/hd/multi_v3_02-01.png')
    draw_overlay(im, info, R + '/_临时/_reg_ig1.png')
    print('overlay written')
