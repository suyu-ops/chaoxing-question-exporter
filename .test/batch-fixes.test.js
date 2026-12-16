// 前三批修复的回归测试：题型判定、去重可见性、面板 JSON 格式、AI 工具条、
// 导出清洗、解析提取、面板缩放、设置面板按钮冲突。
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

// ============ 1. B1 题型判定不喂题干全文 ============
{
  console.log('--- B1 题型判定 ---');
  check('正文源用括号匹配函数已定义', /function detectTypeFromBodyText\(text\)/.test(src), true);
  check('标签源函数已定义', /function detectTypeFromLabelText\(text\)/.test(src), true);
  check('resolveExtractType 走标签源', /return detectTypeFromLabelText\(text\) \|\| QUESTION_BANK_UNSURE;/.test(src), true);
  check('正文源只认括号包裹标签',
    /const matched = value\.match\(XXT_TYPE_LABEL_BRACKET_RE\);\s*\n\s*return matched \? detectTypeFromText\(matched\[0\]\) : null;/.test(src), true);
  check('mark_item 不再拿前 60 字符当标签源',
    /const sectionType = typeTit\s*\n?\s*\? resolveExtractType\(typeTit\.textContent \|\| ''\)\s*\n?\s*: QUESTION_BANK_UNSURE;/.test(src), true);
  // 只在提取路径里查：弹窗/列表 UI 也可能用 slice(0, 60) 做「仅显示前 N 条」，
  // 那是展示逻辑，与题型判定无关，不能算回归。
  const extractFromRootSrc = src.slice(
    src.indexOf('function extractFromRoot('),
    src.indexOf('function extractFromIframesRecursive(')
  );
  check('已移除 slice(0, 60) 兜底', /\.slice\(0, 60\)/.test(extractFromRootSrc), false);
  check('阅卷页标题走正文源',
    /resolveExtractType\(\s*\n?\s*`\$\{detectTypeFromBodyText\(titleText\) \|\| ''\} \$\{findQuestionTypeText\(questionEl, titleEl\)\}`\s*\n?\s*\)/.test(src), true);
  check('TiMu 题干走正文源', /detectTypeFromBodyText\(qtContent\.textContent \|\| ''\)/.test(src), true);
  check('questionLi 的 typeName 走标签源', /detectTypeFromText\(typeName\) \|\| ''/.test(src), true);
}

// ============ 2. B2 静默去重改为可见 ============
{
  console.log('--- B2 去重可见 ---');
  check('normalizeQuestionBank 有 dedupe 参数',
    /function normalizeQuestionBank\(bank, dedupe = true\)/.test(src), true);
  check('去重可关闭', /if \(!dedupe\) return true;/.test(src), true);
  check('merge 不再二次去重', /return \{ bank: normalizeQuestionBank\(target, false\), added, skipped, answersFilled, skippedDetails \};/.test(src), true);
  check('记录跳过详情', /const skippedDetails = \[\];/.test(src), true);
  check('缺题干的题也计数并记原因',
    /skipped\+\+;\s*\n\s*const rawStem = String/.test(src), true);
  check('重复题记原因', /题库中已有相同题目（题干与选项完全一致）/.test(src), true);
  check('界面展示跳过原因', /跳过原因：\$\{reasonLines\.join\('；'\)\}/.test(src), true);
  check('有跳过时用 warn 状态', /result\.skipped > 0 \? 'warn' : 'ok'/.test(src), true);
}

// ============ 3. A1 面板加 JSON 格式 ============
{
  console.log('--- A1 面板 JSON ---');
  check('面板单选含 json',
    /<label><input type="radio" name="xxt-fmt" value="json"> JSON<\/label>/.test(src), true);
  check('updateFilename 处理 json 扩展名',
    /fmt === 'json' \? '\.json'/.test(src), true);
  check('下载弹窗格式清单含 json',
    /\{ value: 'json', label: 'JSON 题库备份（\.json）'/.test(src), true);
}

// ============ 4. B3 AI 工具条去重 ============
{
  console.log('--- B3 AI 工具条 ---');
  check('renderEditor 清除旧 AI 工具条',
    /editorModal\.querySelectorAll\('#xxt-editor-selection-toolbar, #xxt-editor-ai-bar'\)\.forEach\(node => node\.remove\(\)\);/.test(src), true);
  check('不再只清勾选工具条',
    /const previousToolbar = editorModal\.querySelector\('#xxt-editor-selection-toolbar'\);\s*\n\s*if \(previousToolbar\) previousToolbar\.remove\(\);/.test(src), false);
}

// ============ 5. B4 导出 JSON 清洗 ============
{
  console.log('--- B4 导出清洗 ---');
  check('json 导出过 normalizeBankQuestion',
    /\.map\(question => normalizeBankQuestion\(question\)\)\s*\n?\s*\.filter\(Boolean\)/.test(src), true);
  check('typeOrder 按清洗后的结果过滤',
    /const cleanedTypeOrder = \(exportData\.typeOrder \|\| \[\]\)\s*\n?\s*\.filter\(type => Array\.isArray\(cleanedResults\[type\]\) && cleanedResults\[type\]\.length\);/.test(src), true);
  check('不再直接用 exportData.results',
    /results: exportData\.results\s*\n\s*\}\]/.test(src), false);
  check('normalizeBankQuestion 清空 myAnswer', /myAnswer: '', isWrong: false/.test(src), true);
}

// ============ 6. B5 解析提取 ============
{
  console.log('--- B5 解析提取 ---');
  check('extractExplanationContent 已定义', /function extractExplanationContent\(qRoot\)/.test(src), true);
  check('extractExplanation 已定义', /function extractExplanation\(qRoot\)/.test(src), true);
  check('解析选择器清单已定义', /const XXT_EXPLANATION_SELECTORS = \[/.test(src), true);
  check('标签锚点正则已定义', /const XXT_EXPLANATION_LABEL_RE = /.test(src), true);
  const injectCount = (src.match(/explanation: extractExplanation\(/g) || []).length;
  // 阅卷页 / 随堂练习 / 章节测验 / 作业详情 / 配比题 / 阅读理解 共 7 个分支，
  // 外加作业作答页的 4 个复合题型展开（阅读理解小题 / 完型填空 / 共用选项题 / 选词填空）。
  check('11 个提取分支都注入 explanation', injectCount, 11);
  check('标签回退截到下一个标签之前',
    /tail = tail\.split\(\/\(\?=\(\?:我的\\s\*答案\|正确\\s\*答案\|参考\\s\*答案\|本题得分\|得分\|分值\|知识点\|难易度\)/.test(src), true);
  check('难易度/知识点 不当作解析',
    src.includes('const XXT_NOT_EXPLANATION_RE = /^\\s*(?:难易度|知识点|得分|分值|本题得分)\\s*[：:]/;'), true);
  check('.qtAnalysis 优先级最高',
    /const XXT_EXPLANATION_SELECTORS = \[\s*\n\s*\/\/[\s\S]*?\n\s*'\.qtAnalysis'/.test(src), true);
}

// ============ 7. B6 解析不被当答案 ============
{
  console.log('--- B6 解析边界 ---');
  check('答案截取的终止边界含裸「解析」',
    src.includes('|解析|知识点|本题得分|得分|分值)\\s*(?:[：:]\\s*)?)/)[0];'), true);
  check('标签正则排除「答案解析」', /\(\?:正确\\s\*答案\|参考\\s\*答案\)\(\?!解析\)/.test(src), true);
}

// ============ 9. B7 设置面板按钮冲突 ============
{
  console.log('--- B7 设置面板 ---');
  check('主题按钮按 data-theme 限定',
    /const themeBtns = modal\.querySelectorAll\('\.xxt-theme-btn\[data-theme\]'\);/.test(src), true);
  check('不再用宽泛的 .xxt-theme-btn 选择器',
    /const themeBtns = modal\.querySelectorAll\('\.xxt-theme-btn'\);/.test(src), false);
}

// ============ 10. 行为验证：题型判定实际效果 ============
{
  console.log('--- 行为验证 ---');
  function el(tag, cls, inner, attrs = '') {
    return `<${tag} class="${cls}"${attrs ? ' ' + attrs : ''}>${inner}</${tag}>`;
  }
  const q = (n, typeTag, stem, opts, my, cor) => {
    const h3 = el('h3', 'mark_name colorDeep',
      `${n}. ` + el('span', 'colorShallow', `(${typeTag})`) + el('span', 'qtContent workTextWrap', stem));
    const markKey = el('div', 'mark_key clearfix',
      el('span', 'colorDeep', '我的答案：' + el('span', 'stuAnswerContent', my))
      + el('span', 'colorGreen', '正确答案：' + el('span', 'rightAnswerContent', cor)));
    const content = el('div', 'aiAreaContent',
      h3 + el('ul', 'mark_letter colorDeep qtDetail', opts.map(o => el('li', '', o)).join(''))
      + el('div', 'mark_answer', markKey));
    return el('div', 'marBom60 questionLi singleQuesId', el('div', 'aiArea', content), `id="q${n}"`);
  };
  // 真实页面结构：每个题型分区是独立的 .mark_item（外层再套 mark_table）
  const html = el('div', 'mark_table padTop60 ans-cc fontLabel',
    el('div', 'fanyaMarking_left whiteBg',
      el('div', 'fanyaMarking TiMu',
        el('div', 'mark_item', el('h2', 'type_tit', '一. 单选题（共1题，1.0分）')
          + q(1, '单选题', '关于静电场中电场强度的定义，下列说法正确的是( )',
              ['A. 选择正确的选项', 'B. 与试探电荷成正比', 'C. 与电荷量成反比', 'D. 单位是库仑/米'], 'B', 'B'))
        + el('div', 'mark_item', el('h2', 'type_tit', '二. 填空题（共1题，1.0分）')
          + q(2, '填空题', '主灯与辅灯的光比通常为__或__，目的是平衡画面光线。',
              [], '(1) 2:1 (2) 3:1', '(1) 2:1 (2) 3:1'))
        + el('div', 'mark_item', el('h2', 'type_tit', '三. 判断题（共1题，1.0分）')
          + q(3, '判断题', '硫巴比妥属长效类巴比妥药物。',
              ['A. 对', 'B. 错'], '对', '对')))));

  const dom = new JSDOM('<!doctype html><html><body>' + html + '</body></html>', {
    url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
    pretendToBeVisual: true, runScripts: 'outside-only'
  });
  const w = dom.window;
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
      const data = w.__extractedData;
      check('提取到题目', !!data, true);
      if (data) {
        check('typeOrder 为 [单选, 填空, 判断]', data.typeOrder, ['单选', '填空', '判断']);
        check('单选 1 道（题干含「选择」也不误判）', (data.results['单选'] || []).length, 1);
        check('填空 1 道', (data.results['填空'] || []).length, 1);
        check('判断 1 道', (data.results['判断'] || []).length, 1);
        check('待归类 0 道', (data.results['不确定'] || []).length, 0);
        check('总数 3', data.total, 3);
        const fill = (data.results['填空'] || [])[0];
        check('填空题干保留 __ 占位', fill && /__/.test(fill.stem || ''), true);
      }
      dom.window.close();
      console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
      process.exit(failed ? 1 : 0);
    }, 1500);
  }, 800);
}
