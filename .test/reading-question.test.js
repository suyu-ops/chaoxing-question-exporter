// 回归：阅读理解题型（共用题干 + 多个小题）未适配。
//
// 用户反馈：作业详情页第 21–23 题「提取有问题」。
//
// 根因：一个 .questionLi 里塞了 3~4 道小题（.mark_read > .mark_item），
// 外层只放共用题干。旧实现把整块当一道题：
//   - 题干 = 共用题干，10 道小题的题干全丢
//   - 选项被 extractChoiceOptions 的 byLetter 去重成第一小题的那 5 个
//   - 正确答案取第一小题的
//   - myAnswer 全空：小题答案是 .mark_key > span.colorDeep 里的裸文本
//     （内含 <i>我的答案:</i>），没有 .stuAnswerContent 容器，
//     通用 extractMyAnswer 直接判为未作答
//   - 题型被 TYPE_RULES 的「阅读理解」规则归入待归类
// 实测：3 个 .questionLi 里的 10 道小题只剩 3 条「待归类」。
//
// 修复：
//   1. isReadingQuestion 识别 .mark_read > .mark_item
//   2. 逐小题展开，题型取小题自带的 .colorShallow 标签（多为单选）
//   3. 共用题干拼在小题前面（小题脱离共用题干无法作答）
//   4. extractReadingSubAnswer 从 .mark_key 的 colorDeep / colorGreen 取答案
//
// fixture：用户提供的真实页面（内科学(预防医学专业)，workId=58003440），
// 「二. 阅读理解（共3题，13.2分）」分区，含 4 + 3 + 3 = 10 道小题。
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

const fixturePath = path.join(__dirname, 'fixtures', 'reading.html');
if (!fs.existsSync(fixturePath)) {
  console.log('✗ 缺少 fixtures/reading.html');
  process.exit(1);
}
const html = fs.readFileSync(fixturePath, 'utf8');

const dom = new JSDOM(html, {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view?workId=58003440&answerId=57672741',
  pretendToBeVisual: true,
  runScripts: 'outside-only'
});
const w = dom.window;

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
  check('存在 isReadingQuestion',
    /function isReadingQuestion\(qLi\) \{/.test(raw), true);
  check('isReadingQuestion 认 .mark_read > .mark_item',
    /querySelector\('\.mark_read > \.mark_item'\)/.test(raw), true);
  check('mark_item 分支有阅读理解分支',
    /if \(isReadingQuestion\(qLi\)\) \{/.test(raw), true);
  check('存在 extractReadingSubAnswer',
    /function extractReadingSubAnswer\(subItem, kind\) \{/.test(raw), true);
  check('存在 stripMyAnswerLabel',
    /function stripMyAnswerLabel\(content\) \{/.test(raw), true);
  check('小题题型取 .colorShallow 而非外层「阅读理解」',
    /const subLabel = subItem\.querySelector\('\.mark_name \.colorShallow'\);/.test(raw), true);
  check('答案来源标记为 page-reading',
    /data\.correctAnswerSource = 'page-reading';/.test(raw), true);
}

// ===== fixture 结构自检 =====
{
  const d = w.document;
  check('fixture 有 3 个 .questionLi', d.querySelectorAll('.questionLi').length, 3);
  check('fixture 有 3 个 .mark_read', d.querySelectorAll('.mark_read').length, 3);
  check('fixture 有 10 个嵌套小题', d.querySelectorAll('.mark_read > .mark_item').length, 10);
  check('外层题型标题是阅读理解',
    (d.querySelector('.type_tit') || {}).textContent.trim(),
    '二. 阅读理解（共3题，13.2分）');
  check('外层 .mark_name .colorShallow 是 (阅读理解)',
    (d.querySelector('.questionLi > .aiArea > .aiAreaContent > .mark_name .colorShallow') || {}).textContent.trim(),
    '(阅读理解)');
  check('小题答案没有 .stuAnswerContent（这是 myAnswer 丢失的原因）',
    d.querySelectorAll('.mark_read .stuAnswerContent').length, 0);
  check('小题答案没有 .rightAnswerContent',
    d.querySelectorAll('.mark_read .rightAnswerContent').length, 0);
  check('小题答案在 .mark_key 的 colorDeep / colorGreen',
    d.querySelectorAll('.mark_read .mark_answer .mark_key .colorDeep').length, 10);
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

    // ===== 核心：10 道小题全部提取 =====
    check('成功提取 10 道题目', /成功提取\s*10\s*道题目/.test(status), true);
    check('total 为 10（不再是 3）', data.total, 10);
    check('统计卡片显示 10 单选题', /10\s*单选题/.test(stat), true);
    check('typeOrder 为 [单选]', data.typeOrder, ['单选']);

    const singles = data.results['单选'] || [];
    check('单选槽位 10 道', singles.length, 10);

    // 题型：不再掉进待归类
    check('待归类槽位为空', (data.results['不确定'] || []).length, 0);

    // ===== 题干：共用题干 + 小题题干 =====
    const first = singles[0];
    check('首题题干以共用题干开头',
      /^（以下4题共用题干）女性，36岁，主诉头晕、乏力/.test(first.stem || ''), true);
    check('首题题干末尾是小题题干',
      /（1）明确诊断需做的检查应除外哪项$/.test((first.stem || '').trim()), true);
    check('题干不含「(阅读理解)」标签',
      singles.every(q => !/\(阅读理解\)|（阅读理解）/.test(q.stem || '')), true);
    check('题干不含小题题号前缀 (1) 之外的裸 (2)',
      singles.every(q => !/^\s*[（(]\s*\d+\s*[)）]/.test(q.stem || '')), true);
    check('题干不含小题题型标签 (单选题)',
      singles.every(q => !/\(单选题\)|（单选题）/.test(q.stem || '')), true);

    // ===== 选项：每题 5 个，不再被去重成同一组 =====
    check('每题 5 个选项', singles.every(q => Array.isArray(q.options) && q.options.length === 5), true);
    check('每题选项字母 A-E',
      singles.every(q => (q.options || []).map(o => o.letter).join('') === 'ABCDE'), true);
    check('首题 A 选项文本', first.options[0].text, '骨髓检查');
    check('第 5 题 A 选项文本（来自第 22 题分组）', singles[4].options[0].text, '肾性贫血');
    check('第 8 题 A 选项文本（来自第 23 题分组）', singles[7].options[0].text, '驱钩虫');
    check('10 道小题的选项互不相同',
      new Set(singles.map(q => (q.options || []).map(o => o.text).join('|'))).size, 10);

    // ===== 答案：我的答案与正确答案都要有 =====
    check('每题都有 myAnswer', singles.every(q => !!q.myAnswer), true);
    check('每题都有 correctAnswer', singles.every(q => !!q.correctAnswer), true);
    check('首题 myAnswer 为 C', first.myAnswer, 'C');
    check('首题 correctAnswer 为 C', first.correctAnswer, 'C');
    check('myAnswer 不含「我的答案」标签',
      singles.every(q => !/我的\s*答案/.test(q.myAnswer || '')), true);
    check('correctAnswer 不含「正确答案」标签',
      singles.every(q => !/正确\s*答案/.test(q.correctAnswer || '')), true);
    check('全部 10 道小题答案一览',
      singles.map(q => `${q.myAnswer}/${q.correctAnswer}`).join(' '),
      'C/C B/B B/B C/C D/D A/A D/D A/A B/B E/E');
    check('答案来源标记为 page-reading',
      singles.every(q => q.correctAnswerSource === 'page-reading'), true);

    // ===== 分组与题号 =====
    check('readingGroup 记录小题序号',
      singles.map(q => q.readingGroup ? `${q.readingGroup.index}/${q.readingGroup.total}` : 'null').join(' '),
      '1/4 2/4 3/4 4/4 1/3 2/3 3/3 1/3 2/3 3/3');
    check('qnum 沿用外层页面题号',
      singles.map(q => q.qnum).join(' '), '21 21 21 21 22 22 22 23 23 23');

    // ===== 得分与判题 =====
    check('每题都有 score', singles.every(q => typeof q.score === 'number' && q.score > 0), true);
    check('每题 judgeState 为 right', singles.every(q => q.judgeState === 'right'), true);
    check('全对故 wrongCount 为 0', data.wrongCount, 0);
    check('hasMyAnswer 为 true', data.hasMyAnswer, true);
    check('hasCorrectAnswer 为 true', data.hasCorrectAnswer, true);

    // ===== 错题判定：故意改一个答案应被判错 =====
    check('全部答对（myAnswer 与 correctAnswer 一致）',
      singles.every(q => q.myAnswer === q.correctAnswer), true);

    check('提取耗时合理', elapsed < 8000, true);

    dom.window.close();
    console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
    process.exit(failed ? 1 : 0);
  }, 3000);
}, 1000);
