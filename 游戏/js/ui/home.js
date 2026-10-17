/* ==========================================================================
   促融共竞 · 活动大厅（主界面）
   --------------------------------------------------------------------------
   第 97 轮（W2）：
     · 底纹：原来的**铺满整屏的 96px 栅格线**（.hm-grid）撤销，换成
       「**分区域等高线**」——3 个有边界的区块（品牌区右侧 / 信息带下方 / 右栏底部）
       各铺一层官方等高线纹理，区块之间与四周留白（.hm-contour.k-*，见 endfield.css 18.3）。
     · 强调色统一钴蓝；版式节奏（间距 / 对齐 / 卡片一致性）在 18.3 里统一收口。
     · 引导：首次进入弹「新手引导」（分步聚光灯，可跳过 / 不再提示），
       顶栏常驻「? 操作指引」，工程模式给一条可关闭的说明提示。
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, $ = w.K.$;
  var CR = w.CR, C = w.UICommon;

  /* 新手引导的四步（锚点都是页面上真实存在的元素） */
  var TOUR = [
    { sel: '.hm-item', title: '四条主线都在这', en: 'Main Menu',
      desc: '关卡一览 / 编队与比赛风格 / 赛季手册 / 赛事热度奖励 —— 左侧主菜单从上到下就是完整的活动流程。' },
    { sel: '#hm-quick', title: '快速匹配进一局', en: 'Find Match',
      desc: '匹配分三段：参赛通道 → 匹配协作者 → 赛前准备。系统自动配一位协作者，进房后即可选项目开打。' },
    { sel: '.hm-stat', title: '嘉奖印章决定解锁', en: 'Stamps / Heat',
      desc: '每场最多 3 枚嘉奖印章；印章既换奖励，也决定高级赛 / 特级赛的解锁门槛。' },
    { sel: '#hm-manual', title: '不懂就看玩法说明', en: 'How to Play',
      desc: '官方 14 页说明原页随时可查：组队、匹配、编队、赛前准备、共竞里程与选手影集。' }
  ];

  function build() {
    var el = h('div.hm');
    /* 分区域等高线（不是全屏覆盖）：三个区块，各自带遮罩淡出。
       必须排在 .hm-scrim（纸色渐变遮罩）**之后**，否则会被遮罩盖掉。 */
    el.appendChild(h('div.hm-kv'));
    el.appendChild(h('div.hm-scrim'));
    el.appendChild(h('div.hm-contour.k-brand'));
    el.appendChild(h('div.hm-contour.k-foot'));
    el.appendChild(h('div.hm-contour.k-side'));
    el.appendChild(h('div.hm-scan'));

    /* 顶部赛事条 */
    var strip = h('div.topstrip',
      h('img.ts-logo', { src: 'assets/logo02.png' }),
      h('span.live', 'LIVE'),
      h('b', '促融共竞 #2'),
      h('span.dim', 'RHODES ISLAND ICEBREAKER GAMES #2'),
      h('div.grow'),
      h('span.dim', '作战结束时间 ' + CR.activityWindow().endText),
      h('b', { style: 'color:#9fb4ff;font-size:17px' }, '剩余 ' + CR.activityWindow().remainText),
      h('span.dim', CR.me.name + CR.me.tag),
      h('button.ak-pill.tealbtn', { id: 'hm-manual', type: 'button', title: '官方玩法说明（14 页原页）',
        onclick: function () { CR.openManual('entry-1'); } }, '玩法说明'),
      C.helpBtn({
        title: '操作指引 / 重放新手引导',
        items: [
          { label: '重放新手引导（大厅）', en: 'TOUR', run: function () { CR.Guide.tour(TOUR, { id: 'home', force: true }); } },
          { label: '查看玩法说明（14 页官方原页）', en: 'MANUAL', run: function () { CR.openManual('entry-1'); } }
        ]
      }));
    var eb = CR.engBadge ? CR.engBadge() : null;
    if (eb) strip.appendChild(eb);
    el.appendChild(strip);

    /* ---------------- 左：品牌 + 主菜单 ---------------- */
    var left = h('div.hm-left');
    left.appendChild(h('div.hm-brand',
      h('img', { src: 'assets/logo02.png', alt: 'RHODES ISLAND' }),
      h('div.hm-bt', '促融共竞', h('em', '#2'))));
    left.appendChild(h('div.hm-en', 'RHODES ISLAND ICEBREAKER GAMES #2'));

    left.appendChild(h('div.hm-tags',
      h('div.hm-tag', h('span', '活动期间 ' + CR.activityWindow().periodText)),
      h('div.hm-tag.t2', h('span', '限时活动 · 双人共竞')),
      h('div.hm-tag.t3', h('span', '房间 ' + CR.room.code.slice(0, 6)))));

    /* 工程模式说明提示（可关闭 / 不再提示）——只在工程模式开启时出现 */
    if (CR.engOn && CR.engOn()) {
      var et = C.tip({
        id: 'home-eng', ic: '⚙',
        text: '<b>工程模式</b>（?eng=1，默认开）：全部关卡 / 封存玩法 / 解锁门槛都已放行，供逐屏验收；地址后加 <b>?eng=0</b> 回到正式口径。'
      });
      if (et) left.appendChild(h('div', { style: 'margin-top:20px;max-width:900px' }, et));
    }

    left.appendChild(h('div.ef-sec', { style: 'margin-top:24px' },
      h('b', '主菜单'), h('span.ef-kicker', 'Main Menu')));
    var nav = h('div.hm-nav');
    function navItem(en, icon, title, sub, go) {
      return h('button.hm-item', { onclick: go },
        h('span.hi-ic', icon),
        h('span.hi-tx', h('b', title), h('span', sub)),
        h('span.hi-en', en),
        h('span.hi-go', '▶'));
    }
    nav.appendChild(navItem('STAGES', '▤', '关卡 · 项目一览', '常规项目 / 阵地足球 / 堡垒守御 / 障碍漂航 · 初级赛 · 高级赛 · 特级赛', function () { w.Router.go('stages'); }));
    nav.appendChild(navItem('SQUAD', '☰', '编队与比赛风格', '高顺位 ≤ 10 · 低顺位 ≤ 20 · 至少 20 名干员；六种比赛风格与携带物', function () { w.Router.go('squad'); }));
    nav.appendChild(navItem('MANUAL', '✎', '赛季手册', '共竞里程 · 称号 · 选手影集', function () { w.Router.go('manual'); }));
    nav.appendChild(navItem('HEAT', '✦', '赛事热度奖励', '参赛认证-S2 兑换 · 一人车队·贾维 时装', function () { w.Router.go('heat'); }));
    left.appendChild(nav);

    /* 主菜单下方的信息带：活动要点 / 参与方式 / 赛季手册 三类小卡 */
    var info = h('div.hm-info');
    [['活动要点', '双人共竞 · 各自守护目标点', '本活动不消耗理智，训练场随时开放'],
     ['参与方式', '快速匹配 / 组队参加 / 局域网联机', '每场最多 3 枚嘉奖印章，可换比赛风格指南'],
     ['赛季手册', '共竞里程 · 称号 · 选手影集', '赛事热度分级累计（1–5 级各 60 点，逐段提高），奖励一次性领取']]
      .forEach(function (t) {
        info.appendChild(h('div.hm-ifc',
          h('b', t[0]), h('span', t[1]), h('i', t[2])));
      });
    left.appendChild(info);
    el.appendChild(left);

    /* ---------------- 右：选手 + 数据 + 行动 ---------------- */
    var right = h('div.hm-right');
    right.appendChild(h('div.hm-card.acc', h('div.hm-me',
      h('div.me-av', { style: 'background-image:url(' + w.K.opIcon('阿米娅') + ')' }),
      h('div.me-tx', h('b', CR.me.name), h('span', 'ID ' + CR.me.id + ' · ' + CR.me.tag)),
      h('div.me-lv', h('i', 'LV'), h('b', String(CR.me.lv))))));

    right.appendChild(h('div.hm-stats',
      h('div.hm-stat', h('i', '赛事热度'), h('b', 'Lv.' + w.Store.S.heat.level)),
      h('div.hm-stat.gold', h('i', '嘉奖印章'), h('b', String(w.Store.S.cert))),
      h('div.hm-stat.red', h('i', '房间编号'), h('b', CR.room.code.slice(0, 6)))));

    /* 热度进度：每级所需热度不是常数（官方 60/70/80/90/100/110/120，见 common.js CR.heatNeed） */
    var heatLv = w.Store.S.heat.level, heatNeed = w.CR.heatNeed ? w.CR.heatNeed(heatLv) : 60;
    var heatMaxed = heatNeed <= 0;
    right.appendChild(h('div.hm-card',
      h('div.hc-h', h('span', '赛事热度进度'), h('b', heatMaxed ? 'MAX' : (w.Store.S.heat.exp + ' / ' + heatNeed))),
      h('div.hm-bar', { role: 'progressbar', 'aria-label': '赛事热度进度',
        'aria-valuemin': '0', 'aria-valuemax': String(heatMaxed ? 1 : heatNeed), 'aria-valuenow': String(heatMaxed ? 1 : Math.min(heatNeed, w.Store.S.heat.exp)) },
        h('i', { style: 'width:' + (heatMaxed ? 100 : Math.min(100, w.Store.S.heat.exp / heatNeed * 100)) + '%' })),
      h('div.hc-n', '获得【参赛认证-S2】提升赛事热度等级（Lv.' + heatLv + (heatMaxed ? ' 已满级' : '，再 ' + Math.max(0, heatNeed - w.Store.S.heat.exp) + ' 点升级') + '）；每累计 10 枚嘉奖印章可获得 1 个【比赛风格指南】，每场最多 3 枚。')));

    var btns = h('div.hm-btns');
    /* 只有「快速匹配」这条**单机 AI 协作**流程才允许房间里出现 AI 队友
       （match.js 在三段匹配成功后置 CR.mate.isAI = true）。 */
    /* 第 5C 轮：这三个入口都是「开一局新的单机局」，顺手把上一局残留的 ready 清掉，
       否则房间里会显示「AI 队友已准备」，而开局门控不会因此触发（用户报的脏状态）。 */
    function clearAiMate() {
      if (CR.mate) { CR.mate.isAI = false; CR.mate.ready = false; }
      if (CR.me) CR.me.ready = false;
    }
    btns.appendChild(h('button.hm-btn', { id: 'hm-quick', onclick: function () { w.Router.go('match'); } }, '快速匹配'));
    btns.appendChild(h('button.hm-btn.dark', { onclick: function () { clearAiMate(); w.Router.go('room'); } }, '组队参加'));
    btns.appendChild(h('button.hm-btn.dark', { onclick: function () { clearAiMate(); CR.room.stageId = 'IG-TR-1'; CR.room.diff = 'novice'; w.Router.go('room'); } }, '训练场'));
    btns.appendChild(h('button.hm-btn.teal', { onclick: function () { if (w.CR.lan) w.CR.lan.panel(); else w.K.toast('联机模块未加载'); } }, '⇄ 局域网联机'));
    var qt = C.tip({
      id: 'home-quick-tip', plain: true, ic: 'i',
      text: '首次游玩建议先点 <b>玩法说明</b>（顶栏右上）看 14 页官方原页；训练场不计奖励，可随便试。'
    });
    if (qt) btns.appendChild(qt);
    right.appendChild(btns);
    el.appendChild(right);

    el.appendChild(C.marquee());
    return el;
  }

  w.Router.register('home', function () {
    var toured = false;
    return {
      el: build(), theme: 'dark',
      onEnter: function () {
        /* 首次进入（没看过、也没关过）才自动弹新手引导 */
        if (toured) return;
        toured = true;
        setTimeout(function () {
          if (w.Router.current() !== 'home') return;
          CR.Guide.autoTour('home', TOUR, { screen: 'home' });
        }, 650);
      }
    };
  });
})(window);
