// 回归：自绘弹窗（xxtOpenDialog）暗色适配（批次 A2）。
//
// 修的问题：暗色主题下，导出选项弹窗与 AI 设置弹窗是纯白底黑字。
// 根因：dialog overlay 不在 #xxt-panel 内，--xxt-* 变量不会继承到它身上，
//       且 xxtOpenDialog / 两个调用方大量内联硬编码浅色（background:#fff 等）。
// 修法：新增 .xxt-dialog-* 组件 class + --xxt-dlg-* 变量（浅色一套、darkCSS 覆盖一套），
//       内联硬编码色全部改走 class / var()，paintFormats 的选中态改由 .is-on 驱动。
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { SRC } = require('./extract');

let failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`);
  } else console.log(`✓ ${label}`);
}

const src = fs.readFileSync(SRC, 'utf8');

// ============ 1. 源码结构 ============
console.log('--- 源码结构 ---');
check('overlay 带 xxt-dialog-overlay class',
  /overlay\.className = 'xxt-own-ui xxt-dialog-overlay';/.test(src), true);
check('box 带 xxt-dialog-box class', /box\.className = 'xxt-dialog-box';/.test(src), true);
check('box 不再内联 background:#fff', !/box\.style\.cssText = \[[\s\S]{0,300}?background:#fff/.test(src), true);
check('box 不再内联 color:#1f2937', !/box\.style\.cssText = \[[\s\S]{0,300}?color:#1f2937/.test(src), true);
check('标题栏改用 .xxt-dialog-head', /<div class="xxt-dialog-head">/.test(src), true);
check('关闭按钮改用 .xxt-dialog-close', /class="xxt-dialog-close" data-dialog-close/.test(src), true);
check('paintFormats 不再 JS 写死颜色',
  !/node\.style\.borderColor = on \?/.test(src) && !/node\.style\.background = on \?/.test(src), true);
check('paintFormats 改切 .is-on',
  /node\.classList\.toggle\('is-on', !!\(input && input\.checked\)\);/.test(src), true);
check('格式卡片用 .xxt-dialog-fmt', /label\.className = 'xxt-dialog-fmt';/.test(src), true);
check('选项行用 .xxt-dialog-opt', /row\.className = 'xxt-dialog-opt';/.test(src), true);
check('选项区用 .xxt-dialog-section', /optWrap\.className = 'xxt-dialog-section';/.test(src), true);
check('按钮区用 .xxt-dialog-actions', /actions\.className = 'xxt-dialog-actions';/.test(src), true);
for (const field of ['product', 'payment-type', 'card']) {
  check('AI 充值控件使用主题样式 ' + field, src.includes('class="xxt-dialog-input" data-ai-' + field), true);
}
check('AI 弹窗状态行用 .xxt-dialog-hint', /data-ai-status class="xxt-dialog-hint"/.test(src), true);
check('setStatus 走 CSS 变量',
  /statusEl\.style\.color = tone === 'err' \? 'var\(--xxt-dlg-err\)'/.test(src), true);

// ============ 2. CSS 体系 ============
console.log('--- CSS 体系 ---');
const lightBlock = src.match(/\.xxt-dialog-overlay, \.xxt-dialog-box \{([\s\S]*?)\n\}/);
check('浅色变量块存在', !!lightBlock, true);
check('浅色声明 --xxt-dlg-surface', !!lightBlock && /--xxt-dlg-surface:\s*#ffffff/.test(lightBlock[1]), true);
check('浅色声明 --xxt-dlg-text', !!lightBlock && /--xxt-dlg-text:\s*#1f2937/.test(lightBlock[1]), true);
check('浅色声明 --xxt-dlg-border', !!lightBlock && /--xxt-dlg-border:\s*#e5e7eb/.test(lightBlock[1]), true);

const darkBlock = src.match(/\[data-xxt-theme="dark"\] \.xxt-dialog-overlay,\s*\n\[data-xxt-theme="dark"\] \.xxt-dialog-box \{([\s\S]*?)\n\}/);
check('暗色变量块存在', !!darkBlock, true);
check('暗色覆盖 surface', !!darkBlock && /--xxt-dlg-surface:\s*#1e1e2e/.test(darkBlock[1]), true);
check('暗色覆盖 text', !!darkBlock && /--xxt-dlg-text:\s*#f5f7fb/.test(darkBlock[1]), true);
check('暗色覆盖 border', !!darkBlock && /--xxt-dlg-border:\s*#45475a/.test(darkBlock[1]), true);
check('暗色 box 背景带 !important（压过内联）',
  /\[data-xxt-theme="dark"\] \.xxt-dialog-box \{[\s\S]{0,200}?background:\s*#1e1e2e\s*!important/.test(src), true);
check('暗色 fmt.is-on 有覆盖',
  /\[data-xxt-theme="dark"\] \.xxt-dialog-fmt\.is-on \{[\s\S]{0,160}?background:/.test(src), true);
check('暗色 input 有覆盖',
  /\[data-xxt-theme="dark"\] \.xxt-dialog-input \{[\s\S]{0,200}?background:/.test(src), true);

// ============ 3. 两个调用方内不再有硬编码浅色 ============
console.log('--- 调用方无硬编码浅色 ---');
function scanDialogCallers() {
  const out = [];
  const re = /xxtOpenDialog\(\{/g;
  let m;
  while ((m = re.exec(src))) {
    const start = src.lastIndexOf('\n', m.index) + 1;
    // 往后 230 行视为该调用方的 render 范围
    let end = start;
    for (let i = 0; i < 230; i++) {
      const nl = src.indexOf('\n', end);
      if (nl < 0) break;
      end = nl + 1;
    }
    const body = src.slice(start, end);
    const pat = /(background:\s*#fff\b|background:\s*#ffffff|color:\s*#374151|color:\s*#1f2937|color:\s*#6b7280|color:\s*#9ca3af|border:\s*1px solid #e5e7eb)/g;
    let hit;
    while ((hit = pat.exec(body))) {
      out.push(src.slice(0, start + hit.index).split('\n').length + ': ' + hit[0]);
    }
  }
  return out;
}
const residual = scanDialogCallers();
check('xxtOpenDialog 调用方内无硬编码浅色', residual, []);

// ============ 4. 行为验证：暗色下算出的颜色 ============
console.log('--- 行为验证（jsdom 计算样式） ---');
const fixture = path.join(__dirname, 'fixtures', 'work-preview.html');
if (!fs.existsSync(fixture)) { console.log('✗ 缺少 fixtures/work-preview.html'); process.exit(1); }
const dom = new JSDOM(fs.readFileSync(fixture, 'utf8'), {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
  pretendToBeVisual: true, runScripts: 'outside-only'
});
const w = dom.window;
w.GM_getValue = () => undefined;
w.GM_setValue = () => {};
w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => '';
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
try { w.eval(src); } catch (e) { console.log('✗ 脚本加载失败: ' + e.message); process.exit(1); }

setTimeout(() => {
  const btn = w.document.querySelector('#xxt-btnExtract');
  if (btn) btn.click();
  setTimeout(() => {
    const dl = w.document.querySelector('#xxt-btnDownload');
    if (dl) dl.click();
    setTimeout(() => {
      const box = w.document.querySelector('.xxt-dialog-box');
      check('导出弹窗已弹出', !!box, true);
      if (!box) { process.exit(1); }

      check('格式卡片 5 个', box.querySelectorAll('.xxt-dialog-fmt').length, 5);
      check('默认恰有 1 个 .is-on', box.querySelectorAll('.xxt-dialog-fmt.is-on').length, 1);
      check('文件名输入框在', !!box.querySelector('[data-export-filename]'), true);
      check('按钮为 取消/导出',
        Array.from(box.querySelectorAll('.xxt-dialog-btn')).map(b => b.textContent.trim()).join('/'), '取消/导出');

      // 切换格式：.is-on 应跟随
      const radios = box.querySelectorAll('input[name="xxt-export-fmt"]');
      radios[1].click();
      check('切换格式后仍恰有 1 个 .is-on', box.querySelectorAll('.xxt-dialog-fmt.is-on').length, 1);
      check('切换后选中值为 pdf', box.querySelector('input[name="xxt-export-fmt"]:checked').value, 'pdf');

      // 暗色：jsdom 不解析 var()，但 darkCSS 的 !important 字面色应生效
      w.document.documentElement.setAttribute('data-xxt-theme', 'dark');
      const cs = w.getComputedStyle(box);
      check('暗色 box 背景为深色', cs.backgroundColor, 'rgb(30, 30, 46)');
      check('暗色 box 文字为浅色', cs.color, 'rgb(245, 245, 251)'.replace('245, 245, 251', '245, 247, 251'));
      const fmtOn = box.querySelector('.xxt-dialog-fmt.is-on');
      check('暗色选中卡片边框为紫', w.getComputedStyle(fmtOn).borderTopColor, 'rgb(167, 139, 250)');
      const fmtOff = Array.from(box.querySelectorAll('.xxt-dialog-fmt')).find(n => !n.classList.contains('is-on'));
      check('暗色未选卡片背景为深', w.getComputedStyle(fmtOff).backgroundColor, 'rgb(24, 24, 37)');
      const input = box.querySelector('[data-export-filename]');
      check('暗色输入框背景为深', w.getComputedStyle(input).backgroundColor, 'rgb(17, 17, 27)');
      check('暗色输入框文字为浅', w.getComputedStyle(input).color, 'rgb(245, 247, 251)');
      const hint = box.querySelector('.xxt-dialog-fmt-hint');
      check('暗色提示文字为浅灰', w.getComputedStyle(hint).color, 'rgb(184, 192, 216)');
      const cancel = box.querySelector('[data-dialog-cancel]');
      check('暗色取消按钮文字为浅', w.getComputedStyle(cancel).color, 'rgb(205, 214, 244)');

      // 关键回归：暗色下 box 不再是白底
      check('暗色下弹窗不是白底', cs.backgroundColor === 'rgb(255, 255, 255)', false);

      console.log('');
      if (failed) { console.log(`${failed} 项失败`); process.exit(1); }
      console.log('全部通过');
      process.exit(0);
    }, 600);
  }, 1500);
}, 1000);
