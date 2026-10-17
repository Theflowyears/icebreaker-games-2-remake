/* ==========================================================================
   促融共竞 · 战斗数值公式（依据明日方舟官方规则）
   ========================================================================== */
(function (w) {
  'use strict';
  var F = {};

  /** 伤害计算：物理 / 法术 / 真实 */
  F.damage = function (atk, scale, def, res, type) {
    var base = atk * (scale == null ? 1 : scale);
    if (type === 'arts') return Math.max(base * (1 - (res || 0) / 100), base * 0.05);
    if (type === 'true') return base;
    return Math.max(base - (def || 0), base * 0.05);
  };
  /** 每个精英阶段/等级的属性成长（数据表已给出满级值，这里按等级微调） */
  F.scaleStats = function (o, level, elite) {
    var lv = level == null ? 90 : level;
    var k = 0.72 + 0.28 * Math.min(1, lv / 90);
    return {
      hp: Math.round(o.hp * k), atk: Math.round(o.atk * k),
      def: Math.round(o.def * k), res: o.res
    };
  };
  /** 攻击间隔（秒）→ 每秒攻击次数 */
  F.aspd = function (base, aspdBonus) {
    var iv = base / (1 + (aspdBonus || 0) / 100);
    return Math.max(0.05, iv);
  };
  /** 阻挡数 */
  F.blockCount = function (o) { return o.block || (o.pos === 'MELEE' ? 1 : 0); };

  /** 攻击范围：rangeId → 相对格偏移 [[dx,dy],...]，facing: 1=右 2=下 3=左 4=上
      四个朝向必须是**同一个集合的旋转**：1→2→3→4 依次顺时针 90°。
      基准（朝右）局部坐标：向前 = +x，row 轴 = 屏幕 -y（row 越大越靠上）。
      朝向 3（左）是朝向 1 的 180° 旋转 → [-fwd, -lat]。
      （历史上朝向 3 写成 [-fwd, lat]，等于把范围做了上下镜像；官方 73 个范围在 row 轴上
        全部轴对称，所以这个错一直看不出来。对照参考项目 server/sim/dir.js rotateOffset：
        RIGHT (dr,dc) → UP (dc,-dr) → LEFT (-dr,-dc) → DOWN (-dc,dr)。） */
  F.rangeCells = function (rangeId, facing) {
    var RG = w.GD_RANGES || {};
    var r = RG[rangeId];
    if (!r) return [[0, 0]];
    return r.cells.map(function (c) {
      var row = c[0], col = c[1];          // row: 1=前排 0=自身行 -1=后排；col: 向前距离
      var fwd = col, lat = -row;
      if (facing === 1) return [fwd, lat];
      if (facing === 2) return [-lat, fwd];
      if (facing === 3) return [-fwd, -lat];
      return [lat, -fwd];
    });
  };
  F.FACING = { RIGHT: 1, DOWN: 2, LEFT: 3, UP: 4 };
  F.FACING_NAME = { 1: '右', 2: '下', 3: '左', 4: '上' };

  w.BF = F;
})(window);
