# -*- coding: utf-8 -*-
"""官方地图缩略图 / HD 底图 —— 格阵配准（单应，8 参数）

官方 preview 是**透视俯视 3D 渲染**（近处格子明显大于远处），纯仿射格阵对不上，
所以用「地图四角在图像中的位置」8 个参数直接描述格坐标 → 图像像素的单应映射：

    (gx, gy) ∈ [0,W]×[0,H]  --H-->  图像像素

能量：所有格线上的图像梯度幅值均值（地砖缝隙 / 高台边缘都是梯度峰）。
优化：从仿射格阵多起点出发，做坐标式模式搜索（步长逐轮减半）。
"""
import numpy as np, cv2, os, json, sys

R = 'F:/DSHtemporary/促融共竞复刻'

# ---------------------------------------------------------------- 基础工具
def imread_u(p, flags=cv2.IMREAD_COLOR):
    return cv2.imdecode(np.fromfile(p, dtype=np.uint8), flags)

def imwrite_u(p, im):
    cv2.imencode(os.path.splitext(p)[1], im)[1].tofile(p)

def grad_mag(path, scale=1.0):
    im = imread_u(path)
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)
    if scale != 1.0:
        g = cv2.resize(g, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    g = cv2.GaussianBlur(g, (3, 3), 0)
    gx = np.abs(cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3))
    gy = np.abs(cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3))
    return im, np.maximum(gx, gy)

def bilinear(m, xs, ys):
    H, W = m.shape
    xs = np.clip(xs, 0, W - 1.001); ys = np.clip(ys, 0, H - 1.001)
    x0 = np.floor(xs).astype(np.int32); y0 = np.floor(ys).astype(np.int32)
    fx = xs - x0; fy = ys - y0
    return (m[y0, x0] * (1 - fx) * (1 - fy) + m[y0, x0 + 1] * fx * (1 - fy) +
            m[y0 + 1, x0] * (1 - fx) * fy + m[y0 + 1, x0 + 1] * fx * fy)

# ---------------------------------------------------------------- 单应
def homography_from_quad(quad, w, h):
    """quad = 地图四角图像坐标 [ (0,0), (W,0), (W,H), (0,H) ] → 3x3 单应"""
    src = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float64)
    dst = np.array(quad, np.float64)
    A = []; b = []
    for i in range(4):
        X, Y = src[i]; u, v = dst[i]
        A.append([X, Y, 1, 0, 0, 0, -u * X, -u * Y]); b.append(u)
        A.append([0, 0, 0, X, Y, 1, -v * X, -v * Y]); b.append(v)
    sol, *_ = np.linalg.lstsq(np.array(A), np.array(b), rcond=None)
    return np.array([[sol[0], sol[1], sol[2]], [sol[3], sol[4], sol[5]], [sol[6], sol[7], 1.0]])

def apply_h(Hm, gx, gy):
    Hm = np.asarray(Hm, np.float64).reshape(3, 3)
    d = Hm[2, 0] * gx + Hm[2, 1] * gy + Hm[2, 2]
    d = np.where(np.abs(d) < 1e-9, 1e-9, d)
    return ((Hm[0, 0] * gx + Hm[0, 1] * gy + Hm[0, 2]) / d,
            (Hm[1, 0] * gx + Hm[1, 1] * gy + Hm[1, 2]) / d)

# ---------------------------------------------------------------- 能量
def line_points(w, h, n_per_line):
    """返回 (gx, gy) 采样点：所有竖格线 + 所有横格线"""
    t = np.linspace(0, 1, n_per_line)
    gxs = []; gys = []
    for k in range(w + 1):
        gxs.append(np.full(n_per_line, float(k))); gys.append(t * h)
    for m in range(h + 1):
        gxs.append(t * w); gys.append(np.full(n_per_line, float(m)))
    return np.concatenate(gxs), np.concatenate(gys)

def energy(gm, quad, w, h, pts, area0=None):
    Hm = homography_from_quad(quad, w, h)
    xs, ys = apply_h(Hm, pts[0], pts[1])
    v = bilinear(gm, xs, ys)
    e = float(v.mean())
    if area0:
        # 面积先验：防止四边形塌缩到高纹理小区域
        q = np.array(quad)
        a = 0.5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))
        e -= abs(np.log(max(a, 1.0) / area0)) * 8.0
    return e

def pattern_search(gm, quad0, w, h, pts, steps, area0=None, rounds=8):
    quad = np.array(quad0, np.float64).copy()
    best = energy(gm, quad, w, h, pts, area0)
    step = steps
    for _ in range(rounds):
        improved = True
        while improved:
            improved = False
            for i in range(8):
                for s in (step, -step):
                    q = quad.copy(); q[i // 2, i % 2] += s
                    e = energy(gm, q, w, h, pts, area0)
                    if e > best:
                        best = e; quad = q; improved = True
        step *= 0.5
        if step < 0.25: break
    return best, quad

# ---------------------------------------------------------------- 仿射多起点
def comb_top(sig, n_lines, lo, hi, lim, topk=10):
    out = []
    for s in range(lo, hi + 1):
        span = (n_lines - 1) * s
        if span > lim - 1: continue
        omax = min(s - 1, lim - 1 - span)
        if omax < 0: continue
        idx = np.arange(n_lines) * s
        cand = np.arange(0, omax + 1)
        sc = sig[cand[:, None] + idx[None, :]].mean(axis=1)
        j = int(np.argmax(sc))
        out.append((float(sc[j]), int(s), int(cand[j])))
    out.sort(reverse=True)
    ded = []
    for e in out:
        if all(abs(e[1] - d[1]) > 2 or abs(e[2] - d[2]) > 3 for d in ded):
            ded.append(e)
        if len(ded) >= topk: break
    return ded

def register(path, w, h, verbose=False):
    im, gm = grad_mag(path, 1.0)
    IH, IW = gm.shape
    colsum = gm.sum(axis=0); rowsum = gm.sum(axis=1)
    cx = comb_top(colsum, w + 1, max(20, int(IW / w * 0.5)), int(IW / w * 1.02), IW, 6)
    cy = comb_top(rowsum, h + 1, max(20, int(IH / h * 0.5)), int(IH / h * 1.02), IH, 6)
    if verbose:
        print('affine x:', [(round(c[0]), c[1], c[2]) for c in cx])
        print('affine y:', [(round(c[0]), c[1], c[2]) for c in cy])
    pts_c = line_points(w, h, 28)
    _, gmc = grad_mag(path, 0.25)
    results = []
    for _, sx, ox in cx:
        for _, sy, oy in cy:
            q = np.array([[ox, oy], [ox + w * sx, oy], [ox + w * sx, oy + h * sy], [ox, oy + h * sy]], float)
            a0 = 0.5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))
            e, q = pattern_search(gmc, q / 4.0, w, h, pts_c, 6.0, a0 / 16.0, rounds=6)
            results.append((e, q * 4.0))
    results.sort(key=lambda r: -r[0])
    pts_f = line_points(w, h, 120)
    best = None
    for e0, q in results[:4]:
        a0 = 0.5 * abs(np.dot(q[:, 0], np.roll(q[:, 1], -1)) - np.dot(q[:, 1], np.roll(q[:, 0], -1)))
        e, q = pattern_search(gm, q, w, h, pts_f, 24.0, a0, rounds=9)
        if best is None or e > best[0]:
            best = (e, q)
    e, q = best
    # 角点越界修正：夹到图像内
    q = np.clip(q, [-0.25 * IW, -0.25 * IH], [1.25 * IW, 1.25 * IH])
    Hm = homography_from_quad(q, w, h)
    info = dict(file=os.path.basename(path), w=w, h=h, quad=q.round(2).tolist(),
                H=[round(float(x), 8) for x in Hm.reshape(-1)], energy=round(float(e), 3),
                IW=IW, IH=IH)
    return info, im, gm

def draw_overlay(im, info, out, npts=0):
    vis = im.copy()
    Hm = np.array(info['H']).reshape(3, 3)
    w, h = info['w'], info['h']
    for k in range(w + 1):
        t = np.linspace(0, h, 200)
        xs, ys = apply_h(Hm, np.full_like(t, float(k)), t)
        for i in range(len(t) - 1):
            cv2.line(vis, (int(xs[i]), int(ys[i])), (int(xs[i + 1]), int(ys[i + 1])), (0, 0, 255), 2)
    for m in range(h + 1):
        t = np.linspace(0, w, 200)
        xs, ys = apply_h(Hm, t, np.full_like(t, float(m)))
        for i in range(len(t) - 1):
            cv2.line(vis, (int(xs[i]), int(ys[i])), (int(xs[i + 1]), int(ys[i + 1])), (0, 255, 0), 2)
    imwrite_u(out, vis)
    return vis

if __name__ == '__main__':
    args = sys.argv[1:]
    p = R + '/游戏/assets/maps/hd/multi_v3_02-01.png'
    w, h = 12, 8
    if len(args) >= 3:
        p = R + '/游戏/assets/maps/hd/multi_v3_' + args[0] + '.png'; w = int(args[1]); h = int(args[2])
    info, im, gm = register(p, w, h, verbose=True)
    print(json.dumps(info))
    draw_overlay(im, info, R + '/_临时/_reg_try.png')
    cv2.imencode('.png', cv2.resize(imread_u(R + '/_临时/_reg_try.png'), None, fx=0.5, fy=0.5,
                                    interpolation=cv2.INTER_AREA))[1].tofile(R + '/_临时/_reg_try_small.png')
    print('ok')
