// 考试阅卷页（/exam-ans/exam/test/reVersionPaperMarkContentNew）24 题提取回归。
// fixture 是从浏览器整页 outerHTML 保存的真实阅卷页（24 题 / 15 个大题分区）。
//
// 关键结构（与作业作答页/考试预览页都不同）：
//   整页所有题目都装在**同一个** div.mark_item.ans-cc 里，
//   15 个 h2.type_tit 和 24 个 div.questionLi 全是它的直接子节点（平铺）。
//   因此 markItem.querySelector('.type_tit') 永远只能取到第一个分区标题
//   「一. 单选题（共 2 题）」，导致后面的阅读理解/共用选项题全部串到单选组、
//   题号全为 0。修复点：逐题用自己的 .mark_name .colorShallow 定桶 + 取题号。
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const SCRIPT = path.join(__dirname, '..', '学习通题目导出.user.js');
const FIXTURE = path.join(__dirname, 'fixtures', 'mark-24.html');

let pass = 0, fail = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name + ' → 实际 ' + JSON.stringify(actual) + '，期望 ' + JSON.stringify(expected)); }
}

const src = fs.readFileSync(SCRIPT, 'utf8');
const html = fs.readFileSync(FIXTURE, 'utf8');

// ---------- 静态断言 ----------
check('逐题读外层题型标签定桶',
  /qLi\.querySelector\('\.mark_name \.colorShallow'\)/.test(src), true);
check('题号从 h3.mark_name 取而不是 .qtContent',
  /extractQuestionNumber\(qLi, qLi\.querySelector\('\.mark_name'\) \|\| qtContent\)/.test(src), true);
check('共用选项题与阅读理解按外层标签区分',
  /\/共用选项\|共用备选\/\.test\(outerTypeText\)/.test(src), true);

// ---------- 行为断言 ----------
const dom = new JSDOM(html, {
  url: 'https://mooc1.chaoxing.com/exam-ans/exam/test/reVersionPaperMarkContentNew',
  pretendToBeVisual: true,
  runScripts: 'outside-only'
});
const w = dom.window;

Array.from(w.document.querySelectorAll('[class*="xxt-"]')).forEach(el => el.remove());
Array.from(w.document.querySelectorAll('style')).forEach(st => {
  if (/xxt-/.test(st.textContent || '')) st.remove();
});

if (!w.document.querySelector('title')) {
  const t = w.document.createElement('title');
  t.textContent = '查看详情';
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
    console.log('counts =', JSON.stringify(counts), 'total =', data.total);

    // 24 道题，一道都不能少（用户报告的就是 23 ≠ 24）
    check('total = 24（与学习通官方题量一致）', data.total, 24);
    check('单选 2 道', counts['单选'], 2);
    check('多选 2 道', counts['多选'], 2);
    check('填空 2 道', counts['填空'], 2);
    check('判断 2 道', counts['判断'], 2);
    check('简答 4 道（含名词解释 + 论述）', counts['简答'], 4);
    check('待归类 12 道（复合/连线/排序/程序/听力/资料/口语/完型/选词）', counts['不确定'], 12);

    // 所有题目都拿到真实题号（修复前全是 0）
    const all = [];
    Object.keys(results).forEach(k => (results[k] || []).forEach(q => all.push({ bucket: k, q })));
    check('24 道题全部拿到非 0 题号', all.every(x => x.q.qnum > 0), true);
    check('题号 1..24 无重复无缺口',
      all.map(x => x.q.qnum).sort((a, b) => a - b).join(','),
      Array.from({ length: 24 }, (_, i) => i + 1).join(','));

    // 复合题不再串到「单选」组（修复前 5 单选 = 2 单选 + 3 复合）
    const composites = all.filter(x => Array.isArray(x.q.subQuestions) && x.q.subQuestions.length);
    check('复合题共 3 道（2 阅读理解 + 1 共用选项题）', composites.length, 3);
    check('复合题全部进待归类组，不在单选组',
      composites.every(x => x.bucket === '不确定'), true);
    check('单选组只剩 2 道真单选且无 subQuestions',
      (results['单选'] || []).every(q => !q.subQuestions), true);

    // ---- 阅读理解 13 / 14（共用题干在页面里，小题 7 / 4 个）----
    const reading = composites.filter(x => x.q.compositeType === '阅读理解').map(x => x.q);
    check('阅读理解 2 道', reading.length, 2);
    check('阅读理解题号 13 / 14', reading.map(q => q.qnum), [13, 14]);
    check('阅读理解 13 有 7 个小题', reading[0].subQuestions.length, 7);
    check('阅读理解 14 有 4 个小题', reading[1].subQuestions.length, 4);
    check('阅读理解共用题干 = 病例题干',
      /女性，36岁。淋雨后出现寒战、高热/.test(reading[0].stem), true);
    check('阅读理解整题不带旧 readingGroup 字段', !!reading[0].readingGroup, false);
    check('阅读理解小题标签为 (1)(2)…',
      reading[0].subQuestions[0].label, '(1)');
    check('阅读理解第 2 小题题型 = 单选、4 个选项',
      [reading[0].subQuestions[1].subType, reading[0].subQuestions[1].options.length],
      ['单选', 4]);
    check('阅读理解第 2 小题正确答案 A',
      reading[0].subQuestions[1].correctAnswer, 'A');
    check('阅读理解第 4 小题正确答案 B',
      reading[0].subQuestions[3].correctAnswer, 'B');
    check('阅读理解标签已从题干剥离（不再带「(单选题 5.0分)」前缀）',
      reading[0].subQuestions.slice(1).every(s => !/^\((单选题|填空题)/.test(s.stem)), true);

    // ---- 共用选项题 23（靠外层标签从阅读理解里区分出来）----
    const shared = composites.filter(x => x.q.compositeType === '共用选项题').map(x => x.q);
    check('共用选项题 1 道', shared.length, 1);
    check('共用选项题题号 23', shared[0].qnum, 23);
    check('共用选项题 1 个小题', shared[0].subQuestions.length, 1);
    check('共用选项题小题 5 个选项（A~E）',
      shared[0].subQuestions[0].options.map(o => o.letter), ['A', 'B', 'C', 'D', 'E']);
    check('共用选项题不再被标成阅读理解',
      composites.filter(x => x.q.compositeType === '阅读理解').every(x => x.q.qnum !== 23), true);

    // ---- 未适配题型保持进「待归类」，题干干净 ----
    const unsure = results['不确定'] || [];
    check('连线题进待归类',
      unsure.some(q => !q.subQuestions && /将下列疾病与典型特征连线/.test(q.stem)), true);
    check('排序题进待归类',
      unsure.some(q => /将下列朝代按建立时间先后排序/.test(q.stem)), true);
    check('程序题进待归类（2 道）',
      unsure.filter(q => /编写程序，读入一个正整数/.test(q.stem)).length, 2);
    check('听力题进待归类',
      unsure.some(q => /请听录音，回答问题/.test(q.stem)), true);
    check('资料题进待归类',
      unsure.some(q => /阅读资料回答后面的问题/.test(q.stem)), true);
    check('口语题进待归类',
      unsure.some(q => /请用口语回/.test(q.stem)), true);
    check('完型填空题干干净（无题型标签前缀）',
      unsure.some(q => /^Wolves belong to the largest group of the dog family/.test(q.stem)), true);
    check('选词填空题干干净',
      unsure.some(q => /^Americans view five hours of TV each day/.test(q.stem)), true);

    console.log('\n' + (fail === 0 ? '全部通过' : (pass + ' 通过 / ' + fail + ' 失败')));
    dom.window.close();
    process.exit(fail === 0 ? 0 : 1);
  }, 6000);
}, 1200);
