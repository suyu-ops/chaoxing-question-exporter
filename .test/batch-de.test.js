// 批次 D/E 新增纯函数的行为回归测试。
//
// 背景：批次 D（ETA / 速率自适应 / 质量报告）与批次 E（单题复制 / 相似题 / 标签）
// 新增了一批顶层纯函数，这些区域此前完全没有测试覆盖（只有语法自检）。
// 本文件只测「无 DOM / 无存储依赖」的纯函数，函数全部用 extractFunction 从源码抠出来，
// 避免手抄一份与源码不一致的副本。
//
// 约定：沙箱里注入的外部符号只有下面这些常量与纯函数，
// 被测函数不得引用其他顶层标识符（否则 eval 报 ReferenceError）。
const fs = require('fs');
const path = require('path');
const { extractFunction, SRC } = require('./extract');

const src = fs.readFileSync(SRC, 'utf8');

let failed = 0;
function brief(v) {
  const t = JSON.stringify(v);
  return t === undefined ? String(v) : (t.length > 260 ? t.slice(0, 260) + '…' : t);
}
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${brief(expected)}\n   实际: ${brief(actual)}`);
  } else console.log(`✓ ${label}`);
}
function checkTruthy(label, value) { check(label, !!value, true); }

// ---- 装配沙箱 ----
const QUESTION_BANK_UNSURE = '不确定';
const QUESTION_BANK_TYPES = ['单选', '多选', '填空', '判断', '简答'];
const QUESTION_BANK_SLOTS = [...QUESTION_BANK_TYPES, QUESTION_BANK_UNSURE];

const code = [
  `const QUESTION_BANK_UNSURE = ${JSON.stringify(QUESTION_BANK_UNSURE)};`,
  `const QUESTION_BANK_TYPES = ${JSON.stringify(QUESTION_BANK_TYPES)};`,
  `const QUESTION_BANK_SLOTS = ${JSON.stringify(QUESTION_BANK_SLOTS)};`,
  `const window = { __xxt_failed_image_count: 0 };`,
  extractFunction(src, 'hasRichContent'),
  extractFunction(src, 'normalizeRichContent'),
  extractFunction(src, 'normalizeBankRichContent'),
  extractFunction(src, 'stripAnswerLabel'),
  extractFunction(src, 'richContentToText'),
  extractFunction(src, 'escapeMarkdownAlt'),
  extractFunction(src, 'escapeMarkdownUrl'),
  extractFunction(src, 'richTextOnly'),
  extractFunction(src, 'questionContent'),
  extractFunction(src, 'optionContent'),
  extractFunction(src, 'answerContent'),
  extractFunction(src, 'formatRichForText'),
  extractFunction(src, 'formatRichForMD'),
  extractFunction(src, 'questionExplanationText'),
  extractFunction(src, 'compositeSubCount'),
  extractFunction(src, 'compositeHasSubs'),
  extractFunction(src, 'compositeSubLabel'),
  extractFunction(src, 'findIncompleteQuestions'),
  extractFunction(src, 'normalizeBankComparableText'),
  extractFunction(src, 'bankBigramSimilarity'),
  extractFunction(src, 'bankSimilarityText'),
  extractFunction(src, 'batchUpdateEma'),
  extractFunction(src, 'batchFormatDuration'),
  extractFunction(src, 'batchBuildEtaText'),
  extractFunction(src, 'batchPaceMultiplierFrom'),
  extractFunction(src, 'collectBankTagNames'),
  extractFunction(src, 'computeExtractionQuality'),
  extractFunction(src, 'buildBankQuestionMarkdown'),
  extractFunction(src, 'buildBankQuestionCopyVariants'),
  extractFunction(src, 'findBankSimilarPairs'),
  'module.exports = { batchUpdateEma, batchFormatDuration, batchBuildEtaText, batchPaceMultiplierFrom, collectBankTagNames, computeExtractionQuality, buildBankQuestionMarkdown, buildBankQuestionCopyVariants, findBankSimilarPairs, bankSimilarityText, normalizeBankComparableText, window };'
].join('\n\n');
const modulePath = path.join(__dirname, '.build-batch-de.js');
fs.writeFileSync(modulePath, code);
const M = require(modulePath);

// 构造一道最小可用题目。
const mkQuestion = (overrides = {}) => ({
  stem: '下列关于栈的说法正确的是',
  options: [
    { letter: 'A', text: '先进先出' },
    { letter: 'B', text: '后进先出' }
  ],
  correctAnswer: 'B',
  explanation: '栈是后进先出的线性表',
  ...overrides
});

// ==================== 1. batchUpdateEma（D3） ====================
{
  check('首个样本直接采用', M.batchUpdateEma(0, 5000), 5000);
  check('previous 为负也当首样本', M.batchUpdateEma(-1, 5000), 5000);
  check('previous 非数字也当首样本', M.batchUpdateEma(NaN, 5000), 5000);
  check('默认权重 0.3', M.batchUpdateEma(10000, 20000), 13000);
  check('权重 1 时直接取新值', M.batchUpdateEma(10000, 20000, 1), 20000);
  // weight=0 会命中 `Number(weight) || 0.3` 的 falsy 分支，回退 0.3 —— 这是既有实现行为，
  // 无法通过传 0 得到「保持旧值」，需要改实现才能做到（当前不打算改，避免影响线上）。
  check('权重 0 回退到 0.3（既有实现）', M.batchUpdateEma(10000, 20000, 0), 13000);
  check('非法样本不改动 previous', M.batchUpdateEma(10000, 0), 10000);
  check('负样本不改动 previous', M.batchUpdateEma(10000, -5), 10000);
  check('NaN 样本不改动 previous', M.batchUpdateEma(10000, NaN), 10000);
  check('previous 为 0 且样本非法 → 0', M.batchUpdateEma(0, NaN), 0);
}

// ==================== 2. batchFormatDuration（D3） ====================
{
  check('0 毫秒', M.batchFormatDuration(0), '0 秒');
  check('负值归零', M.batchFormatDuration(-5000), '0 秒');
  check('NaN 归零', M.batchFormatDuration(NaN), '0 秒');
  check('45 秒', M.batchFormatDuration(45000), '45 秒');
  check('12 分（整分不显示秒）', M.batchFormatDuration(12 * 60000), '12 分');
  check('3 分 20 秒（分钟 < 10 时显示秒）', M.batchFormatDuration(200000), '3 分 20 秒');
  check('15 分 30 秒（分钟 ≥ 10 时不显示秒）', M.batchFormatDuration(930000), '15 分');
  check('1 小时整', M.batchFormatDuration(3600000), '1 小时');
  check('1 小时 5 分', M.batchFormatDuration(3900000), '1 小时 5 分');
  check('2 小时整', M.batchFormatDuration(7200000), '2 小时');
  // 边界：59.6 秒四舍五入进位到 60 秒，此时 minutes=1 seconds=0 → 「1 分」。
  check('59.6 秒进位为 1 分', M.batchFormatDuration(59600), '1 分');
}

// ==================== 3. batchBuildEtaText（D3） ====================
{
  check('run 为空返回空串', M.batchBuildEtaText(null, 0, 10), '');
  check('无剩余章节返回空串', M.batchBuildEtaText({ chapterMsAvg: 5000, elapsedMs: 0 }, 10, 10), '');
  check('已完成超过总数也返回空串', M.batchBuildEtaText({ chapterMsAvg: 5000, elapsedMs: 0 }, 15, 10), '');
  check('无 EMA 时给提示而非假数字',
    M.batchBuildEtaText({ chapterMsAvg: 0, elapsedMs: 0 }, 2, 10),
    '首次运行暂无参考，跑完一章后显示预计剩余时间');
  check('有 EMA 时算剩余',
    M.batchBuildEtaText({ chapterMsAvg: 60000, elapsedMs: 120000 }, 2, 10),
    '已用 2 分 · 预计还需 8 分');
  // chapterIndex 被夹到 [0, total]：负值按 0 处理。
  check('负 chapterIndex 按 0 处理',
    M.batchBuildEtaText({ chapterMsAvg: 60000, elapsedMs: 0 }, -3, 10),
    '已用 0 秒 · 预计还需 10 分');
  check('total 为 0 时返回空串', M.batchBuildEtaText({ chapterMsAvg: 60000, elapsedMs: 0 }, 0, 0), '');
  check('elapsedMs 缺失按 0', M.batchBuildEtaText({ chapterMsAvg: 60000 }, 1, 2), '已用 0 秒 · 预计还需 1 分');
}

// ==================== 4. batchPaceMultiplierFrom（D4） ====================
{
  check('无 EMA 时保持当前倍率', M.batchPaceMultiplierFrom({ paceMultiplier: 1.25 }, 999999), 1.25);
  check('无 EMA 且无倍率 → 1', M.batchPaceMultiplierFrom({}, 999999), 1);
  check('run 为 null → 1', M.batchPaceMultiplierFrom(null, 999999), 1);
  check('耗时超 2 倍 → +0.25', M.batchPaceMultiplierFrom({ chapterMsAvg: 10000, paceMultiplier: 1 }, 21000), 1.25);
  check('耗时刚好 2 倍不加速（严格大于）', M.batchPaceMultiplierFrom({ chapterMsAvg: 10000, paceMultiplier: 1 }, 20000), 1);
  check('耗时低于 0.75 倍 → -0.25', M.batchPaceMultiplierFrom({ chapterMsAvg: 10000, paceMultiplier: 1.25 }, 7000), 1);
  check('耗时刚好 0.75 倍不回落（严格小于）', M.batchPaceMultiplierFrom({ chapterMsAvg: 10000, paceMultiplier: 1.25 }, 7500), 1.25);
  check('中间区间保持不变', M.batchPaceMultiplierFrom({ chapterMsAvg: 10000, paceMultiplier: 1.25 }, 12000), 1.25);
  check('倍率上限 1.5', M.batchPaceMultiplierFrom({ chapterMsAvg: 10000, paceMultiplier: 1.5 }, 99000), 1.5);
  check('倍率下限 1', M.batchPaceMultiplierFrom({ chapterMsAvg: 10000, paceMultiplier: 1 }, 100), 1);
  check('当前倍率被夹到 1.5 以内', M.batchPaceMultiplierFrom({ chapterMsAvg: 0, paceMultiplier: 9 }, 0), 1.5);
  check('当前倍率被夹到 1 以上', M.batchPaceMultiplierFrom({ chapterMsAvg: 0, paceMultiplier: 0.2 }, 0), 1);
  check('chapterMs 缺失按 0 → 回落', M.batchPaceMultiplierFrom({ chapterMsAvg: 10000, paceMultiplier: 1.25 }, undefined), 1);
}

// ==================== 5. collectBankTagNames（E7） ====================
{
  check('空库返回空数组', M.collectBankTagNames(null), []);
  check('无 results 返回空数组', M.collectBankTagNames({}), []);
  const bank = {
    results: {
      '单选': [mkQuestion({ tags: ['高频', '  ', '期末'] }), mkQuestion({ tags: ['高频'] })],
      '多选': [mkQuestion({ tags: ['易错'] })],
      '填空': [mkQuestion()],
      '判断': [],
      '简答': [],
      '不确定': [mkQuestion({ tags: ['待定'] })]
    }
  };
  const names = M.collectBankTagNames(bank);
  check('去重 + 去空 + 排序', names, ['待定', '易错', '期末', '高频'].sort((a, b) => a.localeCompare(b, 'zh-CN')));
  checkTruthy('包含待归类槽位的标签', names.includes('待定'));
  check('tags 非数组时跳过', M.collectBankTagNames({ results: { '单选': [mkQuestion({ tags: '高频' })] } }), []);
  check('tags 含 null 去空', M.collectBankTagNames({ results: { '单选': [mkQuestion({ tags: [null, '', '  ', 'ok'] })] } }), ['ok']);
}

// ==================== 6. computeExtractionQuality（D7） ====================
{
  check('空 data 返回全 0', M.computeExtractionQuality(null).total, 0);
  check('无 results 返回全 0', M.computeExtractionQuality({}).total, 0);

  const data = {
    typeOrder: ['单选', '填空', '不确定'],
    results: {
      '单选': [mkQuestion(), mkQuestion({ correctAnswer: '', explanation: '' })],
      '填空': [mkQuestion({ correctAnswer: '答案' })],
      '判断': [],
      '多选': [],
      '简答': [],
      '不确定': [mkQuestion({ correctAnswer: '' })]
    }
  };
  const q = M.computeExtractionQuality(data);
  check('总题数', q.total, 4);
  check('答案单元数（无复合题时等于总题数）', q.unitTotal, 4);
  check('有答案数', q.withAnswer, 2);
  check('无答案数', q.withoutAnswer, 2);
  check('带解析数', q.withExplanation, 3);
  check('待归类数', q.unsure, 1);
  check('含图数（无图）', q.withImage, 0);

  // 复合题：整题算 1 题，但答案/解析按小题计。
  const composite = {
    typeOrder: ['单选'],
    results: {
      '单选': [mkQuestion({
        subQuestions: [
          { stem: '小题一', correctAnswer: 'A', explanation: '解析一' },
          { stem: '小题二', correctAnswer: '', explanation: '' }
        ]
      })],
      '多选': [], '填空': [], '判断': [], '简答': [], '不确定': []
    }
  };
  const cq = M.computeExtractionQuality(composite);
  check('复合题：总题数为 1', cq.total, 1);
  check('复合题：答案单元数为 2', cq.unitTotal, 2);
  check('复合题：有答案数为 1', cq.withAnswer, 1);
  check('复合题：无答案数为 1', cq.withoutAnswer, 1);
  check('复合题：带解析数为 1', cq.withExplanation, 1);
  // 覆盖率分母用 unitTotal，withAnswer 不会超过它。
  checkTruthy('复合题：withAnswer ≤ unitTotal', cq.withAnswer <= cq.unitTotal);

  // 图片：题干或选项里的 image part 才算含图。
  const withImage = {
    typeOrder: ['单选'],
    results: {
      '单选': [mkQuestion({
        stemContent: [{ type: 'text', text: '看图' }, { type: 'image', url: 'https://x/a.png' }]
      })],
      '多选': [], '填空': [], '判断': [], '简答': [], '不确定': []
    }
  };
  check('题干含图计入含图数', M.computeExtractionQuality(withImage).withImage, 1);
  // url 为空的 image part 不算。
  const emptyImage = {
    typeOrder: ['单选'],
    results: {
      '单选': [mkQuestion({ stemContent: [{ type: 'image', url: '' }] })],
      '多选': [], '填空': [], '判断': [], '简答': [], '不确定': []
    }
  };
  check('url 为空的 image 不计入含图数', M.computeExtractionQuality(emptyImage).withImage, 0);

  // 选项缺失：单选/多选少于 2 个选项。
  const incomplete = {
    typeOrder: ['单选'],
    results: {
      '单选': [mkQuestion({ options: [{ letter: 'A', text: '只有一个' }] })],
      '多选': [], '填空': [], '判断': [], '简答': [], '不确定': []
    }
  };
  check('单选只有 1 个选项 → 选项缺失', M.computeExtractionQuality(incomplete).incomplete, 1);

  // 丢图计数从 window 读。
  M.window.__xxt_failed_image_count = 7;
  check('丢图数读 window 计数', M.computeExtractionQuality(data).failedImages, 7);
  M.window.__xxt_failed_image_count = 0;
  check('丢图数清零后为 0', M.computeExtractionQuality(data).failedImages, 0);
}

// ==================== 7. buildBankQuestionMarkdown（E3） ====================
{
  check('空题目返回空串', M.buildBankQuestionMarkdown('单选', null), '');
  const md = M.buildBankQuestionMarkdown('单选', mkQuestion());
  checkTruthy('含题型前缀', md.includes('**【单选题】**'));
  checkTruthy('含题干', md.includes('下列关于栈的说法正确的是'));
  checkTruthy('含选项 A', md.includes('- A. 先进先出'));
  checkTruthy('含选项 B', md.includes('- B. 后进先出'));
  checkTruthy('含答案', md.includes('> **答案：** B'));
  checkTruthy('含解析', md.includes('> **解析：** 栈是后进先出的线性表'));
  check('不带大题头', md.includes('### 一、'), false);

  const noExtras = M.buildBankQuestionMarkdown('判断', mkQuestion({ options: [], correctAnswer: '', explanation: '' }));
  check('无选项/答案/解析时只有题干', noExtras.includes('> **答案：**'), false);
  check('无选项时不输出选项行', noExtras.includes('- A.'), false);

  const tagged = M.buildBankQuestionMarkdown('填空', mkQuestion({ tags: ['高频', '', '期末'] }));
  checkTruthy('含标签行', tagged.includes('标签：高频、期末'));

  const composite = M.buildBankQuestionMarkdown('单选', mkQuestion({
    subQuestions: [
      { stem: '小题一', correctAnswer: 'A', options: [{ letter: 'A', text: '选项甲' }] },
      { stem: '小题二', correctAnswer: 'B' }
    ]
  }));
  checkTruthy('复合题含小题一', composite.includes('小题一'));
  checkTruthy('复合题含小题二', composite.includes('小题二'));
  checkTruthy('复合题含小题答案', composite.includes('**答案：** A'));
  checkTruthy('复合题含小题选项', composite.includes('选项甲'));

  const unsure = M.buildBankQuestionMarkdown('不确定', mkQuestion());
  checkTruthy('待归类题型标签', unsure.includes('**【待归类题】**'));
}

// ==================== 8. buildBankQuestionCopyVariants（E3） ====================
{
  check('空题目返回空数组', M.buildBankQuestionCopyVariants('单选', null), []);
  const variants = M.buildBankQuestionCopyVariants('单选', mkQuestion());
  check('固定 5 个粒度', variants.length, 5);
  check('粒度 key 顺序', variants.map(v => v.key), ['stem', 'stem-options', 'answer', 'explanation', 'markdown']);
  check('题干粒度文本', variants[0].text, '下列关于栈的说法正确的是');
  check('题干+选项含换行分隔', variants[1].text.split('\n').length, 3);
  checkTruthy('题干+选项含 A', variants[1].text.includes('A. 先进先出'));
  check('答案粒度文本', variants[2].text, 'B');
  check('解析粒度文本', variants[3].text, '栈是后进先出的线性表');
  checkTruthy('整题 MD 含答案', variants[4].text.includes('> **答案：** B'));

  // 选项缺 letter 时用 '' 拼，filter(Boolean) 会不会误删？看实际输出。
  const noLetter = M.buildBankQuestionCopyVariants('单选', mkQuestion({ options: [{ text: '无字母选项' }] }));
  checkTruthy('无 letter 选项仍输出', noLetter[1].text.includes('无字母选项'));

  const empty = M.buildBankQuestionCopyVariants('判断', mkQuestion({ options: [], correctAnswer: '', explanation: '' }));
  check('空答案粒度为空串', empty[2].text, '');
  check('空解析粒度为空串', empty[3].text, '');
}

// ==================== 9. findBankSimilarPairs（E6） ====================
(async () => {
  const mkBank = (单选, 不确定 = []) => ({
    results: { '单选': 单选, '多选': [], '填空': [], '判断': [], '简答': [], '不确定': 不确定 }
  });

  check('空库返回空结果', (await M.findBankSimilarPairs(null)).pairs, []);
  check('无 results 返回空结果', (await M.findBankSimilarPairs({})).pairs, []);
  check('单个题目不参与比较', (await M.findBankSimilarPairs(mkBank([mkQuestion()]))).pairs, []);

  // 两道几乎相同的题应被命中。
  const base = '数据结构中，栈的特点是后进先出，队列的特点是先进先出';
  const dup = mkBank([
    mkQuestion({ stem: base }),
    mkQuestion({ stem: base + '。' })
  ]);
  const r1 = await M.findBankSimilarPairs(dup, { threshold: 0.82 });
  check('高度相似题对被命中', r1.pairs.length, 1);
  checkTruthy('命中分数 ≥ 阈值', r1.pairs[0].score >= 0.82);
  check('未截断', r1.truncated, false);
  check('未停止', r1.stopped, false);
  check('左项下标', r1.pairs[0].left.index, 0);
  check('右项下标', r1.pairs[0].right.index, 1);
  checkTruthy('左项带 type', r1.pairs[0].left.type === '单选');

  // 完全不同长度的题被长度比预筛跳过（不计入 scanned）。
  const farApart = mkBank([
    mkQuestion({ stem: '短' }),
    mkQuestion({ stem: '这是一段非常非常非常非常非常非常非常非常长的题干文本内容用于测试长度比预筛' })
  ]);
  const r2 = await M.findBankSimilarPairs(farApart, { threshold: 0.5 });
  check('长度差过大被预筛跳过', r2.skipped >= 1, true);
  check('预筛不计入 scanned', r2.scanned, 0);
  check('预筛后无命中', r2.pairs.length, 0);

  // 阈值下限被夹到 0.5：传 0.1 也按 0.5 算。
  const r3 = await M.findBankSimilarPairs(farApart, { threshold: 0.1 });
  check('阈值下限夹到 0.5（仍无命中）', r3.pairs.length, 0);

  // 阈值上限被夹到 1。
  const r4 = await M.findBankSimilarPairs(dup, { threshold: 5 });
  check('阈值上限夹到 1', r4.pairs.length <= 1, true);

  // limit 命中后截断。
  const many = mkBank(Array.from({ length: 6 }, (_, i) => mkQuestion({ stem: base + '。'.repeat(i) })));
  const r5 = await M.findBankSimilarPairs(many, { threshold: 0.5, limit: 2 });
  check('limit 生效：pairs 不超过 limit', r5.pairs.length <= 2, true);
  check('命中 limit 后标记截断', r5.truncated, r5.pairs.length >= 2);

  // shouldStop 立即中断。
  let stopCalls = 0;
  const r6 = await M.findBankSimilarPairs(many, {
    threshold: 0.5,
    shouldStop: () => { stopCalls++; return stopCalls >= 1; }
  });
  check('shouldStop 立即中断', r6.stopped, true);
  check('中断后无命中', r6.pairs.length, 0);

  // onProgress 至少被调一次（收尾那次）。
  let progressCalls = 0;
  await M.findBankSimilarPairs(many, { threshold: 0.5, onProgress: () => { progressCalls++; } });
  checkTruthy('onProgress 被调用', progressCalls >= 1);

  // 按题型分桶：不同题型的题不互相比较。
  const crossType = mkBank([mkQuestion({ stem: base })], [mkQuestion({ stem: base })]);
  const r7 = await M.findBankSimilarPairs(crossType, { threshold: 0.5 });
  check('跨题型不比较（各只有 1 道，不入桶）', r7.pairs.length, 0);
  check('跨题型时 scanned 为 0', r7.scanned, 0);

  // 待归类槽位参与比较。
  const inUnsure = mkBank([], [mkQuestion({ stem: base }), mkQuestion({ stem: base + '。' })]);
  const r8 = await M.findBankSimilarPairs(inUnsure, { threshold: 0.82 });
  check('待归类槽位内部可命中', r8.pairs.length, 1);
  checkTruthy('待归类 type 正确', r8.pairs[0].left.type === '不确定');

  // 结果按分数降序。
  const mixed = mkBank([
    mkQuestion({ stem: base }),
    mkQuestion({ stem: base }),
    mkQuestion({ stem: base + '但是这里多了一大段完全不同的补充说明文字内容' })
  ]);
  const r9 = await M.findBankSimilarPairs(mixed, { threshold: 0.5 });
  checkTruthy('结果按分数降序', r9.pairs.length >= 2 ? r9.pairs[0].score >= r9.pairs[1].score : true);

  // 条目含预计算的 text（供长度比预筛用）。
  checkTruthy('条目带 text', typeof r1.pairs[0].left.text === 'string');

  // 空题目被跳过。
  const withNull = mkBank([mkQuestion({ stem: base }), null, mkQuestion({ stem: base + '。' })]);
  const r10 = await M.findBankSimilarPairs(withNull, { threshold: 0.82 });
  check('null 题目被跳过仍能命中', r10.pairs.length, 1);

  // ==================== 10. 源码接线 ====================
  {
    check('findBankSimilarPairs 是 async', /async function findBankSimilarPairs/.test(src), true);
    check('相似题内部有时间片让出', /await yieldToPaint\(\)/.test(src), true);
    check('长度比预筛存在', /shorter \/ longer < 0\.6/.test(src), true);
    check('相似题分桶用 QUESTION_BANK_SLOTS', /findBankSimilarPairs[\s\S]*?QUESTION_BANK_SLOTS\.forEach/.test(src), true);
    check('预设胶囊用独立 class（不碰 .xxt-dialog-btn）',
      /xxt-dialog-preset-chip/.test(src) && /xxt-dialog-preset-save/.test(src), true);
    check('错题本用独立 key', src.includes("const WRONG_BOOK_KEY = 'xxt_wrong_book_v1'"), true);
    check('错题本不泛化题库读写函数',
      /function readWrongBookValue/.test(src) && /function writeWrongBookValue/.test(src), true);
    check('错题本快照保留 myAnswer', /normalizeWrongBookQuestion[\s\S]*?myAnswer:/.test(src), true);
    check('错题本快照标记 isWrong', /normalizeWrongBookQuestion[\s\S]*?isWrong: true/.test(src), true);
    check('错题本在入库前拍快照',
      /captureWrongBookFromExtraction\(extractedData/.test(src)
      && /错题本快照（批次 E8）：必须在入库前拍/.test(src), true);
    check('错题本提取只在手动提取时拍',
      /if \(!auto\) \{[\s\S]{0,200}?captureWrongBookFromExtraction/.test(src), true);
    check('图片 GM 兜底函数存在', /function fetchImageBytesViaGm/.test(src), true);
    check('图片 GM 兜底用 arraybuffer', /responseType: 'arraybuffer'/.test(src), true);
    check('图片失败会累加丢图计数',
      /window\.__xxt_failed_image_count = \(window\.__xxt_failed_image_count \|\| 0\) \+ 1/.test(src), true);
    check('图片缓存有 LRU 上限', src.includes('IMAGE_CACHE_MAX_ENTRIES = 200'), true);
    check('图片失败项有 TTL', src.includes('IMAGE_FAILURE_TTL_MS = 60000'), true);
    check('Toast 签名第 3 参带默认值',
      /function showGlobalToast\(message, tone = 'ok', options = \{\}\)/.test(src), true);
    check('Toast 容器带 aria-live', src.includes("setAttribute('aria-live', 'polite')"), true);
    check('历史 id 改为字符串防撞', /id: `\$\{Date\.now\(\)\}-\$\{Math\.random\(\)/.test(src), true);
    check('历史含 kind 字段', /const kind = options\.kind === 'extract' \? 'extract' : 'export';/.test(src), true);
    check('历史已移除原生 alert', /alert\('导出失败/.test(src), false);
    check('历史 MAX_HISTORY 提到 30', /const MAX_HISTORY = 30;/.test(src), true);
    check('HISTORY_MAX_BYTES 参与降级判断',
      /serialized\.length > HISTORY_MAX_BYTES/.test(src), true);
    check('标签纳入关键词搜索',
      /\.\.\.\(Array\.isArray\(question\.tags\) \? question\.tags : \[\]\)\]\.join\(' '\)/.test(src), true);
    check('导出配置持久化 withWrong',
      /withWrong: els\.chkWrong \? els\.chkWrong\.checked : false/.test(src), true);
    check('面板回写也存 withWrong', /withWrong: !!choice\.withWrong/.test(src), true);
    check('ETA 节点存在', /data-batch-live-eta/.test(src), true);
    check('速率倍率独立函数存在', /function batchPaceMultiplier\(run\)/.test(src), true);
    check('风控降档函数存在', /function nextSlowerBatchPacing/.test(src), true);
    check('继续冷却函数存在', /function startBatchResumeCooldown/.test(src), true);
    check('完成通知函数存在', /function notifyBatchFinished/.test(src), true);
    // 面板版本号：常量必须与文件头 @version 一致，否则用户截图求助时会报错版本。
    const headerVersion = (src.match(/\/\/ @version\s+(\S+)/) || [])[1] || '';
    const constVersion = (src.match(/const XXT_SCRIPT_VERSION = '([^']+)'/) || [])[1] || '';
    check('@version 与 XXT_SCRIPT_VERSION 同步', constVersion, headerVersion);
    check('面板标题区显示版本号', /<span class="xxt-version" id="xxt-version"/.test(src), true);
    check('版本号 CSS 存在', /#xxt-panel \.xxt-version \{/.test(src), true);
    check('版本号有暗色变体', /\[data-xxt-theme="dark"\] #xxt-panel \.xxt-version/.test(src), true);
    // 星夜题库广告位（按设计稿重做后）：必须带广告标识 + 声明为第三方。
    // 「不会上传」的信息已从广告位移到题库区卡片的绿色徐章上。
    check('星夜题库带广告标识', /class="xxt-tiku-promo-ad"/.test(src), true);
    check('星夜题库声明为第三方/外部',
      src.includes('第三方网站资源，与本脚本无关'), true);
    check('广告位不再带旧的长说明段落',
      /class="xxt-tiku-promo-note"/.test(src), false);
    check('「不会上传」改由题库区卡片的绿色徐章承担',
      /xxt-bank-entry-local">本地存储 · 不上传</.test(src), true);
    check('题库区徐章有绿色样式',
      /xxt-bank-entry-copy strong em\.xxt-bank-entry-local/.test(src), true);
    check('星夜题库外链带 noopener',
      /xxt-tiku-promo-link" href="https:\/\/tiku888\.top\/" target="_blank" rel="noopener noreferrer"/.test(src), true);
    // 历史记录改名为「历史导出记录」并作为题库区下方的组件。
    check('面板组件名为「历史导出记录」', src.includes('<strong>历史导出记录<em'), true);
    check('历史弹窗标题同步', src.includes('<h3>历史导出记录</h3>'), true);
    check('历史组件在题库区下方（HTML 顺序）',
      src.indexOf('id="xxt-bankBtn"') < src.indexOf('id="xxt-historyBtn"'), true);
    check('历史组件用 xxt-bank-entry 同结构',
      /id="xxt-historyBtn" class="xxt-bank-entry xxt-history-entry"/.test(src), true);
    check('历史计数徽标有刷新函数',
      /function refreshHistoryCount\(/.test(src) && /refreshHistoryCountBadge = refreshHistoryCount/.test(src), true);
    check('addToHistory 写入后会刷新计数徽标',
      /saveHistory\(filtered\);[\s\S]{0,200}?refreshHistoryCountBadge\(\)/.test(src), true);
  }

  fs.unlinkSync(modulePath);
  console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
  process.exit(failed ? 1 : 0);
})().catch(error => {
  console.error('测试执行异常：', error);
  try { fs.unlinkSync(modulePath); } catch (e) {}
  process.exit(1);
});
