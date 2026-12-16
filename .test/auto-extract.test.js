// 回归：识别到题目自动提取（默认开启）。
//
// 用户需求：「识别到题目就自动提取而不是手动点提取」。
//
// 实现：
//   - 新增设置项 autoExtract（默认 true）+ 设置面板开关「识别到题目自动提取」
//   - click 处理器抽成 runPanelExtraction(auto)，auto=true 时失败静默放弃
//   - 四个触发源：iframe 回传新题目（顶层 message 监听器）、顶层 DOM 变化
//     （MutationObserver）、导航重置后、面板创建后的延时探测（800/2000/4000ms）
//   - 守卫：开关关闭 / 批量提取中 / 正在提取 / 已有结果 → 不重复提取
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

// ============ 1. 源码静态断言 ============
console.log('--- 源码结构 ---');
check('DEFAULT_SETTINGS 有 autoExtract 且默认开启', /autoExtract: true,/.test(src), true);
check('loadSettings 读取 autoExtract',
  /autoExtract: saved\.autoExtract !== undefined \? saved\.autoExtract !== false : DEFAULT_SETTINGS\.autoExtract,/.test(src), true);
check('设置面板有开关',
  /<input type="checkbox" id="xxt-chkAutoExtract">/.test(src), true);
check('开关绑定 change',
  /chkAutoExtract\.addEventListener\('change', \(\) => \{/.test(src), true);
check('关闭开关时不再调度', /if \(chkAutoExtract\.checked\) scheduleAutoExtract\(600\);/.test(src), true);

console.log('--- 提取逻辑 ---');
check('click 处理器抽成 runPanelExtraction',
  /const runPanelExtraction = async \(auto = false\) => \{/.test(src), true);
check('按钮绑定走 runPanelExtraction(false)',
  /els\.btnExtract\.addEventListener\('click', \(\) => \{ runPanelExtraction\(false\); \}\);/.test(src), true);
check('auto 时按钮文案区分', /auto \? '自动识别中\.\.\.' : '提取中\.\.\.'/.test(src), true);
check('auto 时未识别到题目静默放弃',
  /\} else if \(auto\) \{[\s\S]{0,200}不该弹错误提示打扰用户/.test(src), true);
check('auto 时 total===0 静默放弃',
  /if \(total === 0\) \{\s*\n\s*\/\/ 自动提取时题目还没渲染完是正常中间态/.test(src), true);
check('auto 时 catch 不弹错误',
  /if \(!auto\) showStatus\(els, `提取失败：/.test(src), true);

console.log('--- 触发源与守卫 ---');
check('message 监听器通知调度',
  /if \(typeof window\.__xxt_schedule_auto_extract === 'function'\) \{/.test(src), true);
check('调度入口初始为 null', /window\.__xxt_schedule_auto_extract = null;/.test(src), true);
check('守卫含开关', /if \(currentSettings\.autoExtract === false\) return false;/.test(src), true);
check('守卫含批量提取', /if \(batchExtractionRun && batchExtractionRun\.running\) return false;/.test(src), true);
check('守卫含正在提取', /if \(autoExtractRunning\) return false;/.test(src), true);
check('守卫含已有结果', /if \(extractedData && hasQuestions\(extractedData\)\) return false;/.test(src), true);
check('去抖', /if \(autoExtractTimer\) clearTimeout\(autoExtractTimer\);/.test(src), true);
check('MutationObserver 探测', /const autoExtractObserver = new MutationObserver\(/.test(src), true);
check('延时探测三次', /\[800, 2000, 4000\]\.forEach\(delay => scheduleAutoExtract\(delay\)\);/.test(src), true);
check('导航重置后重新允许提取',
  /const resetExtractedViewWithAuto = \(\) => \{\s*\n\s*resetExtractedView\(\);\s*\n\s*autoExtractRetryCount = 0;/.test(src), true);
check('后台标签页推迟自动提取', /if \(document\.hidden\) \{\s*\n\s*autoExtractDeferredOnVisible = true;/.test(src), true);
check('回到前台补一次',
  /document\.addEventListener\('visibilitychange', \(\) => \{\s*\n\s*if \(document\.hidden\) return;/.test(src), true);
check('已移除死变量 autoExtractLastSignature', /autoExtractLastSignature/.test(src), false);

// ============ 2. 行为验证：不点按钮自动提取 ============
const fixturePath = path.join(__dirname, 'fixtures', 'work-preview.html');
if (!fs.existsSync(fixturePath)) { console.log('✗ 缺少 fixtures/work-preview.html'); process.exit(1); }

const dom = new JSDOM(fs.readFileSync(fixturePath, 'utf8'), {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
  pretendToBeVisual: true, runScripts: 'outside-only'
});
const w = dom.window;
Array.from(w.document.querySelectorAll(
  '#xxt-panel, #xxt-settings-modal, #xxt-history-modal, #xxt-editor-modal, '
  + '#xxt-bank-modal, #xxt-save-bank-modal, #xxt-batch-modal, #xxt-preview-modal, '
  + '#xxt-batch-progress-card, [class*="xxt-"]'
)).forEach(e => e.remove());
Array.from(w.document.querySelectorAll('style')).forEach(st => {
  if (/xxt-/.test(st.textContent || '')) st.remove();
});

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
  console.log('--- 行为验证：不点按钮 ---');
  const status = ((w.document.querySelector('#xxt-status') || {}).textContent || '').trim();
  const stat = ((w.document.querySelector('#xxt-stat') || {}).textContent || '').replace(/\s+/g, ' ').trim();
  const btn = (w.document.querySelector('#xxt-btnExtract') || {}).textContent;
  console.log(`status: ${status}`);
  console.log(`stat  : ${stat}`);

  check('未点按钮也提取到题目', !!w.__extractedData, true);
  check('status 显示成功提取', /成功提取\s*25\s*道题目/.test(status), true);
  check('统计显示 25 单选题', /25\s*单选题/.test(stat), true);
  check('按钮文案变为「重新提取」', btn, '重新提取');
  check('total 为 25', w.__extractedData && w.__extractedData.total, 25);

  dom.window.close();
  console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
  process.exit(failed ? 1 : 0);
}, 6000);
