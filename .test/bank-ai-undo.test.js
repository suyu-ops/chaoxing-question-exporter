// 回归：AI 覆盖前快照 + 撤销（第二批 · 数据安全 ①）
//
// 背景：AI 批量会直接改写题库（答案、解析、题型槽位，并清空 myAnswer / isWrong），
// 而除「一键审核全部题目」外零二次确认 —— 跑完 300 题发现 AI 答错一半时
// 没有任何退路。修复：在写入前存一份覆盖前的完整副本，外挂一层栈（上限 3 层）。
//
// 关键约束：
//   - 快照必须早于 applyAiReclassification（它会 splice 移动题目）。
//   - 还原定位优先级：改写后的稳定身份 → 原下标兜底；找不到就跳过，绝不下标硬写。
//   - 一次批量（多次 apply 调用）共用一层，撤销时一次性回滚整批。
const { extractFunction, SRC } = require('./extract');
const fs = require('fs');

const src = fs.readFileSync(SRC, 'utf8');

const prelude = `
const QUESTION_BANK_TYPES = ['单选', '多选', '填空', '判断', '简答'];
const QUESTION_BANK_UNSURE = '不确定';
const QUESTION_BANK_SLOTS = [...QUESTION_BANK_TYPES, QUESTION_BANK_UNSURE];
let __state = null;
function loadQuestionBankState() { return __state; }
function saveQuestionBankState(state) { __state = state; return state; }
function refreshBankModal() {}
function richTextOnly(content) { return (content || []).map(p => p.text || '').join('').trim(); }
function richContentIdentity(content) { return richTextOnly(content); }
function questionContent(q) { return (q && (q.stemContent || (q.stem ? [{ type: 'text', text: q.stem }] : []))) || []; }
function optionContent(o) { return (o && (o.content || [{ type: 'text', text: o.text || '' }])) || []; }
function getQuestionIdentity(type, question) {
  if (!question) return '';
  const normalize = v => String(v || '').replace(/\\s+/g, ' ').trim();
  const stem = normalize(question.stem || richContentIdentity(question.stemContent || []));
  if (!stem) return '';
  const options = (question.options || []).map(o =>
    normalize(o && o.letter) + ':' + normalize(o && (o.text || richContentIdentity(o.content || [])))
  ).join('|');
  return type + '|' + stem + '|' + options;
}
function bankQuestionIdentity(type, question) {
  const base = getQuestionIdentity(type, question);
  if (base) return base;
  return type + '|' + richContentIdentity(questionContent(question));
}
`;

const body = [
  extractFunction(src, 'locateBankQuestionIndex'),
  extractFunction(src, 'cloneBankQuestionForUndo'),
  extractFunction(src, 'captureBankAiUndoRecords'),
  extractFunction(src, 'restoreBankAiUndoRecords'),
  extractFunction(src, 'applyAiReclassification'),
  extractFunction(src, 'applyAiAnswerToBankQuestions')
].join('\n\n');

const code = `(function () {
${prelude}
const BANK_AI_UNDO_LIMIT = 3;
const bankAiUndoStack = [];
let bankAiUndoGroup = null;
function beginBankAiUndoGroup(mode, label) {
  bankAiUndoGroup = { at: new Date().toISOString(), mode: mode || '', label: label || '', records: [] };
  return bankAiUndoGroup;
}
function commitBankAiUndoGroup() {
  const group = bankAiUndoGroup;
  bankAiUndoGroup = null;
  if (!group || !group.records.length) return;
  bankAiUndoStack.push(group);
  while (bankAiUndoStack.length > BANK_AI_UNDO_LIMIT) bankAiUndoStack.shift();
}
function undoLastBankAiOperation() {
  const group = bankAiUndoStack.pop();
  if (!group || !group.records.length) return null;
  const state = loadQuestionBankState();
  const active = state.banks.find(bank => bank.id === state.activeBankId) || state.banks[0];
  if (!active) return null;
  const restored = restoreBankAiUndoRecords(active, group.records);
  active.updatedAt = new Date().toISOString();
  saveQuestionBankState(state);
  return { restored, total: group.records.length, label: group.label || group.mode };
}
${body}
return {
  applyAiAnswerToBankQuestions, bankQuestionIdentity,
  captureBankAiUndoRecords, restoreBankAiUndoRecords, undoLastBankAiOperation,
  bankAiUndoStack, beginBankAiUndoGroup, commitBankAiUndoGroup,
  setState(s) { __state = s; }, getState() { return __state; }
};
})()`;

const api = eval(code);

const UNS = '不确定';
const SINGLE = '单选';
const MULTI = '多选';
const ALL = ['单选', '多选', '填空', '判断', '简答', UNS];

let failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`);
  } else console.log(`✓ ${label}`);
}

function makeQuestion(n, answer = '') {
  return {
    stem: '题目 ' + n,
    stemContent: [{ type: 'text', text: '题目 ' + n }],
    options: [{ letter: 'A', text: '选项A' + n, content: [{ type: 'text', text: '选项A' + n }] }],
    correctAnswer: answer,
    correctAnswerContent: answer ? [{ type: 'text', text: answer }] : [],
    explanation: '', myAnswer: '', isWrong: false
  };
}

function freshBank(list, type = SINGLE) {
  api.setState({
    activeBankId: 'b1',
    banks: [{
      id: 'b1', name: '测试题库', typeOrder: [type],
      results: { '单选': [], '多选': [], '填空': [], '判断': [], '简答': [], [UNS]: [], [type]: list }
    }]
  });
  return list;
}

const countOf = (type) => (api.getState().banks[0].results[type] || []).length;
const listOf = (type) => api.getState().banks[0].results[type] || [];
const clone = q => JSON.parse(JSON.stringify(q));

// ==================== 1. 原地覆盖答案后撤销 ====================
{
  const qs = freshBank([makeQuestion(1, 'A'), makeQuestion(2, 'B'), makeQuestion(3, 'C')]);
  qs[1].myAnswer = 'X';
  qs[1].isWrong = true;
  const before2 = clone(qs[1]);

  api.applyAiAnswerToBankQuestions([
    { type: SINGLE, index: 0, question: qs[0], identity: api.bankQuestionIdentity(SINGLE, qs[0]), answer: 'D', explanation: 'AI 解析', confidence: 0.9 },
    { type: SINGLE, index: 1, question: qs[1], identity: api.bankQuestionIdentity(SINGLE, qs[1]), answer: 'D', explanation: 'AI 解析2', confidence: 0.8 }
  ], { undoMode: 'test', undoLabel: '测试写入' });

  check('覆盖后第 1 题答案变为 D', listOf(SINGLE)[0].correctAnswer, 'D');
  check('覆盖后第 2 题答案变为 D', listOf(SINGLE)[1].correctAnswer, 'D');
  check('覆盖后 myAnswer 被清空', listOf(SINGLE)[1].myAnswer, '');
  check('覆盖后 isWrong 被清空', listOf(SINGLE)[1].isWrong, false);
  check('撤销栈有 1 层', api.bankAiUndoStack.length, 1);
  check('快照记录 2 题', api.bankAiUndoStack[0].records.length, 2);

  const result = api.undoLastBankAiOperation();
  check('撤销返回还原题数', result.restored, 2);
  check('撤销返回总数', result.total, 2);
  check('撤销后第 1 题答案还原', listOf(SINGLE)[0].correctAnswer, 'A');
  check('撤销后第 2 题答案还原', listOf(SINGLE)[1].correctAnswer, 'B');
  check('撤销后第 2 题 myAnswer 还原', listOf(SINGLE)[1].myAnswer, 'X');
  check('撤销后第 2 题 isWrong 还原', listOf(SINGLE)[1].isWrong, true);
  check('撤销后第 2 题解析还原为空', listOf(SINGLE)[1].explanation, '');
  check('撤销后第 2 题完整还原', JSON.stringify(listOf(SINGLE)[1]), JSON.stringify(before2));
  check('撤销后第 3 题未受影响', listOf(SINGLE)[2].correctAnswer, 'C');
  check('撤销后栈清空', api.bankAiUndoStack.length, 0);
  check('撤销后题数不变', countOf(SINGLE), 3);
}

// ==================== 2. 跨槽位归类后撤销（题目回到原槽位原位置）====================
{
  const qs = freshBank([makeQuestion(1), makeQuestion(2), makeQuestion(3)], UNS);
  const beforeOrder = qs.map(q => q.stem);

  api.applyAiAnswerToBankQuestions([
    { type: UNS, index: 1, question: qs[1], identity: api.bankQuestionIdentity(UNS, qs[1]), reclassifyTo: MULTI, answer: 'AB', confidence: 0.9, reason: 'AI 判定多选' }
  ], { undoMode: 'classify', undoLabel: 'AI 归类' });

  check('归类后待归类剩 2 题', countOf(UNS), 2);
  check('归类后多选有 1 题', countOf(MULTI), 1);
  check('归类后题目写入答案', listOf(MULTI)[0].correctAnswer, 'AB');

  const result = api.undoLastBankAiOperation();
  check('归类撤销还原 1 题', result.restored, 1);
  check('撤销后待归类恢复 3 题', countOf(UNS), 3);
  check('撤销后多选清空', countOf(MULTI), 0);
  check('撤销后题目回到原位置', listOf(UNS).map(q => q.stem), beforeOrder);
  check('撤销后答案还原为空', listOf(UNS)[1].correctAnswer, '');
  check('撤销后 typeSource 未残留', listOf(UNS)[1].typeSource, undefined);
}

// ==================== 3. 批量多次落盘共用一层 ====================
{
  const qs = freshBank(Array.from({ length: 12 }, (_, i) => makeQuestion(i + 1, 'A')));
  api.beginBankAiUndoGroup('fill-missing', '一键补充无答案题');
  // 模拟每 5 题落盘一次：3 次 apply 调用
  for (let start = 0; start < 12; start += 5) {
    const slice = qs.slice(start, start + 5);
    api.applyAiAnswerToBankQuestions(slice.map((q, i) => ({
      type: SINGLE, index: start + i, question: q,
      identity: api.bankQuestionIdentity(SINGLE, q), answer: 'D', confidence: 0.9
    })));
  }
  api.commitBankAiUndoGroup();

  check('批量后栈只有 1 层', api.bankAiUndoStack.length, 1);
  check('批量快照覆盖 12 题', api.bankAiUndoStack[0].records.length, 12);
  check('批量后全部被覆盖', listOf(SINGLE).every(q => q.correctAnswer === 'D'), true);

  const result = api.undoLastBankAiOperation();
  check('批量撤销还原 12 题', result.restored, 12);
  check('批量撤销后全部还原', listOf(SINGLE).every(q => q.correctAnswer === 'A'), true);
  check('批量撤销后题数不变', countOf(SINGLE), 12);
}

// ==================== 4. 栈上限 3 层 ====================
{
  api.bankAiUndoStack.length = 0;
  const qs = freshBank([makeQuestion(1, 'A')]);
  for (let i = 0; i < 5; i++) {
    api.applyAiAnswerToBankQuestions([{
      type: SINGLE, index: 0, question: listOf(SINGLE)[0],
      identity: api.bankQuestionIdentity(SINGLE, listOf(SINGLE)[0]), answer: 'ABCDE'[i], confidence: 0.9
    }], { undoMode: 'single', undoLabel: '第 ' + (i + 1) + ' 次' });
  }
  check('栈上限为 3 层', api.bankAiUndoStack.length, 3);
  check('最旧的层被丢弃', api.bankAiUndoStack[0].label, '第 3 次');
  check('最新层在栈顶', api.bankAiUndoStack[2].label, '第 5 次');
}

// ==================== 5. 找不到题目时跳过，绝不下标硬写 ====================
{
  api.bankAiUndoStack.length = 0;
  const qs = freshBank([makeQuestion(1, 'A'), makeQuestion(2, 'B')]);
  api.applyAiAnswerToBankQuestions([{
    type: SINGLE, index: 0, question: qs[0],
    identity: api.bankQuestionIdentity(SINGLE, qs[0]), answer: 'D', confidence: 0.9
  }], { undoMode: 'test', undoLabel: '测试' });
  // 模拟：撤销前用户手动删掉了第 1 题
  api.getState().banks[0].results[SINGLE] = [qs[1]];
  const result = api.undoLastBankAiOperation();
  check('题目已删除时还原数为 0', result.restored, 0);
  check('快照总数仍为 1', result.total, 1);
  check('剩余题目未被污染', listOf(SINGLE)[0].correctAnswer, 'B');
  check('剩余题目数正确', countOf(SINGLE), 1);
}

// ==================== 6. 只补解析（explanationOnly）也能撤销 ====================
{
  api.bankAiUndoStack.length = 0;
  const qs = freshBank([makeQuestion(1, 'A')]);
  qs[0].explanation = '原有解析';
  api.applyAiAnswerToBankQuestions([{
    type: SINGLE, index: 0, question: qs[0],
    identity: api.bankQuestionIdentity(SINGLE, qs[0]),
    explanationOnly: true, explanation: 'AI 生成的新解析', confidence: 0.8
  }], { undoMode: 'fill-explanation', undoLabel: '单题补解析' });
  check('补解析后解析被覆盖', listOf(SINGLE)[0].explanation, 'AI 生成的新解析');
  check('补解析不动答案', listOf(SINGLE)[0].correctAnswer, 'A');
  const result = api.undoLastBankAiOperation();
  check('补解析可撤销', result.restored, 1);
  check('撤销后解析还原', listOf(SINGLE)[0].explanation, '原有解析');
  check('撤销后答案仍为 A', listOf(SINGLE)[0].correctAnswer, 'A');
}

// ==================== 7. 定位失败的条目不进快照 ====================
{
  api.bankAiUndoStack.length = 0;
  freshBank([makeQuestion(1, 'A')]);
  const ghost = makeQuestion(99, 'Z');
  api.applyAiAnswerToBankQuestions([{
    type: SINGLE, index: 5, question: ghost,
    identity: api.bankQuestionIdentity(SINGLE, ghost), answer: 'D', confidence: 0.9
  }], { undoMode: 'test', undoLabel: '幽灵题' });
  check('定位失败的条目不入栈', api.bankAiUndoStack.length, 0);
  check('题库未被写入', listOf(SINGLE)[0].correctAnswer, 'A');
}

// ==================== 8. 源码接线 ====================
{
  check('定义了撤销上限常量', /const BANK_AI_UNDO_LIMIT = 3;/.test(src), true);
  check('定义了快照函数', /function captureBankAiUndoRecords\(/.test(src), true);
  check('定义了还原函数', /function restoreBankAiUndoRecords\(/.test(src), true);
  check('定义了撤销入口', /function undoLastBankAiOperation\(/.test(src), true);
  check('快照早于归类移动', (() => {
    const fn = src.slice(src.indexOf('function applyAiAnswerToBankQuestions'), src.indexOf('async function runBankAiBatch'));
    return fn.indexOf('captureBankAiUndoRecords(active, entries)') > 0
      && fn.indexOf('captureBankAiUndoRecords(active, entries)') < fn.indexOf('applyAiReclassification(active, reclassifyEntries)');
  })(), true);
  check('补解析分支仍在写答案之前 return', (() => {
    const fn = src.slice(src.indexOf('function applyAiAnswerToBankQuestions'), src.indexOf('async function runBankAiBatch'));
    const guard = fn.indexOf('if (entry.explanationOnly)');
    const ret = fn.indexOf('return;', guard);
    const write = fn.indexOf('question.correctAnswer = entry.answer');
    return guard > 0 && guard < write && ret > guard && ret < write;
  })(), true);
  check('批量开始时开启快照组', /beginBankAiUndoGroup\(mode, \{/.test(src), true);
  check('批量结束时提交快照组', /commitBankAiUndoGroup\(\);/.test(src), true);
  check('有撤销按钮', src.includes('data-ai-action="undo"'), true);
  check('撤销按钮文案带题数', /撤销上次 AI 操作（影响 \$\{undoCount\} 题）/.test(src), true);
  check('撤销前二次确认', /将撤销「\$\{what\}」/.test(src), true);
  check('快照只存内存不落 GM', /const bankAiUndoStack = \[\];/.test(src), true);
  check('还原不按下标硬写', /if \(at < 0\) continue;/.test(src), true);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
