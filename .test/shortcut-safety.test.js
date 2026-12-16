// 回归：快捷键安全（批次 A3）。
//
// 修的三个问题：
//   1. isShortcutMatch 不查 metaKey / 不查 e.repeat
//   2. 全局 keydown 在输入框 / 文本域 / 富文本里也会触发（打字即误触）
//   3. 录制快捷键无冲突检测 —— 可录成 Ctrl+W（关标签页）、Ctrl+T、裸键等
const fs = require('fs');
const path = require('path');
const { extractFunction, SRC } = require('./extract');

let failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`);
  } else console.log(`✓ ${label}`);
}

const src = fs.readFileSync(SRC, 'utf8');

// ============ 1. 源码静态断言 ============
console.log('--- 源码结构 ---');
check('存在 validateShortcut', /function validateShortcut\(sc\)/.test(src), true);
check('存在 isEditableEventTarget', /function isEditableEventTarget\(target\)/.test(src), true);
check('保留键常量已拆分', /const XXT_RESERVED_CTRL_KEYS = \[/.test(src) && /const XXT_RESERVED_CTRL_SHIFT_KEYS = \[/.test(src), true);
check('默认快捷键 Ctrl+Shift+E 不在保留表里',
  !/const XXT_RESERVED_CTRL_SHIFT_KEYS = \[[^\]]*?'e'\s*[,)]/.test(src), true);
check('全局 handler 排除可编辑元素',
  /document\.addEventListener\('keydown', \(e\) => \{[\s\S]{0,200}?if \(isEditableEventTarget\(e\.target\)\) return;/.test(src), true);
check('全局 handler 运行时再校验保留键',
  /if \(!validateShortcut\(sc\)\.ok\) return;/.test(src), true);
check('isShortcutMatch 过滤长按', /if \(e\.repeat\) return false;/.test(src), true);
check('isShortcutMatch 严格比对 metaKey', /\(e\.metaKey === true\) === !!sc\.meta/.test(src), true);
check('录制时先校验再落盘',
  /const check = validateShortcut\(candidate\);\s*\n\s*if \(!check\.ok\) \{ rejectRecording\(check\.reason\); return; \}/.test(src), true);
check('拒绝时不调用 preventDefault（拦不住浏览器关标签页）', (() => {
  const body = src.split('function rejectRecording')[1].split('function onKeyDown')[0] || '';
  // 只看代码行，注释里的 “preventDefault” 不算。
  return !/^\s*(?![\s/]).*preventDefault/m.test(body);
})(), true);
check('录制支持 ⌘ 键', /meta: e\.metaKey, key: key\.toLowerCase\(\)/.test(src), true);
check('loadSettings 对存量危险组合兜底',
  /const ok = typeof validateShortcut === 'function' \? validateShortcut\(merged\)\.ok : true;/.test(src), true);
check('formatShortcutLabel 显示 ⌘', /if \(sc\.meta\) parts\.push\('⌘'\);/.test(src), true);

// ============ 2. validateShortcut 单元验证 ============
console.log('--- validateShortcut 单元验证 ---');
// 依赖的常量从源码里整块抽出来，保证测试验证的是真源码而不是副本。
// 整块范围 = 快捷键分区注释 到 loadSettings 之前（含全部保留键常量 + validateShortcut）。
function sliceValidatorBlock() {
  const start = src.indexOf('// ==================== 快捷键 ====================');
  const end = src.indexOf('function loadSettings() {');
  if (start < 0 || end < 0 || end < start) throw new Error('快捷键校验块定位失败');
  return src.slice(start, end);
}
const validatorSrc = sliceValidatorBlock();
const validateShortcut = new Function(validatorSrc + '\nreturn validateShortcut;')();

const ok = (ctrl, shift, alt, meta, key) => validateShortcut({ ctrl, shift, alt, meta, key }).ok;

console.log('-- 默认值与常见可用组合 --');
check('默认 Ctrl+Shift+E 可用', ok(true, true, false, false, 'e'), true);
check('Ctrl+Shift+Q 被拒（重新打开关闭的标签页）', ok(true, true, false, false, 'q'), false);
check('Ctrl+Shift+Z 可用', ok(true, true, false, false, 'z'), true);
check('Ctrl+Shift+K 可用', ok(true, true, false, false, 'k'), true);
check('Alt+Shift+X 可用', ok(false, true, true, false, 'x'), true);
check('Alt+Shift+E 被拒（Alt+E 打开浏览器菜单）', ok(false, true, true, false, 'e'), false);
check('⌘+Shift+E 可用', ok(false, true, false, true, 'e'), true);

console.log('-- 会关标签页 / 开新窗口的危险组合 --');
check('Ctrl+W 被拒', ok(true, false, false, false, 'w'), false);
check('Ctrl+T 被拒', ok(true, false, false, false, 't'), false);
check('Ctrl+N 被拒', ok(true, false, false, false, 'n'), false);
check('Ctrl+R 被拒', ok(true, false, false, false, 'r'), false);
check('Ctrl+F 被拒', ok(true, false, false, false, 'f'), false);
check('Ctrl+P 被拒', ok(true, false, false, false, 'p'), false);
check('Ctrl+S 被拒', ok(true, false, false, false, 's'), false);
check('Ctrl+1 被拒', ok(true, false, false, false, '1'), false);
check('⌘+W 被拒', ok(false, false, false, true, 'w'), false);
check('Ctrl+Shift+T 被拒', ok(true, true, false, false, 't'), false);
check('Ctrl+Shift+N 被拒', ok(true, true, false, false, 'n'), false);
check('Ctrl+Shift+J 被拒', ok(true, true, false, false, 'j'), false);
check('Alt+F4 被拒', ok(false, false, true, false, 'f4'), false);
check('Alt+← 被拒', ok(false, false, true, false, 'arrowleft'), false);
check('Ctrl+Alt+Delete 被拒', ok(true, false, true, false, 'delete'), false);
check('Ctrl+Alt+T 被拒', ok(true, false, true, false, 't'), false);

console.log('-- 裸键与无效主键 --');
check('裸键 e 被拒', ok(false, false, false, false, 'e'), false);
check('单 Shift+e 被拒（打大写字母会误触）', ok(false, true, false, false, 'e'), false);
check('空 key 被拒', ok(true, true, false, false, ''), false);
check('Enter 作主键被拒', ok(true, true, false, false, 'enter'), false);
check('Tab 作主键被拒', ok(true, true, false, false, 'tab'), false);
check('null 被拒', validateShortcut(null).ok, false);
check('非对象被拒', validateShortcut('e').ok, false);

console.log('-- 拒绝时给出原因 --');
check('Ctrl+W 有原因', /浏览器占用|系统占用/.test(validateShortcut({ ctrl: true, shift: false, alt: false, meta: false, key: 'w' }).reason), true);
check('裸键有原因', /修饰键/.test(validateShortcut({ ctrl: false, shift: false, alt: false, meta: false, key: 'e' }).reason), true);

// ============ 3. isShortcutMatch 单元验证 ============
console.log('--- isShortcutMatch 单元验证 ---');
const isShortcutMatch = new Function(extractFunction(src, 'isShortcutMatch') + '\nreturn isShortcutMatch;')();
const sc = { ctrl: true, shift: true, alt: false, meta: false, key: 'e' };
const ev = (o) => Object.assign({ ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, key: 'e', repeat: false }, o);

check('完全匹配', isShortcutMatch(ev({ ctrlKey: true, shiftKey: true }), sc), true);
check('长按不触发', isShortcutMatch(ev({ ctrlKey: true, shiftKey: true, repeat: true }), sc), false);
check('多按了 ⌘ 不匹配', isShortcutMatch(ev({ ctrlKey: true, shiftKey: true, metaKey: true }), sc), false);
check('少按 Shift 不匹配', isShortcutMatch(ev({ ctrlKey: true }), sc), false);
check('多按 Alt 不匹配', isShortcutMatch(ev({ ctrlKey: true, shiftKey: true, altKey: true }), sc), false);
check('按键不同不匹配', isShortcutMatch(ev({ ctrlKey: true, shiftKey: true, key: 'r' }), sc), false);
check('大小写不敏感', isShortcutMatch(ev({ ctrlKey: true, shiftKey: true, key: 'E' }), sc), true);
check('sc 为 null 不匹配', isShortcutMatch(ev({ ctrlKey: true, shiftKey: true }), null), false);
check('sc.key 缺失不匹配', isShortcutMatch(ev({ ctrlKey: true, shiftKey: true }), { ctrl: true, shift: true }), false);
check('⌘+Shift+E 匹配 meta 配置', isShortcutMatch(ev({ shiftKey: true, metaKey: true }), { ctrl: false, shift: true, alt: false, meta: true, key: 'e' }), true);

// ============ 4. isEditableEventTarget 单元验证 ============
console.log('--- isEditableEventTarget 单元验证 ---');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><body></body></html>');
const doc = dom.window.document;
const isEditableEventTarget = new Function(extractFunction(src, 'isEditableEventTarget') + '\nreturn isEditableEventTarget;')();

function make(html) { const d = doc.createElement('div'); d.innerHTML = html; return d.firstElementChild; }

check('text input 算可编辑', isEditableEventTarget(make('<input type="text">')), true);
check('无 type 的 input 算可编辑', isEditableEventTarget(make('<input>')), true);
check('password 算可编辑', isEditableEventTarget(make('<input type="password">')), true);
check('search 算可编辑', isEditableEventTarget(make('<input type="search">')), true);
check('number 算可编辑', isEditableEventTarget(make('<input type="number">')), true);
check('checkbox 不算可编辑', isEditableEventTarget(make('<input type="checkbox">')), false);
check('radio 不算可编辑', isEditableEventTarget(make('<input type="radio">')), false);
check('button input 不算可编辑', isEditableEventTarget(make('<input type="button">')), false);
check('file 不算可编辑', isEditableEventTarget(make('<input type="file">')), false);
check('range 不算可编辑', isEditableEventTarget(make('<input type="range">')), false);
check('color 不算可编辑', isEditableEventTarget(make('<input type="color">')), false);
check('textarea 算可编辑', isEditableEventTarget(make('<textarea></textarea>')), true);
check('select 算可编辑', isEditableEventTarget(make('<select></select>')), true);
check('普通 div 不算可编辑', isEditableEventTarget(make('<div>hi</div>')), false);
check('button 不算可编辑', isEditableEventTarget(make('<button>hi</button>')), false);
check('a 不算可编辑', isEditableEventTarget(make('<a href="#">hi</a>')), false);
check('null 不抛错', isEditableEventTarget(null), false);
check('undefined 不抛错', isEditableEventTarget(undefined), false);
check('纯对象不抛错', isEditableEventTarget({}), false);

console.log('');
if (failed) { console.log(`${failed} 项失败`); process.exit(1); }
console.log('全部通过');
