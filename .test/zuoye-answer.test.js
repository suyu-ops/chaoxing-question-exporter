// 回归：作业作答页多选题选项全部丢失。
//
// 用户反馈：「多选题导出是不是有问题」（附截图：二、多选题（共29题）下
// 91–94 题只有题干「标记」+ 题干，没有选项）。
//
// 根因：多选题的字母标签 class 是 num_option_dx，单选/判断是 num_option。
// extractOptionFromAnswerBg 写死 bg.querySelector('.num_option')（精确 class
// 匹配，不匹配 num_option_dx）→ 找不到字母标签 → 返回 null → 多选题选项全空。
// 实测：10 道多选题全部 0 选项，15 道单选与 12 道判断题正常。
//
// 修复：字母标签选择器放宽为 .num_option, .num_option_dx。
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

const fixturePath = path.join(__dirname, 'fixtures', 'zuoye-answer.html');
if (!fs.existsSync(fixturePath)) {
  console.log('✗ 缺少 fixtures/zuoye-answer.html');
  process.exit(1);
}
const html = fs.readFileSync(fixturePath, 'utf8');

const dom = new JSDOM(html, {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/index?courseId=1&workId=2',
  pretendToBeVisual: true,
  runScripts: 'outside-only'
});
const w = dom.window;

// 保存的 HTML 里已含脚本注入的面板（xxt-own-ui）与编辑器 DOM，会让 createPanel 提前 return。
Array.from(w.document.querySelectorAll('[class*="xxt-"]')).forEach(e => e.remove());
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
src = src.replace('recalculateExtractedMeta(extractedData);',
  'window.__extractedData = extractedData;\n        recalculateExtractedMeta(extractedData);');

let evalError = null;
try { w.eval(src.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {')); }
catch (e) { evalError = e; }
check('脚本加载不抛错', evalError ? evalError.message : null, null);

// ===== 静态断言：源码结构 =====
{
  const raw = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');
  check('extractOptionFromAnswerBg 字母标签选择器含 num_option_dx',
    /bg\.querySelector\('\.num_option, \.num_option_dx'\)/.test(raw), true);
  check('不再写死 .num_option 单个类',
    !/bg\.querySelector\('\.num_option'\)/.test(raw), true);
}

// ===== fixture 结构自检 =====
{
  const d = w.document;
  check('fixture 有 40 个 .questionLi', d.querySelectorAll('.questionLi').length, 40);
  check('fixture 有 5 个 .type_tit', d.querySelectorAll('.type_tit').length, 5);
  check('fixture 无 .mark_item（作答页不是详情页）', d.querySelectorAll('.mark_item').length, 0);
  check('单选/判断用 .num_option', d.querySelectorAll('.num_option').length, 84);
  check('多选用 .num_option_dx', d.querySelectorAll('.num_option_dx').length, 40);
  check('多选题 answerBg 里没有 .num_option（这是 bug 触发条件）',
    d.querySelectorAll('.answerBg .num_option_dx').length, 40);
  check('剥离后无 xxt 元素', d.querySelectorAll('[class*="xxt-"]').length, 0);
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

    // ===== 核心：多选题选项必须提取到 =====
    const singles = data.results['单选'] || [];
    const multiples = data.results['多选'] || [];
    const judges = data.results['判断'] || [];
    const unsure = data.results['不确定'] || [];

    check('成功提取 40 道题目', /成功提取\s*40\s*道题目/.test(status), true);
    check('total 为 40', data.total, 40);
    check('单选 15 道', singles.length, 15);
    check('多选 10 道', multiples.length, 10);
    check('判断 12 道', judges.length, 12);
    check('编程题 3 道归待归类', unsure.length, 3);
    // 分区出现顺序：单选(1) → 多选(16) → 编程题(26) → 判断(27) → 编程题(39)
    check('typeOrder 按页面分区顺序',
      data.typeOrder, ['单选', '多选', '不确定', '判断']);

    // 多选题：这是本 bug 的核心
    check('多选题全部有 4 个选项',
      multiples.every(q => Array.isArray(q.options) && q.options.length === 4), true);
    check('多选题选项字母 A-D',
      multiples.every(q => (q.options || []).map(o => o.letter).join('') === 'ABCD'), true);
    check('多选题选项文本非空',
      multiples.every(q => (q.options || []).every(o => String(o.text || '').trim())), true);
    check('首道多选题题干',
      multiples[0] && multiples[0].stem, '关于函数模板，正确的是?');
    check('首道多选题选项文本',
      multiples[0] ? multiples[0].options.map(o => o.text) : [],
      ['使用的操作须对实例类型有效', '可生成不同类型函数实例', '模板参数可表示类型', '模板使所有类型都支持任意操作']);
    check('多选题 10 道选项互不相同',
      new Set(multiples.map(q => (q.options || []).map(o => o.text).join('|'))).size, 10);

    // 单选/判断不受影响
    check('单选全部有 4 个选项',
      singles.every(q => Array.isArray(q.options) && q.options.length === 4), true);
    check('判断全部有 2 个选项',
      judges.every(q => Array.isArray(q.options) && q.options.length === 2), true);
    check('判断题选项为 A=对 / B=错',
      judges.every(q => (q.options || []).map(o => `${o.letter}=${o.text}`).join('|') === 'A=对|B=错'), true);

    // 编程题：作答页没有选项，应保留题干归待归类
    check('编程题题干保留',
      unsure.every(q => String(q.stem || '').trim().length > 0), true);
    check('编程题无选项（页面本来就没有）',
      unsure.every(q => !q.options || q.options.length === 0), true);

    // 作答页未批阅，无答案
    check('作答页无正确答案', data.results && Object.values(data.results).flat().every(q => !q.correctAnswer), true);
    check('无错题统计', data.wrongCount, 0);

    // 题干
    check('题干已剥掉题号与题型标签',
      Object.values(data.results).flat().every(q => !/^\s*\d+\s*[.、．]/.test(q.stem || '')), true);
    check('题干不含题型标签',
      Object.values(data.results).flat().every(q => !/\((?:单选|多选|判断|编程)题\)/.test(q.stem || '')), true);

    check('提取耗时合理', elapsed < 8000, true);

    dom.window.close();
    console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
    process.exit(failed ? 1 : 0);
  }, 3000);
}, 1000);
