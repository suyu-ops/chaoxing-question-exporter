// 行为验证：宿主页注入 input[type=checkbox]{appearance:none;opacity:0;width:0}
// 之后，设置弹窗的开关方块与导出弹窗的 radio/checkbox 是否仍然可见可点。
//
// 用户反馈（原话）：
//   「在非考试界面下所有的复选框都会消失」
//   「按钮直接变成 0x0 了」
//
// 根因：.xxt-checkbox-wrap 的尺寸规则全部挂在 #xxt-panel 下，设置弹窗匹配不到
// → 方块没有宽高，在 flex 里被压成 0×0。导出弹窗用的是原生 input，被宿主的
// opacity:0;width:0 抹掉。题库区用自绘的 .xxt-bank-check（带 !important）所以正常。
//
// 尺寸/优先级这类「样式是否生效」的断言在 checkbox-visibility.test.js（静态）里，
// 这里只验证 DOM 结构：方块存在、input 挂了自绘 class、勾选态能切换。
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

let pass = 0;
let fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name); }
}

const fixturePath = path.join(__dirname, 'fixtures', 'work-preview.html');
if (!fs.existsSync(fixturePath)) { console.log('✗ 缺少 fixtures/work-preview.html'); process.exit(1); }

const dom = new JSDOM(fs.readFileSync(fixturePath, 'utf8'), {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
  pretendToBeVisual: true,
  runScripts: 'outside-only'
});
const w = dom.window;

// 剥离已注入的 xxt 面板，否则 createPanel 提前 return、事件不绑定
Array.from(w.document.querySelectorAll(
  '#xxt-panel, #xxt-settings-modal, #xxt-history-modal, #xxt-editor-modal, '
  + '#xxt-bank-modal, #xxt-save-bank-modal, #xxt-batch-modal, #xxt-preview-modal, '
  + '#xxt-batch-progress-card, [class*="xxt-"]'
)).forEach(e => e.remove());
Array.from(w.document.querySelectorAll('style')).forEach(st => {
  if ((st.textContent || '').includes('xxt-')) st.remove();
});

// 宿主页的恶意样式：把原生控件全部抹掉
const hostStyle = w.document.createElement('style');
hostStyle.textContent = 'input[type=checkbox]{appearance:none;opacity:0;width:0;height:0;}'
  + 'input[type=radio]{appearance:none;opacity:0;width:0;height:0;}';
w.document.head.appendChild(hostStyle);

w.GM_getValue = (k, d) => d;
w.GM_setValue = () => {};
w.GM_getResourceText = () => '';
w.GM_xmlhttpRequest = () => {};
w.docx = {};
w.fetch = () => Promise.reject(new Error('no network'));
w.matchMedia = () => ({
  matches: false, addListener() {}, removeListener() {},
  addEventListener() {}, removeEventListener() {}
});

const src = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');
try {
  w.eval(src.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {'));
} catch (e) {
  console.log('脚本加载失败：' + e.message);
  process.exit(1);
}
ok('脚本加载不抛错', true);

// 面板是 MutationObserver / withDocumentBody 异步创建的，等一拍再查 DOM。
setTimeout(() => {
runChecks();
}, 600);

function runChecks() {
// ---- 面板里的自绘开关 ----
const panel = w.document.querySelector('#xxt-panel');
ok('面板存在', !!panel);

const panelWraps = panel ? Array.from(panel.querySelectorAll('.xxt-checkbox-wrap')) : [];
ok('面板内有自绘开关方块', panelWraps.length >= 5);

// 面板内的开关：input 隐藏，方块自己负责显示
const panelInputs = panel ? Array.from(panel.querySelectorAll('.xxt-toggle input[type="checkbox"]')) : [];
ok('面板内的 checkbox 都藏在 .xxt-toggle 里', panelInputs.length >= 5);

// ---- 设置弹窗 ----
const settingsBtn = w.document.querySelector('#xxt-settingsBtn');
ok('面板上有设置按钮', !!settingsBtn);
if (settingsBtn) settingsBtn.click();

const modal = w.document.querySelector('#xxt-settings-modal');
ok('设置弹窗存在', !!modal);

const modalWraps = modal ? Array.from(modal.querySelectorAll('.xxt-checkbox-wrap')) : [];
ok('设置弹窗内有自绘开关方块（这是「复选框全部消失」的重灾区）', modalWraps.length >= 3);

// 设置弹窗的每个方块前面必须紧挨着一个 checkbox，否则点方块没反应
const modalToggles = modal ? Array.from(modal.querySelectorAll('.xxt-toggle')) : [];
ok('设置弹窗的开关都是 label.xxt-toggle', modalToggles.length >= 3);
const adjacency = modalToggles.every(t => {
  const input = t.querySelector('input[type="checkbox"]');
  const wrap = t.querySelector('.xxt-checkbox-wrap');
  return input && wrap && input.nextElementSibling === wrap;
});
ok('每个开关的 input 紧邻方块（勾选态选择器 + .xxt-checkbox-wrap 才能命中）', adjacency);

// 勾选态切换：点 label 要能改变 input.checked
const dragToggle = modal ? modal.querySelector('#xxt-chkDrag') : null;
ok('找到「所有浮窗可拖拽」开关', !!dragToggle);
if (dragToggle) {
  const before = dragToggle.checked;
  const label = dragToggle.closest('label');
  if (label) label.click();
  ok('点击开关能切换勾选态', dragToggle.checked !== before);
  if (label) label.click(); // 还原
}

// ---- 导出弹窗：原生 input 必须挂自绘 class ----
const srcHasDialogRadio = /class="xxt-dialog-radio"/.test(src);
const srcHasDialogCheck = /class="xxt-dialog-checkbox"/.test(src);
ok('导出弹窗的 radio 挂了自绘 class', srcHasDialogRadio);
ok('导出弹窗的 checkbox 挂了自绘 class', srcHasDialogCheck);
ok('批量提取列表的 checkbox 挂了自绘 class',
  /class="xxt-dialog-checkbox"[^>]*data-batch-select=|data-batch-select=[^>]*class="xxt-dialog-checkbox"/.test(src));

// ---- 题库区：原有自绘复选框不能被破坏 ----
ok('题库区仍用 .xxt-bank-check 自绘', /xxt-bank-check/.test(src));

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);

try { w.close(); } catch (e) {}
process.exit(fail ? 1 : 0);
}
