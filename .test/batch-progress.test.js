// 批量提取进度持久化回归测试。
// 核心场景：整门课提取过程中页面崩溃/刷新，已提取的题目不能丢。
const fs = require('fs');
const path = require('path');
const { SRC } = require('./extract');

const src = fs.readFileSync(SRC, 'utf8');

let failed = 0;
function brief(v) {
  const t = JSON.stringify(v);
  return t === undefined ? String(v) : (t.length > 200 ? t.slice(0, 200) + '…' : t);
}
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${brief(expected)}\n   实际: ${brief(actual)}`);
  } else console.log(`✓ ${label}`);
}

// ---- 装配存档函数（用内存模拟存储）----
const store = new Map();
const prelude = [
  'const QUESTION_BANK_TYPES = ["单选","多选","填空","判断","简答"];',
  'const QUESTION_BANK_UNSURE = "不确定";',
  'const QUESTION_BANK_SLOTS = [...QUESTION_BANK_TYPES, QUESTION_BANK_UNSURE];',
  'const BATCH_PROGRESS_KEY = "xxt_batch_progress_v1";',
  'const BATCH_PROGRESS_MAX_BYTES = 3 * 1024 * 1024;',
  'let batchProgressWriter = null;',
  'const GM_setValue = (k, v) => { __store.set(k, v); };',
  'const GM_getValue = (k, d) => (__store.has(k) ? __store.get(k) : d);',
  'const localStorage = { getItem: k => (__store.has(k) ? __store.get(k) : null), setItem: (k, v) => __store.set(k, v), removeItem: k => __store.delete(k) };',
  'const setTimeout = (fn) => { fn(); return 1; };',
  'const clearTimeout = () => {};',
  'const TextEncoder = globalThis.TextEncoder;',
  'const Blob = globalThis.Blob;'
].join('\n');

// 抽取函数
function extract(name) {
  const patterns = ['  function ' + name + '(', '  async function ' + name + '('];
  let start = -1;
  for (const pat of patterns) {
    start = src.indexOf(pat);
    if (start >= 0) break;
  }
  if (start < 0) throw new Error('not found: ' + name);
  const ends = [];
  let cursor = src.indexOf('\n  }', start);
  while (cursor >= 0) {
    ends.push(cursor + '\n  }'.length);
    cursor = src.indexOf('\n  }', cursor + 1);
  }
  for (const end of ends) {
    const body = src.slice(start, end);
    try {
      new Function('return (' + body + ')');
      return body;
    } catch (e) { /* 继续 */ }
  }
  throw new Error('boundary failed: ' + name);
}

const needed = [
  'readBatchProgressValue', 'writeBatchProgressValue', 'clearBatchProgress',
  'serializeBatchRun', 'saveBatchProgress', 'scheduleBatchProgressSave', 'loadBatchProgress'
];
const code = [
  'const __store = new Map();',
  prelude,
  ...needed.map(extract),
  'module.exports = { saveBatchProgress, loadBatchProgress, clearBatchProgress, serializeBatchRun, __store };'
].join('\n\n');
const modulePath = path.join(__dirname, '.build-progress.js');
fs.writeFileSync(modulePath, code);
const M = require(modulePath);

function makeRun(overrides = {}) {
  return {
    id: 'run-1',
    running: true,
    stopped: false,
    title: '逻辑学',
    nextIndex: 3,
    completed: 2,
    taskPointsCompleted: 2,
    added: 8,
    skipped: 1,
    failed: 0,
    answersFilled: 3,
    results: {
      '单选': [
        { stem: '题目A', correctAnswer: 'A' },
        { stem: '题目B', correctAnswer: 'B' }
      ],
      '多选': [{ stem: '题目C', correctAnswer: 'AB' }],
      '填空': [], '判断': [{ stem: '题目D', correctAnswer: '对' }], '简答': [],
      '不确定': []
    },
    typeOrder: ['单选', '多选', '判断'],
    selectedTaskPoints: [
      { id: 'e1', label: '1.1 章节', knowledgeId: 'k1', selected: true, state: 'done' },
      { id: 'e2', label: '1.2 章节', knowledgeId: 'k2', selected: true, state: 'done' },
      { id: 'e3', label: '1.3 章节', knowledgeId: 'k3', selected: true, state: 'current' },
      { id: 'e4', label: '1.4 章节', knowledgeId: 'k4', selected: true, state: 'pending' }
    ],
    logs: Array.from({ length: 100 }, (_, i) => ({ at: Date.now(), message: '日志' + i })),
    ...overrides
  };
}

// ==================== 1. 基本存档与恢复 ====================
{
  M.clearBatchProgress();
  const run = makeRun();
  const ok = M.saveBatchProgress(run);
  check('存档写入成功', ok, true);

  const saved = M.loadBatchProgress();
  check('能读回存档', !!saved, true);
  check('题目总数正确（2+1+0+1+0+0）', saved.total, 4);
  check('进度 nextIndex 保留', saved.nextIndex, 3);
  check('已完成数保留', saved.completed, 2);
  check('课程标题保留', saved.title, '逻辑学');
  check('单选题目完整', saved.results['单选'].length, 2);
  check('判断题保留', saved.results['判断'].length, 1);
  check('题型顺序保留', saved.typeOrder, ['单选', '多选', '判断']);
  check('任务点列表保留', saved.taskPoints.length, 4);
  check('任务点完成状态保留', saved.taskPoints[0].state, 'done');
  check('日志被截断到 60 条', saved.logs.length, 60);
  check('有可读的保存时间', typeof saved.savedAtText === 'string' && saved.savedAtText.length > 0, true);
}

// ==================== 2. 空题库不写存档 ====================
{
  M.clearBatchProgress();
  const emptyRun = makeRun({
    results: { '单选': [], '多选': [], '填空': [], '判断': [], '简答': [], '不确定': [] }
  });
  const ok = M.saveBatchProgress(emptyRun);
  check('空题库不写存档', ok, false);
  check('空题库时存档为空', M.loadBatchProgress(), null);
}

// ==================== 3. 清除存档 ====================
{
  M.saveBatchProgress(makeRun());
  check('清除前有存档', !!M.loadBatchProgress(), true);
  M.clearBatchProgress();
  check('清除后没有存档', M.loadBatchProgress(), null);
}

// ==================== 4. 损坏存档不崩 ====================
{
  M.__store.set('xxt_batch_progress_v1', 'not-json{{{');
  check('非法 JSON 返回 null', M.loadBatchProgress(), null);

  M.__store.set('xxt_batch_progress_v1', JSON.stringify({ results: {} }));
  check('空 results 返回 null', M.loadBatchProgress(), null);

  M.__store.set('xxt_batch_progress_v1', '');
  check('空串返回 null', M.loadBatchProgress(), null);
}

// ==================== 5. 超限时保留上一个完整断点 ====================
{
  M.clearBatchProgress();
  // 造一个超过 3MB 的题库
  const bigQuestions = Array.from({ length: 6000 }, (_, i) => ({
    stem: '题目 ' + i + ' ' + '内容'.repeat(120),
    correctAnswer: 'A'
  }));
  const bigRun = makeRun({
    results: { '单选': bigQuestions, '多选': [], '填空': [], '判断': [], '简答': [], '不确定': [] }
  });
  const rawBytes = Buffer.byteLength(JSON.stringify(bigRun), 'utf8');
  check('构造的题库确实超限（>3MB）', rawBytes > 3 * 1024 * 1024, true);

  const previous = makeRun({ nextIndex: 1 });
  M.saveBatchProgress(previous);
  const before = M.__store.get('xxt_batch_progress_v1');
  check('不能通过删题保存超限断点', M.saveBatchProgress(bigRun), false);
  check('原断点内容保持不变', M.__store.get('xxt_batch_progress_v1'), before);
  const saved = M.loadBatchProgress();
  check('按旧进度恢复，后续章节可重跑', saved.nextIndex, 1);
  check('原断点完整保留', saved.results, previous.results);

  const longLog = makeRun({ logs: [{ message: 'x'.repeat(3 * 1024 * 1024) }] });
  check('仅日志超限时仍可存档', M.saveBatchProgress(longLog), true);
  check('仅丢弃日志', M.loadBatchProgress().logs, []);
  check('日志超限仍保留全部题目', M.loadBatchProgress().results, longLog.results);
}

// ==================== 6. 源码接线 ====================
{
  check('定义了存档键', src.includes("const BATCH_PROGRESS_KEY = 'xxt_batch_progress_v1'"), true);
  check('每章结束会存档', /每章结束立即存盘/.test(src), true);
  check('循环内调用 scheduleBatchProgressSave', /scheduleBatchProgressSave\(run\)/.test(src), true);
  check('停止章节批次时立即存档', /if \(batchExtractionRun\.kind !== 'homework'\) \{\s*try \{ saveBatchProgress\(batchExtractionRun\); \} catch \(e\) \{\}/.test(src), true);
  check('作业批次停止时不落盘含签名的作业链接', /if \(batchExtractionRun\.kind !== 'homework'\)/.test(src), true);
  check('正常完成清除存档', /else clearBatchProgress\(\);/.test(src), true);
  check('暂停保留存档', /if \(run\.stopped\) scheduleBatchProgressSave\(run\);/.test(src), true);
  check('beforeunload 兜底', /beforeunload/.test(src), true);
  check('打开弹窗时尝试恢复', src.includes('offerBatchProgressRecovery'), true);
  check('重新扫描会清档', /clearBatchProgress\(\);\s*\n\s*batchPausedRun = null;\s*\n\s*refreshBatchScan\(\);/.test(src), true);
  check('恢复时对齐真实任务点', /scanChapterTestEntries\(\)/.test(src) && /byKnowledge/.test(src), true);
  check('有恢复提示文案', src.includes('检测到上次未完成的章节测验提取'), true);
  check('全新开始清旧档', /if \(!shouldResume\) clearBatchProgress\(\);/.test(src), true);
  // 章内断点：nextIndex 只在本章处理完时推进。
  check('章内暂停不推进 nextIndex', /if \(!run\.stopped\) run\.nextIndex = index \+ 1;\s*\n\s*scheduleBatchProgressSave\(run\);/.test(src), true);
  check('恢复时搬回 entry.tasks', /if \(!match\.tasks && Array\.isArray\(saved\.tasks\) && saved\.tasks\.length\)/.test(src), true);
  check('有 tasks 对齐函数', /function alignSavedBatchTasks\(/.test(src), true);
  check('resolveBatchTaskPointTasks 会重建 nativeTab', /alignSavedBatchTasks\(entry, savedTasks\)/.test(src), true);
  check('重扫后搬回任务完成状态', /if \(saved\.state && saved\.state !== 'pending'\) task\.state = saved\.state;/.test(src), true);
  check('存档落盘 entry.tasks', /tasks: Array\.isArray\(entry\.tasks\) \? entry\.tasks\.map\(task => \(\{/.test(src), true);
  check('存档不落 nativeTab', /nativeTabSignature: task\.nativeTabSignature \|\| ''/.test(src) && !/nativeTab: task\.nativeTab/.test(src), true);
  check('失败清单收集函数存在', /function recordBatchFailure\(/.test(src), true);
  check('未发现测验时记入失败清单', /reason: '未发现章节测验任务'/.test(src), true);
  check('题目超时记入失败清单', /reason: failureReason \|\| '等待题目超时'/.test(src), true);
  check('异常记入失败清单', /reason: reason \|\| '未知异常'/.test(src), true);
  check('存档落盘 failedList', /failedList: Array\.isArray\(run\.failedList\)/.test(src), true);
  check('恢复时带回 failedList', /failedList: Array\.isArray\(saved\.failedList\)/.test(src), true);
}

// ==================== 7. 序列化结构完整 ====================
{
  const payload = M.serializeBatchRun(makeRun());
  check('序列化含 savedAt', typeof payload.savedAt === 'string', true);
  check('序列化含 nextIndex', payload.nextIndex, 3);
  check('序列化含 results', !!payload.results && !!payload.results['单选'], true);
  check('序列化不含 DOM 引用', JSON.stringify(payload).includes('__fromScan'), false);
  check('序列化任务点含章内断点字段',
    Object.keys(payload.taskPoints[0]).sort(),
    ['detail', 'id', 'knowledgeId', 'label', 'selected', 'state', 'tasks']);
  check('无 tasks 时序列化为空数组', payload.taskPoints[0].tasks, []);
  check('序列化含 failedList', Array.isArray(payload.failedList), true);
}

// ==================== 7b. 章内断点（entry.tasks）落盘 ====================
//
// 旧实现 serializeBatchRun 丢弃 entry.tasks，而循环末尾又无条件
// run.nextIndex = index + 1 —— 章内暂停后恢复，该章已提取的测验会被重跑、
// 剩余测验永久丢失。这是隐性数据丢失。
{
  const run = makeRun({
    selectedTaskPoints: [
      { id: 'e1', label: '1.1 章节', knowledgeId: 'k1', selected: true, state: 'done' },
      {
        id: 'e2', label: '1.2 章节', knowledgeId: 'k2', selected: true, state: 'pending',
        tasks: [
          { id: 'e2-native-task-0', label: '1.2 章节 · 章节测验 1', workId: 'w1', jobId: 'j1', nativeTabIndex: 0, nativeTabSignature: 'sig-a', nativeTaskLabel: '章节测验 1', state: 'done', nativeTab: { fakeDomNode: true } },
          { id: 'e2-native-task-1', label: '1.2 章节 · 章节测验 2', workId: 'w2', jobId: 'j2', nativeTabIndex: 1, nativeTabSignature: 'sig-b', nativeTaskLabel: '章节测验 2', state: 'pending', nativeTab: { fakeDomNode: true } }
        ]
      }
    ]
  });
  const payload = M.serializeBatchRun(run);
  const saved = payload.taskPoints[1];
  check('章内 tasks 被落盘', Array.isArray(saved.tasks) && saved.tasks.length, 2);
  check('tasks 完成状态保留', saved.tasks[0].state, 'done');
  check('tasks 未完成状态保留', saved.tasks[1].state, 'pending');
  check('tasks 保留 nativeTabSignature', saved.tasks[0].nativeTabSignature, 'sig-a');
  check('tasks 保留 nativeTabIndex', saved.tasks[1].nativeTabIndex, 1);
  check('tasks 保留 workId/jobId', saved.tasks[0].workId, 'w1');
  check('tasks 不含 nativeTab DOM 引用', saved.tasks.every(task => task.nativeTab === undefined), true);
  check('整个存档不含 DOM 引用', JSON.stringify(payload).includes('fakeDomNode'), false);

  // failedList 落盘
  const withFail = makeRun({
    failedList: [{ chapterIndex: 2, chapterLabel: '1.3 章节', knowledgeId: 'k3', reason: '无法导航', at: '2026-01-01T00:00:00.000Z' }]
  });
  const p2 = M.serializeBatchRun(withFail);
  check('failedList 被落盘', p2.failedList.length, 1);
  check('failedList 保留原因', p2.failedList[0].reason, '无法导航');
  check('failedList 保留章节标签', p2.failedList[0].chapterLabel, '1.3 章节');
}

// ==================== 8. 清除存档会取消挂起的防抖写入 ====================
//
// 旧实现 clearBatchProgress 只清存储、不清 batchProgressWriter 定时器：
// 跑完清档后，那一次 400ms 后的延迟写入会把旧进度重新写回去，
// 表现为“跑完了但又冒出上次的存档 / 提示恢复”。
{
  // 重新装配一个 clearTimeout 真正生效的模块。
  const realTimers = [];
  const p2 = [
    'const __store = new Map();',
    prelude
      .replace('const setTimeout = (fn) => { fn(); return 1; };', 'const setTimeout = (fn, ms) => { __timers.push(fn); return __timers.length; };')
      .replace('const clearTimeout = () => {};', 'const clearTimeout = (id) => { if (id) __timers[id - 1] = null; };'),
    'const __timers = [];',
    ...needed.map(extract),
    'module.exports = { saveBatchProgress, loadBatchProgress, clearBatchProgress, scheduleBatchProgressSave, __store, __timers };'
  ].join('\n\n');
  const mp2 = path.join(__dirname, '.build-progress-timers.js');
  fs.writeFileSync(mp2, p2);
  delete require.cache[require.resolve(mp2)];
  const T = require(mp2);

  T.saveBatchProgress(makeRun());
  check('定时器模块：清档前有存档', !!T.loadBatchProgress(), true);

  T.scheduleBatchProgressSave(makeRun());
  check('定时器模块：防抖写入已挂起', T.__timers.filter(Boolean).length, 1);

  T.clearBatchProgress();
  check('定时器模块：清档后存档为空', T.loadBatchProgress(), null);
  check('定时器模块：挂起的写入被取消', T.__timers.filter(Boolean).length, 0);

  // 手动触发一次，确认真的不会再写回去。
  T.__timers.forEach(fn => { if (fn) fn(); });
  check('定时器模块：取消后不会再写回旧进度', T.loadBatchProgress(), null);

  fs.unlinkSync(mp2);
}

// ==================== 9. 死 UI 已整块移除 ====================
//
// #xxt-batch-progress-card 的 CSS 默认 display:none，showBatchProgressCard
// 却执行 classList.remove('open') —— 该卡片永不显示，是一块死 UI。
// 源码注释已明确「进度统一显示在已打开的主面板中，不再额外遮住课程内容」，
// 因此整块移除而不是改成 add('open')（那会引入遮挡课程内容的浮窗）。
{
  check('已移除 batchProgressCard 变量', /batchProgressCard/.test(src), false);
  check('已移除 showBatchProgressCard', /showBatchProgressCard/.test(src), false);
  check('已移除 hideBatchProgressCard', /hideBatchProgressCard/.test(src), false);
  check('已移除进度卡片 CSS', /xxt-batch-progress-card/.test(src), false);
  check('已移除 xxt-batch-card-* 样式', /xxt-batch-card-/.test(src), false);
  check('弹层守护忽略正则已不含进度卡片',
    /const XXT_BLOCKING_LAYER_IGNORE = \/#xxt-panel\|#xxt-\.\*-modal\/;/.test(src), true);
  check('弹层守护 closest 已不含进度卡片',
    /node\.closest && node\.closest\('#xxt-panel'\)\)\) continue;/.test(src), true);
  check('自身 UI 选择器已不含进度卡片',
    /'#xxt-batch-progress-card'/.test(src), false);
  check('进度仍写主面板批量弹窗', /batchProgress\.textContent = message;/.test(src), true);
  check('进度仍写主面板实时进度条', /updateBatchLiveProgress\(message, detail, completed, total\);/.test(src), true);
}

fs.unlinkSync(modulePath);
console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
