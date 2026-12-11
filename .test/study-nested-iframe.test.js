// 回归：学生学习页面的章节测验识别不到。
//
// 用户反馈：进入「逻辑学是什么」章节测验（任务点已完成，4 题），点
// 「提取本页题目」后提示「未在当前页面识别到题目，请确认已进入作业/测验页面后重试」。
//
// 页面真实层级（用户提供保存的 HTML 实测）：
//   studentstudy.html（顶层，URL: mycourse/studentstudy?chapterId=...）
//     └─ iframe#iframe        → knowledge/cards  （cards.html，标题「章节测验」）
//          └─ iframe          → ananas/modules/work/index.html
//               └─ iframe#frame_content → work/selectWorkQuestionYiPiYue（work.html）
//                    └─ .TiMu.newTiMu × 4  ← 题目在这里
//
// 根因：v1.11.7 加的「无题目 iframe 快速失败」在递归查找之前就 return 了。
// pageHasQuestionIframe() 靠 QUESTION_IFRAME_HINT 匹配 iframe 的 src，而这些
// iframe 的 src 是 cards.html / index.html / work.html，不命中关键词 → 判 false
// → 800ms 后直接提示失败，extractFromIframesRecursive 一次都没被调用。
//
// 修复：快速失败之前先递归查一遍嵌套 iframe。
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

const fix = name => path.join(__dirname, 'fixtures', name);
for (const f of ['study-work.html', 'study-index.html', 'study-cards.html']) {
  if (!fs.existsSync(fix(f))) { console.log(`✗ 缺少 fixtures/${f}`); process.exit(1); }
}
const workHtml = fs.readFileSync(fix('study-work.html'), 'utf8');
const indexHtml = fs.readFileSync(fix('study-index.html'), 'utf8');
const cardsHtml = fs.readFileSync(fix('study-cards.html'), 'utf8');

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', {
  url: 'https://mooc1.chaoxing.com/mycourse/studentstudy?chapterId=1071396047&courseId=257492839',
  pretendToBeVisual: true, runScripts: 'outside-only'
});
const w = dom.window;
const d = w.document;

function mkIframe(parent, id, srcdoc) {
  const f = d.createElement('iframe');
  f.id = id;
  parent.appendChild(f);
  const doc = f.contentDocument;
  doc.open(); doc.write(srcdoc); doc.close();
  return f;
}

// 按真实层级搭建 4 层 iframe
const f1 = mkIframe(d.getElementById('host'), 'iframe', cardsHtml);
const f2 = mkIframe(f1.contentDocument.body, 'inner1', indexHtml);
const f3 = mkIframe(f2.contentDocument.body, 'frame_content', workHtml);

// ===== fixture 结构自检 =====
check('顶层 1 个 iframe', d.querySelectorAll('iframe').length, 1);
check('L3(work) 有 4 个 .TiMu', f3.contentDocument.querySelectorAll('.TiMu').length, 4);
check('L3(work) 有 2 个 .newTestType', f3.contentDocument.querySelectorAll('.newTestType').length, 2);
check('L3(work) 顶层无题目容器（题目在第 4 层）', d.querySelectorAll('.TiMu, .questionLi, .mark_item').length, 0);

// ===== 源码静态断言 =====
const src = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');
check('快速失败前先递归查嵌套 iframe',
  /const nestedResult = extractFromIframesRecursive\(document\);\s*\n\s*if \(hasQuestions\(nestedResult\)\) \{\s*\n\s*extracted = nestedResult;/.test(src), true);
check('递归命中后不再走 iframe 等待',
  /if \(!extracted\) \{\s*\n\s*window\.__xxt_iframe_data = null;/.test(src), true);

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
  const btn = w.document.querySelector('#xxt-btnExtract');
  if (!btn) { console.log('✗ 面板未创建'); dom.window.close(); process.exit(1); }
  btn.click();

  setTimeout(() => {
    const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
    const stat = ((w.document.querySelector('#xxt-stat') || {}).textContent || '').replace(/\s+/g, ' ').trim();
    console.log(`status: ${status}`);
    console.log(`stat  : ${stat}`);

    const data = w.__extractedData;
    check('提取到题目', !!data, true);
    if (data) {
      check('成功提取 4 道题目', /成功提取\s*4\s*道题目/.test(status), true);
      check('不再提示「未在当前页面识别到题目」', /未在当前页面识别到题目/.test(status), false);
      check('统计显示 2 单选 2 判断', /2\s*单选题[\s\S]*2\s*判断题/.test(stat), true);
      check('total 为 4', data.total, 4);
      check('typeOrder 为 [单选, 判断]', data.typeOrder, ['单选', '判断']);

      const singles = data.results['单选'] || [];
      const judges = data.results['判断'] || [];
      check('单选 2 道', singles.length, 2);
      check('判断 2 道', judges.length, 2);

      check('首题题干正确', singles[0] && singles[0].stem, '逻辑主义的代表人物是()。');
      check('首题 4 个选项', singles[0] && (singles[0].options || []).length, 4);
      check('首题答案 D', singles[0] && singles[0].correctAnswer, 'D');
      check('判断题答案对', judges[0] && judges[0].correctAnswer, '对');
      check('题干已剥掉【单选题】标签', singles.every(q => !/【单选题】/.test(q.stem || '')), true);
      check('题干已剥掉【判断题】标签', judges.every(q => !/【判断题】/.test(q.stem || '')), true);
    }

    dom.window.close();
    console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
    process.exit(failed ? 1 : 0);
  }, 2500);
}, 1000);
