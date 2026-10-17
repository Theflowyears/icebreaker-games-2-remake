/* 促融共竞 · 赛季手册（共竞里程 / 称号 / 选手影集） */
(function (w) {
  'use strict';
  var h = w.K.h, clear = w.K.clear, CR = w.CR, C = w.UICommon, S = w.Store.S;
  w.Router.register('manual', function () {
    var el = h('div'); var host = h('div', { style: 'position:absolute;inset:0' }); el.appendChild(host);
    var tab = 'mileage';
    /* 合影获赞合计：S.likes 是 photoId -> 赞数。共竞里程「累计获得 10 个赞」与影集页共用这一个读数。 */
    function likesTotal() {
      var n = 0, LK = S.likes || {};
      for (var k in LK) n += Number(LK[k]) || 0;
      return n;
    }
    function render() {
      clear(host);
      host.appendChild(h('div.raceBG'));
      host.appendChild(h('div.topstrip', h('img.ts-logo', { src: 'assets/logo02.png' }), h('span.live', 'LIVE'),
        h('b', '赛季手册'), h('span.dim', 'SEASON MANUAL'), h('div.grow'),
        h('span.dim', '博士 ' + CR.me.name + CR.me.tag),
        h('button.ak-pill.tealbtn', { type: 'button', title: '打开官方玩法说明对应页',
          onclick: function () { CR.openManual(tab === 'photo' ? 'photo' : 'mileage'); } }, '玩法说明'),
        h('button.ak-pill.tealbtn', { type: 'button', onclick: function () { w.Router.go('home'); } }, '返回大厅'),
        C.helpBtn({
          title: '操作指引',
          items: [
            { label: '官方：共竞里程 · 称号', en: 'MANUAL', run: function () { CR.openManual('mileage'); } },
            { label: '官方：选手影集', en: 'ALBUM', run: function () { CR.openManual('photo'); } },
            { label: '全部玩法说明（14 页）', en: 'ALL', run: function () { CR.openManual('entry-1'); } }
          ]
        })));
      var body = h('div', { style: 'position:absolute;inset:72px 0 44px 0;padding:24px 40px;overflow:auto' });
      var TABS = [['mileage', '共鸣里程'], ['title', '称号'], ['photo', '选手影集']];
      var tabs = h('div', { role: 'tablist', 'aria-label': '赛季手册分页', style: 'display:flex;gap:4px;margin-bottom:18px' });
      TABS.forEach(function (t, ti) {
        tabs.appendChild(h('button', {
          type: 'button', role: 'tab', 'aria-selected': tab === t[0] ? 'true' : 'false', 'data-tab': t[0],
          title: t[1] + '（' + (ti + 1) + ' / ' + TABS.length + '，← → 可切换）',
          style: 'padding:12px 34px;border:0;font-family:inherit;font-size:20px;cursor:pointer;font-weight:700;letter-spacing:.04em;background:' + (tab === t[0] ? 'var(--ef-paper-2)' : 'var(--ef-paper-3)') + ';color:' + (tab === t[0] ? 'var(--ef-ink)' : 'var(--ef-ink-2)') + (tab === t[0] ? ';box-shadow:inset 0 -4px 0 var(--ef-signal)' : ''),
          onclick: function () { tab = t[0]; render(); }
        }, t[1]));
      });
      body.appendChild(tabs);

      if (tab === 'mileage') {
        /* 第 115 轮：任务清单改由 data/missions.js 驱动（原来这里按 CR_LEVELS 现场拼，
           文案/奖励都散在 UI 里；官方表里那些「判不出来」的任务也顺便收进 pending 留档）。
           每条任务的判定只有两种：单关 3 枚印章 / 某档位全部关卡 3 枚印章。 */
        var MI = w.CR_MISSIONS || {};
        var LIST = MI.list || [];
        var GORDER = (MI.groups || []).concat(MI.extraGroups || []);
        var total = LIST.length;
        var doneN = LIST.filter(function (m) { return !!S.mission[m.id]; }).length;
        body.appendChild(h('div.ef-sec',
          h('b', '共竞里程'),
          h('i', '任务进度 ' + doneN + ' / ' + total),
          h('span.ef-kicker', 'Milestone')));
        var mtip = C.tip({
          id: 'manual-mileage', plain: true, ic: 'i',
          text: '共竞里程任务与官方表逐条对齐：<b>以 3 枚嘉奖印章完成指定关卡</b>，或<b>完成某档位全部关卡</b>；' +
                '完成后领取【参赛认证-S2】。累计印章同时决定高级赛 / 特级赛的解锁。'
        });
        if (mtip) body.appendChild(h('div', { style: 'margin-bottom:12px' }, mtip));
        /* 可视进度条：给 role=progressbar 让读屏可读 */
        body.appendChild(h('div', { role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total),
          'aria-valuenow': String(doneN), 'aria-label': '共竞里程任务进度',
          style: 'height:10px;background:var(--ef-paper-3);box-shadow:inset 0 0 0 1px var(--ef-line);margin-bottom:6px' },
          h('i', { style: 'display:block;height:100%;background:var(--ef-ink);width:' + (total ? doneN / total * 100 : 0) + '%' })));

        /* 任务判定：返回 { ok, cur, need, unit }，进度与「可领取」都由它决定
           第 116 轮（W5）新增三种判定（原来只有「单关 3 印章」与「某档位全 3 印章」）：
             · { kind:'total', field, need }  累计型：读 Store.S.stats[field]（对局统计落盘，见 result.js）
             · { kind:'photos', need }        Store.S.photos 张数
             · { kind:'likes',  need }        Store.S.likes 的赞数合计 */
        function judge(m) {
          var S2 = S;
          if (m.stage) {
            var have = S2.stamps[m.stage] || 0;
            return { ok: have >= 3, cur: have, need: 3, unit: '枚印章' };
          }
          var j = m.judge || {};
          if (j.kind === 'allStamps') {
            /* 大满贯只算 #2 正式放出的关卡（本项目里的阵地足球是 #1 保留内容，不参与） */
            var ls = w.CR_LEVELS.filter(function (l) {
              if (l.unreleased || l.diff === 'train') return false;
              if (l.project === 'soccer') return false;
              return j.diff === 'all' ? true : l.diff === j.diff;
            });
            var dn = ls.filter(function (l) { return (S2.stamps[l.id] || 0) >= 3; }).length;
            return { ok: ls.length > 0 && dn === ls.length, cur: dn, need: ls.length, unit: '关完成' };
          }
          if (j.kind === 'total') {
            var cur = Number((S2.stats || {})[j.field]) || 0;
            var need = Number(j.need) || 1;
            return { ok: cur >= need, cur: cur, need: need, unit: j.unit || '', total: true };
          }
          if (j.kind === 'photos') {
            var pn = (S2.photos || []).length, need2 = Number(j.need) || 1;
            return { ok: pn >= need2, cur: pn, need: need2, unit: j.unit || '张合影' };
          }
          if (j.kind === 'likes') {
            var ln = likesTotal(), need3 = Number(j.need) || 1;
            return { ok: ln >= need3, cur: ln, need: need3, unit: j.unit || '个赞' };
          }
          return { ok: false, cur: 0, need: 1, unit: '' };
        }
        /* 进度读数：累计型是大数（20000 / 100000），加千分位；印章类保持原样 */
        function fmtN(v) { return Number(v).toLocaleString('en-US'); }
        /* 领奖：参赛认证同时进赛事热度（与结算页 result.js 的升级算法一致，逐级扣减） */
        function claim(m) {
          S.mission[m.id] = 1;
          S.cert += m.reward || 0;
          S.heat.exp += m.reward || 0;
          while (S.heat.level < (w.CR.HEAT_MAX || 60)) {
            var need = w.CR.heatNeed ? w.CR.heatNeed(S.heat.level) : 60;
            if (!need || S.heat.exp < need) break;
            S.heat.exp -= need; S.heat.level++;
          }
          if (S.heat.level >= (w.CR.HEAT_MAX || 60)) S.heat.exp = 0;
          w.Store.save(); render();
        }
        function missionText(m) {
          if (m.text) return m.text;
          var lv = w.CR_LEVEL_BY_ID && w.CR_LEVEL_BY_ID[m.stage];
          return '以 3 枚嘉奖印章完成 ' + m.stage + (lv ? ' ' + lv.name : '');
        }

        if (!total) {
          body.appendChild(h('div', { style: 'max-width:680px;margin:30px auto 0' }, C.empty({
            id: 'manual-empty', title: '暂无可用的共竞里程任务', en: 'No Mission',
            hint: '任务数据（data/missions.js）没有加载时会出现这种情况。可以先看官方玩法说明，或返回大厅重进。',
            actions: [{ label: '看玩法说明', signal: true, onclick: function () { CR.openManual('mileage'); } },
                      { label: '返回大厅', onclick: function () { w.Router.go('home'); } }]
          })));
        }

        GORDER.forEach(function (G) {
          var ms = LIST.filter(function (m) { return m.group === G.k; });
          if (!ms.length) return;
          var gd = ms.filter(function (m) { return !!S.mission[m.id]; }).length;
          body.appendChild(h('div', { style: 'display:flex;align-items:baseline;gap:12px;margin:20px 0 10px' },
            h('b', { style: 'font-size:21px' }, G.cn),
            h('span', { style: 'font-size:14px;color:var(--ef-ink-3)' }, gd + ' / ' + ms.length),
            h('div', { style: 'flex:1;height:1px;background:linear-gradient(90deg,var(--ef-line-2),transparent)' })));
          var list = h('div', { style: 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px' });
          ms.forEach(function (m) {
            var got = !!S.mission[m.id];
            var p = judge(m);
            var can = p.ok;
            var state = got ? '已完成' : (can ? '可领取' : '未达成');
            /* 进度文字：单关任务显示「印章 2 / 3」，大满贯显示「10 / 14 关完成」 */
            var prog = (m.stage ? ((S.stamps[m.stage] || 0) + ' / 3 枚印章')
              : ((p.total ? (fmtN(p.cur) + ' / ' + fmtN(p.need)) : (p.cur + ' / ' + p.need)) + ' ' + (p.unit || '')));
            list.appendChild(h('div', { 'data-mission': m.id, 'data-state': state,
              style: 'display:flex;align-items:center;gap:14px;background:#fff;padding:10px 16px;border-left:4px solid ' + (got ? 'var(--ef-ink)' : (can ? 'var(--ef-oxblood)' : 'var(--ef-line)')) },
              h('div', { style: 'flex:1;min-width:0' },
                h('div', { style: 'font-size:17px' }, missionText(m)),
                h('div', { style: 'font-size:13px;color:var(--ef-ink-3)' }, '参赛认证-S2 ×' + (m.reward || 0) + '　·　' + prog)),
              got ? h('span.ak-pill', { style: 'background:var(--ef-ink);color:#fff' }, '已完成')
                : (can ? h('button.ak-pill.tealbtn', { type: 'button',
                        'aria-label': '领取 ' + missionText(m) + ' 的参赛认证-S2 ×' + (m.reward || 0),
                        onclick: function () { claim(m); } }, '领取')
                       : h('span.ak-pill.grey', '未达成'))));
          });
          body.appendChild(list);
        });

        /* 官方表里判不出来的任务：只留档不列清单（原文在 data/missions.js 的 pending，
           原因也写在那儿：缺哪个计数、归哪条线）。这里给玩家一句如实说明，避免「任务少了」的错觉。 */
        var pend = MI.pending || [];
        if (pend.length) {
          var pbox = h('div', { style: 'background:#fff;border-left:4px solid #f0c451;padding:14px 18px;margin:22px 0 6px;font-size:14px;color:var(--ef-ink-2);line-height:1.9' },
            h('b', { style: 'display:block;color:var(--ef-ink);margin-bottom:4px' },
              '暂未实装的官方任务（' + pend.length + ' 条）　'),
            '第 116 轮已把引擎里已有的单局计数（近战/远程伤害、技能、承伤、治疗、部署、捐献）与' +
            '结算文案里的「坚守波次 / 试炼丰碑伤害」累计进存档，并把选手影集与点赞接通 —— ' +
            '原来 23 条判不出来的任务里有 15 条已经进了上面的清单。' +
            '还差的 ' + pend.length + ' 条缺的是**别的线的数据源**：漂航历程要「浮板落位次数 / 单场击落飞翼数」' +
            '（js/battle/modes.js 里才能加），促融历程·指引/反转要「参赛身份」与「互选模式」开关（房间/匹配侧）。' +
            '这些条目不列进清单，避免列出永远领不到的任务；逐条原因见 data/missions.js 的 pending 字段。');
          body.appendChild(pbox);
        }
      } else if (tab === 'title') {
        body.appendChild(h('div', { style: 'font-size:34px;font-weight:800' }, '称号'));
        body.appendChild(h('div', { style: 'font-size:15px;color:var(--ef-ink-3);margin:6px 0 16px' },
          '完成共竞里程中的任务可获得称号，称号可以在赛季手册中编辑并展示，并将在比赛过程中对其他选手展示。'));
        body.appendChild(h('div', { style: 'font-size:22px;margin-bottom:6px' },
          h('span', { style: 'color:var(--ef-ink-3);font-size:15px;margin-right:10px' }, '当前称号'),
          h('b', null, S.titles.pre[S.titles.selPre] + S.titles.suf[S.titles.selSuf])));
        /* 称号候选表：优先用**官方数据** data/missions.js 的 CR_MISSIONS.titles。
           原来这里硬编码了一份更短、且已经和官方表漂移的副本（缺"雪祀常备/龙门特供/卡西米尔式"等），
           而 missions.js 因此在全工程零引用、成了约 4KB 的死数据。 */
        var MI = (w.CR_MISSIONS && w.CR_MISSIONS.titles) || null;
        function titleList(key, fallback) {
          var v = MI && MI[key];
          if (typeof v === 'string') v = v.split(',');
          if (!v || !v.length) v = fallback.split(',');
          return v.filter(function (t) { return t; });
        }
        var TI = titleList('pre', '平凡的,可能是,高大的,娇小的,木制的,金属的,源石驱动的,可加热的,炎国风,最新发明的,好吃的,天选的,诚邀见证,我就是,经验丰富的,呼风唤雨的,岿然不动的,看好了！,坚持住！,明白了！,不知疲倦的,四肢发达的,头脑明晰的,简直是,请勿触碰,小心,记忆中的,动人的,敬请笑纳');
        var SU = titleList('suf', '博士,运动员,源石虫,探照灯,观众,薄荷冰激凌,雪球,甘蓝气泡水,岩壳蟹,形象大使,售票员,问询台,救生员,颁奖嘉宾,朋友,你,舵手,领航员,赛艇大师,船长,水上传奇,建筑工,安全员,维修师,街道,村落,小镇,移动城市,守护者,最佳导师,理疗师');
        /* 官方 missions.js 里另有一份明确的 locked 名单（"雪祀常备、龙门特供"等）—— 官方口径的
           "未解锁"永远成立，在单调近似之外再叠一层。 */
        var LOCKED_T = {};
        (function () {
          var lk = MI && MI.locked;
          if (typeof lk === 'string') lk = lk.split(',');
          (lk || []).forEach(function (t) { if (t) LOCKED_T[t] = 1; });
        })();
        function gridOf(arr, which, openN) {
          var g = h('div', { role: 'group', 'aria-label': which === 'pre' ? '称号前缀' : '称号后缀',
            style: 'display:grid;grid-template-columns:repeat(8,1fr);gap:8px;margin-bottom:18px' });
          arr.forEach(function (t, idx) {
            var selKey = which === 'pre' ? 'selPre' : 'selSuf';
            var on = S.titles[which][S.titles[selKey]] === t;
            var locked = (idx >= openN) || !!LOCKED_T[t];    // 单调近似 + 官方 locked 名单
            g.appendChild(h('button', {
              type: 'button', 'aria-pressed': on ? 'true' : 'false', disabled: locked ? 'true' : null,
              'data-title': t, 'data-locked': locked ? '1' : '0',
              title: locked ? ('「' + t + '」未解锁：完成更多共竞里程任务后开放') : ('选择「' + t + '」'),
              style: 'position:relative;padding:10px;border:1px solid #d2d2d2;background:#fff;font-family:inherit;font-size:16px;' +
                'cursor:' + (locked ? 'not-allowed' : 'pointer') + (locked ? ';color:#c4c4c4;background:#f4f4f4' : '') +
                (on ? ';border-color:#e6004c;color:#e6004c;font-weight:700' : ''),
              /* BUG（已修）：原来把「完整候选表的下标 i」直接写进 selPre/selSuf，但读取时是
                 S.titles.pre[S.titles.selPre]，而 S.titles.pre 此时只有 1~2 项 —— 点到第 3 个以后
                 当前称号就变成 undefined。现在统一存「在已拥有表里的下标」。 */
              onclick: function () {
                if (locked) return;
                if (S.titles[which].indexOf(t) < 0) S.titles[which].push(t);
                S.titles[selKey] = S.titles[which].indexOf(t);
                w.Store.save(); render();
              }
            }, t, locked ? h('span', { 'aria-hidden': 'true',
              style: 'position:absolute;right:3px;top:1px;font-size:10px;color:var(--ef-ink-3)' }, '锁') : null));
          });
          return g;
        }
        /* 解锁规则（显式近似，已在 文档/82c 记录）：
           官方玩法说明页（assets/ui/multi/manual_1.png）写明「完成共竞里程中的任务可获得称号」，
           页面上未解锁的称号画成灰底 + 锁；但官方没有给出「哪条任务解锁哪个称号」的对应表，
           本仓库资料里也没有。这里取单调近似：初始各解锁 1 个，每完成 1 条共竞里程任务再各解锁 1 个。
           这样至少与官方行为一致（未完成就选不了），而不是原来「30 个称号全部点一下就解锁」。 */
        /* 已完成任务数只数「清单里真的有的任务」（旧存档里可能有已删掉的 id，不能算进去） */
        var doneM = ((w.CR_MISSIONS && w.CR_MISSIONS.list) || []).filter(function (m) { return !!S.mission[m.id]; }).length;
        var openPre = Math.min(TI.length, 1 + doneM), openSuf = Math.min(SU.length, 1 + doneM);
        body.appendChild(h('div', { style: 'font-size:18px;margin-bottom:4px' },
          '前缀', h('span', { style: 'font-size:13px;color:var(--ef-ink-3);margin-left:10px' }, '已解锁 ' + openPre + ' / ' + TI.length + '（完成共竞里程任务解锁）')));
        body.appendChild(gridOf(TI, 'pre', openPre));
        body.appendChild(h('div', { style: 'font-size:18px;margin-bottom:4px;margin-top:6px' },
          '后缀', h('span', { style: 'font-size:13px;color:var(--ef-ink-3);margin-left:10px' }, '已解锁 ' + openSuf + ' / ' + SU.length)));
        body.appendChild(gridOf(SU, 'suf', openSuf));
      } else {
        body.appendChild(h('div', { style: 'font-size:34px;font-weight:800' }, '选手影集'));
        body.appendChild(h('div', { style: 'font-size:15px;color:var(--ef-ink-3);margin:6px 0 16px' },
          '以 3 枚嘉奖印章完成任意关卡时，双方各自最终出战队伍中的随机 2 名干员将会出镜合影。合影共 5 种样式：殊荣 / 共竞 / 齐心 / 争逐 / 亮相。'));
        var kinds = (w.CR_MISSIONS && w.CR_MISSIONS.photoKinds) || ['殊荣', '共竞', '齐心', '争逐', '亮相'];
        var photos = (S.photos || []).slice().sort(function (a, b) { return (b.t || 0) - (a.t || 0); });
        var allN = photos.length;
        var likeN = likesTotal();
        /* 第 116 轮（W5）：S.photos / S.likes 原来**全工程零写入**（影集页恒空、两条任务恒不可达）。
           现在 result.js 的 commit() 在「3 枚嘉奖印章 + 非训练赛」时按官方口径出 1 张合影
           （双方最终出战队伍各随机 2 名干员 + 5 种样式随机），这里负责展示与**点赞**：
           点赞写 S.likes[photoId] = 1，同一张合影只能被点赞 1 次。 */
        body.appendChild(h('div', { role: 'status',
          style: 'background:#fff;border-left:4px solid var(--ef-signal);padding:14px 18px;margin-bottom:16px;font-size:15px;color:var(--ef-ink-2);line-height:1.9' },
          h('b', { style: 'display:block;font-size:17px;color:var(--ef-ink);margin-bottom:2px' },
            '影集 ' + allN + ' 张　·　累计获赞 ' + likeN + ' 个'),
          '［近似］官方只写「以 3 枚嘉奖印章完成关卡时双方各出镜 2 名干员、合影共 5 种样式」，' +
          '没给「每次必出 / 样式怎么抽 / 谁能点赞」。本作按「每次 3 印章非训练赛完赛出 1 张、样式随机」实现；' +
          '单机没有其他选手，所以「获赞」由影集页的「为合影点赞」按钮累计（每张 1 个赞）。'));
        if (!allN) {
          body.appendChild(h('div', { role: 'status',
            style: 'background:#fff;border-left:4px solid #d2d2d2;padding:18px 22px;margin-bottom:16px;font-size:15px;color:var(--ef-ink-2);line-height:1.9' },
            h('b', { style: 'display:block;font-size:18px;color:var(--ef-ink);margin-bottom:4px' }, '还没有合影'),
            '以 3 枚嘉奖印章完成一次非训练赛关卡，双方最终出战队伍中的随机 2 名干员就会出镜。'));
        }
        var g2 = h('div', { style: 'display:grid;grid-template-columns:repeat(5,1fr);gap:16px;margin-bottom:20px' });
        kinds.forEach(function (k) {
          var got = photos.filter(function (p) { return p.kind === k; }).length;
          g2.appendChild(h('div', { 'data-photo': k, 'data-photo-n': String(got),
            style: 'background:#fff;padding:16px;text-align:center' },
            /* 原来未收集时展示 emoji 📷/—，字体缺失时会变成豆腐块；改成纯 CSS 的斜线占位 */
            h('div', { style: 'height:140px;background:#f0f0f0;display:flex;flex-direction:column;gap:8px;align-items:center;justify-content:center;color:#c0c0c0' },
              got ? h('span', { style: 'font-size:34px' }, '◧') : h('span', { style: 'width:64px;height:2px;background:#d8d8d8;transform:rotate(-32deg)' }),
              h('span', { style: 'font-size:13px;letter-spacing:.1em' }, got ? '已收录' : '未收录')),
            h('b', { style: 'display:block;margin-top:10px;font-size:20px' }, k),
            h('div', { style: 'font-size:13px;color:var(--ef-ink-3);margin-top:4px' }, '本样式 ' + got + ' 张')));
        });
        body.appendChild(g2);

        /* 合影清单：按时间倒序，每张一行（样式 / 出镜干员 / 关卡 / 时间 / 点赞） */
        if (allN) {
          body.appendChild(h('div', { style: 'display:flex;align-items:baseline;gap:12px;margin:4px 0 10px' },
            h('b', { style: 'font-size:21px' }, '合影'),
            h('span', { style: 'font-size:14px;color:var(--ef-ink-3)' }, '共 ' + allN + ' 张 · 获赞 ' + likeN + ' 个'),
            h('div', { style: 'flex:1;height:1px;background:linear-gradient(90deg,var(--ef-line-2),transparent)' })));
          var list = h('div', { style: 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px' });
          photos.forEach(function (p, pi2) {
            var liked = (Number((S.likes || {})[p.id]) || 0) > 0;
            var when = p.t ? new Date(p.t).toLocaleString('zh-CN') : '';
            list.appendChild(h('div', { 'data-fix': p.id, 'data-liked': liked ? '1' : '0',
              style: 'display:flex;align-items:center;gap:14px;background:#fff;padding:10px 16px;border-left:4px solid ' + (liked ? 'var(--ef-oxblood)' : 'var(--ef-line)') },
              h('div', { style: 'flex:1;min-width:0' },
                h('div', { style: 'font-size:17px' },
                  h('b', null, '「' + p.kind + '」'),
                  h('span', { style: 'color:var(--ef-ink-3);font-size:14px;margin-left:8px' }, (p.ops || []).length + ' 名干员出镜')),
                h('div', { style: 'font-size:14px;margin-top:2px;color:var(--ef-ink-2)' },
                  (p.ops || []).map(function (o) { return o.name + (o.side === 'B' ? '（协作者）' : ''); }).join('、') || '—'),
                h('div', { style: 'font-size:13px;color:var(--ef-ink-3);margin-top:2px' },
                  '关卡 ' + (p.stage || '—') + (when ? '　·　' + when : ''))),
              liked
                ? h('span.ak-pill', { style: 'background:var(--ef-oxblood);color:#fff' }, '获赞 1')
                : h('button.ak-pill.tealbtn', { type: 'button', 'data-like': p.id,
                    'aria-label': '为这张「' + p.kind + '」合影点赞',
                    onclick: function () {
                      S.likes[p.id] = (Number(S.likes[p.id]) || 0) + 1;
                      w.Store.save(); render();
                    } }, '点赞')));
          });
          body.appendChild(list);
          body.appendChild(h('div', { role: 'progressbar', 'aria-label': '合影获赞进度',
            'aria-valuemin': '0', 'aria-valuemax': '10', 'aria-valuenow': String(Math.min(10, likeN)),
            style: 'height:10px;background:var(--ef-paper-3);box-shadow:inset 0 0 0 1px var(--ef-line);margin-top:16px' },
            h('i', { style: 'display:block;height:100%;background:var(--ef-ink);width:' + Math.min(100, likeN / 10 * 100) + '%' })));
          body.appendChild(h('div', { style: 'font-size:13px;color:var(--ef-ink-3);margin-top:6px' },
            '获赞 ' + likeN + ' / 10（共竞里程「累计获得 10 个赞」）'));
        }
      }
      host.appendChild(body);
      host.appendChild(C.marquee());
    }
    return { el: el, theme: 'light', onEnter: render };
  });

  /* ==========================================================================
     玩法说明（HOW TO PLAY）· 自写完整版（第 5C 轮 · 工作线 C）
     --------------------------------------------------------------------------
     用户口径：「玩法说明截的图也根本不全！实在不行就自己写！保证美观和可读性！」
     原实现（common.js 的 CR.openManual）是把官方 14 张**整页截图**塞进 16:9 框里翻页；
     那 14 张在热更包解包产物里就是 1024² 的压缩图，缩到 900×506 后正文只有几像素高，
     放大也糊 —— 「不全 / 看不清」的根因就在这。
     本轮改成**自己排版**的说明书：正文全部是可排版的 HTML（正文 15–17px），
     配图只用官方素材（项目用官方地图缩略图 multi_v3_*_preview.png，
     风格用 buff_icon_*_show.png），示意图用纯 CSS 画；章节覆盖
     入门（总览 / 基础操作）· 规则（编队 / 费用技力 / 共同敌手与目标点）·
     比赛风格 · 四个玩法（常规项目 / 阵地足球 / 堡垒守御 / 障碍漂航）· 赛季手册，
     另留一章「官方原页」把 14 张原图原样可查（不丢信息）。
     实现说明：common.js 是共享文件（本轮不得改动），所以这里在 manual.js 内**覆盖**
     CR.openManual；CR.GUIDE_PAGES / CR.GUIDE_SRC / CR.guideIndexOf 等官方常量与 API
     原样保留，原页阅读器照旧可用。
     ========================================================================== */
  var M = CR.meta || {};
  var RULE = M.rule || {};
  function projInfoOf(k) {
    var l = M.projects || [];
    for (var i = 0; i < l.length; i++) if (l[i].key === k) return l[i];
    return { key: k, cn: k, en: '', desc: '' };
  }
  function figBox(src, c, cls) {
    return h('figure.mb-fig' + (cls || ''), h('img', { src: src, alt: c || '', loading: 'lazy' }), c ? h('figcaption', c) : null);
  }
  function bullets(arr, cls) {
    return h('ul.mb-ul' + (cls || ''), (arr || []).map(function (t) { return h('li', { html: t }); }));
  }
  function noteBox(t) { return h('div.mb-note', { html: t }); }
  function secTitle(t, en) { return h('div.mb-sec', h('b', t), en ? h('i', en) : null); }
  function kvRow(k, v) { return h('div.mb-kv', h('span.k', k), h('b.v', String(v))); }

  /* 四个玩法的官方配图：用**官方地图缩略图**（完整成图，不是残缺截图） */
  var PROJ_FIG = {
    normal: 'assets/ui/multi/multi_v3_02-01_preview.png',
    soccer: 'assets/ui/multi/multi_v3_01-football_preview.png',
    fortress: 'assets/ui/multi/multi_v3_02-fortress-01_preview.png',
    boating: 'assets/ui/multi/multi_v3_02-raft_preview.png'
  };
  function projCard(key) {
    var p = projInfoOf(key);
    return h('div.mb-proj',
      h('img', { src: PROJ_FIG[key], alt: p.cn }),
      h('div.mb-proj-tx',
        h('div.mb-proj-h', h('b', p.cn), h('i', p.en)),
        h('div.mb-proj-d', p.desc)));
  }

  /* ---------------- 各页渲染 ---------------- */
  function pageOverview(host) {
    host.appendChild(noteBox('促融共竞是**双人合作**赛事：两位选手各带一支队伍，在同一张地图上一起完成阶段目标。' +
      '本活动不消耗理智，训练场随时开放。'));
    host.appendChild(secTitle('四个玩法', 'FOUR PROJECTS'));
    var wrap = h('div.mb-projs');
    ['normal', 'soccer', 'fortress', 'boating'].forEach(function (k) { wrap.appendChild(projCard(k)); });
    host.appendChild(wrap);
    host.appendChild(secTitle('怎么开始', 'HOW TO JOIN'));
    host.appendChild(bullets([
      '<b>快速匹配</b>：大厅 →「快速匹配」。系统自动配一位协作者，然后进房选项目开打。',
      '<b>组队参加</b>：创建备战休息室并把房间号发给队友；同一房间的选图 / 模式由房主决定。',
      '<b>局域网联机</b>：同一网络内直连，两端各自跑一份完整对局，服务器只做同步。',
      '<b>训练场</b>：单人试打，不计奖励、不影响共竞里程。'
    ]));
  }

  function pageBasics(host) {
    host.appendChild(noteBox('从大厅到开打一共五步。前三步都可以随时退回上一步重来，只有最后「准备就绪」不可撤销。'));
    host.appendChild(secTitle('完整流程', 'FULL FLOW'));
    var flow = h('ol.mb-flow');
    [['① 组队', '快速匹配 / 组队参加 / 局域网联机；训练场是单人入口。'],
     ['② 选图', '在休息室选项目与地图，可切难度（初级赛 / 高级赛 / 特级赛）与模式（常规 / 互选）。'],
     ['③ 备赛', '干员协调 → 组建上场阵容 → 技能与模组 → 最终准备，四步走完。'],
     ['④ 出战', '双方都点「准备就绪」后进入战斗，共同守目标点、完成阶段目标。'],
     ['⑤ 结算', '按完成情况拿到嘉奖印章（每场最多 3 枚），进入共竞里程与赛事热度。']]
      .forEach(function (s) { flow.appendChild(h('li', h('b', s[0]), h('span', { html: s[1] }))); });
    host.appendChild(flow);
    host.appendChild(secTitle('基础操作', 'CONTROLS'));
    host.appendChild(bullets([
      '战斗中<b>点干员卡 → 点地板</b>部署；拖动卡到地板等价。费用不够时卡片会变暗。',
      '点已部署的干员可以<b>开技能 / 撤退</b>；技能充满后卡片上有高亮标记。',
      '右下角 <b>二倍速</b>与暂停随时可用；暂停需要协作者确认。',
      '顶栏「<b>? 操作指引</b>」里可以重放新手引导、查本说明书。'
    ]));
  }

  function pageLineup(host) {
    host.appendChild(noteBox('编队决定你能带哪些干员进场。两支队伍的干员<b>不能重复</b>，这也是备赛第一步要「协调」的原因。'));
    host.appendChild(secTitle('编队规则', 'ROSTER RULES'));
    var grid = h('div.mb-kvs');
    [['每支队伍下限', (RULE.rosterMin || 20) + ' 名'], ['高顺位', '≤ ' + (RULE.highMax || 10) + ' 名'],
     ['低顺位', '≤ ' + (RULE.lowMax || 20) + ' 名'], ['上场阵容', (RULE.lineupMin || 6) + ' – ' + (RULE.lineupMax || 10) + ' 名'],
     ['训练场上限', (RULE.rosterMax || 30) + ' 名'], ['备赛倒计时', '90 秒']]
      .forEach(function (r) { grid.appendChild(kvRow(r[0], r[1])); });
    host.appendChild(grid);
    host.appendChild(secTitle('干员唯一', 'UNIQUE OPERATORS'));
    host.appendChild(bullets([
      '同一名干员<b>场上只能有一份</b>：一方放下之后，另一方再也放不下同一名干员。',
      '所以备赛第一步是「<b>高优先干员协调</b>」：双方高顺位里重复的干员轮流挑选，选到的一方能带进场。',
      '双方阵容完全错开时，协调步会自动跳过，直接进「组建上场阵容」。'
    ]));
    host.appendChild(secTitle('编队步骤', 'STEPS'));
    host.appendChild(bullets([
      '<b>干员协调</b>：处理双方高顺位的重复干员（可让对方先选）。',
      '<b>组建上场阵容</b>：从候选池里挑 6–10 名正式上场；候选池含随机临时招募。',
      '<b>技能与模组</b>：为每名上场干员选携带技能、专精档位与模组，选择对协作者公开。',
      '<b>最终准备</b>：双方编队与配置互相公开，确认后点「准备就绪」。'
    ]));
  }

  function pageCost(host) {
    host.appendChild(noteBox('费用（COST）决定这一刻你能不能下场，技力（SP）决定干员能不能开技能。两者都不需要手动攒，但都需要提前规划。'));
    host.appendChild(secTitle('费用', 'COST'));
    host.appendChild(bullets([
      '费用随时间<b>自然回复</b>，部署干员按费用扣除；不同干员费用不同。',
      '每方有<b>部署上限</b>（同时在场人数），撤退干员后进入再部署冷却才能再次部署。',
      '费用不足时，可以点右侧「<b>请求费用</b>」向协作者请求 ' + (RULE.costRequestMax || 15) + ' 点费用，冷却 ' + (RULE.costRequestCd || 15) + ' 秒。',
      '比赛风格会改变费用节奏：例如「游走」减少再部署时间但少一个部署位。'
    ]));
    host.appendChild(secTitle('技力', 'SP'));
    host.appendChild(bullets([
      '技力按干员的<b>回复方式</b>自动累积（自动回复 / 攻击回复 / 受击回复三类）。',
      '充满后干员卡上出现标记，<b>点击干员开技能</b>；部分技能是手动触发、部分是自动触发。',
      '「支援」比赛风格会让攻击范围内的干员每秒额外回复技力。'
    ]));
    host.appendChild(figBox('assets/ui/multi/multi_v3_prepare#0.png', '官方备赛界面素材（技能 / 模组配置阶段）'));
  }

  function pageShared(host) {
    host.appendChild(noteBox('这一局是「<b>一个世界</b>」：两位选手打的是同一批敌人、同一张地图，各自守自己的目标点。'));
    host.appendChild(secTitle('共同敌手', 'SHARED ENEMIES'));
    host.appendChild(bullets([
      '敌人按<b>波次</b>从地图上的红门进入，双方共同面对 —— 一方漏怪，压力会落到整体战线上。',
      '阶段目标（清除 / 防守 / 生存 / 占垒…）通常要求双方<b>合计</b>完成。',
      '联机时两端各自演算同一份确定性引擎，出怪序列一致；掉线的一方会由 AI 接管。'
    ]));
    host.appendChild(secTitle('目标点', 'OBJECTIVES'));
    host.appendChild(bullets([
      '每位选手有<b>自己的目标点</b>，耐久见关卡详情；目标点被打空会进入倒地状态。',
      '目标点生命归零后，另一方<b>坚守 ' + (RULE.deathRespawnWait || 30) + ' 秒</b>即可让队友带兵复活。',
      '所以「保命」和「推进」是同一件事：帮队友守住，就是帮自己守住。'
    ]));
    host.appendChild(secTitle('关卡目标', 'GOAL TYPES'));
    var types = M.objectiveTypes || {};
    var keys = Object.keys(types).slice(0, 10);
    var g = h('div.mb-kvs');
    keys.forEach(function (k) { g.appendChild(kvRow(types[k].cn, types[k].unit || '—')); });
    host.appendChild(g);
  }

  function pageStyles(host) {
    host.appendChild(noteBox('比赛风格是<b>整支队伍</b>的增益与代价，按项目独立保存、开战后生效，选择对协作者公开。' +
      '每累计 ' + (RULE.guidePerSeals || 10) + ' 枚嘉奖印章可得 1 个「比赛风格指南」。'));
    var grid = h('div.mb-styles');
    (CR.styles || []).forEach(function (st) {
      grid.appendChild(h('div.mb-style',
        h('img', { src: 'assets/ui/multiv3/' + st.icon + '_show.png', alt: st.cn }),
        h('div.mb-style-tx',
          h('div.mb-style-h', h('b', st.cn), h('i', st.en)),
          h('div.mb-pros', (st.pros || []).map(function (t) { return h('div', '＋ ' + t); })),
          (st.cons && st.cons.length) ? h('div.mb-cons', st.cons.map(function (t) { return h('div', '－ ' + t); })) : null,
          st.item ? h('div.mb-item', '携带物：' + st.item.cn + '（' + st.item.en + '）— ' + st.item.desc) : null)));
    });
    host.appendChild(grid);
  }

  /* 四个玩法：官方简介 + 目标类型 + 我方要点 + 官方地图缩略图 */
  function pageProject(key) {
    return function (host) {
      var p = projInfoOf(key);
      host.appendChild(noteBox(p.desc));
      host.appendChild(figBox(PROJ_FIG[key], '官方地图缩略图 · ' + p.cn));
      host.appendChild(secTitle('比赛要点', 'KEY POINTS'));
      host.appendChild(bullets(PROJ_POINTS[key] || []));
      host.appendChild(secTitle('难度与解锁', 'LEAGUES'));
      var g = h('div.mb-kvs');
      (M.diffs || []).forEach(function (d) { g.appendChild(kvRow(d.cn, d.unlock || '默认开放')); });
      host.appendChild(g);
      var proj = (w.CR_LEVELS || []).filter(function (l) { return l.project === key && !l.unreleased; });
      host.appendChild(noteBox('本项目已放出 <b>' + proj.length + '</b> 张地图，可在休息室选图或直接「切换地图」轮换。'));
    };
  }
  var PROJ_POINTS = {
    normal: [
      '双方<b>各自保护自己的目标点</b>，同时完成比赛给出的阶段目标（清除 / 防守 / 渗透…）。',
      '目标是「完成阶段目标」，不是单纯守满时间 —— 该推进的时候要推进。',
      '高台与地面通道交错，注意把干员按攻击范围摆在对的格子。'
    ],
    soccer: [
      '把<b>足球送进对方球门</b>：干员可以把球踢走 / 带球推进，球进门才算得分。',
      '同时要<b>防守敌方射球</b>——对方也会把球往你这边打。',
      '净胜球决定评价，比赛节奏比常规项目快得多，费用规划要更激进。'
    ],
    fortress: [
      '强化坚守：一共 <b>' + (RULE.fortressWaves || 7) + ' 波</b>敌方攻势，第 ' + ((RULE.fortressWaves || 7) + 1) + ' 波是「试炼丰碑」。',
      '波次之间有<b>休整阶段</b>，目标生命 +' + (RULE.fortressRestHeal || 3) + '，可以趁机调整站位。',
      '双方各自守目标点，一起顶住整场攻势。'
    ],
    boating: [
      '为漂流艇<b>冲上马力</b>：马力决定航速，攻击 / 被攻击都会影响节奏。',
      '击败<b>登艇的对手</b>，跨越航线上的重重障碍，冲向终点。',
      '实时决策比重更大：什么时候加速、什么时候弃船，都是当场决定。'
    ]
  };

  function pageSeason(host) {
    host.appendChild(noteBox('「以 ' + (RULE.sealMax || 3) + ' 枚嘉奖印章完成关卡」是本赛季的通用评价口径：三枚印章对应三条阶段目标，' +
      '拿到 3 枚才算完赛。'));
    host.appendChild(secTitle('嘉奖印章', 'STAMPS'));
    host.appendChild(bullets([
      '每场最多 <b>' + (RULE.sealMax || 3) + ' 枚</b>；难度越高，同样表现拿到的印章越多（初级 15 / 高级 25 / 特级 40 枚参赛认证-S2）。',
      '印章同时决定关卡解锁：高级赛需初级赛累计 <b>9 枚</b>，特级赛需高级赛累计 <b>18 枚</b>。',
      '每累计 <b>' + (RULE.guidePerSeals || 10) + ' 枚</b>印章可得 1 个「比赛风格指南」。'
    ]));
    host.appendChild(secTitle('赛季手册', 'SEASON MANUAL'));
    host.appendChild(bullets([
      '<b>共竞里程</b>：按关卡列出的任务清单，完成后领参赛认证-S2。',
      '<b>称号</b>：完成共竞里程任务解锁前缀 / 后缀，比赛中对其他选手展示。',
      '<b>选手影集</b>：以 3 枚嘉奖印章完赛时，双方最终出战队伍里各随机 2 名干员出镜合影。',
      '<b>赛事热度</b>：用参赛认证-S2 提升热度等级，逐级领取奖励（含限定时装）。'
    ]));
    host.appendChild(figBox('assets/ui/multi/manual_bg.png', '官方赛季手册底图素材'));
  }

  /* 官方原页：14 张整页原图（保留原实现的能力，但放在自写说明书的最后一章） */
  function pageOfficial(host) {
    var pages = CR.GUIDE_PAGES || [];
    var i = 0;
    var img = h('img.mb-off-img', { alt: '', draggable: 'false' });
    var capEl = h('figcaption');
    var rail = h('div.mb-off-rail');
    function paint() {
      var p = pages[i]; if (!p) return;
      if (img.getAttribute('src') !== p.src) img.setAttribute('src', p.src);
      img.alt = p.cn;
      capEl.textContent = '官方原页 ' + (i + 1) + ' / ' + pages.length + ' · ' + p.ch + ' · ' + p.cn + '（来源：' + CR.GUIDE_SRC + '）';
      clear(rail);
      pages.forEach(function (q2, k) {
        rail.appendChild(h('button.mb-off-dot' + (k === i ? '.on' : ''), {
          type: 'button', title: q2.cn, 'aria-label': '官方原页 ' + (k + 1) + '：' + q2.cn,
          onclick: function () { i = k; paint(); }
        }, String(k + 1)));
      });
    }
    host.appendChild(noteBox('下面 ' + pages.length + ' 张是<b>官方整页原图</b>（随包放在 assets/ui/multi/）。' +
      '它们是 1024² 的压缩图，缩到本阅读器宽度后正文偏小 —— 需要看细节时点开原图，或直接看上面自写的正文页。'));
    host.appendChild(h('figure.mb-off', img, capEl));
    host.appendChild(rail);
    host.appendChild(h('div.mb-off-nav',
      h('button.ef-btn.sm.ghost', { type: 'button', onclick: function () { i = (i - 1 + pages.length) % pages.length; paint(); } }, '‹ 上一页'),
      h('button.ef-btn.sm.ghost', { type: 'button', onclick: function () { i = (i + 1) % pages.length; paint(); } }, '下一页 ›')));
    paint();
  }

  /* ---------------- 目录 ---------------- */
  var BOOK = [
    { key: 'overview', ch: '入门', cn: '玩法总览', en: 'OVERVIEW', render: pageOverview },
    { key: 'basics', ch: '入门', cn: '基础操作', en: 'STEP BY STEP', render: pageBasics },
    { key: 'lineup', ch: '规则', cn: '编队与干员唯一', en: 'ROSTER', render: pageLineup },
    { key: 'cost', ch: '规则', cn: '费用与技力', en: 'COST / SP', render: pageCost },
    { key: 'shared', ch: '规则', cn: '共同敌手与目标点', en: 'SHARED FIGHT', render: pageShared },
    { key: 'styles', ch: '比赛风格', cn: '六种比赛风格', en: 'PLAY STYLES', render: pageStyles },
    { key: 'normal', ch: '玩法', cn: '常规项目', en: 'COMBAT DRILL', render: pageProject('normal') },
    { key: 'soccer', ch: '玩法', cn: '阵地足球', en: 'STRONGHOLD SOCCER', render: pageProject('soccer') },
    { key: 'fortress', ch: '玩法', cn: '堡垒守御', en: 'FORTRESS DEFENSE', render: pageProject('fortress') },
    { key: 'boating', ch: '玩法', cn: '障碍漂航', en: 'OBSTACLE ROWING', render: pageProject('boating') },
    { key: 'season', ch: '赛季手册', cn: '嘉奖印章与共竞里程', en: 'SEASON', render: pageSeason },
    { key: 'official', ch: '官方原页', cn: '官方整页原图', en: 'OFFICIAL PAGES', render: pageOfficial }
  ];
  CR.GUIDE_BOOK = BOOK;
  /* 老入口兼容：各屏「操作指引」里的 key 现在落到对应正文页（原来指向官方原页） */
  var KEY2PAGE = {
    'entry-1': 0, 'entry-2': 1, 'team-1': 1, 'team-2': 1, 'lobby': 0,
    'match-1': 0, 'match-2': 0, 'match-3': 0,
    'squad-1': 2, 'squad-2': 5,
    'prep-1': 2, 'prep-2': 2, 'prep-3': 1,
    'mileage': 10, 'photo': 10, 'season': 10, 'official': 11, 'all': 11
  };
  CR.guidePageOf = function (key) {
    if (typeof KEY2PAGE[key] === 'number') return KEY2PAGE[key];
    for (var i = 0; i < BOOK.length; i++) if (BOOK[i].key === key) return i;
    var m = /^page-(\d+)$/.exec(String(key || ''));
    if (m) return Math.max(0, Math.min(BOOK.length - 1, parseInt(m[1], 10) - 1));
    return 0;
  };

  /* ---------------- 阅读器 ---------------- */
  CR.openManual = function (key) {
    var i = CR.guidePageOf(key);
    var n = BOOK.length;
    var chapters = [];
    BOOK.forEach(function (p2) { if (chapters.indexOf(p2.ch) < 0) chapters.push(p2.ch); });

    var kick = h('div.ef-kicker.mb-kick');
    var title = h('div.mb-title');
    var num = h('div.ef-num.mb-num');
    var host = h('div.mb-page', { 'data-manual-page': '1' });
    var rail = h('div.mb-rail', { role: 'tablist', 'aria-label': '玩法说明章节' });
    var dots = h('div.mb-dots');
    var chBtns = [], dotBtns = [];

    chapters.forEach(function (c) {
      var first = 0;
      for (var k = 0; k < n; k++) if (BOOK[k].ch === c) { first = k; break; }
      var b = h('button.mb-ch', {
        type: 'button', title: c + '（跳到该章第一节）',
        onclick: function () { i = first; paint(); }
      }, c);
      chBtns.push({ el: b, ch: c });
      rail.appendChild(b);
    });

    var prev = h('button.ef-btn.sm.ghost', { type: 'button', 'aria-label': '上一页', onclick: function () { i = (i - 1 + n) % n; paint(); } }, '‹ 上一页');
    var next = h('button.ef-btn.sm.ghost', { type: 'button', 'aria-label': '下一页', onclick: function () { i = (i + 1) % n; paint(); } }, '下一页 ›');
    var tip = C.tip({ id: 'manual-reader', text: '← → 翻页，Esc 关闭；左侧按章节跳转。正文为自写排版，最后一章是官方 14 页原图。' });

    var root = h('div.mb-reader', { 'data-manual-reader': '2' },
      h('div.mb-head',
        h('img.mb-logo', { src: 'assets/logo02.png', alt: 'RHODES ISLAND' }),
        h('div.mb-head-tx', kick, title),
        h('div.mb-head-num', num, h('div.ef-kicker', 'HOW TO PLAY'))),
      h('div.mb-main', rail, host),
      h('div.mb-foot', prev, dots, h('div.grow'), next),
      tip ? h('div.mb-tip', tip) : null);

    function paint() {
      var p2 = BOOK[i];
      kick.textContent = p2.ch + ' · ' + p2.en;
      title.textContent = p2.cn;
      num.textContent = (i + 1) + ' / ' + n;
      clear(host);
      p2.render(host);
      host.scrollTop = 0;
      clear(dots);
      dotBtns = [];
      for (var k = 0; k < n; k++) {
        var d = h('button.mb-dot' + (k === i ? '.on' : ''), {
          type: 'button', title: (k + 1) + ' / ' + n + ' ' + BOOK[k].cn,
          'aria-label': '第 ' + (k + 1) + ' 页：' + BOOK[k].cn,
          onclick: (function (kk) { return function () { i = kk; paint(); }; })(k)
        });
        dotBtns.push(d);
        dots.appendChild(d);
      }
      chBtns.forEach(function (c) { c.el.classList.toggle('on', c.ch === p2.ch); });
    }
    paint();
    w.K.modal({ title: '玩法说明 · HOW TO PLAY', width: 1100, body: root, buttons: [{ label: '关闭', kind: 'primary' }] });
    /* 弹窗 body 在 core/kit.js 里写死 max-height:640 —— 对说明书这种整页正文太矮
       （页面区只剩 360px，几乎每页都要滚）。这里放开它，改用阅读器自己的 700px 控高：
       1080 的舞台上「标题 82 + 正文 752 + 按钮 72」仍然上下有余，不会顶出屏幕。 */
    var mbody = document.querySelector('#modal .box > div:nth-child(2)');
    if (mbody) mbody.style.maxHeight = 'none';

    /* 键盘翻页：只在弹窗开着的时候挂，关掉就摘（否则会一直吃 Esc） */
    function onKey(e) {
      if (e.key === 'Escape') { done(); }
      else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { i = (i - 1 + n) % n; paint(); }
      else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { i = (i + 1) % n; paint(); }
      else return;
      e.preventDefault();
    }
    function done() { w.removeEventListener('keydown', onKey); }
    w.addEventListener('keydown', onKey);
    var mo = new MutationObserver(function () {
      if (!document.getElementById('modal') || !document.getElementById('modal').classList.contains('on')) { done(); mo.disconnect(); }
    });
    mo.observe(document.getElementById('modal') || document.body, { attributes: true, attributeFilter: ['class'] });
  };
})(window);
