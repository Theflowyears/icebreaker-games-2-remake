/* wiki 文本 -> HTML（PRTS 关卡描述里的 {{color|#xxx|...}}、<br>、<@ba.kw> 等） */
(function (w) {
  'use strict';
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function render(src) {
    if (!src) return '';
    var s = String(src);
    // {{color|#RRGGBB|文本}}
    s = s.replace(/\{\{color\|([^|]+)\|([\s\S]*?)\}\}/g, function (m, c, t) { return '<b style="color:' + c.trim() + '">' + t + '</b>'; });
    // {{术语|xx}} 之类 -> 取最后一个参数
    s = s.replace(/\{\{[^{}]*\|([^{}|]*)\}\}/g, '$1');
    s = s.replace(/\{\{([^{}|]*)\}\}/g, '$1');
    // <@ba.xxx> </> 标记
    s = s.replace(/<@ba\.[a-z]+>/g, '').replace(/<\/\$?ba\.[a-z]*>/g, '');
    s = s.replace(/<\/\$?ba[^>]*>/g, '');
    // 高亮标记 $...$ -> span
    s = s.replace(/\$([^$]+)\$/g, '<b style="color:#e0324b">$1</b>');
    s = s.replace(/<br\s*\/?>/gi, '<br>');
    s = esc(s).replace(/&lt;br&gt;/g, '<br>')
             .replace(/&lt;b style=&quot;(.*?)&quot;&gt;/g, '<b style="color:$1">')
             .replace(/&lt;\/b&gt;/g, '</b>');
    return s;
  }
  function plain(src) { return render(src).replace(/<[^>]+>/g, ''); }
  w.Wiki = { render: render, plain: plain };
})(window);
