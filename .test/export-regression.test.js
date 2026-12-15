// 导出链路回归测试（用户反馈「导出的文档怪怪的」）。
//
// 实测来源：药物化学-练习题2 的两份导出文档。
//   文档 1（直接导出）：大题标题「一、二、六、四」跳号；配比小题无共用选项。
//   文档 2（题库导出）：20 道配比小题全部丢失。
//
// 修复点：
//   1. 大题标题按 typeOrder 实际出现顺序动态编号（原来写死 单选=一…待归类=六）
//   2. docx 生成按「有选项就输出选项」而非按题型，待归类题不再丢选项
//   3. 配比小题答案取页面正确答案，不被「我的答案顶替」逻辑污染
//   4. 题库导出带上待归类
//   5. typeOrder 不再被配比题内部嵌套 .mark_item 重复推入
//   6. 分区顺序：单选 → 待归类 → 判断
const { JSDOM } = require('jsdom');
const fs = require('fs');

const live = JSON.parse(fs.readFileSync('.test/fixtures/matching-live.json', 'utf8'));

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
  const markKey = el('div', 'mark_key clearfix', el('dl', 'mark_sort colorDeep', myDd + corDd));
  const judge = el('div', 'mark_judge_name', el('span', b.icon, ''));
  const score = el('div', 'mark_score',
    el('div', 'fl', judge)
    + el('div', 'totalScore fr', el('i', 'custom-style', b.score.replace('分', '')) + '分'));
  const inner = el('div', 'marBom60',
    el('p', 'B-info qtDetail', '(1)-(5) 题共用备选答案：') + sharedList + subList
    + el('div', 'mark_answer', markKey + score));
  const h3 = el('h3', 'mark_name colorDeep',
    `${no}. ` + el('span', 'colorShallow', '(配比选择题)')
    + el('span', 'qtContent workTextWrap', '【配比选择题】'));
  const content = el('div', 'aiAreaContent',
    h3 + el('div', 'mark_item', inner) + el('a', 'aiAssistant', '', 'href="javascript:;"'));
  return el('div', 'marBom60 questionLi singleQuesId', el('div', 'aiArea', content), `id="${b.id}"`);
}

function normalQ(n, stem, opts, my, cor, icon, score, typeLabel = '(单选题)') {
  const lis = opts.map(o => el('li', '', o)).join('');
  const h3 = el('h3', 'mark_name colorDeep',
    `${n}. ` + el('span', 'colorShallow', typeLabel)
    + el('span', 'qtContent workTextWrap', stem));
  const markKey = el('div', 'mark_key clearfix',
    el('span', 'colorDeep', '我的答案：' + el('span', 'stuAnswerContent', my))
    + el('span', 'colorGreen', '正确答案：' + el('span', 'rightAnswerContent', cor)));
  const judge = el('div', 'mark_judge_name', el('span', icon, ''));
  const sc = el('div', 'mark_score',
    el('div', 'fl', judge)
    + el('div', 'totalScore fr', el('i', 'custom-style', score) + '分'));
  const content = el('div', 'aiAreaContent',
    h3
    + el('ul', 'mark_letter colorDeep qtDetail', lis)
    + el('div', 'mark_answer', markKey + sc));
  return el('div', 'marBom60 questionLi singleQuesId', el('div', 'aiArea', content), `id="q${n}"`);
}

// 真实分区顺序：单选 → 配比 → 判断（跳过多选，验证编号仍连续）
const html = el('div', 'mark_table padTop60 ans-cc fontLabel',
  el('div', 'fanyaMarking_left whiteBg',
    el('div', 'fanyaMarking TiMu',
      el('div', 'mark_item',
        el('h2', 'type_tit', '一. 单选题（共2题，2.0分）')
        + normalQ(1, '新斯的明的作用机制是',
            ['A. 直接激动M受体', 'B. 抑制胆碱酯酶', 'C. 直接激动N受体', 'D. 阻断M受体', 'E. 阻断N受体'],
            'B', 'B', 'marking_dui', '1.0')
        + normalQ(2, '常用作抗氧剂使用的维生素有',
            ['A. 维生素A', 'B. 维生素C', 'C. 维生素E', 'D. 维生素D', 'E. 维生素K'],
            'C', 'C', 'marking_dui', '1.0'))
      + el('div', 'mark_item',
        el('h2', 'type_tit', '三. 配比选择题（共4题，2.8分）')
        + live.blocks.map(blockHtml).join('\n'))
      + el('div', 'mark_item',
        el('h2', 'type_tit', '四. 判断题（共1题，0.7分）')
        // 逐题题型取 .mark_name .colorShallow（优先级高于 type_tit），
        // 所以这里的标签必须写「(判断题)」，否则会被判成单选。
        + normalQ(99, '硫巴比妥属长效类巴比妥药物。', ['A. 对', 'B. 错'], '错', '错', 'marking_dui', '0.7', '(判断题)')))));

const dom = new JSDOM('<!doctype html><html><body>' + html + '</body></html>', {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
  pretendToBeVisual: true, runScripts: 'outside-only'
});
const w = dom.window;
w.GM_getValue = () => undefined; w.GM_setValue = () => {}; w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => ''; w.docx = {};
w.fetch = () => Promise.reject(new Error('x'));
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

let src = fs.readFileSync('学习通题目导出.user.js', 'utf8');

// 插桩 1：把 extractedData 挂到 window
const recalcNeedle = 'recalculateExtractedMeta(extractedData);';
if (!src.includes(recalcNeedle)) { console.log('✗ 未找到 recalculateExtractedMeta 插桩点'); process.exit(1); }
src = src.replace(recalcNeedle, 'window.__extractedData = extractedData;\n        ' + recalcNeedle);

// 插桩 2：IIFE 末尾导出待验证的纯函数
const tailNeedle = '})();';
const tailIdx = src.lastIndexOf(tailNeedle);
if (tailIdx < 0) { console.log('✗ 未找到 IIFE 结尾'); process.exit(1); }
src = src.slice(0, tailIdx)
  + '  window.__fn = { formatOutput, formatOutputMD, buildSectionHeaders };\n'
  + src.slice(tailIdx);

w.eval(src.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {'));

let bad = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) { bad++; console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`); }
  else console.log(`✓ ${label}`);
}

setTimeout(() => {
  w.document.querySelector('#xxt-btnExtract').click();
  setTimeout(() => {
    const data = w.__extractedData;
    const fn = w.__fn;
    if (!data || !fn) { console.log('✗ 未拿到 extractedData 或导出函数'); dom.window.close(); process.exit(1); }

    console.log('--- typeOrder ---');
    console.log('  ' + JSON.stringify(data.typeOrder));

    // 1. 分区顺序：单选 → 待归类 → 判断
    check('typeOrder 顺序为 单选/不确定/判断', data.typeOrder, ['单选', '不确定', '判断']);

    // 2. 动态编号：跳过多选时仍连续（一、二、三）
    const headers = fn.buildSectionHeaders(data.results, data.typeOrder);
    console.log('--- buildSectionHeaders ---');
    console.log('  ' + JSON.stringify(headers));
    check('大题标题按实际出现顺序编号', headers,
      { '单选': '一、单项选择题', '不确定': '二、待归类题', '判断': '三、判断题' });

    // 3. 配比题整块算 1 题（官方口径）：4 块 = 4 道，小题在 subQuestions 里
    const unsure = data.results['不确定'] || [];
    check('配比题 4 道（每块 1 题）', unsure.length, 4);
    check('每块 5 个小题', unsure.every(q => Array.isArray(q.subQuestions) && q.subQuestions.length === 5), true);
    check('每道配比题带 5 个共用选项',
      unsure.every(q => Array.isArray(q.options) && q.options.length === 5), true);
    check('共用选项内容正确（第 1 块 A=肾上腺素）',
      unsure[0] && unsure[0].options[0] && unsure[0].options[0].text, '肾上腺素');

    // 4. 答案取页面正确答案，不是我的答案（第 2 块 (2)：我的 C，正确 B）
    const subList2 = unsure.flatMap(q => q.subQuestions || []);
    const q2 = subList2.find(s => /丙二酰脲/.test(s.stem || ''));
    console.log('  第(2)小题: myAnswer=' + JSON.stringify(q2 && q2.myAnswer)
      + ' correctAnswer=' + JSON.stringify(q2 && q2.correctAnswer));
    check('配比小题答案取页面正确答案 B（不是我的答案 C）', q2 && q2.correctAnswer, 'B');

    // 5. TXT 导出
    const txt = fn.formatOutput(data.results, data.typeOrder, true, false);
    check('TXT 导出含共用选项 A. 肾上腺素', /A\.\s*肾上腺素/.test(txt), true);
    // 待归类槽共 4 道整题（配比）
    check('TXT 大题标题为 一/二/三 连续编号',
      ['一. 单选题（共2题）', '二. 待归类题（共4题）', '三. 判断题（共1题）'].every(h => txt.includes(h)), true);
    check('TXT 配比小题答案行是 B（正确答案）',
      /丙二酰脲[\s\S]{0,160}答案：B/.test(txt), true);
    check('TXT 配比整题只编一个题号，小题用 (n) 标签',
      /\(1\)\s/.test(txt) && /\(5\)\s/.test(txt), true);

    // 6. MD 导出
    const md = fn.formatOutputMD(data.results, data.typeOrder, true, false);
    check('MD 导出含共用选项', /A\. 肾上腺素/.test(md), true);
    check('MD 大题标题连续编号',
      /### 一、单选题/.test(md) && /### 二、待归类题/.test(md) && /### 三、判断题/.test(md), true);

    dom.window.close();
    console.log(bad ? `\n${bad} 项失败` : '\n全部通过');
    process.exit(bad ? 1 : 0);
  }, 1500);
}, 800);
