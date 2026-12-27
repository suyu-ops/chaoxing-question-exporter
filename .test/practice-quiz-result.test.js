// 回归：移动端随堂练习答题结果页。
// Edge 中实际页面位于 frame_content-hd iframe，题目使用
// .question-item / .question-name / .html-content-box / .answer-list 结构。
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

function makeQuestion(number, type, stem, myAnswer, correctAnswer, options = []) {
  const optionHtml = options.length
    ? `<ul class="answer-list">${options.map(option => `<li>${option}</li>`).join('')}</ul>`
    : '';
  return `<div class="question-item${type === '单选题' ? '' : ' short-answer'}">
    <p class="question-name"><span>${number}.</span> <span class="grey-text">[${type}]</span>
      <span class="html-content-box">${stem}</span></p>
    ${optionHtml}
    <div class="person-answer"><span>我的答案：</span><span>${myAnswer}</span>
      <span>正确答案：</span><span>${correctAnswer}</span></div>
  </div>`;
}

const questions = [];
for (let i = 1; i <= 6; i++) {
  const answer = String.fromCharCode(65 + ((i - 1) % 4));
  questions.push(makeQuestion(i, '单选题', `单选题干 ${i}`, answer, answer, [
    'A. 选项甲', 'B. 选项乙', 'C. 选项丙', 'D. 选项丁'
  ]));
}
for (let i = 7; i <= 12; i++) {
  questions.push(makeQuestion(i, '简答题', `简答题干 ${i}`, `我的作答 ${i}`, `标准作答 ${i}`));
}
for (let i = 13; i <= 15; i++) {
  const stem = i === 13 ? `计算题干 ${i}<img src="https://example.test/formula.png" alt="公式">` : `计算题干 ${i}`;
  questions.push(makeQuestion(i, '计算题', stem, `计算过程 ${i}`, `计算结果 ${i}`));
}

const dom = new JSDOM(`<!doctype html><html><body><iframe name="frame_content-hd" src="/page/active/stuActiveList?activeId=test"></iframe></body></html>`, {
  url: 'https://mobilelearn.chaoxing.com/mycourse/studentstudy?courseId=test',
  pretendToBeVisual: true,
  runScripts: 'outside-only'
});
const w = dom.window;
const contentFrame = w.document.querySelector('iframe[name="frame_content-hd"]');
contentFrame.contentDocument.open();
contentFrame.contentDocument.write(`<!doctype html><html><body><div class="question-box">${questions.join('')}</div></body></html>`);
contentFrame.contentDocument.close();
let instrumentedSource = src.replace(
  'recalculateExtractedMeta(extractedData);',
  'window.__extractedData = extractedData;\n        recalculateExtractedMeta(extractedData);'
);
instrumentedSource = instrumentedSource.replace(
  '  function extract(options) {',
  "  window.__testExtractFromIframesRecursive = root => {\n" +
  "    const result = extractFromIframesRecursive(root);\n" +
  "    if (result) result.total = Object.values(result.results).reduce((sum, items) => sum + items.length, 0);\n" +
  "    return result;\n" +
  "  };\n  function extract(options) {"
);
function installScript() {
  w.GM_getValue = () => undefined;
  w.GM_setValue = () => {};
  w.GM_xmlhttpRequest = () => {};
  w.GM_getResourceText = () => '';
  w.docx = {};
  w.fetch = () => Promise.reject(new Error('network disabled in test'));
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.eval(instrumentedSource.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {'));
}
let evalError = null;
try { installScript(); }
catch (error) { evalError = error; }
check('脚本加载不抛错', evalError && evalError.message, null);

const hasQuestionContainerSelector = /const XXT_QUESTION_CONTAINER_SELECTOR\s*=\s*'[^']*\.question-item/.test(src);
check('iframe 轻量探针覆盖随堂练习题目容器', hasQuestionContainerSelector, true);
const hasActiveQuizFrameHint = /const QUESTION_IFRAME_HINT\s*=\s*\/[^;]*(?:stuActiveList|quizStudentQuestion)/.test(src);
check('外层活动 iframe 可进入 iframe 提取流程', hasActiveQuizFrameHint, true);
const sameOriginFrameSelector = /doc\.querySelector\('\.questionLi,[^']*\.question-item/.test(src);
check('同源题目 iframe 识别随堂练习容器', sameOriginFrameSelector, true);
check('测试题目实际位于外层 iframe，父页不直接含题目',
  [w.document.querySelectorAll('.question-item').length, contentFrame.contentDocument.querySelectorAll('.question-item').length],
  [0, 15]);

setTimeout(() => {
  const button = w.document.querySelector('#xxt-btnExtract');
  check('提取面板已创建', !!button, true);
  if (!button) {
    dom.window.close();
    process.exit(1);
  }
  const data = w.__testExtractFromIframesRecursive(w.document);
  check('父页递归进入练习 iframe 提取题目', !!data, true);
    check('随堂练习成功提取', !!data, true);
    if (data) {
      check('共提取 15 题', data.total, 15);
      check('题号按页面顺序保留', [
        ...(data.results['单选'] || []),
        ...(data.results['简答'] || [])
      ].map(item => item.qnum), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
      check('6 道单选题各有 4 个选项',
        (data.results['单选'] || []).map(item => item.options.length), [4, 4, 4, 4, 4, 4]);
      check('首题 A-D 选项文字完整',
        (data.results['单选'] || [])[0]?.options.map(option => `${option.letter}. ${option.text}`),
        ['A. 选项甲', 'B. 选项乙', 'C. 选项丙', 'D. 选项丁']);
      check('单选答案读取正确', (data.results['单选'] || []).map(item => [item.myAnswer, item.correctAnswer]),
        [['A', 'A'], ['B', 'B'], ['C', 'C'], ['D', 'D'], ['A', 'A'], ['B', 'B']]);
      check('6 道简答题分类与答案读取正确',
        (data.results['简答'] || []).filter(item => item.qnum >= 7 && item.qnum <= 12)
          .map(item => [item.qnum, item.myAnswer, item.correctAnswer]),
        Array.from({ length: 6 }, (_, index) => [index + 7, `我的作答 ${index + 7}`, `标准作答 ${index + 7}`]));
      check('3 道计算题归入简答题并保留答案',
        (data.results['简答'] || []).filter(item => item.qnum >= 13)
          .map(item => [item.qnum, item.myAnswer, item.correctAnswer]),
        Array.from({ length: 3 }, (_, index) => [index + 13, `计算过程 ${index + 13}`, `计算结果 ${index + 13}`]));
      check('计算题公式图片保留为富文本内容',
        (data.results['简答'] || []).find(item => item.qnum === 13)?.stemContent.some(part => part.type === 'image'), true);
    }

  dom.window.close();
  console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
  process.exit(failed ? 1 : 0);
}, 700);
