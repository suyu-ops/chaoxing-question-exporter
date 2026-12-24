// 回归：批量失败清单 + 重试 + 导出 CSV（第二批 · 数据安全 ③）
//
// 背景：失败章节直接跳下一章，用户半小时跑完不知道错在哪。
// 修复：run.failedList 收集三处失败点，结束弹窗列出，支持一键重试与导出 CSV。
const { extractFunction, SRC } = require('./extract');
const fs = require('fs');

const src = fs.readFileSync(SRC, 'utf8');

let failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`);
  } else console.log(`✓ ${label}`);
}

const prelude = `
const QUESTION_BANK_SLOTS = ['单选','多选','填空','判断','简答','不确定'];
const QUESTION_BANK_UNSURE = '不确定';
const BATCH_PROGRESS_KEY = 'xxt_batch_progress_v1';
const BATCH_PROGRESS_MAX_BYTES = 3 * 1024 * 1024;
let batchProgressWriter = null;
const GM_setValue = (k, v) => { __store.set(k, v); };
const GM_getValue = (k, d) => (__store.has(k) ? __store.get(k) : d);
const localStorage = { getItem: k => (__store.has(k) ? __store.get(k) : null), setItem: (k, v) => __store.set(k, v), removeItem: k => __store.delete(k) };
const setTimeout = (fn) => { fn(); return 1; };
const clearTimeout = () => {};
`;

const code = `(function () {
const __store = new Map();
${prelude}
${extractFunction(src, 'recordBatchFailure')}
${extractFunction(src, 'buildBatchFailedListCsv')}
${extractFunction(src, 'readBatchProgressValue')}
${extractFunction(src, 'writeBatchProgressValue')}
${extractFunction(src, 'clearBatchProgress')}
${extractFunction(src, 'serializeBatchRun')}
${extractFunction(src, 'saveBatchProgress')}
${extractFunction(src, 'loadBatchProgress')}
return { recordBatchFailure, buildBatchFailedListCsv, saveBatchProgress, loadBatchProgress, clearBatchProgress, serializeBatchRun, __store };
})()`;

const api = eval(code);

// ==================== 1. 失败记录结构 ====================
{
  const run = { failedList: [] };
  api.recordBatchFailure(run, { chapterIndex: 2, chapterLabel: '1.3 章节', knowledgeId: 'k3', reason: '无法导航' });
  check('记录 1 条失败', run.failedList.length, 1);
  check('章节序号保留', run.failedList[0].chapterIndex, 2);
  check('章节名称保留', run.failedList[0].chapterLabel, '1.3 章节');
  check('knowledgeId 保留', run.failedList[0].knowledgeId, 'k3');
  check('原因保留', run.failedList[0].reason, '无法导航');
  check('有发生时间', typeof run.failedList[0].at === 'string' && run.failedList[0].at.length > 0, true);
  check('章内测验序号为空', run.failedList[0].taskIndex, null);
}

// ==================== 2. 章内测验级失败 ====================
{
  const run = {};
  api.recordBatchFailure(run, {
    chapterIndex: 0, chapterLabel: '1.1 章节', knowledgeId: 'k1',
    taskIndex: 1, taskLabel: '章节测验 2', reason: '等待题目超时'
  });
  check('failedList 自动初始化', Array.isArray(run.failedList), true);
  check('章内测验序号保留', run.failedList[0].taskIndex, 1);
  check('测验名称保留', run.failedList[0].taskLabel, '章节测验 2');
}

// ==================== 3. 缺字段兜底 ====================
{
  const run = { failedList: [] };
  api.recordBatchFailure(run, {});
  check('缺章节序号时为 0', run.failedList[0].chapterIndex, 0);
  check('缺章节名称时为空串', run.failedList[0].chapterLabel, '');
  check('缺原因时兜底', run.failedList[0].reason, '未知原因');
  api.recordBatchFailure(null, { reason: 'x' });
  api.recordBatchFailure({ failedList: [] }, null);
  check('空参数不抛错', true, true);
}

// ==================== 4. CSV 导出 ====================
{
  const csv = api.buildBatchFailedListCsv([
    { chapterIndex: 0, chapterLabel: '1.1 章节', knowledgeId: 'k1', taskIndex: null, taskLabel: '', reason: '未发现章节测验任务', at: '2026-01-01T00:00:00.000Z' },
    { chapterIndex: 2, chapterLabel: '1.3 章节', knowledgeId: 'k3', taskIndex: 1, taskLabel: '章节测验 2', reason: '等待题目超时', at: '2026-01-01T00:01:00.000Z' }
  ]);
  check('CSV 带 UTF-8 BOM', csv.charCodeAt(0), 0xFEFF);
  const lines = csv.slice(1).split('\r\n');
  check('CSV 有表头 + 2 行数据', lines.length, 3);
  check('表头含关键列', lines[0].includes('章节名称') && lines[0].includes('失败原因'), true);
  check('章节序号从 1 开始（面向用户）', lines[1].split(',')[1], '1');
  check('第 2 条章节序号正确', lines[2].split(',')[1], '3');
  check('章内测验序号从 1 开始', lines[2].split(',')[4], '2');
  check('原因写入 CSV', lines[1].includes('未发现章节测验任务'), true);
}

// ==================== 5. CSV 转义 ====================
{
  const csv = api.buildBatchFailedListCsv([
    { chapterIndex: 0, chapterLabel: '含,逗号的章节', knowledgeId: 'k1', reason: '含"引号"的原因\n还有换行', at: '' }
  ]);
  const body = csv.slice(1).split('\r\n')[1];
  check('逗号字段被引号包裹', body.includes('"含,逗号的章节"'), true);
  check('引号被转义为两个', body.includes('含""引号""的原因'), true);
  check('换行被压成空格', !body.includes('\n') && body.includes('含""引号""的原因 还有换行'), true);
}

// ==================== 6. 空清单 ====================
{
  const csv = api.buildBatchFailedListCsv([]);
  check('空清单只有表头', csv.slice(1).split('\r\n').length, 1);
  check('null 不抛错', api.buildBatchFailedListCsv(null).slice(1).split('\r\n').length, 1);
}

// ==================== 7. failedList 落盘与恢复 ====================
{
  api.clearBatchProgress();
  const run = {
    id: 'r1', running: false, stopped: true, title: '逻辑学', nextIndex: 1,
    completed: 1, taskPointsCompleted: 1, added: 3, skipped: 0, failed: 2, answersFilled: 0,
    results: { '单选': [{ stem: '题1', correctAnswer: 'A' }], '多选': [], '填空': [], '判断': [], '简答': [], '不确定': [] },
    typeOrder: ['单选'],
    selectedTaskPoints: [{ id: 'e1', label: '1.1', knowledgeId: 'k1', selected: true, state: 'done', detail: '' }],
    failedList: [
      { chapterIndex: 1, chapterLabel: '1.2 章节', knowledgeId: 'k2', taskIndex: null, taskLabel: '', reason: '无法导航', at: '2026-01-01T00:00:00.000Z' }
    ],
    logs: []
  };
  check('存档写入成功', api.saveBatchProgress(run), true);
  const saved = api.loadBatchProgress();
  check('读回 failedList', saved.failedList.length, 1);
  check('failedList 原因保留', saved.failedList[0].reason, '无法导航');
  check('failedList 章节序号保留', saved.failedList[0].chapterIndex, 1);
  check('failedList 是独立副本（不共享引用）', saved.failedList[0] !== run.failedList[0], true);
}

// ==================== 8. 源码接线 ====================
{
  check('定义了失败记录函数', /function recordBatchFailure\(run, item\)/.test(src), true);
  check('定义了 CSV 构建函数', /function buildBatchFailedListCsv\(failedList\)/.test(src), true);
  check('CSV 带 BOM', /'\\uFEFF' \+ \[header\.join\(','\)/.test(src), true);
  check('有批量结果弹窗', /function showBatchResultDialog\(run, data\)/.test(src), true);
  check('弹窗含重试按钮', src.includes('data-fail-retry'), true);
  check('弹窗含导出 CSV 按钮', src.includes('data-fail-csv'), true);
  check('有重试函数', /function retryBatchFailedChapters\(run\)/.test(src), true);
  check('重试只保留失败章节', /run\.selectedTaskPoints = retryEntries;/.test(src), true);
  check('重试清空失败清单', /run\.failedList = \[\];/.test(src), true);
  check('重试保留已完成题目', /已完成章节的题目已经在 run\.results 里/.test(src), true);
  check('跑完且有真实失败才弹结果清单', src.includes('if (!run.stopped && (run.failed || run.failedList?.length)) showBatchResultDialog(run, data);'), true);
  check('仅三处真实失败进入重试清单', (src.match(/recordBatchFailure\(run, \{/g) || []).length, 3);
  check('页面补提优先选择失败记录', src.includes('const targets = run.failedList?.length ? run.failedList : run.selectedTaskPoints;'), true);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
