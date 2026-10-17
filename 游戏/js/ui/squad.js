/* ==========================================================================
   促融共竞 · 编队与比赛风格（官方版式）
   高顺位 ≤ 10 / 低顺位 ≤ 20 / 合计 ≥ 20；三个独立编队页签
   ========================================================================== */
(function (w) {
  'use strict';
  var h = w.K.h, clear = w.K.clear, CR = w.CR, C = w.UICommon, S = w.Store.S;

  var PROFS = [
    { k: 'all', cn: '全部', icon: null },
    { k: '先锋', cn: '先锋' }, { k: '近卫', cn: '近卫' }, { k: '重装', cn: '重装' },
    { k: '狙击', cn: '狙击' }, { k: '术师', cn: '术师' }, { k: '医疗', cn: '医疗' },
    { k: '辅助', cn: '辅助' }, { k: '特种', cn: '特种' }
  ];

  /* ==========================================================================
     布局自适应（第 5C 轮）
     --------------------------------------------------------------------------
     用户口径：「低顺位时下方备选干员池显示不全（高度被挤压，最好优化整个界面的显示逻辑）」。
     实测（1920x1080，布局像素）：本屏 body 可用高 964；页签 64 + 风格面板 186 + 顺位条 67
     + 提示条 62 + 编队网格 378 → 候选池只剩 175（池内滚动区 131），而 24 张卡排两行需要 308 ——
     第二行整行被切掉，窗口又隐藏滚动条，肉眼就是「显示不全 / 高度被挤压」。
     现在的规则（三段式）：
       1) 编队网格 flex:none，高度 = 行数 × --sg-h；
       2) 候选池 flex:1 吃掉剩下的**全部**高度；
       3) 池内卡高 --sp-h = (池内可用高 − 内边距 − 行间距) / 行数，整行整除、不出现半张卡；
          若池子仍矮到卡片低于下限，回头把编队网格再压一档重算（最多 5 轮）。
     量测必须发生在 body 已插入 DOM 之后：offset/clientHeight 只对已布局的元素有效。
     ========================================================================== */
  var GRID_CARD_MAX = 178, GRID_CARD_MIN = 118, GRID_GAP = 10, GRID_PAD = 12;
  var POOL_CARD_MIN = 104, POOL_CARD_MAX = 226, POOL_GAP = 8, POOL_PAD = 24;
  var POOL_CARD_TARGET = 140;   // 候选池卡片的「理想高」：先按它定网格行高，再回算池内卡高
  /**
   * 把「编队网格 + 候选池」两块的高度一次性算准。
   * 只用**一次**量测（此刻的 DOM 已经按默认值布局过）：容器高、网格与池子之外所有固定高度、
   * 池子的固定附件（边框 + 池头 + 分页条）。之后是纯代数，不再依赖「改样式 → 再读一次」——
   * 实测在 Blink 里对继承型自定义属性的改动做强制重排读取会拿到上一次的值（4 次迭代全是 233），
   * 所以这里改成解方程而不是迭代逼近。
   *   A = 容器高 − 其它固定块 − 池子附件                      …… 网格 + 池内滚动区 的总高
   *   avail = A − 网格内边距/行距 − 池内边距/行距
   *   gridRows·G + poolRows·P = avail
   */
  function fitLayout(body, grid, gridRows, wrap, strip, poolRows) {
    var fixed = 0;
    Array.prototype.slice.call(body.children).forEach(function (c) {
      if (c === grid || c === wrap) return;
      var cs = getComputedStyle(c);
      fixed += c.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
    });
    var wrapCS = getComputedStyle(wrap);
    var wrapChrome = wrap.offsetHeight - strip.clientHeight;   // 上下边框 + 池头 + 分页条（与卡高无关）
    var avail = body.clientHeight - fixed - (parseFloat(wrapCS.marginBottom) || 0) - wrapChrome
      - GRID_PAD - GRID_GAP * (gridRows - 1)
      - POOL_PAD - POOL_GAP * (poolRows - 1);
    var G = Math.round((avail - poolRows * POOL_CARD_TARGET) / gridRows);
    G = Math.max(GRID_CARD_MIN, Math.min(GRID_CARD_MAX, G));
    var P = Math.floor((avail - gridRows * G) / poolRows);
    P = Math.max(POOL_CARD_MIN, Math.min(POOL_CARD_MAX, P));
    grid.style.setProperty('--sg-h', G + 'px');
    strip.style.setProperty('--sp-h', P + 'px');
    return { g: G, p: P, rows: poolRows, avail: avail };
  }

  w.Router.register('squad', function () {
    var el = h('div');
    var host = h('div', { style: 'position:absolute;inset:0' });
    el.appendChild(host);

    var proj = 'normal', rank = 'high', prof = 'all', selSlot = -1, page = 0;

    function R() { return CR.getRoster(proj); }
    function pool() {
      // 排除没有任何立绘的干员（Misery / Raidian / Mechanist / 预备干员部分职阶…），
      // 否则会在候选区出现空白卡，编队里也放不进去。
      var list = (w.GD_OPS || []).filter(function (o) {
        if (!o.id || !o.name) return false;
        if (w.CR_HAS_ART && !w.CR_HAS_ART[o.id]) return false;
        return true;
      });
      if (prof !== 'all') list = list.filter(function (o) { return o.cls === prof; });
      list.sort(function (a, b) { return (b.rar || 1) - (a.rar || 1) || (a.cost || 99) - (b.cost || 99); });
      return list;
    }
    function inRoster(id) { var r = R(); return r.high.indexOf(id) >= 0 || r.low.indexOf(id) >= 0; }

    function render() {
      clear(host);
      host.appendChild(h('div.raceBG'));
      host.appendChild(h('div.watermark', { style: 'right:-40px;bottom:60px;font-size:130px;transform:rotate(-4deg)' }, 'SQUAD'));
      var strip0 = h('div.topstrip',
        h('img.ts-logo', { src: 'assets/logo02.png' }), h('span.live', 'LIVE'),
        h('b', '编队与比赛风格'), h('span.dim', 'SQUAD'),
        h('div.grow'),
        h('span.dim', '每支队伍至少 20 名干员才可参赛 · 高顺位 ≤ 10 · 低顺位 ≤ 20'),
        h('button.ak-pill.tealbtn', { onclick: function () { w.Router.go('home'); } }, '返回大厅'),
        C.helpBtn({
          title: '操作指引',
          items: [
            { label: '官方：如何配置合适的队伍', en: 'SQUAD', run: function () { CR.openManual('squad-1'); } },
            { label: '官方：比赛风格指南', en: 'STYLE', run: function () { CR.openManual('squad-2'); } }
          ]
        }));
      var eb = CR.engBadge ? CR.engBadge() : null;
      if (eb) strip0.appendChild(eb);
      host.appendChild(strip0);

      /* 左侧：职业筛选 */
      var side = h('div', { role: 'tablist', 'aria-label': '职业筛选',
        style: 'position:absolute;left:0;top:72px;bottom:44px;width:96px;background:var(--ef-ink);display:flex;flex-direction:column;align-items:center;padding:10px 0;gap:6px' });
      PROFS.forEach(function (p) {
        /* BUG（已修）：原条件写的是 p.icon === null，但 PROFS 里职业项根本没有 icon 字段（undefined），
           恒假 → 八个职业图标全部不渲染，左栏只剩一行小字。见 文档/82c 截图 z_squad_rail_before。 */
        var isAll = p.k === 'all';
        side.appendChild(h('button', {
          type: 'button', role: 'tab', 'aria-selected': prof === p.k ? 'true' : 'false', title: p.cn,
          style: 'width:74px;height:56px;display:flex;flex-direction:column;align-items:center;justify-content:center;cursor:pointer;' +
            'border:0;font-family:inherit;background:' + (prof === p.k ? 'var(--ef-signal)' : 'transparent') + ';color:' + (prof === p.k ? 'var(--ef-signal-ink)' : 'rgba(255,255,255,.55)'),
          onclick: function () { prof = p.k; page = 0; render(); }
        },
          /* 官方职业图标有两套：icon_profession_x.png 是「不透明白底板 + 深色字形」（亮底用，见
             screens.css .pc-prof img 的 mix-blend-mode:multiply），icon_profession_x_lighten.png 才是
             官方给深色背景准备的浅色版。深色导轨上必须用 _lighten——用原图会得到一块纯白方块
             （brightness(0) invert(1) 更糟，整块白），用原图不处理则深色字形看不见。 */
          isAll ? h('div', { style: 'font-size:22px' }, '▦')
                : h('img', { src: w.K.clsIcon(p.k).replace(/\.png$/, '_lighten.png'), alt: '', draggable: 'false',
                    style: 'width:30px;height:30px;object-fit:contain;' + (prof === p.k ? '' : 'opacity:.6') }),
          h('div', { style: 'font-size:11px;margin-top:2px' }, p.cn)));
      });
      host.appendChild(side);

      /* 主体 */
      var body = h('div', { style: 'position:absolute;left:96px;right:0;top:72px;bottom:44px;display:flex;flex-direction:column' });

      /* 编队页签（常规队/足球队/堡垒队） */
      var projBar = h('div', { role: 'tablist', 'aria-label': '编队项目', style: 'display:flex;gap:0;padding:14px 26px 0' });
      [['normal', '常规队'], ['soccer', '足球队'], ['fortress', '堡垒队']].forEach(function (p, pi) {
        projBar.appendChild(h('button', {
          type: 'button', role: 'tab', 'aria-selected': proj === p[0] ? 'true' : 'false',
          'data-proj': p[0],
          title: '切换到' + p[1] + '（项目 ' + (pi + 1) + ' / 3）',
          style: 'padding:12px 40px;border:0;font-family:inherit;font-size:20px;cursor:pointer;' +
            'background:' + (proj === p[0] ? '#fff' : 'rgba(0,0,0,.10)') + ';color:' + (proj === p[0] ? 'var(--ef-ink)' : 'var(--ef-ink-2)'),
          onclick: function () { proj = p[0]; selSlot = -1; render(); }
        }, p[1]));
      });
      projBar.appendChild(h('div.grow'));
      var r0 = R();
      var need = 20 - (r0.high.length + r0.low.length);
      projBar.appendChild(h('div', {
        style: 'align-self:center;font-size:16px;padding:6px 16px;' + (need > 0 ? 'background:var(--ef-paper-3);color:var(--ef-oxblood)' : 'background:var(--ef-signal);color:var(--ef-signal-ink);box-shadow:inset 0 0 0 1px var(--ef-ink)')
      }, need > 0 ? ('编队不足：还需 ' + need + ' 名干员') : '编队已满足参赛条件'));
      body.appendChild(projBar);

      /* ---------------- 比赛风格（6 种，本项目独立保存，战斗内生效） ----------------
         数值来自 data/styles.js（PRTS 项目规则书）；战斗侧由 CR.styleOf('A') 读取 S.styles[proj]。 */
      var STYLES = w.CR.styles || [];
      var curKey = (S.styles && S.styles[proj]) || 'basic';
      var cur = null;
      for (var si = 0; si < STYLES.length; si++) if (STYLES[si].key === curKey) cur = STYLES[si];
      if (!cur) { cur = STYLES[0] || null; curKey = cur ? cur.key : 'basic'; }
      /* 风格面板（第 5C 轮压扁）：原来是「标题行 + 6 个按钮 + 多行优缺点」竖排 186px。
         这一屏的纵向预算本来就紧（候选池就是被它挤到只剩一行的），改成**一行**：
         标题 + 6 个风格按钮（英文名进 title，不再占按钮宽度）+ 右侧优缺点说明。
         实测整块从 186px 降到 ~90px，省下的高度全部让给候选池。 */
      var styleRow = h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;flex:none' });
      STYLES.forEach(function (st) {
        var on = st.key === curKey;
        styleRow.appendChild(h('button', {
          title: st.cn + '（' + st.en + '）：' + (st.pros || []).join('；') + ((st.cons && st.cons.length) ? '　／　代价：' + st.cons.join('；') : ''),
          style: 'display:flex;align-items:center;gap:7px;padding:7px 14px;font-family:inherit;font-size:17px;cursor:pointer;' +
            'border:2px solid ' + (on ? st.color : '#d2d2d2') + ';background:' + (on ? st.color : '#fff') + ';color:' + (on ? '#fff' : 'var(--ef-ink)'),
          onclick: function () { S.styles[proj] = st.key; w.Store.save(); render(); }
        },
          h('img', { src: 'assets/ui/multiv3/' + st.icon + '.png', style: 'width:22px;height:22px;object-fit:contain' }),
          h('b', null, st.cn)));
      });
      var styleInfo = h('div', { style: 'flex:1 1 300px;min-width:260px;font-size:14px;line-height:1.7;color:#444' },
        h('div', { style: 'color:var(--ef-ink-3)' }, '本项目独立保存 · 开战后生效 · 当前：' + (cur ? (cur.cn + ' ' + cur.en) : '基础')),
        cur ? h('div', null, (cur.pros || []).map(function (t) { return '＋ ' + t; }).join('　')) : null,
        cur && cur.cons && cur.cons.length ? h('div', { style: 'color:var(--ef-oxblood)' }, cur.cons.map(function (t) { return '－ ' + t; }).join('　')) : null,
        cur && cur.item ? h('div', { style: 'color:var(--ef-ink-2)' }, '携带物：' + cur.item.cn + ' — ' + cur.item.desc) : null);
      body.appendChild(h('div', { style: 'margin:10px 26px 0;padding:10px 18px;background:var(--ef-paper-2);border:1px solid var(--ef-line);box-shadow:var(--ef-panel-shadow)' },
        h('div', { style: 'display:flex;align-items:center;gap:14px;flex-wrap:wrap' },
          h('b', { style: 'font-size:20px;color:var(--ef-ink);flex:none' }, '比赛风格'),
          styleRow, styleInfo)));

      /* 高/低顺位 */
      var rankBar = h('div', { role: 'tablist', 'aria-label': '编队顺位',
        style: 'display:flex;align-items:center;gap:16px;padding:10px 26px 4px' });
      [['high', '高顺位', 10], ['low', '低顺位', 20]].forEach(function (t) {
        rankBar.appendChild(h('button', {
          type: 'button', role: 'tab', 'aria-selected': rank === t[0] ? 'true' : 'false', 'data-rank': t[0],
          style: 'padding:10px 32px;border:0;font-family:inherit;font-size:19px;cursor:pointer;border-radius:2px;' +
            'background:' + (rank === t[0] ? 'var(--ef-signal)' : 'var(--ef-paper-3)') + ';color:' + (rank === t[0] ? 'var(--ef-signal-ink)' : 'var(--ef-ink-2)') + ';font-weight:700;letter-spacing:.06em',
          onclick: function () { rank = t[0]; selSlot = -1; page = 0; render(); }
        }, t[1] + '（' + R()[t[0]].length + ' / ' + t[2] + '）'));
      });
      rankBar.appendChild(h('div.grow'));
      rankBar.appendChild(h('button', {
        style: 'padding:10px 22px;border:1px solid var(--ef-ink);background:var(--ef-paper-2);color:var(--ef-ink);font-family:inherit;font-size:16px;cursor:pointer',
        onclick: function () {
          w.K.confirm('快捷编队', '按星级与费用自动填满当前顺位？', function () {
            var r = R();
            var auto = CR.defaultRoster(proj);
            r[rank] = auto[rank].slice(0, rank === 'high' ? 10 : 20);
            w.Store.save(); render();
          });
        }
      }, '快捷编队'));
      rankBar.appendChild(h('button', {
        style: 'padding:10px 22px;border:1px solid var(--ef-ink);background:var(--ef-paper-2);color:var(--ef-ink);font-family:inherit;font-size:16px;cursor:pointer;margin-left:8px',
        onclick: function () {
          w.K.confirm('清空', '清空当前顺位的全部干员？', function () { R()[rank] = []; selSlot = -1; w.Store.save(); render(); });
        }
      }, '清空本顺位'));
      rankBar.appendChild(h('button', {
        style: 'padding:10px 22px;border:0;background:var(--ef-signal);color:var(--ef-signal-ink);box-shadow:inset 0 0 0 1px var(--ef-ink);font-family:inherit;font-size:16px;font-weight:700;cursor:pointer;margin-left:8px',
        onclick: function () { w.Router.go('room', { view: 'pick' }); }
      }, '去参赛 →'));
      body.appendChild(rankBar);

      /* ---------------- 编队网格（第 5C 轮：高度交给 fitLayout 算） ----------------
         原来卡高是写死的 178px，而这一屏还有「候选池」这个会抢高度的兄弟节点，
         两者一起超预算时 flex 会把网格压扁 —— 卡片被压成 153px、池子被压到只剩 131px。
         现在网格 flex:none + 由 --sg-h 变量统一给高度，fitLayout() 在插入 DOM 后
         按实测剩余高度统一分配「网格行高 + 池内卡高」，两边都不裁切。 */
      var r = R();
      var maxN = rank === 'high' ? 10 : 20;
      var gridRows = maxN > 10 ? 2 : 1;   // 高顺位 10 张一行；低顺位 20 张两行
      var grid = h('div.squadGrid', { style: 'display:grid;grid-template-columns:repeat(10,112px);gap:10px;padding:6px 26px;flex:none' });
      for (var i = 0; i < maxN; i++) {
        var id = r[rank][i];
        if (!id) {
          grid.appendChild(h('button.pcard.empty', {
            type: 'button', 'aria-label': '第 ' + (i + 1) + ' 格（空）：点击选中后从下方选择干员放入',
            style: 'cursor:pointer' + (selSlot === i ? ';outline:4px solid var(--cy);outline-offset:-4px' : ''),
            onclick: function (ix) { return function () { selSlot = ix; w.K.toast('已选中第 ' + (ix + 1) + ' 格，点击下方干员放入'); render(); }; }(i)
          }));
          continue;
        }
        var o = CR.opById(id) || CR.opByName(id);
        var card = h('button.pcard' + (selSlot === i ? '.sel' : ''), {
          type: 'button',
          'aria-label': '第 ' + (i + 1) + ' 格 ' + (o ? o.name : id) + '：点击选中，再次点击移出编队',
          'aria-pressed': selSlot === i ? 'true' : 'false',
          title: '点击选中 / 再次点击移除',
          onclick: function (ix) { return function (ev) {
            ev.stopPropagation();
            if (selSlot === ix) { r[rank].splice(ix, 1); selSlot = -1; w.Store.save(); render(); }
            else { selSlot = ix; render(); }
          }; }(i)
        },
          h('div.pc-handle'),
          h('div.pc-art', { style: 'background-image:url(' + w.K.opIcon(o ? o.name : id) + ')' }),
          h('div.pc-prof', h('img', { src: w.K.clsIcon(o ? o.cls : '近卫') })),
          h('div.pc-name', o ? o.name : id),
          h('div.pc-bar'),
          h('span', { 'aria-hidden': 'true',
            style: 'position:absolute;right:2px;top:2px;width:22px;height:22px;background:rgba(0,0,0,.6);color:#fff;' +
            'display:flex;align-items:center;justify-content:center;font-size:14px;z-index:4', onclick: function (ix) { return function (ev) { ev.stopPropagation(); ev.preventDefault(); r[rank].splice(ix, 1); selSlot = -1; w.Store.save(); render(); }; }(i) }, '✕'));
        grid.appendChild(card);
      }
      body.appendChild(grid);

      /* ---------------- 候选干员池 ----------------
         每页 24 张 = 12 列 × 2 行。
         第 5C 轮把原来「网格布局」换成 flex-wrap：一是卡片宽高都能用变量精确控制，
         二是绕开 endfield.css:1484 那条 [data-screen="squad"] div[style*="repeat(12, 1fr)"] > .pcard
         的固定高度（142px!important）—— 池内卡高现在由 fitLayout() 按实测剩余高度反算。 */
      var list = pool();
      var perPage = 24;
      var maxPage = Math.max(0, Math.ceil(list.length / perPage) - 1);
      if (page > maxPage) page = maxPage;
      var shown = list.slice(page * perPage, page * perPage + perPage);
      var poolRows = Math.max(1, Math.min(2, Math.ceil(shown.length / 12)));

      /* 操作提示（可关闭 / 不再提示）：随选中态换文案。第 5C 轮并进池子标题行，
         省下原来单独占的一整条（52px + 上下边距）。 */
      var hint = C.tip({
        id: 'squad-op', plain: true, ic: '▼',
        text: selSlot >= 0 ? ('已选中第 <b>' + (selSlot + 1) + '</b> 格 —— 点下方干员替换，或按 Esc 取消')
                           : '点下方干员加入编队；点上方的卡片可选中 / 再点一次移出。'
      });
      var strip = h('div.squadPool', { style: 'flex:1;min-height:0;overflow:auto;display:flex;flex-wrap:wrap;align-content:flex-start;gap:8px;padding:12px' });
      if (!shown.length) {
        // 空态引导（可关闭 / 不再提示）：按职业筛选后一个都没有时给出下一步
        strip.appendChild(h('div', { style: 'margin:auto;width:100%;max-width:620px' }, C.empty({
          id: 'squad-empty', title: '当前筛选下没有可编入的干员', en: 'No Operator',
          hint: '换一个左侧职业页签，或点「▦ 全部」查看所有干员；已经编入的干员会显示为半透明。',
          actions: [{ label: '▦ 全部干员', signal: true, onclick: function () { prof = 'all'; page = 0; render(); } },
                    { label: '返回大厅', onclick: function () { w.Router.go('home'); } }]
        })));
      }
      shown.forEach(function (o) {
        var used = inRoster(o.id);
        strip.appendChild(h('button.pcard', {
          type: 'button',
          /* 宽度 = (池内宽 - 11 个 8px 间距) / 12；高度由 --sp-h 给（fitLayout 反算） */
          style: 'width:calc((100% - 88px) / 12);' + (used ? 'opacity:.35;' : ''),
          'aria-label': o.name + ' · ' + o.cls + ' · ' + (o.rar || 0) + '星 · ' + (o.cost || '?') + '费' + (used ? '（已在编队中）' : '，点击编入当前顺位'),
          title: o.name + ' · ' + o.cls + ' · ' + (o.rar || 0) + '★ · ' + (o.cost || '?') + '费' + (used ? '（已在编队中）' : ''),
          onclick: function () { addOp(o); }
        },
          h('div.pc-art', { style: 'background-image:url(' + w.K.opIcon(o.name) + ')' }),
          h('div.pc-lv', { style: 'font-size:11px' }, (o.rar || 0) + '★'),
          h('div.pc-name', o.name),
          h('div.pc-bar', { style: 'background:' + w.K.rarColor(o.rar) })));
      });
      var pager = h('div.squadPager',
        h('button', { type: 'button', style: 'padding:6px 18px;border:1px solid var(--ef-line-2);background:var(--ef-paper-2);cursor:pointer;font-family:inherit;color:inherit', onclick: function () { page = Math.max(0, page - 1); render(); } }, '‹ 上一页'),
        h('span', '第 ' + (page + 1) + ' / ' + (maxPage + 1) + ' 页　共 ' + list.length + ' 名'),
        h('button', { type: 'button', style: 'padding:6px 18px;border:1px solid var(--ef-line-2);background:var(--ef-paper-2);cursor:pointer;font-family:inherit;color:inherit', onclick: function () { page = Math.min(maxPage, page + 1); render(); } }, '下一页 ›'));
      var candWrap = h('div.squadPoolWrap',
        h('div.squadPoolHead',
          h('b', '备选干员池'),
          h('span.squadPoolCnt', '每页 24 名 · 共 ' + list.length + ' 名可编入'),
          h('div.grow'),
          hint || null),
        strip, pager);
      if (hint) candWrap.classList.add('has-tip');
      body.appendChild(candWrap);

      host.appendChild(body);
      /* 插入 DOM 之后再做一次布局分配（量的是真实渲染值，见 fitLayout 注释） */
      fitLayout(body, grid, gridRows, candWrap, strip, poolRows);
      host.appendChild(C.marquee());
    }

    function addOp(o) {
      var r = R();
      if (inRoster(o.id)) {
        // 已在编队：若在另一顺位，先移除再放入
        if (r.high.indexOf(o.id) >= 0) { w.K.toast('已在【高顺位】中，请先移除'); return; }
        if (r.low.indexOf(o.id) >= 0) { w.K.toast('已在【低顺位】中，请先移除'); return; }
      }
      var maxN = rank === 'high' ? 10 : 20;
      if (selSlot >= 0 && selSlot < r[rank].length) {
        r[rank][selSlot] = o.id; selSlot = -1; w.Store.save(); render(); return;
      }
      if (r[rank].length >= maxN) { w.K.toast('已达上限 ' + maxN + '，请先移除一名'); return; }
      r[rank].push(o.id); w.Store.save(); render();
    }

    /* Esc 取消选中：原来没有路由守卫 —— 在别的界面上按 Esc 也会重渲这个已经离屏的编队页。
       监听本身仍在模块级只注册一次（不能每次 onEnter 都 addEventListener，否则会叠加）。 */
    window.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || selSlot < 0) return;
      if (!w.Router || !w.Router.current || w.Router.current() !== 'squad') return;
      selSlot = -1; render();
    });

    return { el: el, theme: 'light', onEnter: function () { selSlot = -1; page = 0; render(); } };
  });
})(window);
