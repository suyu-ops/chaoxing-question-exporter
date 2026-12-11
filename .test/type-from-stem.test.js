// 回归：题干里的「选择/判断/填空」等词不能被当成题型。
//
// 用户反馈：500 题全部被识别成单选题。
// 根因：题型判定用「包含匹配」（detectTypeFromText），而多个调用点把整段题干
// 喂了进去——题干里「下列说法正确的是」「选择正确的选项」这类表述极常见，
// 被宽泛的「选择」命中 → 整页题目全变单选。
//
// 修复：区分两种来源
//   显式标签源（题型属性、.type_tit、.newZy_TItle、前兄弟分区标题）→ 包含匹配
//   正文源（题干、整题 textContent、块内前 60 字符）→ 只认括号包裹的标签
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

// ===== 1. 静态断言：正文源不再走包含匹配 =====
console.log('=== 静态断言 ===');
check('新增 detectTypeFromBodyText', /function detectTypeFromBodyText\(text\)/.test(src), true);
check('正文源只认括号包裹标签',
  /const matched = value\.match\(XXT_TYPE_LABEL_BRACKET_RE\);\s*\n\s*return matched \? detectTypeFromText\(matched\[0\]\) : null;/.test(src), true);
check('resolveExtractType 不再直接调 detectTypeFromText',
  /function resolveExtractType\(text\) \{\s*\n\s*return detectTypeFromLabelText\(text\) \|\| QUESTION_BANK_UNSURE;\s*\n\s*\}/.test(src), true);
check('findQuestionTypeText 正文回退改用括号匹配',
  /const ownLabel = ownText\.match\(XXT_TYPE_LABEL_BRACKET_RE\);/.test(src), true);
check('mark_item 无 type_tit 时不再拿前 60 字符当标签源',
  /: QUESTION_BANK_UNSURE;/.test(src)
  && !/\(markItem\.textContent \|\| ''\)\.slice\(0, 60\)/.test(src), true);
check('阅卷页不再把 titleText 整段喂进去',
  !/resolveExtractType\(`\$\{titleText\} \$\{findQuestionTypeText/.test(src), true);
check('TiMu 不再把 qtContent.textContent 整段喂进去',
  !/resolveExtractType\(`\$\{typeLabel \? typeLabel\.textContent : ''\} \$\{qtContent\.textContent/.test(src), true);

// ===== 2. 行为断言：真实题干不误判 =====
console.log('\n=== 行为断言（jsdom 提取）===');

function el(tag, cls, inner, attrs = '') {
  return `<${tag} class="${cls}"${attrs ? ' ' + attrs : ''}>${inner}</${tag}>`;
}

// 题干里含「选择」「判断」「填空」等词的题目，题型标签只以 (单选题) 形式出现
function questionLi(n, stem, typeTag, opts) {
  const lis = opts.map(o => el('li', '', o)).join('');
  const h3 = el('h3', 'mark_name colorDeep',
    `${n}. ` + el('span', 'colorShallow', `(${typeTag})`)
    + el('span', 'qtContent workTextWrap', stem));
  const content = el('div', 'aiAreaContent',
    h3 + el('ul', 'mark_letter colorDeep qtDetail', lis));
  return el('div', 'marBom60 questionLi singleQuesId', el('div', 'aiArea', content), `id="q${n}"`);
}

const html = el('div', 'mark_table padTop60 ans-cc fontLabel',
  el('div', 'fanyaMarking_left whiteBg',
    el('div', 'fanyaMarking TiMu',
      el('div', 'mark_item',
        el('h2', 'type_tit', '一. 单选题（共2题，2.0分）')
        + questionLi(1, '下列说法正确的是( )', '单选题',
            ['A. 电场强度与试探电荷成正比', 'B. 方向相同', 'C. 单位是库仑/米', 'D. 选择正确的选项'])
        + questionLi(2, '关于电场线的描述，下列选择中正确的是( )', '单选题',
            ['A. 起自正电荷', 'B. 互相平行', 'C. 不相交', 'D. 电势升高']))
      + el('div', 'mark_item',
        el('h2', 'type_tit', '二. 填空题（共1题，2.0分）')
        + questionLi(3, '主灯与辅灯的光比通常为__，目的是平衡画面光线。', '填空题',
            ['A. 2:1', 'B. 3:1']))
      + el('div', 'mark_item',
        el('h2', 'type_tit', '三. 判断题（共1题，2.0分）')
        + questionLi(4, '硫巴比妥属长效类巴比妥药物。', '判断题',
            ['A. 对', 'B. 错'])))));

const dom = new JSDOM('<!doctype html><html><body>' + html + '</body></html>', {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
  pretendToBeVisual: true, runScripts: 'outside-only'
});
const w = dom.window;
w.GM_getValue = () => undefined; w.GM_setValue = () => {}; w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => ''; w.docx = {};
w.fetch = () => Promise.reject(new Error('no net'));
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

let evalSrc = src.replace('recalculateExtractedMeta(extractedData);',
  'window.__extractedData = extractedData;\n        recalculateExtractedMeta(extractedData);');
let evalError = null;
try { w.eval(evalSrc.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {')); }
catch (e) { evalError = e; }
check('脚本加载不抛错', evalError ? evalError.message : null, null);

setTimeout(() => {
  const btn = w.document.querySelector('#xxt-btnExtract');
  if (!btn) {
    console.log('✗ 面板未创建');
    dom.window.close();
    process.exit(1);
  }
  btn.click();

  setTimeout(() => {
    const data = w.__extractedData;
    const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
    console.log('status: ' + status);

    check('提取到题目', !!data, true);
    if (!data) { dom.window.close(); process.exit(1); }

    // 关键：三个分区都正确识别，题干里的「选择」不再污染题型
    check('typeOrder 为 单选/填空/判断', data.typeOrder, ['单选', '填空', '判断']);
    check('单选 2 道', (data.results['单选'] || []).length, 2);
    check('填空 1 道', (data.results['填空'] || []).length, 1);
    check('判断 1 道', (data.results['判断'] || []).length, 1);
    check('总题数 4', data.total, 4);

    // 题干含「选择正确的选项」的那道题必须在单选槽位（它本来就是单选），
    // 而填空/判断题不能被题干里的词带跑
    const fill = (data.results['填空'] || [])[0];
    check('填空题留在填空槽位',
      fill && /主灯与辅灯/.test(fill.stem || ''), true);
    const judge = (data.results['判断'] || [])[0];
    check('判断题留在判断槽位',
      judge && /硫巴比妥/.test(judge.stem || ''), true);

    dom.window.close();
    console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
    process.exit(failed ? 1 : 0);
  }, 2000);
}, 1000);
