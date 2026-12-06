/* ============================================================
   反方 · 朱批层 (pen)
   ------------------------------------------------------------
   不用背景图、不引字体，笔画是现算的 SVG 路径：
   每个坐标都带一点抖动，两端收锋并留一点墨点，叠三层不同宽度
   做出油漆笔在纸上的厚度。落笔有走笔动画。

   用法：
     Pen.mark(container, range, {kind:'strike'|'underline'|'circle', level, delay})
     Pen.markAll(container, marks)   // marks 带 start/end，内部按文本节点换算成 Range
     Pen.clear(container)
     Pen.seal(parent, text)
   ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Pen = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var NS = 'http://www.w3.org/2000/svg';
  var _seed = 20260305;
  function rnd() { _seed = (_seed * 16807) % 2147483647; return _seed / 2147483647; }
  function jit(a) { return (rnd() - 0.5) * 2 * a; }
  function f(n) { return (Math.round(n * 10) / 10).toString(); }

  // 纸面上的朱砂。整站翻成浅黄报纸后，墨要往深走——
  // 原来给深底调的亮红（#ff5f4d）压在米黄纸上会发飘，像荧光笔不像红笔。
  var COLORS = {
    void: '#8d1a13',   // 作废：最沉，像划掉旧账的墨
    flag: '#b4231b',   // 待核
    fix: '#a81d15'     // 修正
  };

  /* ---------- 笔画几何 ---------- */
  function pathFrom(pts) {
    if (pts.length < 2) return '';
    var d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
    for (var i = 1; i < pts.length - 1; i++) {
      var xc = (pts[i][0] + pts[i + 1][0]) / 2;
      var yc = (pts[i][1] + pts[i + 1][1]) / 2;
      d += ' Q' + f(pts[i][0]) + ' ' + f(pts[i][1]) + ' ' + f(xc) + ' ' + f(yc);
    }
    var last = pts[pts.length - 1];
    d += ' L' + f(last[0]) + ' ' + f(last[1]);
    return d;
  }

  // 一条手画的横线：细碎抖动 + 起笔略低、收笔略高
  function roughLine(x0, y0, x1, y1, amp) {
    var len = Math.hypot(x1 - x0, y1 - y0);
    var n = Math.max(6, Math.min(26, Math.round(len / 14)));
    var pts = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      var bow = Math.sin(t * Math.PI) * (1 - Math.abs(t - 0.5) * 2) * 0;
      pts.push([
        x0 + (x1 - x0) * t + jit(amp * 0.5),
        y0 + (y1 - y0) * t + jit(amp) + bow
      ]);
    }
    // 两端收锋：首尾各往回缩一点，像笔画提起来
    return pts;
  }

  function el(tag, attrs) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs[k] != null) n.setAttribute(k, attrs[k]);
    return n;
  }

  function strokeGroup(color, width, opacity) {
    return el('path', {
      fill: 'none', stroke: color, 'stroke-width': width,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      'stroke-opacity': opacity, class: 'pen-stroke'
    });
  }

  function inkBlob(x, y, r, color, opacity) {
    return el('circle', { cx: f(x), cy: f(y), r: f(r), fill: color, 'fill-opacity': opacity, class: 'pen-blot' });
  }

  /* ---------- 容器 ---------- */
  function ensureLayer(container) {
    var layer = container.querySelector(':scope > .pen-layer');
    if (!layer) {
      layer = document.createElement('div');
      layer.className = 'pen-layer';
      layer.setAttribute('aria-hidden', 'true');
      container.appendChild(layer);
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    }
    var w = container.clientWidth, h = container.scrollHeight;
    var svg = layer.querySelector('svg');
    if (!svg) {
      svg = el('svg', { width: w, height: h, viewBox: '0 0 ' + w + ' ' + h });
      layer.appendChild(svg);
    } else {
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
    }
    return svg;
  }

  function relRect(container, r) {
    var b = container.getBoundingClientRect();
    return { left: r.left - b.left, top: r.top - b.top, width: r.width, height: r.height };
  }

  /* ---------- 单个 Range ---------- */
  function mark(container, range, opt) {
    opt = opt || {};
    var kind = opt.kind || 'strike';
    var level = opt.level || 'flag';
    var color = COLORS[level] || COLORS.flag;
    var svg = ensureLayer(container);
    var g = el('g', { 'data-kind': kind });
    var delay = opt.delay || 0;

    var rects = [];
    try { rects = Array.prototype.slice.call(range.getClientRects()); } catch (_) { rects = []; }
    rects = rects.filter(function (r) { return r.width > 1 && r.height > 1; });
    if (!rects.length) {
      try { if (range.getBoundingClientRect) rects = [range.getBoundingClientRect()]; } catch (_) {}
    }
    if (!rects.length) return null;

    var paths = [];
    rects.forEach(function (r0, ri) {
      var r = relRect(container, r0);
      var x0 = r.left - 2, x1 = r.left + r.width + 2;

      if (kind === 'strike') {
        var yMid = r.top + r.height * 0.56;
        var y0 = yMid + jit(1.2), y1 = yMid + jit(1.2);
        paths.push([roughLine(x0, y0, x1, y1, 1.1), 3.4, .90]);
        // 第二遍：笔尖回带，角度略偏，出"划了两下"的手感
        if (ri === rects.length - 1 || rnd() > 0.55) {
          paths.push([roughLine(x0 + jit(3), y0 + 2.6, x1 - jit(4), y1 + 3.2, 1.5), 2.1, .5]);
        }
      } else if (kind === 'underline') {
        var yB = r.top + r.height - 1.5;
        paths.push([roughLine(x0, yB + jit(1.4), x1, yB + jit(1.4), 1.3), 2.8, .9]);
        if (rnd() > 0.45) paths.push([roughLine(x0 + 2, yB + 3.4, x1 - 3, yB + 3.8, 1.7), 1.5, .38]);
      } else if (kind === 'circle') {
        paths.push([ellipsePath(r), 2.6, .85]);
      }
    });

    paths.forEach(function (p) {
      var s = strokeGroup(color, p[1], p[2]);
      // 外层淡一点、粗一点，压出马克笔的边
      // 浅底上"外扩的淡笔"会显得脏，压得更低，只做一点点毛边
      var wide = strokeGroup(color, p[1] + 3.2, p[2] * 0.13);
      var d = pathFrom(p[0]);
      s.setAttribute('d', d);
      wide.setAttribute('d', d);
      g.appendChild(wide);
      g.appendChild(s);
    });

    // 起笔/收笔墨点
    var first = rects[0], lastR = rects[rects.length - 1];
    var fr = relRect(container, first), lr = relRect(container, lastR);
    if (kind !== 'circle') {
      g.appendChild(inkBlob(fr.left - 1, fr.top + fr.height * 0.56, 1.9, color, .8));
      g.appendChild(inkBlob(lr.left + lr.width + 1, lr.top + lr.height * 0.56, 1.5, color, .7));
    }

    svg.appendChild(g);
    animate(g, delay);
    return g;
  }

  function ellipsePath(rect) {
    // 松散的圈：起笔和收笔错开，像随手圈的
    var cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    var rx = rect.width / 2 + 5, ry = rect.height / 2 + 4;
    var start = -0.35, end = Math.PI * 2 + 0.42;
    var pts = [], n = 26;
    for (var i = 0; i <= n; i++) {
      var t = start + (end - start) * (i / n);
      var k = 1 + jit(0.045);
      pts.push([cx + Math.cos(t) * rx * k, cy + Math.sin(t) * ry * k]);
    }
    return pts;
  }

  function animate(g, delay) {
    var strokes = g.querySelectorAll('.pen-stroke');
    Array.prototype.forEach.call(strokes, function (p, i) {
      var len = 0;
      try { len = p.getTotalLength ? p.getTotalLength() : 0; } catch (_) { len = 0; }
      if (!len) return;
      p.style.strokeDasharray = len + ' ' + (len + 20);
      p.style.strokeDashoffset = len;
      var d = (delay || 0) + i * 70;
      setTimeout(function () {
        p.style.transition = 'stroke-dashoffset .52s cubic-bezier(.35,.9,.3,1)';
        p.style.strokeDashoffset = '0';
      }, d);
    });
    var blots = g.querySelectorAll('.pen-blot');
    Array.prototype.forEach.call(blots, function (b) {
      b.style.opacity = '0';
      setTimeout(function () {
        b.style.transition = 'opacity .28s';
        b.style.opacity = '1';
      }, (delay || 0) + 420);
    });
  }

  /* ---------- 文本偏移 → Range ---------- */
  function rangeFromOffsets(container, start, end) {
    var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (n.parentNode && n.parentNode.classList && n.parentNode.classList.contains('pen-layer')) {
          return NodeFilter.FILTER_REJECT;
        }
        return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    var pos = 0, sN = null, sO = 0, eN = null, eO = 0, n;
    while ((n = walker.nextNode())) {
      var len = n.nodeValue.length;
      if (!sN && start < pos + len) { sN = n; sO = Math.max(0, start - pos); }
      if (!eN && end <= pos + len) { eN = n; eO = Math.max(0, end - pos); break; }
      pos += len;
    }
    if (!sN) return null;
    if (!eN) {                      // 未闭合（结尾标点被裁掉等）：收到最后一段
      eN = sN; eO = sN.nodeValue.length;
    }
    try {
      var r = document.createRange();
      r.setStart(sN, Math.min(sO, sN.nodeValue.length));
      r.setEnd(eN, Math.min(eO, eN.nodeValue.length));
      if (r.collapsed) return null;
      return r;
    } catch (_) { return null; }
  }

  // 直接标一个元素的内容（用于 <span class="del"> 这类结构性节点）
  function markNode(container, node, opt) {
    if (!container || !node) return null;
    var r = document.createRange();
    try { r.selectNodeContents(node); } catch (_) { return null; }
    if (r.collapsed) return null;
    return mark(container, r, opt || {});
  }

  function textLen(container) {
    var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (n.parentNode && n.parentNode.classList && n.parentNode.classList.contains('pen-layer')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var pos = 0, n;
    while ((n = walker.nextNode())) pos += n.nodeValue.length;
    return pos;
  }

  /* ---------- 批量标注 ---------- */
  function markAll(container, marks, opts) {
    opts = opts || {};
    if (!container || !marks || !marks.length) return 0;
    // 先画后印：句子级标记覆盖到数字，数字级描红
    var order = { sentence: 0, attr: 1, number: 2, citation: 3 };
    var sorted = marks.slice().sort(function (a, b) {
      return (order[a.kind] || 9) - (order[b.kind] || 9);
    });
    var drawn = 0, i = 0;
    sorted.forEach(function (m) {
      var range = rangeFromOffsets(container, m.start, m.end);
      if (!range) return;
      var kind = opts.kind || (
        m.kind === 'sentence' ? 'strike' :
        m.kind === 'number' ? (m.level === 'void' ? 'circle' : 'underline') :
        m.kind === 'attr' ? 'underline' : 'underline'
      );
      var level = m.level === 'void' ? 'void' : 'flag';
      if (opts.level) level = opts.level;
      var g = mark(container, range, { kind: kind, level: level, delay: (i++) * 110 + (opts.delay || 0) });
      if (g) drawn++;
    });
    return drawn;
  }

  function clear(container) {
    if (!container) return;
    var layer = container.querySelector(':scope > .pen-layer');
    if (layer) layer.remove();
  }

  /* ---------- 朱印 ---------- */
  function seal(parent, text) {
    var s = document.createElement('div');
    s.className = 'pen-seal';
    s.innerHTML = '<span>' + (text || '朱批') + '</span>';
    parent.appendChild(s);
    return s;
  }

  return {
    mark: mark,
    markAll: markAll,
    markNode: markNode,
    clear: clear,
    seal: seal,
    rangeFromOffsets: rangeFromOffsets,
    textLen: textLen
  };
});
