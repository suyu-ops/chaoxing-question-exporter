// 自测区 / 考试作答页「后台拉全卷」模块的离线回归。
// 用真实的整卷预览页 fixture（接口 A 的返回结构）验证解析：
//   .questionLi[data] / .qnoRow>.qnoText / .colorShallow / input[name^=typeName]
//   / input[name=start] / .answerBg 选项 / 无 .eye_over
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { SRC, extractFunction } = require('./extract');

const src = fs.readFileSync(SRC, 'utf8');
const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'preview-24.html'), 'utf8');

// 抽取被测函数 + 它们依赖的纯函数（按源码顺序拼成一段可执行模块）。
const NAMES = [
  'parseExamPaperQuestions',
  'mergeExamPaperAnswers',
  'buildExamPaperExtractResult',
  'readExamAnsweringParams',
  'buildExamPreviewUrl',
  'buildExamQuestionUrl',
  'buildExamCompositeQuestion',
  'buildExamFillBlanksQuestion',
  'examCompositeSubItems',
  'examSubOptions',
  'examSubStemContent'
];

const CONST_NAMES = ['RICH_BLOCK_TAGS'];

const parts = [
  'const QUESTION_BANK_TYPES = ["单选","多选","填空","判断","简答"];',
  'const XXT_TYPE_LABELS = { "单选":"单选题","多选":"多选题","填空":"填空题","判断":"判断题","简答":"简答题" };',
  'const QUESTION_BANK_UNSURE = "不确定";',
  'const QUESTION_BANK_SLOTS = [...QUESTION_BANK_TYPES, QUESTION_BANK_UNSURE];',
  // 被抽出的函数会碰到与本用例无关的浏览器依赖，测试里给等价桩。
  'function decodeFontCipherText(text) { return String(text || ""); }',
  'function isXxtOwnUiElement() { return false; }',
  src.match(/const TYPE_RULES = \[[\s\S]*?\n {2}\];/)[0]
];
for (const name of CONST_NAMES) {
  const matched = src.match(new RegExp('const ' + name + ' = [^\\n]*;'));
  if (!matched) throw new Error('const not found: ' + name);
  parts.push(matched[0]);
}
for (const name of NAMES) parts.push(extractFunction(src, name));
parts.push(`module.exports = { ${NAMES.join(', ')} };`);

const modulePath = path.join(__dirname, '_exam-module.tmp.js');

// 被抽出的函数用了浏览器全局（Node / URLSearchParams），从 jsdom 窗口注入。
const baseDom = new JSDOM('<html><body></body></html>');
global.Node = baseDom.window.Node;
global.URLSearchParams = baseDom.window.URLSearchParams;
global.DOMParser = baseDom.window.DOMParser;
global.document = baseDom.window.document;

// 依赖自动补全：被测函数调用链很深，手工维护清单容易漏。
// 这里在 require 失败或试跑报 ReferenceError 时，按报错里的标识符回到源码里抽，抽不到再打桩。
const stubbed = [];
const fixtureDoc = new JSDOM(html).window.document;
const probeParams = { courseId: '1', classId: '2', testPaperId: '3', testUserRelationId: '4' };
function loadModule(probe) {
  for (let attempt = 0; attempt < 80; attempt++) {
    fs.writeFileSync(modulePath, parts.join('\n\n'), 'utf8');
    delete require.cache[require.resolve(modulePath)];
    try {
      const mod = require(modulePath);
      probe(mod); // 试跑一遍，让调用链上的缺失依赖也暴露出来
      return mod;
    } catch (err) {
      const m = /(\w+) is not defined/.exec(String(err && err.message));
      if (!m) throw err;
      const name = m[1];
      let code = null;
      try { code = extractFunction(src, name); } catch (e) {
        const c = src.match(new RegExp('const ' + name + ' = [^\\n]*;'));
        if (c) code = c[0];
      }
      if (!code) {
        code = `function ${name}() { return undefined; }`;
        stubbed.push(name);
      }
      // 函数声明会提升，插到导出前即可。
      parts.splice(parts.length - 1, 0, code);
    }
  }
  throw new Error('依赖自动补全超过上限');
}
const M = loadModule(mod => {
  // 用真实解析结果试跑，让调用链上的缺失依赖全部暴露（含复合题分支）。
  const parsed = mod.parseExamPaperQuestions(fixtureDoc);
  mod.mergeExamPaperAnswers(parsed, []);
  mod.buildExamPaperExtractResult(parsed, 'preview');
  mod.readExamAnsweringParams(fixtureDoc);
  mod.buildExamPreviewUrl('https://x', probeParams);
  mod.buildExamQuestionUrl('https://x', probeParams, 0);
});
if (stubbed.length) console.log('[桩] 源码中不存在的依赖已打桩：' + stubbed.join(', '));

const doc = fixtureDoc;
const list = M.parseExamPaperQuestions(doc);

const fails = [];
const ok = (cond, msg) => { if (cond) console.log('✓ ' + msg); else { console.log('✗ ' + msg); fails.push(msg); } };

console.log('解析到题目数 =', list.length);
ok(list.length === 24, '整卷预览页解析出 24 题');

ok(list.every(q => /^\d+$/.test(String(q.qid))), '每题都拿到 questionId（data 属性）');
ok(list.every(q => typeof q.qnum === 'number' && q.qnum >= 1), '每题都拿到题号');
ok(list.every(q => q.stem && q.stem.trim()), '每题都有题干');
ok(list.every(q => q.options.length === 0 || q.options.length >= 2), '选择题选项数 >= 2');
ok(list.every(q => !/\(\s*(单选题|多选题|填空题|判断题|简答题)\s*\)/.test(q.stem)),
  '题干里不残留「(单选题)」这类题型标签');
ok(list.every(q => !/^\s*\d+\s*[.、．]/.test(q.stem)), '题干里不残留题号前缀');

const nums = list.map(q => q.qnum);
ok(new Set(nums).size === nums.length, '题号无重复');
ok(Math.min(...nums) === 1 && Math.max(...nums) === 24, '题号覆盖 1..24');

const starts = list.map(q => q.startIndex);
ok(starts.every((v, i) => v === i), `start 序号连续 0..23（实际 ${starts.slice(0, 5).join(',')}…）`);

const choice = list.filter(q => q.options.length);
ok(choice.length > 0, `选择题 ${choice.length} 道`);
ok(choice.every(q => /^[A-Z]$/.test(q.options[0].letter || q.options[0].label || '')),
  '选项字母正确');

console.log('\n--- 题型分布 ---');
const dist = {};
list.forEach(q => { dist[q.type] = (dist[q.type] || 0) + 1; });
console.log(dist);
ok(Object.keys(dist).every(t => ['单选', '多选', '填空', '判断', '简答', '不确定'].includes(t)),
  '题型全部落在 6 个桶里');

console.log('\n--- 前 3 题 ---');
list.slice(0, 3).forEach(q => {
  console.log(`#${q.qnum} [${q.type}] ${q.stem.slice(0, 46)}`);
  q.options.forEach(o => console.log(`     ${o.letter}. ${String(o.text || o.content || '').slice(0, 34)}`));
});

// ---- 合并逻辑（接口 B 补答案）----
const base = list.slice();
const answers = base.map((q, i) => ({
  qid: q.qid,
  correctAnswer: 'AB',
  correctAnswerContent: [{ type: 'text', text: 'AB' }],
  myAnswer: 'A',
  explanation: '解析' + i,
  difficulty: '中等',
  maxScore: 5
}));
const merged = M.mergeExamPaperAnswers(base, answers);
ok(merged.length === 24, '合并后仍是 24 题（不因 qid 重复而膨胀）');
ok(merged.every(q => q.correctAnswer === 'AB' && q.myAnswer === 'A'), '答案按 questionId 正确回填');
ok(merged.every(q => q.explanation && q.difficulty && q.maxScore === 5), '解析/难度/分值一并回填');
ok(M.mergeExamPaperAnswers(base, []).length === 24, '答案接口全失败时不丢题');

// 重复 qid 的答案只生效一次
const dup = M.mergeExamPaperAnswers(base, [answers[0], answers[0]]);
ok(dup.length === 24, '重复 qid 的答案不会新增题目');

// ---- 结果构建 ----
const result = M.buildExamPaperExtractResult(merged, 'preview');
ok(!!result, 'buildExamPaperExtractResult 返回非空');
ok(Object.values(result.results).reduce((s, a) => s + a.length, 0) === 24, '结果总题数 24');
ok(result.hasCorrectAnswer === true, 'hasCorrectAnswer = true');
ok(result.hasMyAnswer === true, 'hasMyAnswer = true');
ok(result.typeOrder.length > 0, 'typeOrder 非空');
ok(M.buildExamPaperExtractResult([], 'preview') === null, '空列表返回 null（触发回落）');

// ---- URL 构造 ----
const params = {
  courseId: '268103679', classId: '161235546', testPaperId: '11581587',
  testUserRelationId: '172815465', enc: 'edc804b50df9dd85ca2a434c82d6bbf5',
  encRemainTime: '31535844', encLastUpdateTime: '1797326766272',
  cpi: '483975561', openc: 'ac668b5f6edefde0d206efcb6a744f22',
  examsystem: '0', qbanksystem: '0', qbankbackurl: ''
};
const previewUrl = M.buildExamPreviewUrl('https://mooc1.chaoxing.com/exam-ans', params);
ok(previewUrl.includes('/mooc2/exam/preview?'), '预览接口路径正确');
['courseId', 'classId', 'examRelationId', 'examRelationAnswerId', 'enc',
 'remainTimeParam', 'relationAnswerLastUpdateTime', 'newMooc', 'openc'].forEach(k => {
  ok(previewUrl.includes(k + '='), `预览 URL 含 ${k}`);
});
const qUrl = M.buildExamQuestionUrl('https://mooc1.chaoxing.com/exam-ans', params, 7);
ok(qUrl.includes('/exam/test/reVersionTestStartNew?'), '单题接口路径正确');
ok(qUrl.includes('start=7'), '单题 URL 的 start 正确');
ok(qUrl.includes('answeredView=1'), '单题 URL 带 answeredView=1（直接出答案面板）');
ok(qUrl.includes('tId=11581587') && qUrl.includes('id=172815465'), '单题 URL 用 tId/id 传试卷与作答记录');

// ---- 隐藏域读取 ----
const answerDom = new JSDOM(`<html><body>
  <input type="hidden" id="courseId" value="268103679">
  <input type="hidden" id="classId" value="161235546">
  <input type="hidden" id="testPaperId" value="11581587">
  <input type="hidden" id="testUserRelationId" value="172815465">
  <input type="hidden" id="enc" value="edc804b5">
  <input type="hidden" id="encRemainTime" value="31535844">
  <input type="hidden" id="encLastUpdateTime" value="1797326766272">
  <input type="hidden" id="cpi" value="483975561">
  <input type="hidden" id="openc" value="ac668b5f">
  <input type="hidden" id="selftestMode" value="1">
</body></html>`).window.document;
const read = M.readExamAnsweringParams(answerDom);
ok(!!read && read.selftest === true, '作答页隐藏域可读，且识别为自测模式');
const missing = new JSDOM('<html><body><input type="hidden" id="courseId" value="1"></body></html>').window.document;
ok(M.readExamAnsweringParams(missing) === null, '缺关键隐藏域 → 返回 null（非作答页，不拦截）');

fs.unlinkSync(modulePath);
console.log(fails.length ? `\n${fails.length} 项失败` : '\n全部通过');
process.exit(fails.length ? 1 : 0);
