// 作业作答页（/work/dowork）19 种题型提取回归。
// fixture 是用户提供的真实页面（62 题 / 20 个大题 / 19 种题型）。
// 重点覆盖 4 种「一题多小问」的复合题型：
//   阅读理解（3 道 → 9 道小题）、完型填空（2 道 × 2~3 空）、
//   共用选项题（2 道 × 3 小题）、选词填空（2 道）。
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = path.join(__dirname, '..', '学习通题目导出.user.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'zuoye-19types.html');

let pass = 0, fail = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' → 实际 ' + JSON.stringify(actual) + '，期望 ' + JSON.stringify(expected)); }
}

const src = fs.readFileSync(SCRIPT, 'utf8');
const html = fs.readFileSync(FIXTURE, 'utf8');

// ---------- 静态断言 ----------
check('存在 expandCompositePracticeQuestion', /function expandCompositePracticeQuestion\(question, results, helpers\)/.test(src), true);
check('extractFromPracticeRoot 里优先调用复合题型展开',
  /questions\.forEach\(\(\{ question, stemEl, type \}\) => \{[\s\S]{0,400}expandCompositePracticeQuestion\(question, results, \{/.test(src), true);
check('阅读理解小题题型取 .read_type 而不是外层标签',
  /const typeLabel = subItem\.querySelector\('\.read_type'\);/.test(src), true);
check('完型填空按 .filling_answer 展开',
  /clozeRoot\.querySelectorAll\('\.stem_answer \.hoverDiv'\)|blank\.querySelectorAll\('\.stem_answer \.hoverDiv'\)/.test(src), true);
check('共用选项题读 .bTypeWrap 共用选项',
  /question\.querySelector\('\.bTypeWrap'\)/.test(src), true);
check('选词填空题干取 .textContent',
  /wordBankRoot\.querySelector\('\.textContent'\)/.test(src), true);
check('选词填空备选词读 data-choose-name',
  /span\.getAttribute\('data-choose-name'\)/.test(src), true);

// ---------- 行为断言 ----------
const dom = new JSDOM(html, {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork',
  pretendToBeVisual: true,
  runScripts: 'outside-only'
});
const w = dom.window;

// 剥离已注入的 xxt 面板（fixture 若被脚本注过会干扰）
Array.from(w.document.querySelectorAll('[class*="xxt-"]')).forEach(el => el.remove());
Array.from(w.document.querySelectorAll('style')).forEach(st => {
  if (/xxt-/.test(st.textContent || '')) st.remove();
});

// 补一个 <title>，避免 jsdom 报 parse error
if (!w.document.querySelector('title')) {
  const t = w.document.createElement('title');
  t.textContent = '作业作答';
  w.document.head.appendChild(t);
}

w.GM_getValue = () => undefined;
w.GM_setValue = () => {};
w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => '';
w.docx = {};
w.fetch = () => Promise.reject(new Error('no network'));
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

let instrumented = src.replace(
  'recalculateExtractedMeta(extractedData);',
  'window.__extractedData = extractedData;\n        recalculateExtractedMeta(extractedData);'
);
if (instrumented === src) {
  fail++;
  console.log('✗ 插桩失败（找不到 recalculateExtractedMeta(extractedData);）');
}

w.eval(instrumented.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {'));

setTimeout(() => {
  const btn = w.document.querySelector('#xxt-btnExtract');
  check('面板「提取本页题目」按钮存在', !!btn, true);
  if (btn) btn.click();

  setTimeout(() => {
    const data = w.__extractedData;
    check('成功拿到 extractedData', !!data, true);
    if (!data) { dom.window.close(); process.exit(1); }

    const results = data.results || {};
    const counts = {};
    Object.keys(results).forEach(k => { counts[k] = (results[k] || []).length; });

    // 62 道原始题 → 62 道（复合题型不再拆小题，题量与学习通官方一致）
    console.log('counts =', JSON.stringify(counts), 'total =', data.total);
    check('total = 62（与学习通官方题量一致）', data.total, 62);
    check('多选 6 道全部保留', counts['多选'], 6);
    check('判断题不再被程序题污染（6 道）', counts['判断'], 6);
    check('填空题不再被选词填空污染（5 道）', counts['填空'], 5);
    check('简答类 13 道保留', counts['简答'], 13);
    check('单选 10 道（含 2 道完型填空整题，不拆空）', counts['单选'], 10);
    check('待归类 22 道（含阅读理解/共用选项题整题）', counts['不确定'], 22);

    // 复合题：一道整题 + subQuestions，不再拆成多道题
    const composites = [];
    Object.keys(results).forEach(k => (results[k] || []).forEach(q => {
      if (Array.isArray(q.subQuestions) && q.subQuestions.length) composites.push({ type: k, q });
    }));
    check('复合题共 7 道（3 阅读理解 + 2 完型 + 2 共用选项）', composites.length, 7);
    check('复合题不再带旧的 readingGroup/clozeGroup/matchingGroup 字段',
      composites.every(c => !c.q.readingGroup && !c.q.clozeGroup && !c.q.matchingGroup), true);

    // ---- 阅读理解（整题 1 道，下挂 3 小题）----
    const reading = (results['不确定'] || []).filter(q => q.compositeType === '阅读理解');
    check('阅读理解整题 3 道', reading.length, 3);
    check('阅读理解 qnum = 52', reading[0].qnum, 52);
    check('阅读理解整题题干 = 共用题干', /Englishman's home is his castle/.test(reading[0].stem), true);
    check('阅读理解第 1 题 3 个小题', reading[0].subQuestions.length, 3);
    check('阅读理解小题题干不含共用题干（共用题干只在整题里）',
      reading[0].subQuestions.every(s => !/^People often say that the Englishman/.test(s.stem)), true);
    check('阅读理解第 1 小题题干正确',
      /What does "the Englishman's home is his castle" mean/.test(reading[0].subQuestions[0].stem), true);
    check('阅读理解小题标签 (1)(2)(3)',
      reading[0].subQuestions.map(s => s.label), ['(1)', '(2)', '(3)']);
    check('阅读理解第 1 小题 3 个选项', reading[0].subQuestions[0].options.length, 3);
    check('阅读理解小题选项字母 A/B/C',
      reading[0].subQuestions[0].options.map(o => o.letter), ['A', 'B', 'C']);
    check('阅读理解小题题型为单选',
      reading[0].subQuestions.every(s => s.subType === '单选'), true);

    // ---- 完型填空（2 道整题，各 2 / 3 空）----
    const cloze = (results['单选'] || []).filter(q => q.compositeType === '完型填空');
    check('完型填空整题 2 道', cloze.length, 2);
    check('完型填空 qnum = 55', cloze[0].qnum, 55);
    check('完型填空题干 = 短文正文', /Wolves belong to the animal family Canidae/.test(cloze[0].stem), true);
    check('完型填空第 1 题 2 个小题', cloze[0].subQuestions.length, 2);
    check('完型填空第 2 题 3 个小题', cloze[1].subQuestions.length, 3);
    check('完型填空空位标签 (1)', cloze[0].subQuestions[0].label, '(1)');
    check('完型填空每空 4 个选项', cloze[0].subQuestions[0].options.length, 4);
    check('完型填空选项 A=although', cloze[0].subQuestions[0].options[0].text, 'although');

    // ---- 共用选项题（2 道整题，各 3 / 4 小题）----
    const shared = (results['不确定'] || []).filter(q => q.compositeType === '共用选项题');
    check('共用选项题整题 2 道', shared.length, 2);
    check('共用选项题第 1 题 3 个小题', shared[0].subQuestions.length, 3);
    check('共用选项题第 2 题 4 个小题', shared[1].subQuestions.length, 4);
    check('共用选项题整题带 5 个共用选项', shared[0].options.length, 5);
    check('共用选项题选项字母 A~E', shared[0].options.map(o => o.letter), ['A', 'B', 'C', 'D', 'E']);
    check('共用选项题第 1 小题题干含「国际非专利药品名」',
      /国际非专利药品名/.test(shared[0].subQuestions[0].stem), true);
    check('共用选项题小题也带同一组共用选项',
      shared[0].subQuestions.every(s => s.options.length === 5), true);

    // ---- 选词填空 ----
    const wordBank = (results['不确定'] || []).filter(q => typeof q.blankCount === 'number');
    check('选词填空 2 道进待归类', wordBank.length, 2);
    check('选词填空题干取到 .textContent 正文', /Watching TV is/.test(wordBank[0].stem), true);
    check('选词填空备选词 8 个（A~H）', wordBank[0].options.length, 8);
    check('选词填空 A=climbed', wordBank[0].options[0].text, 'climbed');
    check('选词填空空位数 = 2', wordBank[0].blankCount, 2);

    // ---- 题型判定不再串位 ----
    const wrongType = (results['判断'] || []).filter(q => /程序题/.test(q.stem));
    check('程序题不再被归到判断题', wrongType.length, 0);
    const fillWord = (results['填空'] || []).filter(q => /选词填空/.test(q.stem));
    check('选词填空不再被归到填空题', fillWord.length, 0);

    console.log('\n' + (fail === 0 ? '全部通过' : (pass + ' 通过 / ' + fail + ' 失败')));
    dom.window.close();
    process.exit(fail === 0 ? 0 : 1);
  }, 6000);
}, 1200);
