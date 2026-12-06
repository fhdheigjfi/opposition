const fs = require('fs');

// 案例清单优先读 demo_runs/meta.json（新增示例只改这个文件，不用动代码）；
// 没有就退回下面这份写死的四个。
const DEFAULT_META = {
  saving: { id: 'saving', chip: '年轻人该先攒钱再消费' },
  zaoba: { id: 'zaoba', chip: '大学应该取消早八' },
  remote: { id: 'remote', chip: '远程办公比坐班效率更高' },
  shortvideo: { id: 'shortvideo', chip: '短视频正在摧毁深度思考能力' },
};
let META = DEFAULT_META;
let ORDER = Object.keys(DEFAULT_META);
if (fs.existsSync('demo_runs/meta.json')) {
  const m = JSON.parse(fs.readFileSync('demo_runs/meta.json', 'utf-8'));
  if (m && typeof m === 'object' && Object.keys(m).length) {
    META = m;
    ORDER = Object.keys(m);
  }
}

// 只保留前端真正会读的字段，丢掉服务端内部字段
const KEEP = ['claim', 'nodes', 'weakPoint', 'directions', 'attacks', 'rewrite',
  'stats', 'scope', 'audit', 'queries', 'source', 'corpusSize', 'corpusSearched'];

const cases = ORDER.map(key => {
  const d = JSON.parse(fs.readFileSync(`demo_runs/${key}.json`, 'utf-8'));
  // cat 是示例分组（社会议题 / 生活判断 / 工作场景 / 轻松一下），前端按它分小标题；
  // 没填就留空串，renderExamples 会归到「其他」，不会因为漏填而崩。
  const o = { id: META[key].id, chip: META[key].chip, cat: META[key].cat || '', input: d._input };
  KEEP.forEach(k => { if (d[k] !== undefined) o[k] = d[k]; });
  return o;
});

const header = `/* ============================================================
   观点批驳所 · 演示案例库

   八个案例全部是**当前 prompt 的真实线上产出**（demo_runs/*.json），
   字段结构与 /api/redteam 的返回完全一致，所以演示和实时跑出来是同一套渲染路径。

   以前的 data.js 是三代 schema 叠在一起的手写数据：
     · 案例 1~3 是 AI 生成的，出处是「知乎某某话题下多位答主的测算」这种无法核对的描述
     · 案例 4（远程办公）是 v1 时代的真实检索，但标题全是「口径错误」「单产谬误」这类四字学名
     · 每个案例还躺着一份 attacks（24 条），渲染时完全没用到
   现在按当前 schema 重建，四个案例都能点开原文核对。

   重新生成：python run_demo.py && node build_data.js
   ============================================================ */

const CASES = [
`;

const body = cases.map(c => JSON.stringify(c, null, 1)).join(',\n\n');

fs.writeFileSync('data.js', header + body + '\n];\n', 'utf-8');

// 生成完立刻真解析一遍——只看文件大小会漏掉语法错
const vm = require('vm');
const box = {};
vm.createContext(box);
vm.runInContext(fs.readFileSync('data.js', 'utf-8') + '\n;this.C = CASES;', box, { filename: 'data.js' });
if (box.C.length !== cases.length) throw new Error('data.js 解析出的案例数不对');

const size = fs.statSync('data.js').size;
console.log(`data.js 已生成：${(size / 1024).toFixed(1)} KB，${cases.length} 个案例`);
cases.forEach(c => {
  const dirs = c.directions || [], atk = c.attacks || [];
  const srcs = new Set();
  [...dirs, ...atk].forEach(x => (x.srcs || []).forEach(s => srcs.add(s.n)));
  console.log(`  ${c.id.padEnd(11)} 方向 ${dirs.length} 深挖 ${atk.length} | 引用语料 ${srcs.size} 条 | ${c.chip}`);
});
