// 功能测试：验证「判完有下一步」这套逻辑真的能跑通
// 重点：verdict 三态、取消选择、战果计数、打歪了不计入、折叠、回填重跑
const fs = require('fs');
const vm = require('vm');

const data = fs.readFileSync('data.js', 'utf-8');
const app = fs.readFileSync('app.js', 'utf-8');

// ---- 极简 DOM ----
let idSeq = 0;
const nullSel = new Set();   // 放进去的选择器，querySelector 一律返回 null（模拟真实 DOM 缺节点）
function mkEl(tag, cls) {
  const o = {
    tagName: (tag || 'div').toUpperCase(), className: cls || '', textContent: '',
    value: '', checked: false, disabled: false, type: '',
    style: {}, dataset: {}, children: [], _html: '', _id: 'n' + (++idSeq),
    hidden: false, onclick: null, _listeners: {},
    appendChild(c) { this.children.push(c); return c; },
    querySelector(sel) { return (sel && nullSel.has(sel)) ? null : mkEl('div'); },
    querySelectorAll() { return []; },
    addEventListener(t, f) { (this._listeners[t] = this._listeners[t] || []).push(f); },
    removeEventListener() {},
    classList: {
      _s: new Set(),
      add(...c) { c.forEach(x => this._s.add(x)); },
      remove(...c) { c.forEach(x => this._s.delete(x)); },
      toggle(c, on) { on === undefined ? (this._s.has(c) ? this._s.delete(c) : this._s.add(c)) : (on ? this._s.add(c) : this._s.delete(c)); },
      contains(c) { return this._s.has(c); },
    },
    getBoundingClientRect() { return { top: 0, height: 0, bottom: 0 }; },
    scrollIntoView() {}, focus() {}, remove() {}, setAttribute() {}, getAttribute() { return null; },
    insertAdjacentHTML(p, h) { this._html += h; },
    closest() { return null; },
  };
  Object.defineProperty(o, 'innerHTML', {
    get() { return this._html; }, set(v) { this._html = v; }, enumerable: true,
  });
  return o;
}

const registry = {};   // 选择器 -> 元素
const byId = {};
function reg(sel, e) { registry[sel] = e; return e; }

const app_ = reg('#app', mkEl('div'));
const input_ = reg('#input', mkEl('textarea'));
const hint_ = reg('#hint', mkEl('span'));
const count_ = reg('#count', mkEl('span'));
const s1_ = reg('#s1', mkEl('section'));
const rbox_ = reg('#rbox', mkEl('div'));
const examples_ = reg('#examples', mkEl('div'));
const modes_ = reg('#modes', mkEl('div'));
const badge_ = reg('#modeBadge', mkEl('span'));
const go_ = reg('#go', mkEl('button'));

const doc = {
  createElement: mkEl, createDocumentFragment: () => mkEl('frag'),
  getElementById: (id) => byId[id] || (byId[id] = mkEl('div')),
  querySelector: (s) => registry[s] || mkEl('div'),
  querySelectorAll: () => [],
  addEventListener() {}, body: mkEl('body'),
};

const sandbox = {
  document: doc,
  window: { scrollTo() {}, addEventListener() {}, innerHeight: 800 },
  navigator: { clipboard: { writeText: async () => {} } },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  console, setTimeout: (f) => { try { f(); } catch (e) {} }, clearTimeout() {},
  setInterval: () => 0, clearInterval() {},
  requestAnimationFrame: (f) => { try { f(); } catch (e) {} },
  fetch: async () => ({ ok: true, status: 200, json: async () => ({}) }),
  AbortController: class { constructor() { this.signal = {}; } abort() {} },
  alert() {}, confirm: () => true, location: { href: '', search: '' },
};
vm.createContext(sandbox);
vm.runInContext(data + '\n;this.CASES = CASES;', sandbox, { filename: 'data.js' });
// state 是 app.js 里的 const，不会挂到沙箱上；显式导出才能测战果计数
vm.runInContext(app + '\n;this.state = state;', sandbox, { filename: 'app.js' });

const CASES = sandbox.CASES;
let pass = 0, fail = 0;
const t = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`  ${ok ? '[PASS]' : '[FAIL]'} ${name}` + (ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
  ok ? pass++ : fail++;
};

console.log('—— 1. 新增函数都在 ——');
['renderFollow', 'renderSkeleton', 'updateResult', 'attachResult'].forEach(fn => {
  t(`全局有 ${fn}`, typeof sandbox[fn], 'function');
});

console.log('\n—— 2. 判完有下一步（renderFollow）——');
const c = JSON.parse(JSON.stringify(CASES[0]));
c.deep = c.deep || c.attacks || [];
// 造一个带 vfollow 容器的卡片
const card = mkEl('div', 'deepcard');
const follow = mkEl('div', 'vfollow');
follow.dataset.f = '0';
follow.closest = (sel) => sel === '.deepcard' ? card : null;   // 真实 DOM 里能找到父卡片
card.appendChild(follow);
registry['.vfollow[data-f="0"]'] = follow;

sandbox.renderFollow(c, 0, 'bad');
t('挡不住 → 出现「已记入待办」', /已记入待办/.test(follow.innerHTML), true);
t('挡不住 → 文案引用了该条的适用边界',
  follow.innerHTML.includes(c.deep[0].boundary), true);
t('挡不住 → 有跳转按钮', /data-act="todo"/.test(follow.innerHTML), true);
t('挡不住 → 容器可见', follow.hidden, false);

sandbox.renderFollow(c, 0, 'ok');
t('能回应 → 出现「已折叠」', /已折叠/.test(follow.innerHTML), true);
t('能回应 → 卡片加 folded 类', card.classList.contains('folded'), true);

sandbox.renderFollow(c, 0, 'miss');
t('打歪了 → 出现「这条不算数」', /这条不算数/.test(follow.innerHTML), true);
t('打歪了 → 有 4 个原因选项',
  (follow.innerHTML.match(/data-why=/g) || []).length, 4);
t('打歪了 → 原因含「靶子错了」', /靶子错了/.test(follow.innerHTML), true);
t('打歪了 → 不套用 folded', card.classList.contains('folded'), false);

sandbox.renderFollow(c, 0, null);
t('取消选择 → 容器隐藏', follow.hidden, true);
t('取消选择 → 内容清空', follow.innerHTML, '');

console.log('\n—— 3. 战果计数（修 #11）——');
registry['#rbox'] = rbox_;
sandbox.state.verdicts = {};
sandbox.updateResult(c);
const nDeep = (c.deep || []).length;
t('全未判 → 「还没判的」= 深挖数', /(\d+)<\/div>\s*<div class="lb">还没判的/.exec(rbox_.innerHTML)?.[1], String(nDeep));

sandbox.state.verdicts = { 0: 'bad' };
sandbox.updateResult(c);
t('判 1 条挡不住 → 挡不住数=1', /(\d+)<span[^>]*>\/(\d+)<\/span>/.exec(rbox_.innerHTML)?.[1], '1');
t('判 1 条 → 还没判的 = n-1',
  /(\d+)<\/div>\s*<div class="lb">还没判的/.exec(rbox_.innerHTML)?.[1], String(nDeep - 1));

// 关键：打歪了不计入
sandbox.state.verdicts = { 0: 'miss' };
sandbox.updateResult(c);
t('打歪了 → 分母减 1', /(\d+)<span[^>]*>\/(\d+)<\/span>/.exec(rbox_.innerHTML)?.[2], String(nDeep - 1));
t('打歪了 → 有 missnote 说明', /不计入上面的数字/.test(rbox_.innerHTML), true);
t('打歪了 → 不算「挡不住」', /(\d+)<span[^>]*>\/(\d+)<\/span>/.exec(rbox_.innerHTML)?.[1], '0');

// 全部判完
sandbox.state.verdicts = {};
(c.deep || []).forEach((_, i) => { sandbox.state.verdicts[i] = 'ok'; });
sandbox.updateResult(c);
t('全判完 → 显示「全部判完」', /全部判完/.test(rbox_.innerHTML), true);
t('全判完 → 无「还没判的」', /还没判的/.test(rbox_.innerHTML), false);

console.log('\n—— 4. 「仍需回应」文案已清除（#20）——');
t('战果区无「仍需回应」', /仍需回应/.test(rbox_.innerHTML), false);

console.log('\n—— 5. 骨架屏 ——');
registry['#app'] = app_;
// renderSkeleton 是往 #app 里 append 一个 .skel 节点，内容在那个节点的 innerHTML 里
const skelHtml = () => {
  app_.innerHTML = ''; app_.children = [];
  return () => app_.children.map(x => x.innerHTML).join('');
};
let grab = skelHtml();
sandbox.renderSkeleton(6, 3);
let sk = grab();
t('骨架屏有提示语', /通常 20~30 秒/.test(sk), true);
t('方向行数 = nDirs', (sk.match(/skel-row/g) || []).length, 6);
t('深挖卡数 = nDeep', (sk.match(/skel-tall/g) || []).length, 3);
grab = skelHtml();
sandbox.renderSkeleton(4, 2);
sk = grab();
t('骨架屏不写死数量（传 4/2）',
  (sk.match(/skel-row/g) || []).length === 4 && (sk.match(/skel-tall/g) || []).length === 2, true);
t('数量有上下限保护（传 99/99）', (() => {
  grab = skelHtml();
  sandbox.renderSkeleton(99, 99);
  const s = grab();
  return (s.match(/skel-row/g) || []).length === 8 && (s.match(/skel-tall/g) || []).length === 4;
})(), true);

console.log('\n—— 6. 改写区：原话对照 + 回填 ——');
const src = fs.readFileSync('app.js', 'utf-8');
t('改写区有 id（供跳转）', /rw\.id = 'rewriteSec'/.test(src), true);
t('有原话对照结构', /rw-compare/.test(src), true);
t('有「用这一版再打一次」', /用这一版再打一次/.test(src), true);
t('无改写时复制按钮 disabled', /\$\{plain \? '' : 'disabled'\}/.test(src), true);
t('回填会把改写填进输入框', src.includes("$('#input').value = plain"), true);
t('回填会重置 verdict', /state\.verdicts = \{\}/.test(src), true);

console.log('\n—— 7. 打歪了按钮在卡片里 ——');
t('深挖卡片有 3 个按钮', /data-v="miss"/.test(src), true);
t('三个按钮都有 type=button', (src.match(/class="vbtn[^"]*" data-v="[a-z]+" data-i="\$\{i\}" type="button"/g) || []).length, 3);
t('再点一次可取消', /const undo = state\.verdicts\[i\] === v/.test(src), true);

console.log('\n—— 8. 复制/回填只带「改完之后」 ——');
t('用 rewritePlain 取文本', src.includes('rewritePlain(c.rewrite'), true);
t('del 段被剔除', sandbox.rewritePlain(
  "未成年过早接触社交媒体<span class='del'>会导致价值观混乱</span><span class='add'>，尤其缺乏引导时</span>"),
  '未成年过早接触社交媒体，尤其缺乏引导时');
t('双引号 del 也剔除', sandbox.rewritePlain('A<span class="del">B</span>C'), 'AC');
t('裸 <del> 也剔除（模型实际产出过）',
  sandbox.rewritePlain("未成年过早接触社交媒体<del>会导致价值观混乱</del><span class='add'>，尤其缺乏引导时</span>"),
  '未成年过早接触社交媒体，尤其缺乏引导时');
t('没有 del 时等于 stripHtml', sandbox.rewritePlain("<span class='add'>X</span>"), 'X');
t('空改写返回空串', sandbox.rewritePlain(''), '');

console.log('\n—— 9. 白名单容忍裸 <del>/<ins> ——');
t('裸 del 渲染成删除线而不是可见文字',
  sandbox.safeHtml('A<del>B</del>C'), 'A<span class="del">B</span>C');
t('裸 ins 渲染成新增', sandbox.safeHtml('A<ins>B</ins>C'), 'A<span class="add">B</span>C');
t('闭合裸标签也归一', sandbox.safeHtml('<del>B</del>'), '<span class="del">B</span>');
t('危险标签仍然转义', sandbox.safeHtml('<script>x</script>'), '&lt;script&gt;x&lt;/script&gt;');
t('未知标签仍然转义', sandbox.safeHtml('<b>x</b>'), '&lt;b&gt;x&lt;/b&gt;');

console.log('\n—— 10. 自由输入不能静默死掉 ——');
// 回归：naiveParse 曾被删掉但调用点留着 → 「示例能点开，自己输入点不动」。
t('naiveParse 存在', typeof sandbox.naiveParse === 'function', true);
t('拆解出核心主张', sandbox.naiveParse('我觉得加班文化应该被禁止，年轻人不该被工作绑架').claim,
  '我觉得加班文化应该被禁止');
t('拆解出原话片段', sandbox.naiveParse('我觉得加班文化应该被禁止，年轻人不该被工作绑架').nodes.length >= 1, true);
t('单句也能拆', sandbox.naiveParse('取消早八').nodes.length, 1);
t('离线不假装做了脆弱点分析', sandbox.naiveParse('取消早八').weakPoint, '');
t('onclick 有 try/catch（异常不再被 Promise 吞掉）', /catch \(e\) \{[\s\S]{0,200}console\.error\(e\)/.test(src), true);
t('出错时把原因写到页面上', src.includes("'出错了：'"), true);

console.log('\n—— 11. 「最脆弱的一环」归反方，不归骨架 ——');
// 回归：它以前排在骨架标题正下方，内容又常是反驳句，读起来像骨架没讲完就被反驳。
t('骨架屏默认不放 diag', /diagInSkel/.test(src) && !/\$\{c\.diagnosis \|\| c\.weakPoint \? `<div class="diag"/.test(src), true);
t('方向屏放 diag', /可能被攻击的方向[\s\S]{0,120}\$\{diagHtml\}/.test(src), true);
t('没有方向屏时落到深挖屏', /diagInDeep = hasDirs \? '' : diagHtml/.test(src), true);
t('两屏都没有时留在骨架（信息不丢）', /c\.isFree \|\| !\(hasDirs \|\| hasDeep\)/.test(src), true);

console.log('\n—— 12. 深挖屏为空（快速模式）不能把整页打断 ——');
// 回归：c.deep 为空时那一屏只有一句说明、没有 #deepbox，
// 以前直接 dbox.addEventListener 抛 TypeError → 页面只剩「这次没跑成」。
nullSel.add('#deepbox');
let threw = '';
try {
  sandbox.renderStructure({
    id: 'live', input: '人类会更喜欢猫而不是狗', claim: 'c', nodes: [],
    diagnosis: '', directions: [{ angle: '事实', instance: '有实例', title: 't',
      line: 'l', evidence: 'e', cites: [0], quote: 'q', link: 'k', onlyFor: 'o' }],
    deep: [], attacks: [], mode: 'fast', weakPoint: '',
    rewrite: '', stats: { hardest: '—' }, scope: '', audit: null,
    meta: { queries: [], corpusSize: 0, searched: 0, degraded: false, source: 'zhihu' },
  });
} catch (e) { threw = String((e && e.message) || e); }
nullSel.clear();
t('深挖屏为空时不抛错', threw, '');
t('源码里监听前有 dbox 判空', /if \(dbox\) dbox\.addEventListener/.test(src), true);
t('快速模式空态文案在', src.includes('快速模式只给方向'), true);
t('深挖数量整组隐藏（不是只置灰）', src.indexOf("getElementById('deepCnt')") >= 0 && src.indexOf("dc.style.display = state.mode === 'deep' ? '' : 'none'") >= 0, true);
t('初始化也会同步一次', /renderModes\(\)\{[\s\S]{0,900}syncDeepCount\(\);\s*\n\}/.test(src) || src.indexOf('syncDeepCount();') >= 0, true);
// 渲染出错不能再说「已经自动重试过 2 次，再点一次」——那会骗用户再烧一次额度
t('渲染出错有独立分类 client', src.indexOf('client: {') >= 0 && src.indexOf('页面显示出了点问题') > 0, true);
t('renderStructure 被单独 try 包住', (function(){ var ai = src.indexOf('/api/redteam'); var ri = src.indexOf('renderStructure({', ai); return ri > 0 && src.slice(Math.max(0, ri - 40), ri).indexOf('try {') >= 0; })(), true);
t('渲染出错时打上 client 标记', /err\.kind = 'client'/.test(src), true);

console.log('\n—— 13. 模式按钮不出现「直答」这种内部术语 ——');
// 回归：按钮原来写「快速 1 次直答 / 深度 2 次直答」，用户不知道「直答」是什么。
const html = fs.readFileSync('index.html', 'utf-8');
t('按钮文案是「快速模式」', /data-mode="fast"[^>]*>快速模式</.test(html), true);
t('按钮文案是「深度模式」', /data-mode="deep"[^>]*>深度模式</.test(html), true);
t('按钮里没有 small 副标题', /data-mode="(fast|deep)"[^>]*>[^<]*<small>/.test(html), false);
t('页面可见文案里没有「直答」', /直答/.test(html), false);
t('模式提示也不提直答', /直答/.test(src), false);

console.log('\n—— 14. 产品说明面板 ——');
t('按钮默认收起', /id="aboutBtn"[^>]*aria-expanded="false"/.test(html), true);
t('面板默认 hidden', /id="aboutPanel"[^>]*hidden/.test(html), true);
t('按钮指向面板', /aria-controls="aboutPanel"/.test(html), true);
t('四段文案都在', ['用来做什么', '为什么值得信赖', '限时免费', '立即免费试用']
  .every(k => html.includes(k)), true);
t('三条信赖点都在', ['每条反驳都标出处', '核不上原文就删掉', '不只说观点「弱」，还说弱在哪']
  .every(k => html.includes(k)), true);
t('核验口径写明了', html.includes('宁可少给'), true);
t('点外面能收起', /panel\.contains\(e\.target\)/.test(src), true);
t('Esc 能收起', /e\.key === 'Escape'/.test(src), true);
t('CTA 收起面板并聚焦输入框',
  src.indexOf("getElementById('aboutCta')") >= 0 && src.indexOf("ta.focus()") >= 0, true);
t('窄屏面板不溢出', /@media\(max-width:680px\)[\s\S]*?\.about-panel\{position:fixed;left:12px;right:12px/.test(html), true);

console.log('\n—— 15. 页脚只留参赛标识 ——');
// 回归：页脚原来写死「反方内容为预置真实语料」，后端接通时抬头角标变成「实时检索知乎语料」，
// 同一页自相矛盾。上面那段免责声明已经把该说的都说了。
t('页脚保留黑客松标识', html.includes('知乎黑客松 S3 · 湾区共创季'), true);
t('页脚不再说「预置真实语料」', html.includes('反方内容为预置真实语料'), false);
t('页脚只剩一行', (html.match(/<footer>[\s\S]*?<\/footer>/) || [''])[0].split('<span').length - 1, 1);

console.log('\n—— 16. 没给改写时的说明文案 ——');
// 回归：原文案是「这次没给改写：{原因}。硬改会变成替你换一个观点，不如不改。」
// 换成更口语的一版，但原因那截必须留着——README-UI 要求「说明为什么，别只说没给」。
t('用了新文案', src.includes('抱歉，这次给不了改写'), true);
t('保留了「硬要改写可能会偏离你的想法」', src.includes('硬要改写可能会偏离你的想法'), true);
t('有原因时仍然把原因写出来', /抱歉，这次给不了改写：\$\{esc\(c\.rewriteWhy\)\}/.test(src), true);
t('没原因时也有话说（不留空白）', src.includes('抱歉，这次给不了改写。硬要改写'), true);
t('旧文案已清掉', src.includes('硬改会变成替你换一个观点'), false);
t('服务端空改写的理由不再和前缀重复',
  fs.existsSync('server.py') ? /这次没有产出改写/.test(fs.readFileSync('server.py', 'utf-8')) : false, false);

console.log(`\n总结：${pass} 通过，${fail} 失败`);
process.exit(fail ? 1 : 0);
