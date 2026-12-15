// 配比选择题真实数据回归测试。
//
// 数据来源：药物化学-2026年秋季学期 / 练习题2（workId 58957729）真实页面，
// 4 个配比块的结构化数据存在 fixtures/matching-live.json。
// 真实层级：外层 .mark_item > h2.type_tit + 4 × .questionLi，
// 每个 .questionLi 内部嵌一个 .mark_item（共用答案 + 小题 + 答案）。
//
// 这个用例比 matching-question.test.js 更严格：断言逐小题题干与答案
// 必须与页面完全一致，且半对（marking_bandui）块不产生错题。
const { JSDOM } = require('jsdom');
const fs = require('fs');

const live = JSON.parse(fs.readFileSync('.test/fixtures/matching-live.json', 'utf8'));

// 用栈式构建避免手工数闭合标签
function el(tag, cls, inner, attrs = '') {
  return `<${tag} class="${cls}"${attrs ? ' ' + attrs : ''}>${inner}</${tag}>`;
}

function blockHtml(b) {
  const no = b.title.split('.')[0];
  const sharedList = el('ul', 'mark_letter workTextWrap qtDetail',
    b.shared.map(s => el('li', '', s)).join(''));
  const subList = el('div', 'B_stem workTextWrap qtDetail',
    b.subs.map(s => el('div', 'order_answer', s)).join(''));
  const myDd = el('dd', 'colorDeep',
    el('i', 'fontWeight', '我的答案：')
    + el('p', 'B_daan stuAnswerContent', b.my.map(s => el('span', '', s)).join(' ')));
  const corDd = el('dd', 'colorGreen',
    el('i', 'fontWeight', '正确答案：')
    + el('p', 'B_daan rightAnswerContent', b.correct.map(s => el('span', '', s)).join(' ')));
  const sortDl = el('dl', 'mark_sort colorDeep', myDd + corDd);
  const markKey = el('div', 'mark_key clearfix', sortDl);
  const judge = el('div', 'mark_judge_name', el('span', b.icon, ''));
  const score = el('div', 'mark_score',
    el('div', 'fl', judge)
    + el('div', 'totalScore fr',
      el('i', 'custom-style', b.score.replace('分', '')) + '分'));
  const markAnswer = el('div', 'mark_answer', markKey + score);
  const inner = el('div', 'marBom60',
    el('p', 'B-info qtDetail', '(1)-(5) 题共用备选答案：')
    + sharedList + subList + markAnswer);
  const innerMarkItem = el('div', 'mark_item', inner);
  const h3 = el('h3', 'mark_name colorDeep',
    `${no}. ` + el('span', 'colorShallow', '(配比选择题)')
    + el('span', 'qtContent workTextWrap', '【配比选择题】'));
  const aiAreaContent = el('div', 'aiAreaContent',
    h3 + innerMarkItem + el('a', 'aiAssistant', '', 'href="javascript:;"'));
  const aiArea = el('div', 'aiArea', aiAreaContent);
  return el('div', 'marBom60 questionLi singleQuesId', aiArea, `id="${b.id}"`);
}

const outer = el('div', 'mark_item',
  el('h2', 'type_tit', '三. 配比选择题（共4题，2.8分）')
  + live.blocks.map(blockHtml).join('\n'));

const dom = new JSDOM('<!doctype html><html><body>' + outer + '</body></html>', {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
  pretendToBeVisual: true, runScripts: 'outside-only'
});
const w = dom.window;
const d = w.document;

// 先自检 DOM 结构，避免再被生成器 bug 误导
const outerEl = d.querySelector('.mark_item');
const qLiCount = outerEl ? outerEl.querySelectorAll('.questionLi').length : 0;
const orderCount = outerEl ? outerEl.querySelectorAll('.order_answer').length : 0;
if (qLiCount !== 4 || orderCount !== 20) {
  console.log(`✗ fixture 结构自检失败: questionLi=${qLiCount} order_answer=${orderCount}（期望 4 / 20）`);
  dom.window.close();
  process.exit(1);
}
console.log('✓ fixture 结构自检: 外层含 4 个 questionLi / 20 个 order_answer');

w.GM_getValue = () => undefined; w.GM_setValue = () => {}; w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => ''; w.docx = {};
w.fetch = () => Promise.reject(new Error('x'));
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

const src = fs.readFileSync('学习通题目导出.user.js', 'utf8');
w.eval(src.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {'));

let bad = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    bad++;
    console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`);
  } else console.log(`✓ ${label}`);
}

setTimeout(() => {
  w.document.querySelector('#xxt-btnExtract').click();
  setTimeout(() => {
    w.document.querySelector('#xxt-btnEdit').click();
    setTimeout(() => {
      const cards = Array.from(w.document.querySelectorAll('.xxt-editor-card'));
      const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
      console.log('status: ' + status);

      const got = cards.map(c => ({
        type: c.dataset.qtype,
        stem: ((c.querySelector('.xxt-editor-stem') || {}).value || '').trim(),
        answer: ((c.querySelector('.xxt-editor-answer') || {}).value || '').trim(),
        opts: Array.from(c.querySelectorAll('.xxt-editor-option')).map(r =>
          ((r.querySelector('.xxt-editor-letter') || {}).textContent || '').replace('.', '').trim()
            + ((r.querySelector('textarea') || {}).value || '').trim()),
        // 复合题：整块只渲染一张卡片，小题在 .xxt-editor-subs 里逐行展示。
        subs: Array.from(c.querySelectorAll('.xxt-editor-sub')).map(row => {
          const text = row.textContent || '';
          const [body, ...rest] = text.split('\uFF5C');
          const labelMatch = body.match(/^\s*(\(\d+\))/);
          const label = labelMatch ? labelMatch[1] : '';
          const stemText = label ? body.slice(label.length).trim() : body.trim();
          const answerPart = rest.join('｜');
          const answer = (answerPart.match(/答案：(\S+)\s*$/) || [])[1] || '';
          return { label, stem: stemText, answer };
        })
      }));

      const flattened = got.flatMap(c => c.subs);

      const expectedAnswers = live.blocks.flatMap(b =>
        b.correct.map(c => c.replace(/[()（）]/g, '').replace(/^\d+/, '')));
      const expectedStems = live.blocks.flatMap(b =>
        b.subs.map(s => s.replace(/^\(\d+\)\s*/, '').replace(/^【[^】]+】\s*/, '').trim()));

      // 官方口径：4 块配比各算 1 题，不再拆成 20 道题。
      check('整块只算 1 题（4 块 = 4 张卡片）', got.length, 4);
      check('全部归待归类', got.every(c => c.type === '不确定'), true);
      check('块内小题总数 20（4 块 × 5 小题）', flattened.length, 20);
      check('每块 5 个小题', got.every(c => c.subs.length === 5), true);
      check('逐小题题干与页面一致', flattened.map(c => c.stem), expectedStems);
      check('逐小题正确答案与页面一致', flattened.map(c => c.answer), expectedAnswers);
      check('小题标签 (1)~(5)', flattened.slice(0, 5).map(c => c.label),
        ['(1)', '(2)', '(3)', '(4)', '(5)']);
      check('每块带 5 个共用选项', got.every(c => c.opts.length === 5), true);
      check('小题题干无 (n) 前缀', flattened.every(c => !/^[（(]\d+[)）]/.test(c.stem)), true);
      check('小题题干无【单选题】标签', flattened.every(c => !/【单选题】/.test(c.stem)), true);

      const wrongCount = Number((status.match(/含\s*(\d+)\s*道错题/) || [])[1] || 0);
      check('配比块不产生错题（半对/全对均不算错）', wrongCount, 0);

      console.log('\n--- 小题明细 ---');
      flattened.forEach((c, i) => console.log(`[${i + 1}] ${c.label} ${c.stem.slice(0, 40)}  ans=${c.answer}`));

      dom.window.close();
      console.log(bad ? `\n${bad} 项失败` : '\n全部通过');
      process.exit(bad ? 1 : 0);
    }, 600);
  }, 1500);
}, 800);
