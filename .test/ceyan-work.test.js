// 回归：新版章节测验（studentstudy → work.html）的题干与选项提取。
//
// 用户报告（截图）：页面声明「一.单选题（共3题）」+「二.判断题（共1题）」= 4 题，
// 但面板只显示 1 单选 + 1 判断，题干与题号之间隔空行、选项区空白、答案「未找到答案」。
//
// 根因（两处，缺一不可）：
//   A. TiMu 分支写死 `titleDiv.querySelector('.qtContent')`；这个页面的题干在
//      `.Zy_TItle > .clearfix.fontLabel` 里，没有 .qtContent 类 → 4 道题全部
//      在 `if (!qtContent) return;` 被丢弃。
//   B. 选项结构是「字母在 label.fl.before > span.num_option，文本在兄弟 .fl.after」，
//      两者不在同一容器。旧实现靠通用 `.Zy_ulTop > li` + stripOptionPrefix 从
//      textContent（拼出来是 "A印度"，没有分隔符）猜字母，很脆；判断题的
//      .num_option data 属性是 "true"/"false" 而不是字母。
//
// 修复：
//   A. qtContent 回退链：.qtContent → .newZy_TItle 的父节点 → .Zy_TItle（克隆后删 i.fl 题号）
//   B. extractChoiceOptions 新增最高优先级 source `.Zy_ulTop > li.before-after`
//      + extractOptionFromBeforeAfterLi（字母优先取 .num_option 的 textContent）
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

let failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`);
  } else console.log(`✓ ${label}`);
}

const src = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');

// ============ 1. 源码静态断言 ============
console.log('--- 修复 A：题干选择器回退 ---');
check('qtContent 不再写死 .qtContent',
  /let qtContent = titleDiv\.querySelector\('\.qtContent'\)\s*\n\s*\|\| \(titleDiv\.querySelector\('\.newZy_TItle'\) && titleDiv\.querySelector\('\.newZy_TItle'\)\.parentElement\);/.test(src), true);
check('最后回退到 .Zy_TItle 并剔除题号',
  /const cloned = titleDiv\.cloneNode\(true\);\s*\n\s*cloned\.querySelectorAll\('i\.fl'\)\.forEach\(node => node\.remove\(\)\);/.test(src), true);

console.log('--- 修复 B：显式选项 source ---');
check('新增 extractOptionFromBeforeAfterLi',
  /function extractOptionFromBeforeAfterLi\(li, index\) \{/.test(src), true);
check('新 source 优先级最高',
  /const sources = \[\s*\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*\['\.Zy_ulTop > li\.before-after', 'beforeAfter'\],/.test(src), true);
check('kind 分派到新函数',
  /: kind === 'beforeAfter'\s*\n\s*\? extractOptionFromBeforeAfterLi\(node, options\.length\)/.test(src), true);
check('字母优先取 textContent（判断题 data 是 true/false）',
  /const rawLetter = \(numOption\.textContent \|\| ''\)\.trim\(\)\s*\n\s*\|\| \(numOption\.getAttribute\('data'\) \|\| ''\)\.trim\(\)/.test(src), true);
check('只认 .num_option + .after 同时存在',
  /if \(!numOption \|\| !after\) return null;/.test(src), true);

// ============ 2. 行为验证：真实页面 fixture ============
const fixturePath = path.join(__dirname, 'fixtures', 'ceyan-work.html');
if (!fs.existsSync(fixturePath)) { console.log('✗ 缺少 fixtures/ceyan-work.html'); process.exit(1); }

const dom = new JSDOM(fs.readFileSync(fixturePath, 'utf8'), {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mycourse/studentstudy',
  pretendToBeVisual: true, runScripts: 'outside-only'
});
const w = dom.window;
w.GM_getValue = () => undefined; w.GM_setValue = () => {}; w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => ''; w.docx = {};
w.fetch = () => Promise.reject(new Error('no net'));
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

let s = src.replace('recalculateExtractedMeta(extractedData);',
  'window.__extractedData = extractedData;\n        recalculateExtractedMeta(extractedData);');
let evalError = null;
try { w.eval(s.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {')); }
catch (e) { evalError = e; }
check('脚本加载不抛错', evalError ? evalError.message : null, null);

// 页面结构前置确认
const d = w.document;
check('页面有 4 道 .TiMu', d.querySelectorAll('.TiMu').length, 4);
check('页面有 2 个 .newTestType 分区', d.querySelectorAll('.newTestType').length, 2);
check('页面确实没有 .qtContent（这就是 bug 前提）', d.querySelectorAll('.qtContent').length, 0);
check('选项是 li.before-after 结构',
  d.querySelectorAll('.Zy_ulTop > li.before-after').length, 14);
check('判断题 .num_option 的 data 是 true/false 而非字母',
  d.querySelectorAll('.num_option[data="true"], .num_option[data="false"]').length, 2);

setTimeout(() => {
  console.log('--- 行为验证 ---');
  const data = w.__extractedData;
  check('提取到数据', !!data, true);
  if (!data) { dom.window.close(); console.log(failed + ' 项失败'); process.exit(1); }

  const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
  const stat = ((w.document.querySelector('#xxt-stat') || {}).textContent || '').replace(/\s+/g, ' ').trim();
  console.log(`status: ${status}`);
  console.log(`stat  : ${stat}`);

  check('共 4 道题（不再是 2 道）', data.total, 4);
  check('题型分区顺序', data.typeOrder, ['单选', '判断']);
  check('status 显示 4 道', /成功提取\s*4\s*道题目/.test(status), true);
  check('统计显示 3单选1判断', /3\s*单选题\s*1\s*判断题/.test(stat), true);

  const singles = data.results['单选'] || [];
  const judges = data.results['判断'] || [];
  check('单选 3 道', singles.length, 3);
  check('判断 1 道', judges.length, 1);

  // 题干：不能混进题号，题型标签要剥掉
  check('第 1 题题干干净（无题号、无标签）', singles[0].stem, '小乘佛教始于()。');
  check('第 2 题题干', singles[1].stem, '藏传佛教格鲁派(黄教)的创立者是()。');
  check('第 3 题题干', singles[2].stem, '()被誉为古印度的医学百科全书。');
  check('判断题题干', judges[0].stem, '先秦时期是中国古代逻辑开始形成并发展昌盛的时期。()');
  check('题号未混进题干', singles.every(q => !/^\s*\d+\s*[.、．]?\s*\S/.test(q.stem) || /^()/.test(q.stem)), true);
  check('题型标签已剥离', singles.every(q => !/【单选题】/.test(q.stem)), true);
  check('qnum 正确', singles.map(q => q.qnum), [1, 2, 3]);

  // 选项：必须完整，字母来自 .num_option
  check('第 1 题有 4 个选项', singles[0].options.length, 4);
  check('第 1 题选项字母', singles[0].options.map(o => o.letter), ['A', 'B', 'C', 'D']);
  check('第 1 题选项文本', singles[0].options.map(o => o.text), ['印度', '日本', '西藏', '斯里兰卡']);
  check('第 2 题选项文本', singles[1].options.map(o => o.text), ['慧能', '仓央嘉措', '达赖喇嘛', '宗喀巴']);
  check('第 3 题选项文本', singles[2].options.map(o => o.text),
    ['《摩诃婆罗多》', '《薄伽梵歌》', '《阇罗迦本集》', '《吠陀经》']);
  check('选项文本不含字母前缀', singles[0].options.every(o => !/^[A-H]\s*[.、．]/.test(o.text)), true);

  // 判断题：字母必须是 A/B，不是 true/false
  check('判断题有 2 个选项', judges[0].options.length, 2);
  check('判断题选项字母是 A/B（不是 true/false）',
    judges[0].options.map(o => o.letter), ['A', 'B']);
  check('判断题选项文本', judges[0].options.map(o => o.text), ['对', '错']);

  // 未批阅页面：答案为空是正常的
  check('未批阅页面 myAnswer 为空', singles.every(q => !q.myAnswer), true);
  check('未批阅页面 correctAnswer 为空', singles.every(q => !q.correctAnswer), true);

  dom.window.close();
  console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
  process.exit(failed ? 1 : 0);
}, 6000);
