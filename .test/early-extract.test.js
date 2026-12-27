// 回归：刚进页面立刻点「提取本页题目」。
//
// 用户反馈：进入作业详情页后立刻点提取，面板转 12 秒圈后提示
// 「题目仍在加载，暂未完成识别，请稍后点击"重新提取"」。
//
// 根因：点击提取时 `navigationPending`（距上次导航 < 6 秒）一律让
// extractFromRoot(document) 返回空结果，然后走 iframe 等待流程。但作业详情页
// 的题目在顶层 DOM、没有题目 iframe，等 12 秒必然超时。
//
// 修复：区分页面是否存在题目 iframe——
//   有题目 iframe（随堂练习/章节测验）→ 保留 6 秒保护，避免读到切换前的旧题；
//   无题目 iframe（作业详情/已批阅考试）→ 窗口期内也直接读顶层 DOM。
const { JSDOM } = require('jsdom');
const fs = require('fs');

function el(tag, cls, inner, attrs = '') {
  return `<${tag} class="${cls}"${attrs ? ' ' + attrs : ''}>${inner}</${tag}>`;
}

// 作业详情页：题目在顶层 DOM，无 iframe
function workDetailHtml() {
  const q = (n, stem, opts, my, cor) => {
    const lis = opts.map(o => el('li', '', o)).join('');
    const h3 = el('h3', 'mark_name colorDeep',
      `${n}. ` + el('span', 'colorShallow', '(单选题)')
      + el('span', 'qtContent workTextWrap', stem));
    const markKey = el('div', 'mark_key clearfix',
      el('span', 'colorDeep', '我的答案：' + el('span', 'stuAnswerContent', my))
      + el('span', 'colorGreen', '正确答案：' + el('span', 'rightAnswerContent', cor)));
    const content = el('div', 'aiAreaContent',
      h3 + el('ul', 'mark_letter colorDeep qtDetail', lis)
      + el('div', 'mark_answer', markKey));
    return el('div', 'marBom60 questionLi singleQuesId', el('div', 'aiArea', content), `id="q${n}"`);
  };
  return el('div', 'mark_table padTop60 ans-cc fontLabel',
    el('div', 'fanyaMarking_left whiteBg',
      el('div', 'fanyaMarking TiMu',
        el('div', 'mark_item',
          el('h2', 'type_tit', '一. 单选题（共2题，2.0分）')
          + q(1, '新斯的明的作用机制是',
              ['A. 直接激动M受体', 'B. 抑制胆碱酯酶', 'C. 直接激动N受体'],
              'B', 'B')
          + q(2, '常用作抗氧剂使用的维生素有',
              ['A. 维生素A', 'B. 维生素C', 'C. 维生素E'],
              'C', 'C')))));
}

// 随堂练习页：顶层无题目，题目在 iframe 里
function quizIframeHtml() {
  return el('div', 'fanyaMarking',
    el('iframe', '', '', 'id="frame_content" src="https://mooc1.chaoxing.com/mooc-ans/answerQuestion2?courseId=1"'));
}

function boot(bodyHtml) {
  const dom = new JSDOM('<!doctype html><html><body>' + bodyHtml + '</body></html>', {
    url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
    pretendToBeVisual: true, runScripts: 'outside-only'
  });
  const w = dom.window;
  w.GM_getValue = () => undefined; w.GM_setValue = () => {}; w.GM_xmlhttpRequest = () => {};
  w.GM_getResourceText = () => ''; w.docx = {};
  w.fetch = () => Promise.reject(new Error('x'));
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  const src = fs.readFileSync('学习通题目导出.user.js', 'utf8');
  w.eval(src.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {'));
  return dom;
}

let bad = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) { bad++; console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`); }
  else console.log(`✓ ${label}`);
}

// ============ 场景 1：作业详情页，刚进页面（导航窗口内）立刻点提取 ============
{
  const dom = boot(workDetailHtml());
  const w = dom.window;
  setTimeout(() => {
    // 模拟刚进页面：导航时间戳刚被刷新（6000ms 窗口内）
    w.__xxt_navigation_started_at = Date.now();
    w.document.querySelector('#xxt-btnExtract').click();

    setTimeout(() => {
      const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
      const stat = ((w.document.querySelector('#xxt-stat') || {}).textContent || '').replace(/\s+/g, ' ').trim();
      console.log('--- 场景1：作业详情页 + 导航窗口内点提取 ---');
      console.log('  status: ' + status);
      console.log('  stat  : ' + stat);

      check('窗口期内也能提取到题目（不再提示仍在加载）',
        /成功提取\s*2\s*道题目/.test(status), true);
      check('不再出现「题目仍在加载」提示', /题目仍在加载/.test(status), false);
      check('统计卡片显示 2 道单选', /2\s*单选题/.test(stat), true);
      check('按钮文案变为「重新提取」',
        (w.document.querySelector('#xxt-btnExtract') || {}).textContent, '重新提取');

      dom.window.close();
      runScenario2();
    }, 1200);
  }, 800);
}

// ============ 场景 2：随堂练习页（有题目 iframe），导航窗口内仍受保护 ============
function runScenario2() {
  const dom = boot(quizIframeHtml());
  const w = dom.window;
  setTimeout(() => {
    w.__xxt_navigation_started_at = Date.now();
    // 探测 pageHasQuestionIframe 的判定：源里有函数，这里用间接方式验证
    // —— 顶层无题目 + 有题目 iframe 时，不应立刻成功提取顶层残留
    const hasTopQuestions = w.document.querySelectorAll('.questionLi, .TiMu, .aiArea, .mark_item').length;
    console.log('--- 场景2：随堂练习页 + 导航窗口内点提取 ---');
    console.log('  顶层题目容器数: ' + hasTopQuestions);
    check('顶层确实没有题目容器', hasTopQuestions, 0);

    // 关键：iframe 的 src 含 answerQuestion → pageHasQuestionIframe 应为 true
    // 这里通过行为验证：点提取后应进入 iframe 等待（显示「页面正在加载」）
    // 而不是立即返回顶层空结果
    w.document.querySelector('#xxt-btnExtract').click();
    setTimeout(() => {
      const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
      console.log('  status: ' + status);
      check('有题目 iframe 时进入等待流程（保留 6 秒保护）',
        /页面正在加载|正在识别题目|题目仍在加载/.test(status), true);

      dom.window.close();
      runScenario3();
    }, 900);
  }, 800);
}

// ============ 场景 3：pageHasQuestionIframe 判定准确性 ============
function runScenario3() {
  const src = fs.readFileSync('学习通题目导出.user.js', 'utf8');
  console.log('--- 场景3：pageHasQuestionIframe 判定 ---');

  check('函数已定义', /function pageHasQuestionIframe\(\)/.test(src), true);
  check('同源 iframe 查题目容器',
    /doc\.querySelector\('\.questionLi, \.TiMu, \.aiArea, \.mark_item, \.u-questionItem, \.questionItem, \.question-item, \.Py-mian1'\)/.test(src), true);
  check('跨域 iframe 看 src 提示',
    /QUESTION_IFRAME_HINT\.test\(src\)/.test(src), true);
  check('src 提示词覆盖随堂练习与测验',
    src.includes('const QUESTION_IFRAME_HINT = /answerQuestion|quiz|mooc2\\/work|exam|test|page\\/active\\/stuActiveList/i;'), true);
  check('排除脚本自身 UI 的 iframe',
    /isXxtOwnUiElement\(iframe\)/.test(src), true);

  // 提取入口的接线
  check('窗口期 + 有题目 iframe 才跳过顶层提取',
    /\(navigationPending && hasQuestionIframe\)\s*\n?\s*\?\s*emptyExtractResult\(\)\s*\n?\s*:\s*extractFromRoot\(document\)/.test(src), true);
  check('不再无条件跳过顶层提取',
    /const topResult = navigationPending \? emptyExtractResult\(\) : extractFromRoot\(document\);/.test(src), false);

  console.log(bad ? `\n${bad} 项失败` : '\n全部通过');
  process.exit(bad ? 1 : 0);
}
