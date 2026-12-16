// 跨作用域引用检查：顶层函数不得引用 createPanel 内部的名字。
//
// 背景：用户报「预览键点不动」。根因是 getPreviewModal（顶层）调了
// xxtRemoveDuplicateById（写在 createPanel 内部）。运行期抛 ReferenceError，
// 而它发生在 click 监听器里 —— 浏览器把监听器里的异常静默吞掉，
// 表现为「点按钮没反应、控制台也没报错」，极难排查。
//
// 上一轮写 E8 错题本时又踩了同一个坑（showWrongBookDialog 顶层函数引用
// createPanel 内的 els / loadBankIntoPanel）。所以固化成测试。
//
// 检查方式：静态文本扫描。把 createPanel 的起止行切出来，收集它内部的
// 名字（function / const / let / var / 解构），再扫 createPanel 之后
// 每个顶层函数的函数体：若引用了一个「只在 createPanel 里声明」的名字 → 报错。
//
// 已知误报与规避：
//   - 注释行（//、*、/*）整行跳过 —— 注释里提到函数名不是引用
//   - 字符串 / 模板字符串先清空再匹配 —— 否则 `${}` 里的 `$` 会伪装成标识符
//   - 该函数自己的形参 / 局部变量视为遮蔽，跳过
//   - `$` 不做检查（那是 createPanel 里的 getElementById 简写，模板字符串里到处是）
const fs = require('fs');
const { SRC } = require('./extract');

const src = fs.readFileSync(SRC, 'utf8');
const lines = src.split('\n');

let failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`);
  } else console.log(`✓ ${label}`);
}

// ---- 1. 切出 createPanel 的行范围 ----
const cpStart = lines.findIndex(l => /^ {2}function createPanel\(/.test(l));
check('能定位 createPanel', cpStart >= 0, true);
if (cpStart < 0) { console.log('\n1 项失败'); process.exit(1); }

let cpEnd = lines.length;
for (let i = cpStart + 1; i < lines.length; i++) {
  // createPanel 的结束：下一个 2 空格缩进的顶层声明
  if (/^ {2}(?:async )?function [A-Za-z_$]/.test(lines[i])
      || /^ {2}(?:const|let|var) [A-Za-z_$]/.test(lines[i])) { cpEnd = i; break; }
}
check('createPanel 有明确的结束位置', cpEnd > cpStart + 100, true);
check('createPanel 以 _creatingPanel = false 收尾',
  /_creatingPanel = false;\s*\n {2}\}/.test(lines.slice(cpEnd - 4, cpEnd).join('\n')), true);

// ---- 2. 收集 createPanel 内部的名字 ----
const innerNames = new Set();
for (let i = cpStart; i < cpEnd; i++) {
  const fn = lines[i].match(/^ {4}(?:async )?function ([A-Za-z_$][\w$]*) *\(/);
  if (fn) { innerNames.add(fn[1]); continue; }
  const v = lines[i].match(/^ {4}(?:const|let|var) ([A-Za-z_$][\w$]*) *=/);
  if (v) { innerNames.add(v[1]); continue; }
  const d = lines[i].match(/^ {4}(?:const|let|var) \{([^}]*)\} *=/);
  if (d) {
    d[1].split(',').forEach(part => {
      const name = part.split(':').pop().trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) innerNames.add(name);
    });
  }
}
check('收集到 createPanel 内部名（>100 个）', innerNames.size > 100, true);

// ---- 3. 收集顶层名字（function + const/let/var + 解构） ----
const topNames = new Set();
lines.forEach(line => {
  const fn = line.match(/^ {2}(?:async )?function ([A-Za-z_$][\w$]*) *\(/);
  if (fn) { topNames.add(fn[1]); return; }
  const v = line.match(/^ {2}(?:const|let|var) ([A-Za-z_$][\w$]*) *=/);
  if (v) { topNames.add(v[1]); return; }
  const d = line.match(/^ {2}(?:const|let|var) \{([^}]*)\} *=/);
  if (d) {
    d[1].split(',').forEach(part => {
      const name = part.split(':').pop().trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) topNames.add(name);
    });
  }
});
check('收集到顶层名字（>300 个）', topNames.size > 300, true);

// 只在 createPanel 里声明、顶层没有的名字 —— 这些是最危险的一类
const innerOnly = [...innerNames].filter(name => !topNames.has(name));
check('存在「只在 createPanel 里声明」的名字', innerOnly.length > 0, true);

// ---- 4. 扫 createPanel 之后的顶层函数体 ----
const topFns = [];
let curFn = null, curLine = 0, curBody = [];
for (let i = cpEnd; i < lines.length; i++) {
  const m = lines[i].match(/^ {2}(?:async )?function ([A-Za-z_$][\w$]*) *\(/);
  if (m) {
    if (curFn) topFns.push({ fn: curFn, line: curLine, body: curBody });
    curFn = m[1]; curLine = i + 1; curBody = [];
    continue;
  }
  if (curFn) curBody.push(lines[i]);
}
if (curFn) topFns.push({ fn: curFn, line: curLine, body: curBody });
check('createPanel 之后存在顶层函数', topFns.length > 0, true);

const violations = [];
for (const f of topFns) {
  // 该函数自己的形参与局部名（遮蔽，不算跨作用域引用）
  const locals = new Set();
  const sigLine = lines[f.line - 1] || '';
  const sigParams = sigLine.match(/\(([^)]*)\)/);
  if (sigParams) {
    sigParams[1].split(',').forEach(part => {
      const name = part.trim().replace(/^\.\.\./, '').split(/[=:]/)[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) locals.add(name);
    });
  }
  f.body.forEach(line => {
    const d = line.match(/(?:const|let|var)\s+\{([^}]*)\}/);
    if (d) d[1].split(',').forEach(part => {
      const name = part.split(':').pop().trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) locals.add(name);
    });
    const v = line.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/);
    if (v) locals.add(v[1]);
    const fn = line.match(/function\s+([A-Za-z_$][\w$]*)/);
    if (fn) locals.add(fn[1]);
  });

  f.body.forEach((line, idx) => {
    // 注释行整行跳过
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    // 字符串清空（否则模板字符串里的 ${} 会被误认成标识符）
    let code = line.replace(/`[^`]*`/g, '``').replace(/'[^']*'/g, "''").replace(/"[^"]*"/g, '""');
    // 此时剩下的 `//` 只能是注释
    code = code.replace(/\/\/.*$/, '');
    for (const name of innerOnly) {
      if (name === '$') continue;          // getElementById 简写，模板字符串里到处都是
      if (locals.has(name)) continue;      // 被形参/局部变量遮蔽
      const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp('(^|[^\\w$.])' + safe + '([^\\w$]|$)');
      if (re.test(code)) {
        violations.push(`${f.fn}(:${f.line}) 行${f.line + 1 + idx} 引用了 createPanel 内部名 "${name}"`);
      }
    }
  });
}

// ---- 5. 断言：零跨作用域引用 ----
check('顶层函数不引用 createPanel 内部名字', violations.slice(0, 8), []);

// ---- 6. 两个真实踩过的坑必须有回归保护 ----
{
  const previewModal = topFns.find(f => f.fn === 'getPreviewModal');
  check('getPreviewModal 仍在顶层', !!previewModal, true);
  const body = (previewModal ? previewModal.body : []).join('\n');
  check('getPreviewModal 调用的 xxtRemoveDuplicateById 必须是顶层可见的',
    topNames.has('xxtRemoveDuplicateById'), true);
  check('xxtRemoveDuplicateById 不再定义在 createPanel 内部',
    /^ {4}function xxtRemoveDuplicateById/.test(src), false);

  const wrongBook = topFns.find(f => f.fn === 'showWrongBookDialog');
  check('showWrongBookDialog 仍在顶层', !!wrongBook, true);
  const wbBody = (wrongBook ? wrongBook.body : []).join('\n');
  // 它必须通过回调拿 els / loadBankIntoPanel，而不是直接引用
  check('showWrongBookDialog 用 onLoad 回调而非直连 loadBankIntoPanel',
    /options\.onLoad/.test(wbBody) && !/^\s*loadBankIntoPanel\(/m.test(wbBody), true);
  check('showWrongBookDialog 用 onStatus 回调而非直连 showStatus',
    /options\.onStatus/.test(wbBody) && !/\bshowStatus\(els/.test(wbBody), true);
  // 调用点必须把回调传进去
  check('调用点传了 onLoad 与 onStatus',
    /showWrongBookDialog\(\{[\s\S]{0,200}?onLoad:/.test(src)
    && /showWrongBookDialog\(\{[\s\S]{0,300}?onStatus:/.test(src), true);
}

// ---- 6. 同类风险点：关键顶层函数必须用回调而非闭包拿 els ----
// （把 els / 内部函数直写进顶层函数，就是本次两个 bug 的根因。
//   上面的第 5 节已经能抄到 el —— els 就在 innerOnly 里；这里只针对
//   两个已知需要 els 的顶层函数做写法回归。）
{
  const usesElsLegitimately = fnName => {
    const f = topFns.find(item => item.fn === fnName);
    if (!f) return false;
    // 合法形式：els 是形参（openExportPreview(els)）、或从 exportPreviewState 解构出来
    const sig = lines[f.line - 1] || '';
    if (/\(\s*[^)]*\bels\b/.test(sig)) return true;
    if (/const \{[^}]*\bels\b[^}]*\} = exportPreviewState/.test(f.body.join('\n'))) return true;
    return false;
  };
  check('openExportPreview 的 els 是形参', usesElsLegitimately('openExportPreview'), true);
  check('renderExportPreview 的 els 从 exportPreviewState 解构',
    usesElsLegitimately('renderExportPreview'), true);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
