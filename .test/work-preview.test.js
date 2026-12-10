// 回归：作业预览页（work/preview）提取不到题目。
//
// 用户反馈：静电场选择题（25 题）页面点「提取本页题目」后一直卡在
// 「页面正在加载，正在识别题目…」，等了十几秒也没识别到。
//
// 根因：mark_item 分支写死 `qLi.querySelector('.qtContent')`，找不到就 return。
// 但 work/preview 页面的题干直接写在 h3.mark_name 里、没有 .qtContent，
// 25 道题全部在这一行被丢弃 → extractFromRoot 返回空 → 进 iframe 等待 →
// 该页面没有题目 iframe → 白等 12 秒后超时。
//
// 修复：
//   1. qtContent 缺失时回退到 findQuestionStemElement(qLi)（首选 .mark_name）
//   2. 顶层无题目且页面没有题目 iframe 时，短等复检一次后直接失败，不再白等 12 秒
//
// fixture：用户提供的真实页面 HTML（work/preview，courseId=250253643，
// 静电场选择题，25 题单选，未批阅故无答案区）。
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

const fixturePath = path.join(__dirname, 'fixtures', 'work-preview.html');
if (!fs.existsSync(fixturePath)) {
  console.log('✗ 缺少 fixtures/work-preview.html');
  process.exit(1);
}
const html = fs.readFileSync(fixturePath, 'utf8');

const dom = new JSDOM(html, {
  url: 'https://mooc1-api.chaoxing.com/mooc-ans/mooc2/work/preview',
  pretendToBeVisual: true,
  runScripts: 'outside-only'
});
const w = dom.window;

// 保存的 HTML 里已含脚本注入的面板（xxt-own-ui），会让 createPanel 提前 return。
// 先剥掉，让脚本重新注入。
Array.from(w.document.querySelectorAll(
  '#xxt-panel, #xxt-settings-modal, #xxt-history-modal, #xxt-editor-modal, '
  + '#xxt-bank-modal, #xxt-save-bank-modal, #xxt-batch-modal, #xxt-preview-modal, '
  + '#xxt-batch-progress-card, [class*="xxt-"]'
)).forEach(e => e.remove());
Array.from(w.document.querySelectorAll('style')).forEach(st => {
  if (/xxt-/.test(st.textContent || '')) st.remove();
});

w.GM_getValue = () => undefined;
w.GM_setValue = () => {};
w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => '';
w.docx = {};
w.fetch = () => Promise.reject(new Error('no net'));
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

let src = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');
// 插桩：拿 extractedData（面板不暴露内部数据）
src = src.replace('recalculateExtractedMeta(extractedData);',
  'window.__extractedData = extractedData;\n        recalculateExtractedMeta(extractedData);');

let evalError = null;
try { w.eval(src.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {')); }
catch (e) { evalError = e; }
check('脚本加载不抛错', evalError ? evalError.message : null, null);

// ===== 静态断言：源码结构 =====
{
  const raw = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');
  check('mark_item 分支不再写死 .qtContent',
    /const qtContent = qLi\.querySelector\('\.qtContent'\) \|\| findQuestionStemElement\(qLi\);/.test(raw), true);
  check('无题目 iframe 时短等复检后直接失败',
    /if \(!hasQuestionIframe\) \{[\s\S]{0,200}await new Promise\(resolve => setTimeout\(resolve, 800\)\);/.test(raw), true);
  check('失败提示改为「未在当前页面识别到题目」',
    /未在当前页面识别到题目，请确认已进入作业\/测验页面后重试/.test(raw), true);
}

// ===== fixture 结构自检 =====
{
  const d = w.document;
  check('fixture 有 25 个 .questionLi', d.querySelectorAll('.questionLi').length, 25);
  check('fixture 没有 .qtContent（这是本 bug 的触发条件）', d.querySelectorAll('.qtContent').length, 0);
  check('fixture 有 25 个 .mark_name', d.querySelectorAll('.mark_name').length, 25);
  check('fixture 没有 .mark_answer（预览页未批阅）', d.querySelectorAll('.mark_answer').length, 0);
  check('fixture 剥离后无 xxt 元素', d.querySelectorAll('[class*="xxt-"]').length, 0);
}

setTimeout(() => {
  const btn = w.document.querySelector('#xxt-btnExtract');
  if (!btn) {
    console.log('✗ 面板未创建');
    dom.window.close();
    process.exit(1);
  }

  const startedAt = Date.now();
  btn.click();

  setTimeout(() => {
    const elapsed = Date.now() - startedAt;
    const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
    const stat = ((w.document.querySelector('#xxt-stat') || {}).textContent || '').replace(/\s+/g, ' ').trim();
    console.log(`status: ${status}  (${elapsed}ms)`);
    console.log(`stat  : ${stat}`);

    const data = w.__extractedData;
    check('提取到题目（extractedData 非空）', !!data, true);
    if (!data) {
      dom.window.close();
      console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
      process.exit(failed ? 1 : 0);
    }

    check('成功提取 25 道题目', /成功提取\s*25\s*道题目/.test(status), true);
    check('不再卡在「页面正在加载」', /页面正在加载/.test(status), false);
    check('统计卡片显示 25 单选题', /25\s*单选题/.test(stat), true);
    check('total 为 25', data.total, 25);
    check('typeOrder 为 [单选]', data.typeOrder, ['单选']);

    const singles = data.results['单选'] || [];
    check('单选槽位 25 道', singles.length, 25);

    // 题干：剥掉题号与 (单选题) 标签
    const first = singles[0];
    check('首题题干已剥掉题号与题型标签',
      first && first.stem, '关于静电场中电场强度的定义，下列说法正确的是( )');
    check('题干不含 (单选题)', singles.every(q => !/\(单选题\)|（单选题）/.test(q.stem || '')), true);
    check('题干不以题号开头', singles.every(q => !/^\s*\d+\s*[.、．]/.test(q.stem || '')), true);

    // 选项：每题 4 个
    check('每题 4 个选项', singles.every(q => Array.isArray(q.options) && q.options.length === 4), true);
    check('首题选项字母 A-D',
      first ? first.options.map(o => o.letter).join('') : '', 'ABCD');
    check('首题 A 选项文本',
      first && first.options[0] ? first.options[0].text : '',
      '电场强度与试探电荷所受电场力成正比，与试探电荷的电荷量成反比');

    // 答案：预览页未批阅，应为空而非报错
    check('预览页无答案（未批阅）', singles.every(q => !q.correctAnswer), true);
    check('无错题统计', data.wrongCount, 0);

    // 耗时：不应白等 12 秒
    check('提取耗时远小于 12 秒（不白等 iframe）', elapsed < 6000, true);

    dom.window.close();
    console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
    process.exit(failed ? 1 : 0);
  }, 2500);
}, 1000);
