// 配比选择题（B 型题）回归测试。
//
// 实测来源：药物化学-2026年秋季学期 / 练习题2（workId 58957729）。
// 页面结构：一整块「配比选择题」含「共用备选答案」+ 5 个小题，
// 小题在 .B_stem > .order_answer，答案在 dl.mark_sort 的 dd 里。
//
// 旧实现的三个问题：
//   1. 「配比选择题」含宽泛的「选择」→ 被误归单选
//   2. extractChoiceOptions 只抓 .mark_letter → 共用备选答案被当本题选项
//   3. 5 个小题完全丢失 → 4 块配比题只导出 4 条无意义的「【配比选择题】」
//   4. 判题图标 marking_bandui（半对）被当成错题
//
// fixture 由真实页面 DOM 裁剪而来。
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

let failed = 0;
function brief(v) {
  const t = JSON.stringify(v);
  return t === undefined ? String(v) : (t.length > 200 ? t.slice(0, 200) + '…' : t);
}
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${brief(expected)}\n   实际: ${brief(actual)}`);
  } else console.log(`✓ ${label}`);
}

const fixturePath = path.join(__dirname, 'fixtures', 'matching.html');
if (!fs.existsSync(fixturePath)) {
  console.log('✗ 缺少 fixtures/matching.html');
  process.exit(1);
}
const html = fs.readFileSync(fixturePath, 'utf8');

const dom = new JSDOM('<!doctype html><html><body>' + html + '</body></html>', {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
  pretendToBeVisual: true,
  runScripts: 'outside-only'
});
const w = dom.window;
w.GM_getValue = () => undefined;
w.GM_setValue = () => {};
w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => '';
w.docx = {};
w.fetch = () => Promise.reject(new Error('no net'));
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const src = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');
let evalError = null;
try { w.eval(src.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {')); }
catch (e) { evalError = e; }
check('脚本加载不抛错', evalError ? evalError.message : null, null);

function readExtracted() {
  const stat = w.document.querySelector('#xxt-stat');
  const status = w.document.querySelector('#xxt-status');
  const cards = Array.from(w.document.querySelectorAll('.xxt-editor-card'));
  return {
    statText: stat ? stat.textContent.replace(/\s+/g, ' ').trim() : '',
    statusText: status ? status.textContent.replace(/\s+/g, ' ').trim() : '',
    cards: cards.map(card => ({
      type: card.dataset.qtype,
      stem: ((card.querySelector('.xxt-editor-stem') || {}).value || '').trim(),
      answer: ((card.querySelector('.xxt-editor-answer') || {}).value || '').trim(),
      options: Array.from(card.querySelectorAll('.xxt-editor-option')).map(row => ({
        letter: ((row.querySelector('.xxt-editor-letter') || {}).textContent || '').replace('.', '').trim(),
        text: ((row.querySelector('textarea') || {}).value || '').trim()
      }))
    }))
  };
}

setTimeout(() => {
  const btn = w.document.querySelector('#xxt-btnExtract');
  if (!btn) {
    console.log('✗ 面板未创建');
    dom.window.close();
    process.exit(1);
  }
  btn.click();

  setTimeout(() => {
    const editBtn = w.document.querySelector('#xxt-btnEdit');
    if (editBtn) editBtn.click();

    setTimeout(() => {
      const r = readExtracted();
      const matching = r.cards.filter(c => c.type === '不确定');
      const singles = r.cards.filter(c => c.type === '单选');

      // ===== 1. 题量：2 块配比各算 1 题（官方口径） + 2 道单选 = 4 题 =====
      // 旧实现把 5 个小题拆成 5 道题（总题量 12），用户反馈题量与学习通官方不一致。
      // 现在整块配比算 1 题，小题放在 card 的 .xxt-editor-subs 里展示。
      check('配比题整块算 1 题（2 块）', matching.length, 2);
      check('普通单选不受影响', singles.length, 2);
      check('总题量 4', r.cards.length, 4);

      // ===== 2. 不再误归单选 =====
      check('配比题不再被误归单选', singles.every(c => !/配比/.test(c.stem)), true);

      // ===== 3. 共用备选答案成为整题选项（小题也带同一组）=====
      check('第 1 题带 5 个共用选项', matching[0] ? matching[0].options.length : 0, 5);
      check('共用选项字母为 A-E', matching[0] ? matching[0].options.map(o => o.letter).join('') : '', 'ABCDE');
      check('共用选项内容正确', matching[0] ? matching[0].options[0].text : '', '地西泮');
      check('第 2 块共用选项不同', matching[1] ? matching[1].options[0].text : '', '阿司匹林');

      // ===== 4. 小题：整块 1 题，小题在 .xxt-editor-subs 里逐个列出 =====
      const subTexts = index => {
        const card = w.document.querySelectorAll('.xxt-editor-card')[index];
        const block = card && card.querySelector('.xxt-editor-subs');
        return block ? Array.from(block.querySelectorAll('.xxt-editor-sub')).map(r => r.textContent) : [];
      };
      const firstSubs = subTexts(0);
      check('第 1 块有 5 个小题', firstSubs.length, 5);
      check('小题头部标明题型与数量',
        (w.document.querySelectorAll('.xxt-editor-card')[0].querySelector('.xxt-editor-subs-head') || {}).textContent,
        '配比选择题 · 共 5 个小题');
      check('第 1 小题题干正确', /分子中含有苯并二氮䓬母核的是/.test(firstSubs[0] || ''), true);
      check('第 5 小题题干正确', /分子中含有哌啶环，具酸碱两性的是/.test(firstSubs[4] || ''), true);
      check('小题题干不带【单选题】标签', firstSubs.every(t => !/【单选题】/.test(t)), true);
      check('第 1 块逐小题答案 ABCDE',
        firstSubs.map(t => (t.match(/答案：(\S+)\s*$/) || [])[1] || '').join(''), 'ABCDE');

      // ===== 5. 半对（marking_bandui）不算错题 =====
      // fixture 里配比块 1 是 marking_bandui、块 2 是 marking_dui；
      // 单选块有 1 道 marking_cuo。
      const wrongCount = Number((r.statusText.match(/含\s*(\d+)\s*道错题/) || [])[1] || 0);
      check('半对块不计入错题（仅单选的 marking_cuo 算 1 道）', wrongCount, 1);

      // ===== 6. 回归：单选题干与答案正常 =====
      check('单选题干正确', singles[0] ? singles[0].stem : '', '新斯的明的作用机制是');
      check('单选答案正确', singles[0] ? singles[0].answer : '', 'B');

      dom.window.close();
      console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
      process.exit(failed ? 1 : 0);
    }, 600);
  }, 1500);
}, 800);
