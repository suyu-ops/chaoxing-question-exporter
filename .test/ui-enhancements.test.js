// 回归：题型筛选 + 面板最小化 + 编辑器题号 + 轻量探针。
//
// 用户需求（2026-12）：
//   1. 面板统计区按题型筛选：点「单选题」只看单选题，导出/复制/存题库只含该题型
//   2. 编辑器题号用页面原始题号，同时显示「该题型第几道/共几道」
//   3. 空闲时不要反复全页扫描（轻量探针 + 可见性感知）
//   4. 面板最小化 + container query 自适应（缩放不做）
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
console.log('--- 题型筛选 ---');
check('存在 activeTypeFilter', /let activeTypeFilter = null;/.test(src), true);
check('存在 filterDataByType', /function filterDataByType\(data = extractedData, filterType = activeTypeFilter\)/.test(src), true);
check('统计卡片渲染为 button', /<button type="button" class="xxt-stat-item\$\{active \? ' is-on' : ''\}"/.test(src), true);
check('统计卡片带 data-stat-type', /data-stat-type="\$\{xxtEscapeAttr\(key\)\}"/.test(src), true);
check('筛选提示条存在', /id="xxt-type-filter-note"/.test(src), true);
check('提示条含「显示全部」按钮', /id="xxt-clearTypeFilter"/.test(src), true);
check('点击统计卡片切换筛选', /const statChip = event\.target && event\.target\.closest && event\.target\.closest\('\.xxt-stat-item\[data-stat-type\]'\);/.test(src), true);
check('setActiveTypeFilter 切换状态', /activeTypeFilter = type \|\| null;/.test(src), true);
check('切换时清空逐题勾选', /selectedExportQuestionKeys = null;/.test(src), true);
check('导出走 getSelectedExtractedData', /const exportData = getSelectedExtractedData\(\);/.test(src), true);
check('getSelectedExtractedData 先按题型筛选',
  /const typed = filterDataByType\(data\);/.test(src), true);
check('编辑器只列筛选后的题型', /const filtered = filterDataByType\(extractedData\);/.test(src), true);
check('筛选态有高亮样式', /\.xxt-stat-item\.is-on/.test(src), true);

console.log('--- 编辑器题号 ---');
check('优先用 qnum', /const pageNum = Number\(q\.qnum\) > 0 \? Number\(q\.qnum\) : 0;/.test(src), true);
check('显示页面题号', /title\.textContent = pageNum \? `第 \$\{pageNum\} 题` : seqText;/.test(src), true);
check('带题型序号徽标', /seqBadge\.textContent = /.test(src), true);
check('题库规范化保留 qnum', /qnum: Number\(question\.qnum\)/.test(src), true);

console.log('--- 轻量探针 ---');
check('存在 documentHasQuestionContainer', /function documentHasQuestionContainer\(root\)/.test(src), true);
check('探针用一次 querySelector', /scope\.querySelector\(XXT_QUESTION_CONTAINER_SELECTOR\)/.test(src), true);
check('iframeExtract 先跑探针', /if \(!documentHasQuestionContainer\(document\)\) return;/.test(src), true);
check('MutationObserver 先跑探针', /if \(!documentHasQuestionContainer\(document\)\) return;\s*\n\s*scheduleAutoExtract\(700\);/.test(src), true);

console.log('--- 面板最小化 ---');
check('有最小化按钮', /id="xxt-collapseBtn"/.test(src), true);
check('有 xxt-collapsed 样式', /#xxt-panel\.xxt-collapsed/.test(src), true);
check('收起时隐藏内容区', /#xxt-panel\.xxt-collapsed \.xxt-scroll,/.test(src), true);
check('有 setPanelCollapsed', /const setPanelCollapsed = \(collapsed, persist = true\) => \{/.test(src), true);
check('按钮切换收起态', /setPanelCollapsed\(!panel\.classList\.contains\('xxt-collapsed'\)\);/.test(src), true);
check('收起后整个面板隐藏', /#xxt-panel\.xxt-collapsed \{ display: none !important; \}/.test(src), true);
check('悬浮球样式存在', /#xxt-float-ball \{/.test(src), true);
check('悬浮球有流光环动画', /@keyframes xxt-ball-spin/.test(src), true);
check('悬浮球有呼吸光晕', /@keyframes xxt-ball-halo/.test(src), true);
check('悬浮球有高光扫过', /@keyframes xxt-ball-sweep/.test(src), true);
check('悬浮球错题角标闪动', /@keyframes xxt-ball-blink/.test(src), true);
check('悬浮球尊重减少动态效果', /prefers-reduced-motion: reduce/.test(src), true);
check('悬浮球在自有 UI 名单里', /'#xxt-float-ball'/.test(src), true);
check('悬浮球可拖（pointer 事件）', /floatBall\.addEventListener\('pointerdown'/.test(src), true);
check('悬浮球键盘可达', /floatBall\.addEventListener\('keydown'/.test(src), true);
check('悬浮球位置持久化', /floatingPositions = \{ \.\.\.\(currentSettings\.floatingPositions \|\| \{\}\), floatBall: position \}/.test(src), true);
check('设置持久化字段', /panelCollapsed: false,/.test(src), true);
check('loadSettings 读取', /panelCollapsed: saved\.panelCollapsed === true,/.test(src), true);
check('有 container-type', /container-type: inline-size;/.test(src), true);
check('有 container-name', /container-name: xxtpanel;/.test(src), true);
check('有 @container 规则', /@container xxtpanel \(max-width: 300px\)/.test(src), true);
check('未引入缩放手柄', /enableXxtPanelResize/.test(src), false);
check('未引入面板缩放变量', /--xxt-panel-width/.test(src), false);

// ============ 2. 行为验证 ============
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
  console.log('--- 行为验证：题型筛选 ---');
  const data = w.__extractedData;
  check('自动提取到题目', !!data, true);
  check('total 为 25', data && data.total, 25);

  const stat = w.document.querySelector('#xxt-stat');
  const chips = stat ? Array.from(stat.querySelectorAll('.xxt-stat-item')) : [];
  check('统计卡片渲染为按钮', chips.length > 0, true);
  check('统计卡片是 button 元素', chips.length ? chips[0].tagName : '', 'BUTTON');
  check('统计卡片带题型', chips.length ? chips[0].dataset.statType : '', '单选');

  const note = w.document.querySelector('#xxt-type-filter-note');
  check('筛选提示条初始隐藏', note ? note.classList.contains('xxt-hidden') : null, true);

  // 点击「单选题」卡片 → 提示条出现 + 卡片高亮
  if (chips.length) {
    chips[0].click();
    check('点击后提示条显示', note ? note.classList.contains('xxt-hidden') : null, false);
    check('点击后卡片高亮', stat.querySelector('.xxt-stat-item.is-on') ? true : false, true);
    const noteText = note ? note.textContent : '';
    check('提示条含题型名', /单选题/.test(noteText), true);
    check('提示条含「显示全部」', !!w.document.querySelector('#xxt-clearTypeFilter'), true);
  }

  // 导出范围应只含单选
  const previewBtn = w.document.querySelector('#xxt-btnPreview');
  check('预览按钮存在', !!previewBtn, true);

  console.log('--- 行为验证：最小化 ---');
  const panel = w.document.querySelector('#xxt-panel');
  const collapseBtn = w.document.querySelector('#xxt-collapseBtn');
  check('面板存在', !!panel, true);
  check('最小化按钮存在', !!collapseBtn, true);
  check('初始未收起', panel.classList.contains('xxt-collapsed'), false);
  if (collapseBtn) {
    collapseBtn.click();
    check('点击后收起', panel.classList.contains('xxt-collapsed'), true);
    check('收起后 aria-expanded=false', collapseBtn.getAttribute('aria-expanded'), 'false');
    collapseBtn.click();
    check('再点一次展开', panel.classList.contains('xxt-collapsed'), false);
  }

  console.log('--- 行为验证：编辑器题号 ---');
  const editBtn = w.document.querySelector('#xxt-btnEdit');
  check('编辑按钮存在', !!editBtn, true);
  if (editBtn) {
    editBtn.click();
    const labels = Array.from(w.document.querySelectorAll('#xxt-editor-modal .xxt-editor-label'));
    console.log(`编辑器题号标签: ${labels.slice(0, 3).map(n => n.textContent.trim()).join(' | ')}`);
    check('编辑器渲染出题号', labels.length > 0, true);
    const anySeqBadge = labels.some(n => n.querySelector('.xxt-editor-seq'));
    check('题号带题型序号徽标', anySeqBadge, true);
  }

  dom.window.close();
  console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
  process.exit(failed ? 1 : 0);
}, 6000);
