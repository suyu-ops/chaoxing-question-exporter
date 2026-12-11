// 回归测试：宿主页面的 input[type=checkbox]{appearance:none;opacity:0;width:0}
// 会让原生控件「看不见也点不着」，设置弹窗里的开关方块还会被压成 0×0。
// 这里验证三类控件的可见性保障都还在。
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', '学习通题目导出.user.js');
const src = fs.readFileSync(SRC, 'utf8');

let pass = 0;
let fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('✓ ' + name); }
  else { fail++; console.log('✗ ' + name); }
}

// ---- 1. .xxt-checkbox-wrap 的尺寸规则必须脱离 #xxt-panel ----
const wrapRule = src.match(/\n\.xxt-checkbox-wrap \{([^}]*)\}/);
ok('存在不带 #xxt-panel 前缀的 .xxt-checkbox-wrap 规则', !!wrapRule);
ok('.xxt-checkbox-wrap 钉死了宽度', !!wrapRule && /width:\s*17px/.test(wrapRule[1]));
ok('.xxt-checkbox-wrap 钉死了高度', !!wrapRule && /height:\s*17px/.test(wrapRule[1]));
ok('.xxt-checkbox-wrap 有 min-width', !!wrapRule && /min-width:\s*17px/.test(wrapRule[1]));
ok('.xxt-checkbox-wrap 有 min-height', !!wrapRule && /min-height:\s*17px/.test(wrapRule[1]));
ok('.xxt-checkbox-wrap 声明了 box-sizing', !!wrapRule && /box-sizing:\s*border-box/.test(wrapRule[1]));
ok('.xxt-checkbox-wrap 不可被 flex 压扁', !!wrapRule && /flex:\s*0 0 17px/.test(wrapRule[1]));

// ---- 2. 设置弹窗里的开关有专门排版 ----
ok('设置弹窗的开关有独立排版规则',
  /#xxt-settings-modal \.xxt-setting-row \.xxt-toggle \{/.test(src));
ok('设置弹窗的开关去掉卡片外观',
  /#xxt-settings-modal \.xxt-setting-row \.xxt-toggle \{[^}]*background:\s*transparent/.test(src));

// ---- 3. 导出弹窗的 radio / checkbox 必须自绘 ----
ok('存在 .xxt-dialog-radio 样式', /\.xxt-dialog-radio \{/.test(src));
ok('存在 .xxt-dialog-checkbox 样式', /\.xxt-dialog-checkbox \{/.test(src));
// 通用块：.xxt-dialog-radio, .xxt-dialog-checkbox { ... }
const commonRule = src.match(/\.xxt-dialog-radio,\s*\.xxt-dialog-checkbox \{([^}]*)\}/);
const radioRule = src.match(/\n\.xxt-dialog-radio \{([^}]*)\}/);
// .xxt-dialog-checkbox 有两处（共用块里的第二行 + 专属规则），取含 width 的那个
const checkRules = Array.from(src.matchAll(/\.xxt-dialog-checkbox \{([^}]*)\}/g)).map(m => m[1]);
const checkRule = checkRules.find(r => /width:\s*15px/.test(r)) || checkRules[0];
ok('radio 强制 appearance:none', !!commonRule && /appearance:\s*none\s*!important/.test(commonRule[1]));
ok('radio 钉死宽度', !!radioRule && /width:\s*15px\s*!important/.test(radioRule[1]));
ok('radio 钉死高度', !!radioRule && /height:\s*15px\s*!important/.test(radioRule[1]));
ok('radio 强制 opacity:1', !!commonRule && /opacity:\s*1\s*!important/.test(commonRule[1]));
ok('checkbox 强制 appearance:none', !!commonRule && /appearance:\s*none\s*!important/.test(commonRule[1]));
ok('checkbox 钉死宽度', !!checkRule && /width:\s*15px\s*!important/.test(checkRule));
ok('checkbox 钉死高度', !!checkRule && /height:\s*15px\s*!important/.test(checkRule));
ok('checkbox 强制 opacity:1', !!commonRule && /opacity:\s*1\s*!important/.test(commonRule[1]));
ok('radio 强制 visibility:visible', !!commonRule && /visibility:\s*visible\s*!important/.test(commonRule[1]));
ok('radio 禁止 transform 干扰', !!commonRule && /transform:\s*none\s*!important/.test(commonRule[1]));
ok('checkbox 用 background-image 画对勾', /xxt-dialog-checkbox:checked \{[^}]*background-image/.test(src));
ok('radio 用 background-image 画圆点', /xxt-dialog-radio:checked \{[^}]*background-image/.test(src));

// ---- 4. 导出弹窗的 input 必须带上 class ----
ok('导出格式 radio 带 xxt-dialog-radio',
  /type="radio"[^>]*name="xxt-export-fmt"[^>]*class="xxt-dialog-radio"/.test(src)
  || /class="xxt-dialog-radio"[^>]*name="xxt-export-fmt"/.test(src));
ok('导出选项 checkbox 带 xxt-dialog-checkbox',
  /type="checkbox"[^>]*class="xxt-dialog-checkbox"[^>]*data-opt=/.test(src)
  || /class="xxt-dialog-checkbox"[^>]*data-opt=/.test(src));
ok('批量提取列表的 checkbox 带 xxt-dialog-checkbox',
  /class="xxt-dialog-checkbox"[^>]*data-batch-select=/.test(src)
  || /data-batch-select="[^"]*"[^>]*class="xxt-dialog-checkbox"/.test(src));

// ---- 5. 批量列表的原生 input 尺寸不能被宿主压掉 ----
ok('批量列表 input 尺寸带 !important',
  /#xxt-batch-modal \.xxt-batch-item input \{[^}]*width:16px\s*!important/.test(src));

// ---- 6. 面板格式行的 radio 是「铺满 label 的透明层」，不能被宿主改成 0×0 ----
ok('面板格式行 radio 的宽高带 !important',
  /#xxt-panel \.xxt-format-row input\[type="radio"\] \{[^}]*width:\s*100%\s*!important/.test(src));

// ---- 7. 题库区自绘复选框不能被这次改动破坏 ----
ok('题库区 .xxt-bank-check 仍然存在', /xxt-bank-check/.test(src));
ok('题库区复选框仍然用 appearance:none', /xxt-bank-check[\s\S]{0,400}appearance:\s*none\s*!important/.test(src));

// ---- 8. 暗色主题也要覆盖设置弹窗的开关 ----
ok('暗色主题覆盖设置弹窗开关',
  /\[data-xxt-theme="dark"\] #xxt-settings-modal \.xxt-checkbox-wrap/.test(src));

console.log(`\n通过 ${pass} 项，失败 ${fail} 项`);
if (fail) process.exit(1);
