/* ==========================================================================
   促融共竞 · 战斗 HUD
   坐标来源：官方 prefab TT_cooperate_battle_ui_plugin.ab.json + 官方截图实测
   参考分辨率 1920×1080（由 2560×1440 官方截图 ×0.75 换算）
   --------------------------------------------------------------------------
   第九十一轮：与参考项目 ui/hud.js / combatHud.js / detailPanel.js / effectsList.js 逐项对照后的还原
   · 判定与证据见 文档/91-战斗HUD对照还原.md
   · 官方依据：文档/02-战斗界面规格书.md（官方战斗截图像素级实测）、文档/03-玩法机制.md（官方攻略图抄录）
   · 无官方依据的一律在注释里写「近似」，不编数值
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, $ = w.K.$, clear = w.K.clear;
  var U = function (cat, n) { return w.K.ui(cat, n); };

  /* 官方 02 §4.2 第 9 项「技能标签行」的三个胶囊：SP 回复类型 / 触发类型 / 持续时间。
     官方截图实测文案：「自动回复」（绿胶囊 #8FC41E）、「手动触发」（半透明白灰）、「🕐 60秒」。
     触发类型取值来自官方 skillType：手动 = 手动触发，自动 = 自动触发，被动 = 被动。 */
  var SP_LABEL = {
    INCREASE_WITH_TIME: '自动回复', INCREASE_WITH_ATTACK: '攻击回复',
    INCREASE_WHEN_TAKEN_DAMAGE: '受击回复', ON_DEPLOY: '被动'
  };
  var TRIG_LABEL = { MANUAL: '手动触发', AUTO: '自动触发', PASSIVE: '被动' };

  /** 注册表：联机层可以拿到当前 HUD 实例来刷新延迟显示 */
  var CURRENT = null;

  /* 官方 03 §7.3 抄录的堡垒守御顶栏文案是「当前波次 1/8」，而引擎 modes.js 给的是「波次 1/8」。
     modes.js 属别的线（不可改），故在 HUD 侧做一次**显式**文案归一（只认这一种格式，其它原样透传）。 */
  function normModeText(s) {
    if (!s) return s;
    var m = /^波次\s*(\d+)\s*\/\s*(\d+)$/.exec(String(s));
    return m ? ('当前波次 ' + m[1] + '/' + m[2]) : s;
  }

  function build(root, ui) {
    var b = ui.battle, CR = w.CR;
    /* 防重复叠层（真缺陷）：
       js/ui/battle-screen.js 在 start() 与本机开战握手后的 buildLanBattle() 里，
       对**同一个** hudHost 调了两次 BHUD.build()（853 行与 1024 行）。
       原来 build 只做 appendChild → 联机重建后页面上会留下两套 .hud：
       旧的那套不再 update（读数冻在重建那一刻）却仍然可见，且两套里的
       #oppanel-hp / #oppanel-hptxt / #oppanel-sp 造成重复 id。
       这里在装配前先清空宿主，保证「一个宿主只有一套 HUD」。 */
    if (root) clear(root);
    var H = { el: h('div.hud') };
    CURRENT = H;
    // 联机时本机可能是 B 方：手牌 / 费用 / 携带物都要显示「自己这一路」
    var MY = (CR.lan && CR.lan.active) ? CR.lan.side : 'A';
    var OE = MY === 'A' ? 'B' : 'A';
    H.mySide = MY;
    root.appendChild(H.el);

    /* ---------- 左上：设置齿轮 + 声音 + 延迟 ---------- */
    var gear = h('button.hud-gear', { title: '设置 / 暂停菜单', 'aria-label': '设置', onclick: function () { ui.togglePause(); } },
      h('img', { src: U('battle', 'btn_menu'), alt: '' }));
    H.el.appendChild(gear);
    /* 声音开关（BGM 用官方曲目，音效为合成音；见 js/core/sfx.js） */
    H.soundBtn = h('button.hud-gear.hud-sound', {
      style: 'left:196px;top:26px;width:56px;height:56px',
      title: '声音开关', 'aria-label': '声音开关', 'aria-pressed': (w.SFX && w.SFX.enabled) ? 'true' : 'false',
      onclick: function () {
        var on = !(w.SFX && w.SFX.enabled);
        if (w.SFX) w.SFX.setEnabled(on);
        H.soundBtn.textContent = on ? '♪' : '✕';
        H.soundBtn.style.color = on ? '#ffd200' : 'rgba(255,255,255,.45)';
        H.soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }, (w.SFX && w.SFX.enabled) ? '♪' : '✕');
    H.el.appendChild(H.soundBtn);
    /* 延迟：**只在对局真的联机时显示**。原来单机也固定显示「14ms」——那是编出来的读数
       （参考项目 ui/hud.js 的 PingPill 不带 online 时不渲染数值），对玩家是假信息。 */
    H.ping = h('div.hud-ping', { title: '与协作者的往返延迟' });
    H._pingTxt = null;
    H.el.appendChild(H.ping);
    function isOnline() { return !!(CR.lan && CR.lan.online); }
    H.ping.style.display = isOnline() ? '' : 'none';
    if (isOnline()) H.ping.textContent = '--ms';

    /* ---------- 顶部中央：阶段条 ---------- */
    var bar = h('div.hud-topbar');
    H.sideA = h('div.hud-side.a', h('i.hero', ''), h('b.num', String(b.sides.A.life)));
    H.sideB = h('div.hud-side.b', h('b.num', String(b.sides.B.life)), h('i.hero', ''));
    H.stagePill = h('div.hud-stage', 'STAGE.1');
    H.killBox = h('div.hud-kill', h('b', '0'), h('span', '/0'));
    H.killTotal = h('div.hud-killtotal', h('i', '已消灭'), h('b', '0'), h('span', '/0'));
    bar.appendChild(H.sideA);
    bar.appendChild(h('div.hud-mid',
      h('div.hud-row1', H.stagePill, h('span.hud-mini', 'Rhodes Island Icebreaker Games'), H.killTotal, H.killBox),
      h('div.hud-row2',
        h('span.hud-timer', '02:40'),
        h('span.hud-mission', b.meta.hud),
        // 官方 03 §7.2「比分 UI：顶部显示 我方 VS 敌方（如「0 我方 VS 敌方 0」）」——阵地足球专属
        H.modeScore = h('span.hud-modescore', { style: 'margin-left:auto;font-size:17px;color:#ffd200;white-space:nowrap;display:none' }, ''),
        H.modeRight = h('span.hud-mode', { style: 'font-size:17px;color:#ffd200;white-space:nowrap;padding-left:14px' }, ''))));
    bar.appendChild(H.sideB);
    H.el.appendChild(bar);

    /* 双方二倍速指示灯 */
    H.speedLights = h('div.hud-speedlights',
      h('i.me'), h('i.mate'));
    H.el.appendChild(H.speedLights);

    /* ---------- 右上：倍速 + 暂停 ----------
       官方 03 §1.4 把「暂停」列为关卡 HUD 的固定元素（「…1X/2X 倍速按钮、暂停」），
       官方 02 §3.3 实测暂停面板在倍速面板**右侧**（1920 下 1X x1634..1728、暂停 x1747..1868）。
       原来只有倍速按钮，暂停只能靠左上齿轮或 Esc —— 玩家找不到。
       现在按官方左右次序补齐：倍速在左、暂停在右（两者都是 ≈8° 斜切平行四边形面板）。 */
    H.speedBtn = h('button.hud-speed', { title: '二倍速（双方确认后生效）', 'aria-label': '二倍速', onclick: function () { ui.requestSpeed(); } },
      h('img', { src: U('coop', 'speedUp_1x'), alt: '' }));
    H.el.appendChild(H.speedBtn);
    H.pauseBtn = h('button.hud-pausebtn', { title: '暂停作战', 'aria-label': '暂停作战', onclick: function () { ui.togglePause(); } },
      h('i'), h('i'));
    H.el.appendChild(H.pauseBtn);

    /* 队友申请二倍速提示 */
    H.speedHint = h('div.hud-speedhint', { style: 'display:none' }, '队友申请二倍速');
    H.el.appendChild(H.speedHint);

    /* ---------- 顶部：领袖（boss）专属血条（第 112 轮补） ----------
       官方口径：「领袖」= 敌人 rank 2（engine.spawnUnit：e.rank = CR_EFLAG[id][1]，
         0 普通 / 1 精英 / 2 领袖；enemy_database 的 boss 标记同样是这一类）。
       官方战斗界面在顶部阶段条下方单独给领袖一条血条（本项目此前完全没有，README「boss 血条未实现」）。
       battle.css 属于禁改文件 ⇒ 这里**全部用内联样式**，只借 hud 前缀做类名。
       容器只建一次；每帧只改 width / textContent（不增删节点）。最多同时显示 2 名领袖。 */
    H.boss = h('div.hud-boss', {
      style: 'position:absolute;left:50%;top:184px;transform:translateX(-50%);' +
        'width:660px;max-width:70%;z-index:6;display:none;pointer-events:none'
    });
    H.bossRows = [];
    for (var _bi = 0; _bi < 2; _bi++) {
      var _fill = h('i', { style: 'display:block;height:100%;width:0%;' +
        'background:linear-gradient(90deg,#8f0030,#e6004c 60%,#ff6a6a);transition:width .12s linear' });
      var _track = h('div.hud-bosstrack', { style: 'position:relative;height:9px;margin-top:4px;' +
        'background:rgba(0,0,0,.62);border:1px solid rgba(255,255,255,.16);overflow:hidden' }, _fill);
      var _name = h('b.hud-bossname', { style: 'font-size:15px;color:#fff;text-shadow:0 1px 3px #000' }, '');
      var _num = h('span.hud-bossnum', { style: 'font-size:14px;color:#ffd9df;margin-left:auto;' +
        'padding-left:12px;font-variant-numeric:tabular-nums' }, '');
      var _head = h('div', { style: 'display:flex;align-items:baseline' }, _name, _num);
      var _row = h('div.hud-bossrow', { style: 'display:none;margin-bottom:6px;padding:6px 10px;' +
        'background:rgba(8,10,13,.66);border:1px solid rgba(255,255,255,.14);' +
        'border-left:3px solid #e6004c' }, _head, _track);
      H.boss.appendChild(_row);
      H.bossRows.push({ row: _row, name: _name, num: _num, fill: _fill });
    }
    H.el.appendChild(H.boss);

    /* ---------- 右侧：请求费用 ---------- */
    H.reqCost = h('button.hud-reqcost', { title: '向协作者请求 15 点费用', 'aria-label': '请求费用', onclick: function () { ui.requestCost(); } },
      h('span.ic', 'C'), h('div', h('b', '+15'), h('i', '请求费用')));
    H.el.appendChild(H.reqCost);

    /* ---------- 右下：费用 + 剩余可放置 ---------- */
    H.costBox = h('div.hud-cost',
      h('div.line',
        h('span.diamond', { style: 'background-image:url(' + U('battle', 'sprite_cost') + ')' }),
        h('b.num', '10')),
      h('div.track', h('i')),
      h('div.left', '剩余可放置角色：', h('b', '6')));
    /* MAX 角标：原来每帧 remove + appendChild（60 次/秒的 DOM 增删），改成常驻节点只切显示 */
    H.maxFlag = h('span.maxflag', 'MAX');
    H.maxFlag.style.display = 'none';
    H.costBox.appendChild(H.maxFlag);
    H.el.appendChild(H.costBox);

    /* ---------- 左下：标记（官方 03 §1.4 抄录文案：「自动标记」；漂航 C 图为「推动标记」） ---------- */
    H.markBtn = h('button.hud-mark', { title: '在地图上标记目标地块', 'aria-label': '自动标记', onclick: function () { ui.beginMark(); } },
      h('span.ic', '▲'), h('span.t', '自动标记'));
    H.el.appendChild(H.markBtn);

    /* ---------- 底部：干员手牌 ---------- */
    H.deck = h('div.hud-deck');
    H.el.appendChild(H.deck);
    H.deckCards = [];      // [{ el, s, dim, cdnum, status }]，避免每帧 querySelectorAll

    /* ---------- 携带物 ---------- */
    H.itemSlot = h('div.hud-item');
    H.el.appendChild(H.itemSlot);

    /* ---------- 暂停面板 ---------- */
    H.pause = h('div.hud-pause',
      h('img.cover', { src: U('coop', 'pause_cover') }),
      h('div.pbox',
        h('div.ptitle', '作 战 暂 停'),
        h('div.prow', h('span', '战斗速度'),
          h('div.pseg',
            h('button', { onclick: function () { ui.setSpeed(1); } }, '1×'),
            h('button', { onclick: function () { ui.setSpeed(2); } }, '2×'))),
        h('div.prow', h('span', '地图网格'),
          h('button.ptog', { onclick: function () { ui.toggleGrid(); } }, '切换')),
        h('div.pbtns',
          h('button.ak-btn.primary', { onclick: function () { ui.togglePause(); } }, '继续作战'),
          h('button.ak-btn.ghost', { onclick: function () { ui.retry(); } }, '重新开始'),
          h('button.ak-btn.red', { onclick: function () { ui.quit(); } }, '撤退结算'))));
    H.pause.style.display = 'none';
    H.el.appendChild(H.pause);

    /* ==========================================================================
       干员详情面板
       --------------------------------------------------------------------------
       官方 02 §4.1/§4.2 的**项序**（复刻关键）：
         ① 职业图标 ② 干员名 ③ 精英图标+LV ④ 四维 ⑤ 攻击范围网格+「攻击范围」标签
         ⑥ 生命条+生命数值 ⑦ 技能页签 ⑧ 技能图标+技能名 ⑨ 技能标签行 ⑩ 技能描述
       本轮补齐了原来缺的 ⑤ 与 ⑨，并修掉 ⑧「技能图标永远不显示」的真缺陷。
       ========================================================================== */
    H.opPanel = h('div.hud-oppanel');
    H.el.appendChild(H.opPanel);
    var lastOpKey = '';
    var OP = null;      // 面板里各活节点的引用（原来用 document.getElementById，重复 id 时只命中第一个）

    /** 攻击范围网格：官方 02 §7 实测 4 列 × 3 行、格 pitch ≈23px、自身站位格纯白、其余橙描边
        （描边 #F97709、填充 rgba(230,120,20,0.45)）。cells 是 [dx,dy] 屏幕相对偏移。 */
    function rangeGrid(cells) {
      var set = {}, minX = null, maxX = null, minY = null, maxY = null;
      (cells || []).forEach(function (c) {
        if (!c) return;
        var x = Math.round(c[0]), y = Math.round(c[1]);
        set[x + ',' + y] = 1;
        if (minX === null) { minX = maxX = x; minY = maxY = y; return; }
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      });
      if (minX === null) return null;
      set['0,0'] = 1;                                   // 自身站位格永远在
      if (minX > 0) minX = 0; if (maxX < 0) maxX = 0;
      if (minY > 0) minY = 0; if (maxY < 0) maxY = 0;
      var cols = maxX - minX + 1, rows = maxY - minY + 1;
      if (cols * rows > 400) {                          // 全场范围（参考 RangeGrid 的 FIELD_WIDE_CELLS）
        return h('div.op-range.all', h('span', '全场'));
      }
      var g = h('div.op-range', { title: '攻击范围', 'aria-label': '攻击范围' });
      g.style.gridTemplateColumns = 'repeat(' + cols + ',1fr)';
      g.style.width = (cols * 22) + 'px';
      for (var yy = minY; yy <= maxY; yy++) {
        for (var xx = minX; xx <= maxX; xx++) {
          var on = !!set[xx + ',' + yy];
          g.appendChild(h('i', { class: (on ? 'on' : '') + ((xx === 0 && yy === 0) ? ' self' : '') }));
        }
      }
      return g;
    }
    /** 从手牌槽位取攻击范围格子（未部署：按默认朝向「右」= 1） */
    function slotRangeCells(slot) {
      try {
        if (slot && slot.cells) return slot.cells;
        var op = slot && slot.op;
        if (op && op.rangeId && w.BF && w.BF.rangeCells) return w.BF.rangeCells(op.rangeId, 1);
      } catch (e) { }
      return null;
    }
    /** 技能图标（真缺陷修复）：原代码写成
        url(' + (w.CR.skillIconUrl && op.skill && op.skillRaw ? '' : '') + ')
        —— 三元两个分支都是空串，技能图标从来没渲染过。
        正确用法与 battle-screen.js 的技能按钮一致：skillIconUrl(sid, 序号)。 */
    function skillIcon(sid, n) {
      try { if (sid && w.CR.skillIconUrl) return w.CR.skillIconUrl(sid, n || 1); } catch (e) { }
      return '';
    }
    /** 技能标签行（官方 02 §4.2 第 9 项）：自动回复 / 手动触发 / 🕐 N秒 */
    function skillTags(sk) {
      var box = h('div.op-tags');
      var code = sk.charge;
      if (code === 2) code = 'INCREASE_WHEN_ATTACK';
      else if (code === 4) code = 'INCREASE_WHEN_TAKEN_DAMAGE';
      else if (code === 8) code = 'ON_DEPLOY';
      var sp = SP_LABEL[code] || '';
      if (sp) box.appendChild(h('span.op-tag.sp', sp));
      var tg = TRIG_LABEL[sk.trig] || '';
      if (tg) box.appendChild(h('span.op-tag', tg));
      // dur < 0 是官方「无限持续」的写法（见 model.js skillRuntime 注释），不能显示成负数
      if (sk.dur > 0) box.appendChild(h('span.op-tag', '🕐 ' + Math.round(sk.dur) + '秒'));
      else if (sk.dur < 0) box.appendChild(h('span.op-tag', '🕐 无限持续'));
      return box.firstChild ? box : null;
    }
    /** 状态图标行（**显式近似**：官方 6 张截图未覆盖状态图标，素材里也没有状态图标图集，
        故用「文字标签 + 剩余秒数」的小胶囊代替参考项目 effectsList.js 的图标列）。 */
    function buffLabel(x) {
      if (x.tag) return x.tag;
      if (x.stun) return '晕眩';
      if (x.silence) return '沉默';
      if (x.atk > 0 || x.aspd > 0 || x.def > 0) return '增益';
      if (x.atk < 0 || x.atkFlat < 0 || x.defFlat < 0 || x.resFlat < 0) return '减益';
      return '状态';
    }
    function buffSig(list) {
      return (list || []).map(function (x) { return buffLabel(x) + ':' + (x.left == null ? '' : Math.ceil(x.left)); }).join('|');
    }
    function fillBuffs(box, list) {
      clear(box);
      (list || []).slice(0, 8).forEach(function (x) {
        var bad = !!(x.stun || x.silence || x.atk < 0 || x.defFlat < 0 || x.resFlat < 0);
        var t = (x.left != null && x.left < 9000) ? ' ' + Math.ceil(x.left) + 's' : '';
        box.appendChild(h('span.chip' + (bad ? '.bad' : ''), buffLabel(x) + t));
      });
      box.style.display = (list && list.length) ? '' : 'none';
    }

    H.updateOpPanel = function (op, deckSlot) {
      var key = op ? (op.uid + '') : (deckSlot ? ('d' + deckSlot.idx) : '');
      if (key === lastOpKey) {
        if (!op && !deckSlot) return;
        // 数值实时更新（血量 / 技力 / 弹药 / 状态）
        if (op) refreshOpNums(op);
        return;
      }
      lastOpKey = key;
      clear(H.opPanel);
      OP = null;
      if (!op && !deckSlot) { H.opPanel.classList.remove('on'); return; }
      var name = op ? op.name : (deckSlot.op ? deckSlot.op.name : deckSlot.name);
      var cls = op ? op.cls : deckSlot.cls;
      var rar = op ? op.rarity : deckSlot.rarity;
      var artUrl = w.K.opArt(name);
      H.opPanel.appendChild(h('div.op-art', { style: 'background-image:url(' + artUrl + ')' }));
      H.opPanel.appendChild(h('div.op-shade'));
      var info = h('div.op-info');
      // ③ 精英 + 等级（原来恒显示「精英 Ⅰ」——写死的 ['Ⅰ','Ⅱ','Ⅲ'][0]；改用引擎真值 op.elite）
      var eliteTxt = op ? (((['', '精英 Ⅰ', '精英 Ⅱ'][op.elite]) || '精英 Ⅰ') + ' · LV ' + (op.level || 90))
        : ('LV ' + (deckSlot.level || 90) + ' · ' + (deckSlot.cost || '?') + ' 费');
      info.appendChild(h('div.op-top',
        h('div.op-class', { style: 'background:' + w.K.clsInfo(cls).color },
          h('img', { src: w.K.clsIcon(cls), alt: cls })),
        h('div', h('div.op-name', name), h('div.op-elite', eliteTxt))));
      if (op) {
        var c = b.calc(op);
        // ④ 四维：实时值 + 相对基础值的增减色（参考 detailPanel.js statTone / liveStat：增益绿、减益红）
        info.appendChild(h('div.op-stats',
          statRow('攻击', Math.round(c.atk), toneOf(c.atk, op.atk)),
          statRow('防御', Math.round(c.def), toneOf(c.def, op.def)),
          statRow('法抗', Math.round(c.res), toneOf(c.res, op.res)),
          statRow('阻挡', op.block)));
        // ⑤ 攻击范围网格 + 「攻击范围」标签（官方 02 §4.1 第 5 项 / §7）——原来整项缺失
        var rg = rangeGrid(op.cells);
        if (rg) info.appendChild(h('div.op-gridrow', rg, h('div.op-gridlb', '攻击范围')));
        // ⑥ 生命条 + 生命数值
        var hp = h('div.op-hp');
        var hpFill = h('i', { style: 'width:' + Math.max(0, op.hp / c.maxHp * 100) + '%' });
        hp.appendChild(hpFill);
        info.appendChild(hp);
        var hpTxt = h('div.op-hptxt', Math.round(op.hp) + ' / ' + Math.round(c.maxHp));
        info.appendChild(hpTxt);
        // ⑧⑨ 技能图标 + 技能名 + 技力/弹药 + 标签行
        var spTxt = null, ammoTxt = null;
        if (op.spMax > 0 || op.ammoMax > 0) {
          var skic = h('div.op-skic');
          var icUrl = skillIcon(op.skill && op.skill.sid, (op.skillIdx || 0) + 1);
          if (icUrl) skic.style.backgroundImage = 'url(' + icUrl + ')';
          spTxt = h('span');
          var skRight = h('div', h('b', (op.skill && op.skill.name) || '—'), spTxt);
          info.appendChild(h('div.op-skillrow', skic, skRight));
          if (op.ammoMax > 0) { ammoTxt = h('span.op-ammo', ''); skRight.appendChild(ammoTxt); }
          var tags = op.skill ? skillTags(op.skill) : null;
          if (tags) info.appendChild(tags);
        }
        // 状态（近似）
        var buffsEl = h('div.op-buffs', { title: '生效中的状态' });
        buffsEl.style.display = 'none';
        info.appendChild(buffsEl);
        // 天赋（官方第 ⑩ 项是技能描述；我方数据没有逐技能描述原文，只显示天赋 / 模组名，保持原样）
        if (op.talents && op.talents.length) {
          info.appendChild(h('div.op-talent', '天赋 ' + op.talents[0].name + (op.moduleName ? '　模组 ' + op.moduleName : '')));
        }
        OP = { hp: hpFill, hptxt: hpTxt, sp: spTxt, ammo: ammoTxt, buffs: buffsEl, sig: '' };
      } else {
        info.appendChild(h('div.op-stats',
          statRow('费用', deckSlot.cost || '?'), statRow('职业', cls), statRow('稀有度', (rar || 0) + '★')));
        var rg2 = rangeGrid(slotRangeCells(deckSlot));
        if (rg2) info.appendChild(h('div.op-gridrow', rg2, h('div.op-gridlb', '攻击范围')));
        info.appendChild(h('div.op-tip', '拖到战场选择位置'));
      }
      H.opPanel.appendChild(info);
      H.opPanel.classList.add('on');
      if (op) refreshOpNums(op);
    };
    function statRow(k, v, tone) { return h('div.op-stat' + (tone ? ('.is-' + tone) : ''), h('i', k), h('b', String(v))); }
    function toneOf(cur, base) {
      if (!isFinite(cur) || !isFinite(base) || Math.abs(cur - base) < 0.5) return null;
      return cur > base ? 'up' : 'down';
    }
    function refreshOpNums(op) {
      try {
        if (!OP) return;
        var c = b.calc(op);
        OP.hp.style.width = Math.max(0, op.hp / c.maxHp * 100) + '%';
        OP.hptxt.textContent = Math.round(op.hp) + ' / ' + Math.round(c.maxHp);
        if (OP.sp) OP.sp.textContent = '技力 ' + Math.floor(op.sp) + ' / ' + op.spMax + (op.skillActive ? ' · 释放中' : '');
        if (OP.ammo) {
          // 弹药（近似：官方 6 张截图未覆盖弹药态；字段来自官方 attack@trigger_time，见 model.js）
          var show = op.ammoMax > 0 && (op.skillActive || op.ammo > 0);
          OP.ammo.textContent = show ? ('弹药 ' + Math.max(0, op.ammo) + ' / ' + op.ammoMax) : '';
        }
        if (OP.buffs) {
          var sig = buffSig(op.buffs);
          if (sig !== OP.sig) { OP.sig = sig; fillBuffs(OP.buffs, op.buffs); }
        }
      } catch (e) { }
    }

    /* ---------- 暂停申请条 ---------- */
    H.pauseReq = h('div.hud-pausereq', { style: 'display:none' });
    H.el.appendChild(H.pauseReq);
    H.showPauseRequest = function (side, cb) {
      clear(H.pauseReq);
      H.pauseReq.appendChild(h('div.prbox',
        h('div.prtitle', (side === 'B' ? '协作者' : '你') + '申请暂停比赛'),
        h('div.prbtns',
          h('button.ak-btn.primary', { onclick: function () { cb(true); } }, '同意'),
          h('button.ak-btn.ghost', { onclick: function () { cb(false); } }, '拒绝'))));
      H.pauseReq.style.display = 'flex';
    };
    H.hidePauseRequest = function () { H.pauseReq.style.display = 'none'; };

    /* ---------- 身份展示 ---------- */
    H.identity = h('div.hud-identity');
    H.el.appendChild(H.identity);

    /* ---------- 阶段任务卡 ---------- */
    H.taskcard = h('div.hud-taskcard');
    H.el.appendChild(H.taskcard);

    /* ---------- 休息 ---------- */
    H.rest = h('div.hud-rest');
    H.el.appendChild(H.rest);

    /* ---------- 任务完成 ---------- */
    H.done = h('div.hud-done',
      h('img', { src: U('battlefinish', 'sprite_mission_accomplished'), alt: '任务完成' }));
    H.done.style.display = 'none';
    H.el.appendChild(H.done);

    /* ---------- 飘字 ---------- */
    H.toasts = h('div.hud-toasts', { 'aria-live': 'polite' });
    H.el.appendChild(H.toasts);

    /* ======================================================================
       更新
       ====================================================================== */
    // 常驻引用：原来每帧 8~10 次 querySelector（含 '.hud-timer' / '.hud-mission' 的全树查找）
    var REF = {
      sideA: H.sideA.querySelector('.num'), sideB: H.sideB.querySelector('.num'),
      killB: H.killBox.querySelector('b'), killS: H.killBox.querySelector('span'),
      ktotB: H.killTotal.querySelector('b'), ktotS: H.killTotal.querySelector('span'),
      timer: H.el.querySelector('.hud-timer'), mission: H.el.querySelector('.hud-mission'),
      speedImg: H.speedBtn.querySelector('img'),
      lightMe: H.speedLights.querySelector('.me'), lightMate: H.speedLights.querySelector('.mate'),
      costNum: H.costBox.querySelector('.num'), costBar: H.costBox.querySelector('.track>i'),
      leftBox: H.costBox.querySelector('.left'), leftB: H.costBox.querySelector('.left b'),
      reqB: H.reqCost.querySelector('b')
    };

    H.update = function () {
      var A = b.sides.A, B = b.sides.B, M = b.sides[MY], O = b.sides[OE];
      REF.sideA.textContent = String(Math.max(0, A.life));
      REF.sideB.textContent = String(Math.max(0, B.life));
      H.sideA.classList.toggle('dead', A.dead);
      H.sideB.classList.toggle('dead', B.dead);

      var prog = b.objectiveProgress(b.phase === 1 ? 0 : 1);
      var done1 = b.objective.p1;
      H.stagePill.textContent = 'STAGE.' + b.phase;
      H.stagePill.classList.toggle('p2', b.phase === 2);
      H.stagePill.classList.toggle('cleared', !!done1 && b.phase === 2);
      /* 阶段目标进度。两处边界：
         ① need 缺失时不能打出「/undefined」；
         ② 突击（assault）类目标的 cur/need 都是 **0~1 的比例**（引擎 objectiveProgress：bossDmg/bossMax，
            data 里 n = 'all' 或 0.5）—— 直接印出来是「0.42/全」「0.42/0.5」，玩家看不懂。
            官方 03 对突击目标的原文是「削减/击倒所有领袖敌人」，没给读数截图，
            故此处按**百分比**显示（显示口径，显式近似，不改任何判定）。 */
      var isRatio = !!(prog.o && prog.o.type === 'assault');
      var pv = Math.min(prog.cur || 0, prog.need || 0);
      REF.killB.textContent = isRatio ? (Math.round(pv * 100) + '%')
        : ((typeof pv === 'number' && pv % 1) ? pv.toFixed(2) : String(Math.floor(pv)));
      var needTxt = (prog.o && prog.o.n === 'all') ? '全'
        : (prog.need == null ? '—' : (isRatio ? (Math.round(prog.need * 100) + '%') : String(prog.need)));
      REF.killS.textContent = '/' + needTxt;
      // 已消灭 / 关卡敌人总数
      REF.ktotB.textContent = String(b.objective.kills);
      REF.ktotS.textContent = '/' + (b.totalEnemies || 0);
      H.killBox.style.display = (b.phase === 2 && done1) ? 'none' : '';

      var t = Math.max(0, b.phaseLimit - b.phaseTime);
      REF.timer.textContent =
        Math.floor(t / 60) + ':' + ('0' + Math.floor(t % 60)).slice(-2);
      REF.mission.textContent = normModeText(b.modeHud && b.modeHud.left)
        ? (normModeText(b.modeHud.left) + '　·　' + b.meta.hud) : b.meta.hud;
      if (H.modeRight) {
        H.modeRight.textContent = (b.modeHud && b.modeHud.right) ? b.modeHud.right : '';
      }
      // 官方 03 §7.2「比分 UI：顶部显示 我方 VS 敌方」——阵地足球
      if (H.modeScore) {
        var sc = b.modeObj && b.modeObj.score;
        if (sc && isFinite(sc.A) && isFinite(sc.B)) {
          H.modeScore.textContent = sc[MY] + ' 我方 VS 敌方 ' + sc[OE];
          H.modeScore.style.display = '';
        } else { H.modeScore.textContent = ''; H.modeScore.style.display = 'none'; }
      }

      /* 领袖血条（官方 rank=2 / boss 标记）：见装配处的注释 */
      var bosses = [];
      b.enemies.forEach(function (e) {
        if (e.dead || e.reachedEnd) return;
        if (e.rank === 2 || e.boss) bosses.push(e);
      });
      H.boss.style.display = bosses.length ? '' : 'none';
      bosses.sort(function (x, y) { return (y.maxHp || 0) - (x.maxHp || 0); });
      /* 行也要在「没有领袖」时逐行隐藏 —— 只藏容器的话，行上会留着上一帧的读数，
         一旦将来有别的东西复用容器就会看到残留（自测按行断言时也会暴露）。 */
      for (var bi2 = 0; bi2 < H.bossRows.length; bi2++) {
        var rec = H.bossRows[bi2], eb = bosses[bi2];
        if (!eb) { rec.row.style.display = 'none'; continue; }
        rec.row.style.display = '';
        rec.name.textContent = eb.name || '';
        var bf = Math.max(0, Math.min(1, (eb.hp || 0) / (eb.maxHp || 1)));
        rec.fill.style.width = (bf * 100).toFixed(1) + '%';
        rec.num.textContent = Math.max(0, Math.round(eb.hp || 0)) + ' / ' + Math.round(eb.maxHp || 0);
      }

      // 费用（显示本机自己这一路）
      REF.costNum.textContent = String(Math.floor(M.cost));
      REF.costBar.style.width = Math.max(0, Math.min(100, (M.cost / M.maxCost * 100))) + '%';
      /* 「剩余可放置角色：N」——官方 D_p02 截图里就是「剩余可放置角色 0 / 4」，
         即**为 0 时也要显示**（原来 left<=0 直接 display:none，把「已经放不下人了」这条
         最该看见的信息藏掉了）。改成显示 0 并标红。 */
      var left = b.remainingSlots(MY);
      REF.leftB.textContent = String(left);
      REF.leftBox.classList.toggle('zero', left <= 0);
      REF.costNum.classList.toggle('max', M.cost >= M.maxCost - 0.01);
      H.maxFlag.style.display = (M.cost >= M.maxCost - 0.01) ? '' : 'none';

      // 请求费用
      var canReq = !M.dead && M.reqCd <= 0 && M.cost < M.maxCost;
      H.reqCost.classList.toggle('off', !canReq);
      H.reqCost.setAttribute('aria-disabled', canReq ? 'false' : 'true');
      REF.reqB.textContent = M.reqCd > 0 ? Math.ceil(M.reqCd) + 's' : '+15';

      // 延迟（真实 ping；非联机不显示，避免编造读数）
      var on = isOnline();
      H.ping.style.display = on ? '' : 'none';
      if (on) {
        var pv2 = CR.lan.ping();
        var ptxt = pv2 > 0 ? pv2 + 'ms' : '--ms';
        if (H._pingTxt !== ptxt) { H._pingTxt = ptxt; H.ping.textContent = ptxt; }
      }

      // 倍速灯（mine / mate 按本机阵营定位）
      REF.lightMe.classList.toggle('on', M.wantSpeed === 2 || ui.wantSpeed === 2);
      REF.lightMate.classList.toggle('on', O.wantSpeed === 2 || ui.mateSpeed === 2);
      REF.speedImg.src = U('coop', b.speed === 2 ? 'speedUp_2x' : 'speedUp_1x');
      H.speedBtn.classList.toggle('on', b.speed === 2);
      // 暂停按钮的按下态（官方 02 §3.3：暂停面板与倍速面板同款斜切；按下时高亮）
      if (H.pauseBtn) {
        H.pauseBtn.classList.toggle('on', !!b.paused);
        H.pauseBtn.title = b.paused ? '继续作战' : '暂停作战';
      }
      H.speedHint.style.display = (ui.mateSpeed === 2 && ui.wantSpeed !== 2) ? '' : 'none';

      // 手牌：直接用装配时存下的引用，不再每帧 querySelectorAll('.hud-bcard')
      H.deckCards.forEach(function (rec) {
        var el = rec.el, s = rec.s;
        el.classList.toggle('picked', !!(ui && ui.sel && ui.sel.idx === s.idx));
        el.querySelector('.cost').textContent = String(s.cost);
        el.classList.toggle('cant', M.cost < s.cost);
        el.classList.toggle('cd', !s.ready);
        if (!s.ready) {
          rec.dim.style.display = ''; rec.cdnum.style.display = '';
          rec.cdnum.textContent = String(Math.ceil(s.cd));
          rec.status.style.background = '#e8404a';
        } else {
          rec.dim.style.display = 'none'; rec.cdnum.style.display = 'none';
          rec.status.style.background = M.cost >= s.cost ? '#c9ed45' : '#e8404a';
        }
      });
      if (H.itemSlot.firstChild) {
        var it = M.itemSlot;
        H.itemSlot.classList.toggle('cant', !it || M.cost < (it ? it.cost : 0) || !it.ready);
        var cdn = H.itemSlot.querySelector('.cdnum');
        if (cdn) cdn.textContent = (it && !it.ready) ? Math.ceil(it.cd) : '';
      }
    };

    /* ---------------- 构建手牌 ---------------- */
    H.buildDeck = function () {
      clear(H.deck);
      H.deckCards = [];
      b.sides[MY].deck.forEach(function (s) {
        // dataset.idx 用「手牌槽位号」而不是数组下标：联机广播给对端时用它定位同一张牌
        var card = h('div.hud-bcard', { dataset: { idx: s.idx }, title: s.name + '　费用 ' + s.cost },
          h('div.top', { style: 'background:' + (w.K.clsInfo(s.cls).color) }),
          h('div.art', { style: 'background-image:url(' + w.K.opIcon(s.name) + ')' }),
          h('div.profbox', h('img', { src: w.K.clsIcon(s.cls), alt: s.cls })),
          h('div.costbox', h('span.cost', String(s.cost))),
          h('span.costd', { style: 'background-image:url(' + U('battle', 'sprite_cost') + ')' }),
          h('div.dim', { style: 'display:none' }),
          h('div.cdnum', { style: 'display:none' }),
          h('div.nm', s.name),
          h('div.status'));
        H.deck.appendChild(card);
        H.deckCards.push({ el: card, s: s, dim: card.querySelector('.dim'),
          cdnum: card.querySelector('.cdnum'), status: card.querySelector('.status') });
      });
      // 携带物槽
      clear(H.itemSlot);
      if (b.sides[MY].itemSlot) {
        var it = b.sides[MY].itemSlot;
        H.itemSlot.appendChild(h('div.ibox',
          h('div.iname', it.name),
          h('div.icost', String(it.cost)),
          h('div.cdnum', '')));
      }
    };
    /** 给 battle-screen.js 的 invalidate() 用（那边已经 `if (H.updateDeckSel)` 探测过） */
    H.updateDeckSel = function (sel) {
      H.deckCards.forEach(function (rec) {
        rec.el.classList.toggle('picked', !!(sel && sel.idx === rec.s.idx));
      });
    };

    /* ---------------- 身份展示 ---------------- */
    /** onDone：两张开场演出（身份展示 + 阶段任务）全部播完后回调 —— 官方就是这时候才开战 */
    H.showIdentity = function (onDone) {
      clear(H.identity);
      var sa = w.CR.styleByKey(b.sides.A.style), sb = w.CR.styleByKey(b.sides.B.style);
      function panel(st, side) {
        return h('div.idp.' + side,
          h('div.badge', { style: 'background:' + st.color },
            h('div.ring'), h('span', st.en)),
          h('div.mid', h('i', '身份专项'), h('b', st.cn)),
          h('div.fig', { style: 'background:' + (side === 'a' ? '#2e9be8' : '#12c79b') }));
      }
      H.identity.appendChild(h('div.idtitle',
        h('b', '双方选手入场，确认身份专项'),
        h('i', 'SPECIALIZED TECHNICAL SUPPORT')));
      H.identity.appendChild(h('div.idbar', panel(sa, 'a'), panel(sb, 'b')));
      H.identity.classList.add('on');
      setTimeout(function () { H.identity.classList.remove('on'); H.showTask(1, onDone); }, 2600);
    };

    /* ---------------- 阶段任务卡 ---------------- */
    H.showTask = function (stage, onDone) {
      clear(H.taskcard);
      var obj = b.meta.objectives;
      var list = (stage === 1 ? [obj[0]] : [obj[1], obj[2]]).filter(Boolean);
      if (!list.length) { if (typeof onDone === 'function') onDone(); return; }   // 空态兜底：不抛异常
      H.taskcard.appendChild(h('div.tc',
        h('div.tc-left',
          h('div.tc-logo'), h('div.tc-live', 'LIVE')),
        h('div.tc-right',
          h('div.tc-stage', 'STAGE.' + stage),
          h('div.tc-type', list[0].cn),
          h('div.tc-objs', list.map(function (o) {
            return h('div.tc-obj', h('span.orb'), h('span', o.text));
          }))),
        h('div.tc-marquee')));
      H.taskcard.classList.add('on');
      setTimeout(function () {
        H.taskcard.classList.remove('on');
        if (typeof onDone === 'function') onDone();
      }, 3200);
    };

    /* ---------------- 休息 ---------------- */
    /* 官方 03 §7.3 抄录的 D_p02 截图文案：「休息时间 7s · 等待队员抵达」「跳过休息」。 */
    H.showRest = function (dur) {
      clear(H.rest);
      H.rest._end = performance.now() + dur * 1000;
      H.rest.appendChild(h('div.rstbar',
        h('div.rside', '等待队员抵达', h('span.dots', '…')),
        h('div.rmid',
          h('div.rnum', String(Math.ceil(dur)) + 's'),
          h('div.rlabel', '休息时间'),
          h('button.rskip', { onclick: function () { ui.skipRest(); } }, '跳过休息')),
        h('div.rside.right', '等待队友跳过', h('span.dots', '…'))));
      H.rest.classList.add('on');
    };
    H.hideRest = function () { H.rest.classList.remove('on'); };

    /* ---------------- 额外增益（官方：第一阶段结束击倒补给员的奖励） ---------------- */
    H.showSupply = function (buff) {
      if (!buff) return;
      var el = h('div.hud-supply',
        h('div.sl-title', '额外增益效果'),
        h('div.sl-name', buff.cn),
        h('div.sl-cond', buff.cond || ''));
      H.el.appendChild(el);
      setTimeout(function () { el.classList.add('out'); }, 4200);
      setTimeout(function () { el.remove(); }, 5000);
    };

    /* ---------------- 任务完成 ---------------- */
    H.showDone = function () { H.done.style.display = ''; H.done.classList.add('on'); };

    /* ---------------- 飘字 ---------------- */
    H.toast = function (txt, color) {
      var t = h('div.htoast', { style: 'border-left-color:' + (color || '#18b7f0') }, txt);
      H.toasts.appendChild(t);
      setTimeout(function () { t.classList.add('out'); }, 1800);
      setTimeout(function () { t.remove(); }, 2400);
    };

    H.buildDeck();
    return H;
  }

  /** 供 net.js / battle-screen 使用：直接刷新延迟文本 */
  function setPing(ms) {
    if (!CURRENT || !CURRENT.ping) return;
    var v = (typeof ms === 'number' && ms > 0) ? ms : 0;
    CURRENT._pingTxt = v ? v + 'ms' : '--ms';
    CURRENT.ping.textContent = CURRENT._pingTxt;
    CURRENT.ping.style.display = '';
  }

  w.BHUD = { build: build, setPing: setPing };
})(window);