// 回归：分辨率 / 窗口尺寸变化时，面板要跟着回到可见范围。
//
// 用户反馈：「在窗口的分辨率发生变化的时候，插件的窗口并不会跟着分辨率的变化一起移动」
// —— 拖动过面板后缩小浏览器窗口，面板整个跑到屏幕外，再也拿不回来。
//
// 根因：面板默认用 CSS 的 right: 20px 定位，窗口变窄时 CSS 会自动跟着右边缘走；
// 但一旦用户拖过，就切成 left/top 像素定位（固定不动）。旧实现只在
// “恢复保存位置”时跑一次钳制，之后不管。
//
// 修复：新增 resize 监听 + clampFloatingWindowsToViewport()，
// 把所有已切成 left/top 定位的浮窗重新钳回可见范围。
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
check('有浮窗登记表', /const xxtFloatingRegistry = new Map\(\);/.test(src), true);
check('enableXxtDragging 里登记浮窗',
  /xxtFloatingRegistry\.set\(element, \{ key \}\);/.test(src), true);
check('有钳位函数', /function clampFloatingWindowsToViewport\(\) \{/.test(src), true);
check('钳位用 getBoundingClientRect 取宽高',
  /const rect = element\.getBoundingClientRect\(\);/.test(src), true);
check('钳位有左右边界', /const maxLeft = Math\.max\(8, window\.innerWidth - rect\.width - 8\);/.test(src), true);
check('钳位有上下边界', /const maxTop = Math\.max\(8, window\.innerHeight -/.test(src), true);
check('钳位保留最小可见边距 8px',
  /const nextLeft = Math\.max\(8, Math\.min\(maxLeft, left\)\);/.test(src), true);
check('有 resize 监听', /window\.addEventListener\('resize', scheduleClampFloatingWindows, \{ passive: true \}\);/.test(src), true);
check('resize 处理用 rAF 合批', /window\.requestAnimationFrame/.test(src), true);
check('rAF 不可用时退回 setTimeout', /window\.setTimeout/.test(src), true);
check('有 matchMedia 补充监听', /matchMedia\('\(resolution: 1dppx\)'\)/.test(src), true);
check('拖动时标记 dragged', /if \(info\) info\.dragged = true;/.test(src), true);
check('恢复位置时标记 repositioned', /if \(info\) info\.repositioned = true;/.test(src), true);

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

// jsdom 默认窗口是 1024x768；给面板一个稳定的初始尺寸，方便算边界。
Object.defineProperty(w, 'innerWidth', { value: 1280, writable: true, configurable: true });
Object.defineProperty(w, 'innerHeight', { value: 900, writable: true, configurable: true });

let evalError = null;
try { w.eval(src.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {')); }
catch (e) { evalError = e; }
check('脚本加载不抛错', evalError ? evalError.message : null, null);

setTimeout(() => {
  console.log('--- 行为验证：分辨率变化后拉回可见范围 ---');
  const panel = w.document.querySelector('#xxt-panel');
  check('面板存在', !!panel, true);
  if (!panel) { dom.window.close(); process.exit(1); }

  // 模拟用户把面板拖到屏幕右侧（left = 1200），此时 innerWidth = 1280。
  panel.style.position = 'fixed';
  panel.style.left = '1200px';
  panel.style.top = '100px';
  panel.style.right = 'auto';

  // jsdom 的 getBoundingClientRect 恒为 0，用一个假的宽高覆盖。
  const width = 376, height = 600;
  panel.getBoundingClientRect = () => ({
    width, height, top: 100, left: 1200, right: 1200 + width, bottom: 100 + height, x: 1200, y: 100
  });

  // 触发 resize：窗口从 1280 缩到 800。
  Object.defineProperty(w, 'innerWidth', { value: 800, writable: true, configurable: true });
  w.dispatchEvent(new w.Event('resize'));

  setTimeout(() => {
    const left = parseFloat(panel.style.left);
    const maxLeft = Math.max(8, 800 - width - 8);
    console.log(`innerWidth=800, panel.left=${left}, 期望 <= ${maxLeft}`);
    check('面板被拉回可见范围', left <= maxLeft, true);
    check('面板不会跑到屏幕左边外', left >= 8, true);
    check('面板仍为 left 定位', panel.style.right, 'auto');

    // 上下方向：面板拖到屏幕底部外，也应被拉回。
    panel.style.top = '850px';
    panel.getBoundingClientRect = () => ({
      width, height, top: 850, left, right: left + width, bottom: 850 + height, x: left, y: 850
    });
    w.dispatchEvent(new w.Event('resize'));
    setTimeout(() => {
      const top = parseFloat(panel.style.top);
      console.log(`innerHeight=900, panel.top=${top}`);
      check('纵向也被钳回可见范围', top < 900, true);
      check('纵向保留最小边距', top >= 8, true);

      dom.window.close();
      console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
      process.exit(failed ? 1 : 0);
    }, 200);
  }, 200);
}, 6000);
