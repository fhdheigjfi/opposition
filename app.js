/* ============================================================
   观点批驳所 · 交互逻辑
   ============================================================ */

const $ = s => document.querySelector(s);
const el = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
};

const state = { case: null, verdicts: {}, revealed: 0, live: false, mode: 'fast', nDirs: 6, nDeep: 3 };

/* ---------- 后端探测：有 server.py 就走真实检索，否则预置语料 ---------- */
async function probeBackend(){
  try{
    const r = await fetch('/api/health', { cache:'no-store' });
    if (!r.ok) return;
    const h = await r.json();
    state.live = !!h.configured;
  }catch(_){ /* 单文件直接打开时必然失败，静默回落 */ }
  const badge = $('#modeBadge');
  if (badge){
    // 只在连上后端时亮这个角标：它是「真的在检索知乎」的证明，是卖点。
    // 离线时不显示：原来这里会写一句带「演示」字样的说明，对用户没有信息量，
    // 只会让人以为是残次品。
    badge.textContent = '实时检索知乎语料';
    badge.className = 'tag live';
    badge.hidden = !state.live;
  }
}

/* ---------- 示例 chips ---------- */
// 字数计数统一走这里：上限会随「长文段示例」变，不能把 500 写死在三处。
const BASE_MAX = 500;   // 输入框默认上限；长文段示例载入时临时放宽，回输入页时收回

function syncCount(){
  const ta = $('#input'), cnt = $('#count');
  if (!ta || !cnt) return;
  const n = ta.value.length, max = ta.maxLength || BASE_MAX;
  cnt.textContent = n + ' / ' + max;
  cnt.className = 'count' + (n > max - 50 ? ' count-warn' : '');
  // 空框不显示计数。两条原因：
  //  1) 「0 / 500」摆在那里像已经输入过，会误导；
  //  2) resetToInput() 清空输入框时以前不同步，计数会停在上一个观点的字数上——
  //     「空框却显示 19 / 500」就是这么来的（19 是上一轮那个观点的长度）。
  cnt.hidden = (n === 0);
}

// 长文段示例会超过输入框默认的 500 字上限：载入时按需放宽，
// 否则用户既改不动也删不掉（maxlength 只挡键入，挡不住赋值，但改的时候会被砍）。
function loadCaseInput(c){
  const ta = $('#input');
  if (!ta) return;
  ta.value = c.input;
  ta.maxLength = Math.max(BASE_MAX, c.input.length);
  syncCount();
}

// 分组顺序写死在这里：新增分类往数组里加，没列到的按首次出现顺序排在后面，
// 漏填 cat 的归「其他」——少一个字段不该让整块示例渲染不出来。
const CAT_ORDER = ['社会议题', '生活判断', '工作场景', '轻松一下'];

function renderExamples(){
  const box = $('#examples');
  box.innerHTML = '';
  const mkChip = (c) => {
    const b = el('button', 'chip');
    b.textContent = c.chip;          // 用 textContent：chip 文案来自 meta.json，不当 HTML 解析
    b.type = 'button';
    b.setAttribute('aria-pressed', 'false');
    b.dataset.id = c.id;
    b.onclick = () => {
      document.querySelectorAll('.chip').forEach(x=>{
        x.classList.remove('sel');
        x.setAttribute('aria-pressed', 'false');
      });
      b.classList.add('sel');
      b.setAttribute('aria-pressed', 'true');
      loadCaseInput(c);
      state.case = c;
      $('#hint').textContent = '已载入示例 · 可直接开始';
    };
    return b;
  };

  // data.js 里一条 cat 都没有（老数据）就退回扁平排列，不凭空多出一个小标题。
  const hasCat = CASES.some(c => c.cat);
  if (!hasCat){
    const row = el('div', 'ex-chips');
    CASES.forEach(c => row.appendChild(mkChip(c)));
    box.appendChild(row);
  } else {
    const groups = new Map();
    CASES.forEach(c => {
      const cat = c.cat || '其他';
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(c);
    });
    const cats = CAT_ORDER.filter(k => groups.has(k))
      .concat([...groups.keys()].filter(k => CAT_ORDER.indexOf(k) < 0));
    cats.forEach(cat => {
      const g = el('div', 'ex-group');
      const h = el('div', 'ex-cat');
      h.textContent = cat;
      const row = el('div', 'ex-chips');
      groups.get(cat).forEach(c => row.appendChild(mkChip(c)));
      g.appendChild(h);
      g.appendChild(row);
      box.appendChild(g);
    });
  }

  // 示例多了之后要能收起来：点标题栏的箭头折叠/展开。
  const tg = $('#exToggle');
  if (tg){
    const lab = tg.querySelector('.ex-label');
    if (lab) lab.textContent = '示例观点（' + CASES.length + '）';
    tg.onclick = () => {
      const open = tg.getAttribute('aria-expanded') !== 'false';
      tg.setAttribute('aria-expanded', open ? 'false' : 'true');
      box.classList.toggle('collapsed', open);
    };
  }
}

/* ---------- 离线兜底：没有后端时的结构拆解 ----------
   这个函数在一次重构里被删掉了，调用点却留着——于是「示例能点开、自己输入点不动」：
   onclick 是 async，抛出的 ReferenceError 被 Promise 吞掉，页面一点反应都没有。

   离线模式不给反驳（那需要真实检索），只做一件诚实的事：把原话按标点切成几段给人看，
   明确标成「原话片段」，不假装做了论证分析。 */
function naiveParse(txt){
  const clean = String(txt || '').replace(/\s+/g, ' ').trim();
  const parts = clean.split(/[。！？；;，,、\n]+/).map(s => s.trim()).filter(s => s.length >= 4);
  const claim = (parts[0] || clean).slice(0, 80);
  const nodes = parts.slice(1, 3).map((p, i) => ({ k: '原话片段 0' + (i + 1), v: p.slice(0, 60) }));
  if (!nodes.length) nodes.push({ k: '原话片段 01', v: claim });
  return { claim, nodes, weakPoint: '' };
}

/* ---------- 主流程 ---------- */
$('#go').onclick = async () => {
 try {
  const txt = $('#input').value.trim();
  // 长度门槛从 8 降到 3：「取消早八」四个字是完整主张，不该被挡在门外。
  // 「是不是主张」交给后端判（本地粗筛 + 模型 isClaim），前端不猜。
  if (txt.length < 3){
    $('#hint').textContent = '再多写一点，至少三个字';
    return;
  }

  // 预置案例优先命中（演示稳定，不消耗额度）
  // 只认两种精确命中：原话一模一样，或正好敲了示例标题。
  // 以前用「包含前 6 个字」的模糊匹配，示例一多（尤其带长文段）就会把
  // 用户自己写的观点误判成某个预置案例，直接把旧结果端上来。
  let c = CASES.find(x => x.input === txt);
  if (!c) c = CASES.find(x => x.chip === txt);
  if (c){
    state.case = c;
    return renderStructure(c);
  }

  // 自由输入：live 模式走真实检索
  if (state.live) return runLive(txt);

  const parsed = naiveParse(txt);
  state.case = null;
  renderStructure({
    id:'free', input:txt, claim:parsed.claim, nodes:parsed.nodes,
    weakPoint:parsed.weakPoint, diagnosis:'',
    directions:[], deep:[], attacks:[], rewrite:'', stats:null, isFree:true
  });
 } catch (e) {
  // onclick 是 async：这里抛的错会被 Promise 吞掉，页面一点反应都没有——
  // 「按钮点不动」就是这么来的。至少要让人看见出了什么事。
  console.error(e);
  const hint = $('#hint');
  if (hint) hint.textContent = '出错了：' + (e && e.message ? e.message : e);
 }
};

/* ---------- live：调用后端做真实检索 ---------- */
let ctl = null;
const TIMEOUT_MS = 90000;
async function runLive(txt){
  const btn = $('#go');
  btn.disabled = true;
  // 清空上一轮结果，避免失败时旧内容和新输入并存造成误读
  $('#app').innerHTML = '';
  resultAttached = false;
  state.verdicts = {};
  document.querySelectorAll('.chip').forEach(x=>x.classList.remove('sel'));
  const steps = ['正在生成反向检索词…','正在检索知乎真实反对意见…','正在校验引用出处…','正在组织反方…'];
  let i = 0;
  $('#hint').textContent = steps[0];
  // 骨架屏：以前这里只有一句轮播的假提示，页面是空的，用户不知道在等什么。
  // 现在先按结果页的版式占位，块数跟着用户选的数量走。
  renderSkeleton(state.nDirs, state.nDeep);
  const tick = setInterval(()=>{ i=(i+1)%steps.length; $('#hint').textContent = steps[i]; }, 2600);

  // 以前没有超时也没有取消：接口挂住时用户只能干等，且无法退出。
  ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(()=>{ timedOut = true; if (ctl) ctl.abort(); }, TIMEOUT_MS);
  const cancelBtn = document.getElementById('cancelRun');
  if (cancelBtn) cancelBtn.style.display = '';

  try{
    const r = await fetch('/api/redteam', {
      method:'POST',
      headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ opinion: txt, mode: state.mode, nDirs: state.nDirs, nDeep: state.nDeep }),
      signal: ctl.signal
    });
    let j = null;
    try { j = await r.json(); } catch(_) { j = null; }
    if (!r.ok || !j || !j.ok){
      // 失败分四种，只有一种重试有用。以前全部塞进同一个 failbox，
      // 还都带「重试一次」——点限流的重试必然再失败，涉政拦截被显示成「这次没跑成」。
      const err = new Error((j && j.error) || `服务端返回 ${r.status}`);
      err.kind = (j && j.blocked) ? 'blocked'
               : (j && j.notClaim) ? 'notclaim'
               : ((j && j.rateLimited) || r.status === 429) ? 'ratelimit'
               : (r.status === 400) ? 'badinput'
               : 'retryable';
      throw err;
    }

    const d = j.data;
    resultAttached = false;
    state.case = null;
    // 渲染单独包一层：这里抛的错是「页面显示出了岔子」，不是「后端没跑成」。
    // 以前它和请求失败走同一个 failbox，还写着「已经自动重试过 2 次，再点一次通常就好了」——
    // 后端明明跑成了，用户却会再点一次，白烧一次真实请求。
    try {
    renderStructure({
      id:'live', input:txt, claim:d.claim, nodes:d.nodes || [],
      diagnosis:d.diagnosis || '', directions:d.directions || [],
      // 服务端深度模式把 3 条深挖放在 attacks 里，只有旧版预置案例才自带 deep。
      // 之前写死 d.deep 导致深度模式的深挖全部渲染不出来（深度模式白烧一次调用）。
      deep:(d.deep && d.deep.length ? d.deep : (d.attacks || [])),
      weakPoint:d.weakPoint || '', attacks:d.attacks || [],
      mode:d.mode || state.mode,
      rewrite:d.rewrite || '', stats:d.stats || {hardest:'—'},
      rewriteWhy:(d.audit && d.audit.rewriteDropped) || '',
      meta:{ queries:d.queries || [], corpusSize:d.corpusSize || 0,
             searched:d.corpusSearched || d.corpusSize || 0,
             degraded:!!d.degraded, source:d.source || 'zhihu' },
      scope:d.scope || '', audit:d.audit || null
    });
    } catch (err) {
      if (err && typeof err === 'object' && !err.kind) err.kind = 'client';
      throw err;
    }
    $('#hint').textContent = '';
  }catch(e){
    $('#hint').textContent = '';
    if (e.name === 'AbortError'){
      // 超时和用户主动取消要分开说：超时要告诉他可以再试，取消就安静收场。
      const box = document.createElement('div');
      box.className = 'failbox failbox-retryable';
      box.innerHTML = timedOut
        ? `<div class="failtitle">等太久了</div>
           <div class="failmsg">超过 ${TIMEOUT_MS/1000} 秒还没返回，已自动中断。</div>
           <div class="failnote">这种话题的语料通常比较多。换个更具体的说法会快很多，或者再点一次。</div>
           <button class="failbtn" type="button">重试一次</button>`
        : `<div class="failtitle">已取消</div>
           <div class="failnote">没有消耗额度。改好观点随时再来。</div>
           <button class="failbtn" type="button">换个观点</button>`;
      box.querySelector('.failbtn').onclick = timedOut ? () => $('#go').click() : resetToInput;
      $('#app').appendChild(box);
      return;
    }
    renderFailure(e);
  }finally{
    clearInterval(tick);
    clearTimeout(timer);
    btn.disabled = false;
    if (ctl) ctl = null;
    const cb = document.getElementById('cancelRun');
    if (cb) cb.style.display = 'none';
  }
}

/* ---------- 骨架屏 ----------
   首屏要等 20~33 秒。空页面 + 一句轮播提示，用户会以为卡死了。
   这里按结果页的版式先占位：块数跟用户选的数量走，不是固定几块。
   只在 live 模式用——预置案例是瞬时的，不需要骨架。 */
function renderSkeleton(nDirs, nDeep){
  const app = $('#app');
  app.innerHTML = '';
  const box = el('div', 'skel');
  const dirs = Math.max(1, Math.min(nDirs || 6, 8));
  const deeps = Math.max(1, Math.min(nDeep || 3, 4));
  let h = `<div class="skel-note">正在为你检索真实反对意见，通常 20~30 秒。</div>`;
  h += `<div class="skel-sec"><div class="skel-h"></div><div class="skel-card">
          <div class="skel-line w80"></div><div class="skel-line w60"></div>
          <div class="skel-grid"><div class="skel-block"></div><div class="skel-block"></div></div>
        </div></div>`;
  h += `<div class="skel-sec"><div class="skel-h"></div>`;
  for (let k = 0; k < dirs; k++) h += `<div class="skel-row"><div class="skel-dot"></div><div class="skel-line w70"></div></div>`;
  h += `</div>`;
  h += `<div class="skel-sec"><div class="skel-h"></div>`;
  for (let k = 0; k < deeps; k++) h += `<div class="skel-card skel-tall">
          <div class="skel-line w50"></div><div class="skel-line w90"></div>
          <div class="skel-line w75"></div><div class="skel-line w40"></div></div>`;
  h += `</div>`;
  box.innerHTML = h;
  app.appendChild(box);
}

/* ---------- 失败态：按类型分流，只有「可重试」才给重试按钮 ---------- */
function renderFailure(e){
  const kind = e.kind || 'retryable';
  const CFG = {
    blocked: {
      title: '这个话题我不接',
      note: '这不是故障，是我的边界。换个具体的事实性主张来练——比如「某个做法在什么条件下会失效」。',
      btn: '换个观点', act: resetToInput
    },
    notclaim: {
      title: '这句话里没有可被反驳的立场',
      note: '聊天、试工具、下指令都不算主张。补一句你主张什么——「某件事应该怎样」或者「某个说法是对的」，我就能陪你打了。',
      btn: '改一下', act: resetToInput
    },
    ratelimit: {
      title: '今天的额度用完了',
      note: '每位访客每天的实时检索次数有限。明天再来，或者换一句还没问过的观点试试。',
      btn: '换个观点', act: resetToInput
    },
    badinput: {
      title: '这句话我没法处理',
      note: '检查一下：是不是太短（至少写满一句话），或者一次粘了太多内容（建议 500 字以内）。',
      btn: '改一下', act: resetToInput
    },
    client: {
      title: '页面显示出了点问题',
      note: '后端已经跑完了，是页面这边渲染时出了岔子——不是你的观点有问题，额度也没白花。别再点「重试」，那会重新跑一次真实请求；刷新页面再来就行。',
      btn: '刷新页面', act: () => location.reload()
    },
    retryable: {
      title: '这次没跑成',
      note: '已经自动重试过 2 次。多半是模型接口抖了一下，或者检索额度暂时用尽——再点一次通常就好了。',
      btn: '重试一次', act: () => $('#go').click()
    }
  };
  const c = CFG[kind] || CFG.retryable;
  const box = document.createElement('div');
  box.className = 'failbox failbox-' + kind;
  box.innerHTML = `
    <div class="failtitle">${esc(c.title)}</div>
    <div class="failmsg">${esc(e.message || '未知错误')}</div>
    <div class="failnote">${esc(c.note)}</div>
    <button class="failbtn" type="button">${esc(c.btn)}</button>`;
  box.querySelector('.failbtn').onclick = c.act;
  $('#app').appendChild(box);
  box.scrollIntoView({behavior:'smooth', block:'center'});
}

/* ---------- 回到输入页 ---------- */
function resetToInput(){
  clearPens();                 // 上一轮的笔迹任务别带到新页面上
  $('#app').innerHTML = '';
  $('#s1').style.display = '';
  const ta = $('#input');
  if (ta){
    ta.value = '';
    ta.maxLength = BASE_MAX;   // 长文段示例放宽过上限，回到输入页要收回来，否则计数一直显示 x / 800
  }
  syncCount();
  $('#hint').textContent = '选一个示例，或自己写';
  document.querySelectorAll('.chip').forEach(x=>x.classList.remove('sel'));
  state.case = null;
  state.verdicts = {};
  resultAttached = false;
  window.scrollTo({top:0,behavior:'smooth'});
  try{ $('#input').focus(); }catch(_){}
}

/* ---------- 渲染结构：诊断 → 骨架 → 攻击方向(广) → 深挖(深) → 强化版 ---------- */
function renderStructure(c){
  state.verdicts = {};
  clearPens();                 // 上一轮的笔迹任务别带到新页面上
  const app = $('#app');
  app.innerHTML = '';
  $('#s1').style.display = 'none';
  // 页面重建后浏览器会保留原来的滚动位置（输入框在下方，于是停在底部）。
  // 这里用瞬时归零，不用 smooth——重排是瞬时的，平滑滚会看到画面从底部往上爬。
  window.scrollTo({ top: 0, behavior: 'auto' });

  // 顶部：返回条 + 你写下的原话。
  // 结果页一直只显示模型改写过的「核心主张」，用户看不到自己说了什么，对不上号。
  const bar = el('div', 'topbar');
  bar.innerHTML = `
    <button class="btn ghost" id="restartTop" type="button" style="margin-bottom:8px">← 换个观点重来</button>
    <div class="yourwords">
      <span>你写下的</span>
      <div class="yw-text">${esc(c.input || c.claim || '')}</div>
    </div>
  `;
  bar.querySelector('#restartTop').onclick = resetToInput;
  app.appendChild(bar);

  // 兼容旧结构（只有 attacks）：把 attacks 映射成「方向清单 + 深挖」
  // 空数组是 truthy，必须显式判 .length，否则「有方向、无深挖」的情况会漏过兼容逻辑，
  // 深挖区渲染 0 条却不回落到 attacks。
  if (!c.directions || !c.directions.length || !c.deep || !c.deep.length){
    const atks = c.attacks || [];
    // 不再把 attacks 硬编成「方向」了：那是拿 body 截前 46 字拼的，必然带省略号，
    // 之前用户看到的"文本被截断成 …"就是这里来的。没有方向就没有方向，别造假。
    if (!c.directions) c.directions = [];
    if (!c.deep || !c.deep.length){
      c.deep = atks;
    }
    if (!c.diagnosis) c.diagnosis = c.weakPoint || '';
  }

  /* ---- 2. 骨架 ---- */
  const sec = el('section','step on');
  const a = c.audit;
  // 少给要主动说明，别让人以为是页面坏了。
  // 用户选的条数本来就是「上限」不是「指标」——语料里对得上几条就给几条，不凑数。
  const sf = a && a.shortfall;
  const shortNote = sf && (sf.directions || sf.attacks) ? `
    <div class="shortnote">
      你要 ${a.requested.directions ? a.requested.directions + ' 个方向、' : ''}${a.requested.attacks} 条深挖，
      这次给了 ${a.produced.directions ? a.produced.directions + ' 个方向、' : ''}${a.produced.attacks} 条。
      <b>不是没跑完，是这批语料里能对上原文的就这些</b>——我们宁可少给，也不拿编的凑数。
    </div>` : '';
  const emptyHit = a && a.empty ? `
    <div class="warnbar">
      这条观点，这次<b>没找到能逐字核对到原文的反对意见</b>。
      我们不会为了把页面填满就去编——宁可告诉你没有。
      换个更具体的主张（比如「某个做法在什么条件下会失效」），通常能挖到东西。
    </div>` : '';
  // 只报「出处找不到所以剔掉了」这一件事。
  // 数字对不上的不再提：那条提示挂在卡片上没头没尾（不知道在说哪个数、要不要在意），
  // 反而让人怀疑整条反方可不可信。校验仍在后台跑，是评测数据，不给用户看。
  const auditLine = (a && a.dropped) ? `
    <div class="audit">
      <b>核对结果：</b>有 ${a.dropped} 条因为找不到原文出处，已经剔除。
    </div>` : '';
  // 「最脆弱的一环」是**反方的判断**，不是你的骨架：默认放到「可能被攻击的方向」那一屏，
  // 骨架这一屏只讲你说了什么。以前它排在骨架标题正下方、内容又常写成反驳句，
  // 读起来像「骨架还没讲完就先被反驳了一句」。
  const diagHtml = (c.diagnosis || c.weakPoint)
    ? `<div class="diag"><span>最脆弱的一环</span>${esc(c.diagnosis || c.weakPoint)}</div>` : '';
  const hasDirs = !!(c.directions && c.directions.length);
  const hasDeep = !!(c.deep && c.deep.length);
  // 两屏都没有（离线自由输入、或这次一条都没核上）才留在骨架里，免得信息丢掉。
  const diagInSkel = (c.isFree || !(hasDirs || hasDeep)) ? diagHtml : '';

  sec.innerHTML = `
    <div class="step-label"><span class="n">2</span>这句话的骨架</div>
    ${emptyHit}
    ${shortNote}
    ${diagInSkel}
    ${c.scope ? `<div class="scopebox">${
      String(c.scope).split(' / ').map(function(x){
        var i = x.indexOf(':');
        var k = i > 0 ? x.slice(0, i) : '';
        var v = i > 0 ? x.slice(i + 1) : x;
        return '<div class="scope-row">' + (k ? '<b>' + esc(k) + '</b>' : '') + esc(v) + '</div>';
      }).join('')
    }</div>` : ''}
    ${auditLine}
    <div class="card">
      <div class="claim"><span>核心主张</span>${esc(c.claim)}</div>
      <div class="grid2">
        ${c.nodes.map(n => `
          <div class="node ${n.weak?'weak':''}">
            <div class="k">${esc(String(n.k||'').indexOf('隐含前提')===0 ? '我推测你依赖的前提' : n.k)}${n.mark?`<span class="weakmark">${esc(n.mark)}</span>`:''}</div>
            <div class="v">${esc(n.v)}</div>
          </div>`).join('')}
      </div>
      ${(c.nodes||[]).some(n=>String(n.k||'').indexOf('隐含前提')===0)
        ? `<div style="margin-top:12px;font-size:12px;color:var(--muted);line-height:1.7">
             上面的「我推测你依赖的前提」是我从你那句话推出来的，不是你亲口说的。如果推偏了，划掉它——后面有反方是冲着它来的，靶子错了那几条就不作数。
           </div>` : ''}
    </div>
    ${c.meta ? `<div class="metaline">
      实时检索：${c.meta.queries.map(q=>`<code>${esc(q)}</code>`).join(' / ')}
      　检索 ${c.meta.searched} 条，选入 ${c.meta.corpusSize} 条
      ${c.meta.degraded ? `<br><span style="color:var(--warn)">⚠ 模型生成失败（可能是本次输出过长，或模型额度不足），已切「语料直出」模式：反方为真实原文摘录，未经论证结构分析。</span>` : ''}
      ${c.meta.source === 'global' ? `<br><span>（站内搜索额度受限，本条使用全网搜索）</span>` : ''}
    </div>` : ''}
  `;
  app.appendChild(sec);

  if (c.isFree){
    const note = el('section','step on');
    note.innerHTML = `
      <div style="margin-top:26px;padding:22px;border:1px solid var(--line);border-radius:14px;background:var(--surface)">
        <div style="font-size:13px;letter-spacing:.12em;color:var(--muted);margin-bottom:10px">自由输入模式</div>
        <p style="font-size:14.5px;color:var(--text2);line-height:1.8">
          这一屏是<b style="color:var(--text)">离线兜底</b>：结构拆解用的是规则（只把你原话按标点切段），
          没有调用模型，也没有检索知乎，所以给不出反驳。
          完整版会调用<b style="color:var(--text)">知乎数据开放平台</b>，为任意观点实时检索真实反对意见并溯源。
        </p>
        <p style="font-size:13.5px;color:var(--muted);margin-top:12px">
          想看完整效果：点上面的「换个观点重来」回到输入页，选一个示例——那几条是真实检索加模型生成的产出，每条反驳都能点开核对原文。
        </p>
      </div>`;
    app.appendChild(note);
    window.scrollTo({top:0,behavior:'smooth'});
    return;
  }

  /* ---- 3. 广度：攻击方向清单（快速模式没有这一屏，别渲染空块） ---- */
  if (c.directions && c.directions.length){
    const wide = el('section','step on');
    wide.innerHTML = `
      <div class="step-label"><span class="n">3</span>可能被攻击的方向 <small class="cnt">${c.directions.length} 个</small></div>
      ${diagHtml}
      <div class="dirlist">
        ${c.directions.map((d,i)=>`
          <div class="dir">
            <span class="dir-idx">${String(i+1).padStart(2,'0')}</span>
            <span class="dir-angle">${esc(d.angle)}</span>
            <div class="dir-txt">
              <b>${esc(d.title)}</b>　${esc(d.line)}
              ${d.evidence ? `<div class="dir-evi">${esc(d.evidence)}</div>` : ''}
              ${d.link ? `<div class="dir-link">${esc(d.link)}</div>` : ''}
              ${d.onlyFor ? `<div class="onlyfor"><b>为什么只对你成立：</b>${esc(d.onlyFor)}</div>` : ''}
              ${srcLinks(d)}${quoteBlock(d)}
            </div>
          </div>`).join('')}
      </div>
    `;
    app.appendChild(wide);
  }

  /* ---- 4. 深度：深挖 ---- */
  const deepSec = el('section','step on');
  // 数字不再逐条挂徽标——那句「原文没有这个数」没头没尾，反而让人怀疑整条反方可不可信。
  // 改成在深挖区开头给一句总说明：数字有换算和概括的成分，以原文为准。
  const numNote = `<div class="numnote">反方里的数字有的是原文照抄，有的是换算或概括出来的。
    觉得哪里不对，点卡片上的<b>「展开原文」</b>对一眼——出处链接就在旁边。</div>`;
  const diagInDeep = hasDirs ? '' : diagHtml;   // 方向屏已经放过了，别重复
  deepSec.innerHTML = c.deep.length ? `
    <div class="step-label"><span class="n">4</span>往死里打 <small class="cnt">挑最狠的 ${c.deep.length} 条</small></div>
    ${diagInDeep}
    ${numNote}
    <div id="deepbox"></div>`
  : `<div class="step-label"><span class="n">4</span>往死里打</div>
     ${diagInDeep}
     <div class="emptynote">${c.mode === 'fast'
       ? '快速模式只给方向，不出逐条深挖——那要两次调用，是深度模式的活儿。想看深挖，切到深度模式再跑一次。'
       : '这一屏这次是空的。不是没跑完，是这批语料里没有能对得上原文的深挖素材。'}</div>`;
  app.appendChild(deepSec);
  const dbox = deepSec.querySelector('#deepbox');

  c.deep.forEach((a,i)=>{
    const card = el('div','deepcard');
    card.innerHTML = `
      <div class="atk-top">
        <span class="atk-id">D${String(i+1).padStart(2,'0')}</span>
        <span class="atk-hit">${esc(a.angle||a.tag||'')} · ${esc(a.hit||'')}</span>
      </div>
      ${a.target ? `<div class="deep-target">${esc(a.target)}</div>` : ''}
      <div class="atk-body">${safeHtml(a.body)}</div>
      ${a.boundary ? `<div class="deep-bound"><b>适用边界</b>${esc(a.boundary)}</div>` : ''}
      ${a.onlyFor ? `<div class="onlyfor"><b>为什么只对你成立：</b>${esc(a.onlyFor)}</div>` : ''}
      ${(a.premise || a.premise === 0 || a.premise)
        ? `<div class="meta2"><span>需要 ${esc(String(a.premise))} 个前提同时成立才算打中</span>${
            Number(a.premise) >= 3 ? '<span style="color:var(--warn)">前提偏多，这条可能打不中现实中的你</span>' : ''
          }</div>` : ''}
      ${a.hypothetical ? `<div class="hypo"><b>推演，非实例</b>这条反方里的例子是推出来的，语料里没有对应的人或事。</div>` : ''}
      ${srcLinks(a)}${quoteBlock(a)}
      <div class="verdict">
        <button class="vbtn" data-v="bad" data-i="${i}" type="button">这条我挡不住</button>
        <button class="vbtn" data-v="ok" data-i="${i}" type="button">这条我能回应</button>
        <button class="vbtn vbtn-miss" data-v="miss" data-i="${i}" type="button">这条打歪了</button>
      </div>
      <div class="vfollow" data-f="${i}" hidden></div>
    `;
    card.dataset.l = a.layer || 1;
    dbox.appendChild(card);
  });

  // 快速模式不出深挖（c.deep 为空）时这一屏只有一句说明，压根没有 #deepbox，
  // dbox 是 null。以前这里直接挂监听会抛 TypeError，把后面「改完之后」「战果」两屏全打断，
  // 页面只剩一个「这次没跑成」——可后端明明跑成了。
  if (dbox) dbox.addEventListener('click', e => {
    const b = e.target.closest('.vbtn');
    if (!b) return;
    const i = b.dataset.i, v = b.dataset.v;
    // 再点一次同一个按钮 = 取消选择。不然用户没法改主意，只能靠「换个观点重来」。
    const undo = state.verdicts[i] === v;
    if (undo) delete state.verdicts[i]; else state.verdicts[i] = v;
    const group = b.parentElement;
    group.querySelectorAll('.vbtn').forEach(x=>{
      x.classList.remove('pick-bad','pick-ok','pick-miss');
      x.setAttribute('aria-pressed','false');
    });
    if (!undo){
      b.classList.add(v === 'bad' ? 'pick-bad' : (v === 'ok' ? 'pick-ok' : 'pick-miss'));
      b.setAttribute('aria-pressed','true');
    }
    renderFollow(c, i, undo ? null : v);
    updateResult(c);
  });

  requestAnimationFrame(()=>{
    app.querySelectorAll('.step').forEach(s=>s.classList.add('on'));
  });

  setTimeout(()=> attachResult(c), 120);
}

/* ---------- 判完要有下一步 ----------
   以前点完「挡不住 / 能回应」只改一个数字，用户不知道接下来该干什么，
   标记等于白标。现在三种判断各给一个能立刻做的动作。 */
function renderFollow(c, i, v){
  const box = document.querySelector('.vfollow[data-f="' + i + '"]');
  if (!box) return;
  if (!v){ box.hidden = true; box.innerHTML = ''; return; }
  const a = (c.deep || [])[i] || {};
  box.hidden = false;
  // 改判时先把上一轮的折叠撤掉：从「能回应」改成「打歪了」或「挡不住」，
  // 说明用户想再看这条的内容，折叠着就看不见了。
  const card = box.closest('.deepcard');
  if (card) card.classList.remove('folded');

  if (v === 'bad'){
    // 挡不住 → 进待办清单。措辞不说「你错了」，说「这条你守不住，先记下」。
    box.className = 'vfollow vfollow-bad';
    box.innerHTML = `
      <div class="vf-h">已记入待办</div>
      <div class="vf-b">这条你守不住。发出去之前，要么补上「${esc(a.boundary || '它的适用条件')}」，
      要么把结论收到那个范围里。</div>
      <button class="vf-btn" type="button" data-act="todo">去改写区看怎么补 →</button>`;
  } else if (v === 'ok'){
    // 能回应 → 折叠掉，别占版面。用户已经处理完了，不需要它一直摊在眼前。
    box.className = 'vfollow vfollow-ok';
    box.innerHTML = `
      <div class="vf-h">已折叠</div>
      <div class="vf-b">你能在现场回应这条。点上面的按钮可以重新展开。</div>`;
    if (card) card.classList.add('folded');
  } else {
    // 打歪了 → 最有价值的一格：用户指出反方没打中，这是评测集的唯一来源。
    box.className = 'vfollow vfollow-miss';
    box.innerHTML = `
      <div class="vf-h">这条不算数</div>
      <div class="vf-b">反方打的是「${esc(a.target || a.hit || '你的观点')}」，跟你实际说的不是一回事。
      它不进入战果统计。</div>
      <div class="vf-row">
        <span class="vf-why">它哪儿打歪了？</span>
        <button class="vf-chip" type="button" data-why="靶子错了">靶子错了</button>
        <button class="vf-chip" type="button" data-why="曲解原话">曲解原话</button>
        <button class="vf-chip" type="button" data-why="事实有误">事实有误</button>
        <button class="vf-chip" type="button" data-why="跟我无关">跟我无关</button>
      </div>
      <div class="vf-done" hidden></div>`;
  }

  // 事件挂在新生成的节点上
  const todoBtn = box.querySelector('[data-act="todo"]');
  if (todoBtn) todoBtn.onclick = () => {
    const rw = $('#rewriteSec');
    if (rw) rw.scrollIntoView({ behavior:'smooth', block:'start' });
  };
  box.querySelectorAll('.vf-chip').forEach(ch => {
    ch.onclick = () => {
      box.querySelectorAll('.vf-chip').forEach(x=>x.classList.remove('on'));
      ch.classList.add('on');
      const done = box.querySelector('.vf-done');
      if (done){
        done.hidden = false;
        done.textContent = '记下了：「' + ch.dataset.why + '」。这一条不进战果，也不会再出现在待办里。';
      }
    };
  });
}

/* ---------- 结果区 ---------- */
let resultAttached = false;
function attachResult(c){
  if (resultAttached) return;
  resultAttached = true;

  // 强化版单独成区，紧跟深挖之后。
  // 它是整个产品里唯一兑现「让你变强」的东西——反方只负责打，打完还得给你一版能用的。
  const rw = el('section','step');
  rw.id = 'rewriteSec';
  // 没改写时别再说「立场没动，只补了那几处」——那会让人误以为某个区块加载失败。
  // 直接说为什么没给：多半是模型编了段你没说过的原文去改，被服务端拦下来了。
  const rwNote = c.rewrite
    // 配色改成朱批之后，新增是朱笔红字、删除是红笔划掉，图例必须跟着改——
    // 原来写「绿色是新增」会和页面实际颜色对不上。
    ? `立场没动，只补了上面被打穿的那几处。<span style="color:var(--ink-read);font-family:var(--kai);font-weight:600">朱笔是补上的</span>，<span style="color:var(--ink-deep)">划掉的是删的</span>。`
    : (c.rewriteWhy
        ? `抱歉，这次给不了改写：${esc(c.rewriteWhy)}。硬要改写可能会偏离你的想法，还不如不改来得实在。`
        : '抱歉，这次给不了改写。硬要改写可能会偏离你的想法，还不如不改来得实在。');
  const plain = rewritePlain(c.rewrite || '');
  rw.innerHTML = `
    <div class="step-label"><span class="n">5</span>改完之后的样子
      <button class="copybtn" id="copyRewrite" type="button" ${plain ? '' : 'disabled'}>${plain ? '复制这一版' : '没有可复制的'}</button>
    </div>
    ${c.input ? `<div class="rw-compare">
      <div class="rw-col"><span>你原来写的</span><div>${esc(c.input)}</div></div>
      <div class="rw-col rw-col-new"><span>改完之后</span><div>${c.rewrite ? safeHtml(c.rewrite) : '<span style="color:var(--muted)">（这一版没有改写）</span>'}</div></div>
    </div>` : `<div class="dark-card">
      <div class="rewrite">${c.rewrite ? safeHtml(c.rewrite) : '<span style="color:var(--muted)">（这一版没有改写）</span>'}</div>
    </div>`}
    <div style="margin-top:14px;font-size:12px;color:var(--muted);line-height:1.75">
      ${rwNote}
    </div>
    ${plain ? `<div class="rw-retry">
      <button class="btn ghost" id="rerun" type="button">用这一版再打一次</button>
      <span>改完的话通常更难打——看看补上的那几处是不是真的守得住。</span>
    </div>` : ''}
  `;
  $('#app').appendChild(rw);
  rw.querySelector('#copyRewrite').onclick = async () => {
    if (!plain) return;
    const btn = rw.querySelector('#copyRewrite');
    try {
      await navigator.clipboard.writeText(plain);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = plain; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); } catch (_) {}
      ta.remove();
    }
    btn.textContent = '已复制 ✓';
    setTimeout(()=>{ btn.textContent = '复制这一版'; }, 1600);
  };
  // 回填重跑：这是产品唯一真正「训练」的地方——不重跑，用户永远不知道自己补得对不对。
  const rerun = rw.querySelector('#rerun');
  if (rerun) rerun.onclick = () => {
    $('#app').innerHTML = '';
    $('#s1').style.display = '';
    const ta = $('#input');
    if (ta){
      ta.value = plain;
      ta.maxLength = Math.max(BASE_MAX, plain.length);   // 改写版可能比默认上限长，不放宽会改不动
    }
    syncCount();
    state.case = null;
    state.verdicts = {};
    resultAttached = false;
    document.querySelectorAll('.chip').forEach(x=>{
      x.classList.remove('sel');
      x.setAttribute('aria-pressed','false');
    });
    $('#hint').textContent = '已填入改写版 · 点「开始对抗」再打一轮';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    try { $('#input').focus(); } catch (_) {}
  };
  requestAnimationFrame(()=>{
    rw.classList.add('on');
    stripCitations(document.querySelector('#app'));
  });

  /* ---- 朱批：红笔划掉被删的原文，盖一枚章 ----
     顺序很要紧，踩过两次坑：
     1) 类和字体先定下来（CSS 里 .rw-col-new .add 会把朱字换成 19px 楷体），再落笔。
        反了的话文字被推走、墨留在原地，实测偏 41px。
     2) 侧批必须先插、再落笔。侧批会撑高容器，笔迹层的 viewBox 是在落笔那一刻
        按容器高度算的；先落笔后插侧批，墨会被画到容器外几百像素处。 */
  if (window.Pen && c.rewrite) {
    const newCol = rw.querySelector('.rw-col-new');
    if (newCol) {
      // 先把会改变高度的东西全部插好
      if (!newCol.querySelector('.pen-seal')) window.Pen.seal(newCol, '已批');
      if (!newCol.querySelector('.rp-notes')) {
        const notes = document.createElement('div');
        notes.className = 'rp-notes';
        notes.innerHTML =
          '<div class="rp-note add"><span class="tagn">增</span>'
          + '<span>朱笔是为了堵住上面的攻击补的，不是新观点。</span></div>'
          + '<div class="rp-note del"><span class="tagn">删</span>'
          + '<span>划掉的部分站不住，删了不心疼——留着才是给人送靶子。</span></div>';
        newCol.appendChild(notes);
      }

      // 版式定稿后再量、再画
      registerPen('rewrite', function(){
        window.Pen.clear(newCol);
        var dels = newCol.querySelectorAll('.del');
        Array.prototype.forEach.call(dels, function(n, i){
          window.Pen.markNode(newCol, n, { kind:'strike', level:'void', delay: i * 110 });
        });
      });
    }
  }

  const sec = el('section','step');
  sec.id = 'resultSec';
  sec.innerHTML = `
    <div class="step-label"><span class="n">6</span>战果</div>
    <div class="dark-card" id="rbox"></div>
    <div class="notice">
      <b>这不是「通过检测」。</b>
      我们只找到了这 ${(c.deep||[]).length} 条深挖 + ${(c.directions||[]).length} 个方向，不代表没有别的。任何时候看到"你没被驳倒"就放心发出去，这个工具就变成了免责声明——那是它最坏的一种用法。
    </div>
    <div style="margin-top:20px">
      <button class="btn ghost" id="restartBottom" type="button">← 换个观点重来</button>
    </div>
  `;
  $('#app').appendChild(sec);
  sec.querySelector('#restartBottom').onclick = resetToInput;
  requestAnimationFrame(()=> sec.classList.add('on'));
  updateResult(c);
  // 不在这里滚到 sec：sec 是追加在整页末尾的「战果」，一滚就跳到最底部，
  // 用户会以为是页面自己往下滑。整页的滚动位置已由 renderStructure 归零。
}

function updateResult(c){
  const rbox = $('#rbox');
  if (!rbox) return;
  const deep = c.deep || [];
  const total = deep.length;
  // 「打歪了」的条目不算数——反方没打中，统计它只会让战果虚高。
  const miss = Object.values(state.verdicts).filter(v=>v==='miss').length;
  const valid = total - miss;
  const blocked = Object.values(state.verdicts).filter(v=>v==='bad').length;
  // 修 #11：以前 alive = total - blocked，标「能回应」不减、标「挡不住」才减，
  // 三个数字互相打架。现在明确区分「还没判」和「判了但守不住」。
  const answered = Object.values(state.verdicts).filter(v=>v==='bad'||v==='ok').length;
  const undecided = valid - answered;

  rbox.innerHTML = `
    <div class="score">
      <div class="item">
        <div class="num" style="color:var(--attack)">${blocked}<span style="font-size:16px;color:var(--muted)">/${valid}</span></div>
        <div class="lb">深挖里你挡不住的</div>
      </div>
      <div class="item">
        <div class="num" style="color:var(--warn)">${(c.directions||[]).length}</div>
        <div class="lb">被标注的攻击方向</div>
      </div>
      <div class="item">
        <div class="num" style="color:${undecided===0?'var(--ok)':'var(--text)'}">${undecided}</div>
        <div class="lb">${undecided===0 ? '全部判完' : '还没判的'}</div>
      </div>
    </div>
    ${miss ? `<div class="missnote">另有 ${miss} 条被你标为「打歪了」，不计入上面的数字。</div>` : ''}
    ${undecided === valid && valid > 0 ? `
      <div class="nextnote">上面每条深挖底下有两个按钮：<b>挡不住</b>的会进待办，<b>能回应</b>的会折叠起来。
      判完这一轮才知道该补哪儿。</div>` : ''}

    <div style="margin-top:22px;padding-top:16px;border-top:1px solid var(--you-dim);font-size:12.5px;color:var(--text2);line-height:1.75">
      <b style="color:var(--text)">下一步建议：</b>
      先补「${esc((c.stats&&c.stats.hardest)||'最脆弱的一环')}」这一条——它是这份论证里最容易被公开反驳、且最难临场解释的环节。
      补法不是删掉观点，是把它限制在一个你能守住的范围内。
    </div>
  `;
}

/* 体例：论证正文不许出现语料编号（[5]、[3,4]），出处由卡片底部单独列。
   只清正文区，.qtext 里的【语料[n]】是标注这段原文来自哪条语料，属于合法用法，
   一并清掉会让"展开原文"失去索引。 */
function stripCitations(root){
  if (!root) return;
  var zones = root.querySelectorAll('.dir-txt, .atk-body, .deep-target, .deep-bound, .rewrite, .rw-col, .yw-text, .claim, .node .v, .diag');
  Array.prototype.forEach.call(zones, function(z){
    var w = document.createTreeWalker(z, NodeFilter.SHOW_TEXT, null);
    var hits = [], n;
    while ((n = w.nextNode())) if (/\[\d{1,2}\]/.test(n.nodeValue)) hits.push(n);
    hits.forEach(function(t){ t.nodeValue = t.nodeValue.replace(/\s*\[\d{1,2}\]/g, ''); });
  });
}

/* ============================================================
   朱批落笔调度
   ------------------------------------------------------------
   笔迹坐标是按排版后的位置算出来的，所以什么时候画很要紧：
   字体没加载完、字号还要变、容器宽度要改，这时候画的墨都会错位。
   实测过一次：先画线、后给朱字换 19px 楷体，文字被推走而墨留在原地，
   偏了 41px，跨行的那半句还整段漏画。
   所以统一走这里：先把类加上让版式定下来，再登记落笔。
   ============================================================ */
var penJobs = new Map();

function registerPen(key, fn){
  penJobs.set(key, fn);
  schedulePens();
}
function clearPens(){ penJobs.clear(); }

var penTimer = null;
function schedulePens(){
  if (penTimer) return;
  penTimer = setTimeout(function(){
    penTimer = null;
    // 字体会改字宽，必须等它定了再量；但不能无限等——
    // 等不到就按当前版式画，宁可笔迹朴素，也不要一直不出现。
    var fonts = (document.fonts && document.fonts.ready)
      ? Promise.race([document.fonts.ready, new Promise(function(r){ setTimeout(r, 400); })])
      : Promise.resolve();
    fonts.then(function(){ penSettled(runPenJobs); });
  }, 0);
}

/* 等版式稳定：优先用两帧，拿不到帧（后台标签页）就走定时兜底 */
function penSettled(fn){
  var done = false;
  var go = function(){ if (done) return; done = true; fn(); };
  requestAnimationFrame(function(){ requestAnimationFrame(go); });
  setTimeout(go, 120);
}

function runPenJobs(){
  penJobs.forEach(function(fn){
    try { fn(); } catch(_) { /* 笔迹是增益，画不出来不能拖垮正文 */ }
  });
}

var penResizeTimer = null;
window.addEventListener('resize', function(){
  if (!penJobs.size) return;
  clearTimeout(penResizeTimer);
  penResizeTimer = setTimeout(schedulePens, 180);
});

/* ---------- 出处链接 / 原文展开 ---------- */
function srcLinks(o){
  if (o.srcs && o.srcs.length){
    var links = o.srcs.map(function(s){
      // 赞同数只表示热度，不表示这条说得对——所以降级成灰色小字，不跟标题抢。
      var when = s.created ? ' · ' + esc(fmtTime(s.created)) : '';
      return '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">'
        + '<span class="src-n">' + esc(String(s.n)) + '</span>'
        + '<span class="src-t">' + esc(s.title) + '</span>'
        + '<span class="src-m">' + esc(s.author) + ' · 赞同 ' + esc(String(s.votes)) + when + '</span>'
        + '<span class="src-go">打开原文 ↗</span></a>';
    }).join('');
    var head = o.srcs.length > 1 ? ('（综合 ' + o.srcs.length + ' 条讨论）') : '';
    return '<div class="srcbox"><div class="src-h">语料出处' + head + '</div>' + links + '</div>';
  }
  if (o.srcUrl){
    return '<div class="src"><span class="ico">↗</span><a href="' + esc(o.srcUrl)
      + '" target="_blank" rel="noopener noreferrer">' + esc(o.src || '查看原文') + '</a></div>';
  }
  // 有出处描述但没有链接：以前这里直接 return ''，数据里有出处却一个字都不显示。
  // 现在如实显示文本，并标明链接待补——不假装可核对。
  if (o.src){
    return '<div class="src src-nolink"><span class="ico">·</span><span>语料出处：'
      + esc(o.src) + '<span class="src-todo">（链接待补）</span></span></div>';
  }
  return '';
}

/* 发布时间可能是时间戳，也可能是日期字符串；统一成「2018 年」这种粗粒度 */
function fmtTime(v){
  var s = String(v || '');
  if (/^\d{10}$/.test(s)) return new Date(Number(s) * 1000).getFullYear() + ' 年';
  if (/^\d{13}$/.test(s)) return new Date(Number(s)).getFullYear() + ' 年';
  var m = /(\d{4})/.exec(s);
  return m ? m[1] + ' 年' : '';
}

var _qid = 0;
function quoteBlock(o){
  if (!o.quotes || !o.quotes.length) return '';
  var id = 'qq' + (++_qid);
  var inner = o.quotes.map(function(q){
    return '<div>【语料[' + esc(String(q.n)) + ']】' + esc(q.text) + '</div>';
  }).join('');
  return '<button class="qbtn" data-q="' + id + '">展开原文</button>'
    + '<div class="qtext" id="' + id + '" style="display:none">' + inner
    + '<span class="qsrc">上面就是这条所依据的原文片段。自己看一眼，就知道它打得对不对。</span></div>';
}

document.addEventListener('click', e => {
  const b = e.target.closest('.qbtn');
  if (!b) return;
  const t = document.getElementById(b.dataset.q);
  if (!t) return;
  const show = t.style.display === 'none';
  t.style.display = show ? 'block' : 'none';
  b.textContent = show ? '收起原文' : '展开原文';
});

function stripHtml(s){
  return String(s||'').replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
}

// 「改完之后」的纯文本：先把 <span class='del'> 整段删掉，再去标签。
// 以前直接 stripHtml，删掉的字还留在里面——「复制这一版」和「用这一版再打一次」
// 带回去的是「原话 + 新增」，等于把刚补上的漏洞原样带回去。
function rewritePlain(s){
  // 两种写法都要剔：模型有时给 <span class='del'>，有时直接给裸 <del>（实测 socialmedia 就是）。
  return stripHtml(String(s||'')
    .replace(/<span\s+class=['"]del['"]>[\s\S]*?<\/span>/g, '')
    .replace(/<del\b[^>]*>[\s\S]*?<\/del>/gi, ''));
}

function esc(s){
  return String(s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

/* ---------- 受限 HTML：模型产出不能直接 innerHTML ----------
   body / rewrite 是模型生成的，而且会回显知乎语料原文。
   语料是公开网页内容，里面完全可能带可执行脚本标签、img onerror 之类的东西。
   以前这两处是裸 innerHTML（其余字段都走了 esc），这里补上白名单：
   只放行渲染需要的 <em>、<span class="add">、<span class="del">，其余标签一律转义成文本。

   注意：这段注释里**不能出现字面的 script 标签写法**——合成进单文件后，
   HTML 解析器会在注释中间把它当成新标签开始，把整个 app.js 拦腰截断。
   线上实测踩过这个坑：前面 700 多行（含全部渲染逻辑）全丢，页面只剩空壳。 */
function safeHtml(s){
  return String(s == null ? '' : s).replace(
    /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s[^>]*)?)\/?>/g,
    (m, slash, tag, attrs) => {
      const t = tag.toLowerCase();
      // 模型有时直接给裸 <del>/<ins>（实测 socialmedia 的改写就是）。
      // 以前不在白名单里，会被转义成页面上可见的一串标签文字。
      if (t === 'del' || t === 'ins'){
        return slash ? '</span>' : '<span class="' + (t === 'del' ? 'del' : 'add') + '">';
      }
      if (t !== 'em' && t !== 'span') return esc(m);
      if (slash) return '</' + t + '>';
      if (t === 'em') return '<em>';
      const cls = /class\s*=\s*['"]?(add|del)['"]?/i.exec(attrs || '');
      return cls ? '<span class="' + cls[1].toLowerCase() + '">' : '<span>';
    }
  );
}

/* ---------- 快速模式不出深挖：整组「挑 N 条往死里打」隐藏 ----------
   只把下拉置灰不够——「挑 3 条往死里打」那几个字还在，用户会以为深挖照样有。
   初始化也要跑一遍：默认就是快速模式。 */
function syncDeepCount(){
  const nd = document.getElementById('nDeep');
  if (nd) nd.disabled = state.mode !== 'deep';
  const dc = document.getElementById('deepCnt');
  if (dc) dc.style.display = state.mode === 'deep' ? '' : 'none';
}

/* ---------- 模式切换 ---------- */
function renderModes(){
  const box = $('#modes');
  if (!box) return;
  box.querySelectorAll('.mode').forEach(b=>{
    b.onclick = () => {
      state.mode = b.dataset.mode;
      box.querySelectorAll('.mode').forEach(x=>{
        x.classList.remove('on');
        x.setAttribute('aria-pressed', 'false');
      });
      b.classList.add('on');
      b.setAttribute('aria-pressed', 'true');
      // 切模式不再改 #hint：原来这里会写两句解释两种模式差别的提示，是废话，
      // 而且会把「已载入示例」这类真正有用的状态提示冲掉。
      // #hint 是 aria-live="polite"，少说话对读屏用户也更安静。
      syncDeepCount();
    };
  });
  syncDeepCount();
}

/* ---------- 数量选择：方向 / 深挖，只能少不能多 ---------- */
function renderCounts(){
  const d = $('#nDirs'), p = $('#nDeep');
  if (d){
    d.value = String(state.nDirs);
    d.onchange = () => { state.nDirs = parseInt(d.value, 10) || 6; };
  }
  if (p){
    p.value = String(state.nDeep);
    p.onchange = () => { state.nDeep = parseInt(p.value, 10) || 3; };
  }
}

/* ---------- init ---------- */
renderExamples();
renderModes();
renderCounts();
probeBackend();

/* ---------- 产品说明：右上角展开 / 收起 ----------
   点按钮开合，点面板外面或按 Esc 收起。「立即免费试用」不跳转——本来就在产品里，
   收起面板、把光标放进输入框就是「开始用」了。 */
(function(){
  const btn = document.getElementById('aboutBtn');
  const panel = document.getElementById('aboutPanel');
  if (!btn || !panel) return;
  const isOpen = () => btn.getAttribute('aria-expanded') === 'true';
  const setOpen = (open) => {
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) panel.removeAttribute('hidden');
    else panel.setAttribute('hidden', '');
    if (open) panel.scrollTop = 0;
  };
  btn.onclick = (e) => {
    e.stopPropagation();
    setOpen(!isOpen());
  };
  document.addEventListener('click', (e) => {
    if (!isOpen()) return;
    if (panel.contains(e.target) || btn.contains(e.target)) return;
    setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()){
      setOpen(false);
      btn.focus();
    }
  });
  const cta = document.getElementById('aboutCta');
  if (cta) cta.onclick = () => {
    setOpen(false);
    const ta = document.getElementById('input');
    if (!ta) return;
    ta.focus();
    if (ta.scrollIntoView) ta.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };
})();

/* ---------- 输入框：字数计数 + 取消按钮 ----------
   后端对请求体有 20000 字节上限，超了直接 400，而前端以前既不限长也不计数，
   用户粘一篇长文进来，只会在 30 秒后收到一句「这次没跑成：入参有误」。 */
(function(){
  const ta = $('#input'), cnt = $('#count');
  if (ta && cnt){
    ta.addEventListener('input', syncCount);
    syncCount();
  }
  const cb = document.getElementById('cancelRun');
  if (cb) cb.onclick = () => { if (ctl) ctl.abort(); };
  // Ctrl/Cmd + Enter 直接提交
  if (ta) ta.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter'){
      e.preventDefault();
      const b = $('#go');
      if (b && !b.disabled) b.click();
    }
  });
})();
