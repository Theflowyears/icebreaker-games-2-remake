
# -*- coding: utf-8 -*-
"""由 reg_grid_raw.json 落盘 游戏/assets/maps/grid.json（含可用性判定）"""
import os, json, re
BASE=r'F:\DSHtemporary\促融共竞复刻'
GAME=os.path.join(BASE,'游戏'); WORK=os.path.join(BASE,'文档','shots','_work','grid')
raw=json.load(open(os.path.join(WORK,'reg_grid_raw.json'),encoding='utf-8'))
def loadjs(p):
    s=open(p,encoding='utf-8').read(); i=s.index('['); j=s.index('];',i); return json.loads(s[i:j+1])
META=loadjs(os.path.join(GAME,'data','levels-meta.js'))
S=4
# ---------------------------------------------------------------------------
# y 相位复核（本轮"尾巴"）：下面 5 张图的 y 相位与"铺满居中"偏离 >0.42 格，上一版被判为不可用。
# 现按三条独立判据复核（脚本：构建/rescue_rule.py、构建/rescue_tileclass.py）：
#   A 梳状对比度(梯度@格线 − 梯度@格心) 全局极大 o* ，及其与次强峰的比 ratio
#   B 暗缝判据(亮度@格心 − 亮度@格线) 全局极大 与 o* 的圆周距离 dark（单位：格）
#   C 格内材质一致性（关卡 tileKey 当类别标签的 Fisher 比）最优相位与 o* 的距离 tile（单位：格）
# 结论：**o* 与 grid.json 已存相位完全一致（差 <=1 px，即差整数个 py）** —— 上一版错的只是"居中门限"；
#       放行前已用 文档/shots/_work/grid/rescuev_<图>.png（放大 3 个候选叠回原图）逐张目视核对。
# ---------------------------------------------------------------------------
RESCUE = {
  '01-tr01':    dict(ok=True,  ratio=3.71, dark=0.072, tile=0.091, note='三条判据一致'),
  '02-09':      dict(ok=True,  ratio=1.43, dark=0.025, tile=0.055, note='三条判据一致'),
  '02-rm03':    dict(ok=True,  ratio=2.05, dark=0.020, tile=0.448, note='梳状+暗缝一致；材质判据偏离（该图 H*py=392 vs 图高 384，行归属本身有偏）'),
  '02-hard-02': dict(ok=True,  ratio=1.20, dark=0.252, tile=0.020, note='梳状+材质一致；暗缝判据偏离'),
  '02-03':      dict(ok=False, ratio=1.87, dark=0.172, tile=0.389, note='梳状峰最强，但两条独立判据都偏离 >0.17 格 → 维持 fallback'),
}
def qual(g):
    dx,dy=abs(g['dx']),abs(g['dy'])
    px,py=g['px'],g['py']
    # 可用：居中残差 <=0.20 格，且格距在合理范围内
    # 可用性：相位与"铺满居中"的偏离 <=0.42 格（comb 搜索窗就是 ±0.5 格，0.42 已接近最宽），
    # 且两轴格距近似方砖（|px-py| <= 0.45*max）—— 排除"某一轴锁定到谐波"的图
    square = abs(px-py) <= 0.45*max(px,py)
    ok = (dx<=0.42 and dy<=0.42 and 12<=px<=120 and 12<=py<=120 and (square or g.get('mode')=='deck'))
    return ok, [round(dx,3),round(dy,3)]
imgs={}; 
for name,g in raw.items():
    ok,cr=qual(g)
    key=name.replace('multi_v3_','')
    rv=RESCUE.get(key)
    if rv is not None: ok=rv['ok']
    imgs[key]=dict(key=key,
        preview='assets/ui/multi/%s_preview.png'%name,
        texture='assets/maps/hd/%s.png'%name,
        W=g['W'],H=g['H'],pitch=[round(g['px'],3),round(g['py'],3)],
        origin=[round(g['ox']*S,2),round(g['oy']*S,2)],
        e1=[round(g['px']*S,3),0.0], e2=[0.0,round(g['py']*S,3)],
        centerResidual=[round(g['dx'],4),round(g['dy'],4)],
        residual=dict(x=g['res_x'],y=g['res_y']),
        ac=dict(x=g['ac_x'],y=g['ac_y']),
        ok=ok, levels=g['levels'], mode=g.get('mode','lattice'),
        phaseReview=(None if rv is None else dict(combRatio=rv['ratio'],darkDist=rv['dark'],tileDist=rv['tile'],verdict=('放行' if rv['ok'] else '维持 fallback'),note=rv['note'])))
levels={}
for m in META:
    key=None
    for k,v in imgs.items():
        if m['id'] in v['levels']: key=k; break
    if not key: continue
    g=imgs[key]
    # 原始关卡 id 用下划线（act2multi_fortress_01），meta code 用连字符（act2multi_fortress-01）：
    # 两者都写一份，渲染侧按 b.L.id 直接命中
    rawid=None
    for k,v in raw.items():
        if m['id'] in v['levels']: rawid=v.get('rawid') or None; break
    ent=dict(id=m['id'],code=m['code'],image=key,texture=g['texture'],
        W=g['W'],H=g['H'],origin=g['origin'],e1=g['e1'],e2=g['e2'],
        residual=g['residual'],centerResidual=g['centerResidual'],ok=g['ok'])
    for alias in set([m['code'], m['code'].replace('-','_')]):
        levels[alias]=dict(ent)
out=dict(version=1,generated='构建/reg_grid.py + 落盘',texScale=S,
    method=('轴对齐仿射 u=ox+gx*px, v=oy+gy*py。px/py：逐行(逐列)归一化自相关的基频，'
            '以 |n*p/img| 铺满相容性排除 2p/3p 谐波；相位：以画幅居中为初值，在 ±p/2 内按'
            '梳状对比度(梯度@格线 − 梯度@格心)精调。残差：逐条格线吸附到 ±p/4 内最近梯度极大后的 std/max（单位：格）；'
            'centerResidual 为"居中假设"的残差，>0.42 格视为可疑（ok=false，渲染退回原纯色）；'
            '可疑图另按梳状/暗缝/格内材质一致性三条独立判据复核，见每张图的 phaseReview 字段。'),
    coord='origin/e1/e2 为 HD 贴图像素；缩略图像素 = 该值 / texScale',
    trustNote=('ok=true 的图已逐张画回原图目视核对（文档/shots/map_grid_ov_*.png）。'
               '其中 01-tr01 / 02-09 / 02-rm03 / 02-hard-02 四张的 y 相位偏离"画幅居中" >0.42 格，'
               '经三条判据复核 + 文档/shots/_work/grid/rescuev_*.png 放大目视核对后放行；'
               '02-03 因两条独立判据均偏离 >0.17 格，维持 fallback。'),
    images=imgs, levels=levels)
dst=os.path.join(GAME,'assets','maps','grid.json')
json.dump(out,open(dst,'w',encoding='utf-8'),ensure_ascii=False,indent=1)
ok=[k for k,v in imgs.items() if v['ok']]
bad=[k for k,v in imgs.items() if not v['ok']]
print('WROTE',dst)
print('images total=%d ok=%d bad=%d levels=%d'%(len(imgs),len(ok),len(bad),len(levels)))
print('BAD:',bad)
print('OK :',ok)
