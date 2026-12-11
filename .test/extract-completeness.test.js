// 回归：自动提取的完整性校验（A）与重试（B）。
//
// 用户报告：进入章节测验的瞬间，自动提取抢在选项渲染完成之前触发，面板停在
// 一个错误的「成功」状态上（题干有了、选项空白、答案「未找到答案」），用户必须
// 手动点「重新提取」才能拿到正确结果。
//
// A：提取后校验完整性（findIncompleteQuestions）
//   - 单选/多选题必须至少有 2 个选项（1 个选项不可能是选择题）
//   - 待归类题里题干带选择题标签但 0 个选项，同样算未就绪
//   - 手动提取不拦，只给警告；自动提取直接放弃不完整结果
//
// B：自动提取失败/不完整时重试（最多 5 次 × 2 秒）
//   - 页面上确实没题目（目录页/课程首页）→ 返回 AUTO_NO_QUESTIONS，不重试
//   - 重试超限后提示用户手动提取，不无限轮询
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
console.log('--- A：完整性校验 ---');
check('新增 findIncompleteQuestions', /function findIncompleteQuestions\(result\) \{/.test(src), true);
check('findIncompleteQuestions 返回问题列表', /function findIncompleteQuestions\(result\) \{/.test(src), true);
check('单选/多选至少 2 个选项',
  /if \(\(qtype === '单选' \|\| qtype === '多选'\) && optionCount < 2\) \{/.test(src), true);
check('待归类选择题无选项也判不完整',
  /if \(qtype === QUESTION_BANK_UNSURE && optionCount === 0/.test(src), true);
check('不做容器计数比对（有误报风险，已注释说明）',
  /故意不做「页面有 N 个选项容器 vs 提取到几道」的计数比对/.test(src), true);
check('runPanelExtraction 调用校验',
  /const incomplete = findIncompleteQuestions\(extracted\);/.test(src), true);
check('自动提取遇到不完整直接放弃',
  /if \(incomplete\.length > 0\) \{\s*\n\s*if \(auto\) \{/.test(src), true);
check('手动提取给警告不拦',
  /showStatus\(els, `已提取 \$\{total\} 道题目，但有 \$\{incomplete\.length\} 道选择题缺少选项，请稍后点击“重新提取”`, 'warn'\);/.test(src), true);

console.log('--- B：重试 ---');
check('新增重试计数', /let autoExtractRetryCount = 0;/.test(src), true);
check('重试上限 5 次', /const AUTO_EXTRACT_MAX_RETRY = 5;/.test(src), true);
check('重试间隔 2 秒', /const AUTO_EXTRACT_RETRY_DELAY = 2000;/.test(src), true);
check('无题目哨兵对象', /const AUTO_NO_QUESTIONS = \{ noQuestions: true \};/.test(src), true);
check('无题目时不重试', /if \(result === AUTO_NO_QUESTIONS\) \{/.test(src), true);
check('成功后重置计数', /autoExtractRetryCount = 0;/.test(src), true);
check('超限后提示手动提取',
  /showStatus\(els, '自动提取未获得完整题目，请手动点击“提取本页题目”', 'warn'\);/.test(src), true);
check('导航重置时重置重试计数',
  /resetExtractedView\(\);\s*\n\s*autoExtractLastSignature = '';\s*\n\s*autoExtractRetryCount = 0;/.test(src), true);
check('runPanelExtraction 成功时返回数据',
  /els\.btnExtract\.textContent = '重新提取';\s*\n\s*return extractedData;/.test(src), true);

// ============ 2. 单元验证 findIncompleteQuestions ============
console.log('--- findIncompleteQuestions 单元验证 ---');
// 源码是 CRLF，结尾的 }\r\n 需要兼容 \r?
const fnMatch = src.match(/function findIncompleteQuestions\(result\) \{[\s\S]*?\r?\n  \}\r?\n/);
if (!fnMatch) { console.log('✗ 无法抽取 findIncompleteQuestions'); process.exit(1); }
const UNSURE = '不确定';
const findIncompleteQuestions = new Function('QUESTION_BANK_UNSURE',
  `${fnMatch[0]}\n  return findIncompleteQuestions;`)(UNSURE);

const mk = (qtype, list) => ({ results: { [qtype]: list } });

check('完整结果 → 空',
  findIncompleteQuestions(mk('单选', [
    { stem: 'a', options: [{ letter: 'A' }, { letter: 'B' }] },
    { stem: 'b', options: [{ letter: 'A' }, { letter: 'B' }, { letter: 'C' }] }
  ])), []);
check('单选 0 选项 → 不完整',
  findIncompleteQuestions(mk('单选', [{ stem: 'a', options: [] }])).length, 1);
check('单选 1 选项 → 不完整',
  findIncompleteQuestions(mk('单选', [{ stem: 'a', options: [{ letter: 'A' }] }])).length, 1);
check('多选 0 选项 → 不完整',
  findIncompleteQuestions(mk('多选', [{ stem: 'a', options: [] }])).length, 1);
check('判断题 0 选项 → 完整（判断题可能没选项容器）',
  findIncompleteQuestions(mk('判断', [{ stem: 'a', options: [] }])), []);
check('填空 0 选项 → 完整',
  findIncompleteQuestions(mk('填空', [{ stem: 'a', options: [] }])), []);
check('简答 0 选项 → 完整',
  findIncompleteQuestions(mk('简答', [{ stem: 'a', options: [] }])), []);
check('待归类 + 选择题标签 + 0 选项 → 不完整',
  findIncompleteQuestions(mk(UNSURE, [{ stem: '【单选题】abc', options: [] }])).length, 1);
check('待归类 + 非选择题标签 + 0 选项 → 完整',
  findIncompleteQuestions(mk(UNSURE, [{ stem: '【填空题】abc', options: [] }])), []);
check('待归类 + 有选项 → 完整',
  findIncompleteQuestions(mk(UNSURE, [{ stem: '【单选题】abc', options: [{ letter: 'A' }, { letter: 'B' }] }])), []);
check('options 字段缺失也不抛错',
  findIncompleteQuestions(mk('单选', [{ stem: 'a' }])).length, 1);
check('空结果 → 空', findIncompleteQuestions({ results: { '单选': [] } }), []);
check('null → 空', findIncompleteQuestions(null), []);

// ============ 3. 行为验证：完整页面自动提取成功，不触发重试 ============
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

setTimeout(() => {
  console.log('--- 行为验证：完整页面 ---');
  const data = w.__extractedData;
  const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
  console.log(`status: ${status}`);

  check('完整页面自动提取成功', !!data, true);
  check('没有停在警告状态', /成功提取/.test(status), true);
  check('校验通过（单选都有 ≥2 选项）',
    data ? (data.results['单选'] || []).every(q => q.options.length >= 2) : false, true);

  dom.window.close();
  console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
  process.exit(failed ? 1 : 0);
}, 6000);
