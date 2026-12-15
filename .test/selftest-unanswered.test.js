// 自测区 / 考试作答页「未作答却被判成错题」的回归。
//
// 根因：作答页有一个 id/name 都叫 answeredView 的隐藏域（value="1"）。
// 旧实现用 qEl.querySelector('input[name^="answer"]') 取已保存的作答值，
// answeredView 也以 "answer" 开头 → 未作答的题被读成「我的答案 = 1」，
// 与正确答案一比就整卷全判错题（实测 80 题全错）。
//
// fixture 来自真实自测卷（马克思主义基本原理考前题，80 题，未作答）：
//   selftest-preview.html = 整卷阅览接口（接口 A）返回
//   selftest-live.html    = 单题作答页（接口 B，answeredView=1）返回
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { SRC, extractFunction } = require('./extract');

const src = fs.readFileSync(SRC, 'utf8');
const previewHtml = fs.readFileSync(path.join(__dirname, 'fixtures', 'selftest-preview.html'), 'utf8');
const liveHtml = fs.readFileSync(path.join(__dirname, 'fixtures', 'selftest-live.html'), 'utf8');

const NAMES = [
  'parseExamPaperQuestions',
  'mergeExamPaperAnswers',
  'buildExamPaperExtractResult',
  'readExamAnsweringParams',
  'buildExamPreviewUrl',
  'buildExamQuestionUrl',
  'applyExamEyeAnswer',
  'buildExamCompositeQuestion',
  'buildExamFillBlanksQuestion',
  'examCompositeSubItems',
  'examSubOptions',
  'examSubStemContent',
  'recalculateExtractedMeta',
  'isDataAnswerWrong',
  'answersEqual',
  'judgementAnswerFromLetter',
  'xxtJudgeAnswerFromLetter',
  'normalizeChoiceAnswer',
  'normalizeJudgementAnswer',
  'normalizeAnswerText',
  'richTextOnly',
  'answerContent',
  'optionContent',
  'hasRichContent',
  'applyScoreDerivedAnswer',
  'rebuildDerivedQuestionFields',
  'formatRichForText'
];

const parts = [
  'const QUESTION_BANK_TYPES = ["单选","多选","填空","判断","简答"];',
  'const XXT_TYPE_LABELS = { "单选":"单选题","多选":"多选题","填空":"填空题","判断":"判断题","简答":"简答题" };',
  'const QUESTION_BANK_UNSURE = "不确定";',
  'const QUESTION_BANK_SLOTS = [...QUESTION_BANK_TYPES, QUESTION_BANK_UNSURE];',
  'function decodeFontCipherText(text) { return String(text || ""); }',
  'function isXxtOwnUiElement() { return false; }',
  src.match(/const TYPE_RULES = \[[\s\S]*?\n {2}\];/)[0]
];
for (const name of NAMES) parts.push(extractFunction(src, name));
parts.push(`module.exports = { ${NAMES.join(', ')} };`);

const modulePath = path.join(__dirname, '_selftest-module.tmp.js');
const baseDom = new JSDOM('<html><body></body></html>');
global.Node = baseDom.window.Node;
global.URLSearchParams = baseDom.window.URLSearchParams;
global.DOMParser = baseDom.window.DOMParser;
global.document = baseDom.window.document;

const stubbed = [];
const previewDoc = new JSDOM(previewHtml).window.document;
function loadModule(probe) {
  for (let attempt = 0; attempt < 80; attempt++) {
    fs.writeFileSync(modulePath, parts.join('\n\n'), 'utf8');
    delete require.cache[require.resolve(modulePath)];
    try {
      const mod = require(modulePath);
      probe(mod);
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
      if (!code) { code = `function ${name}() { return undefined; }`; stubbed.push(name); }
      parts.splice(parts.length - 1, 0, code);
    }
  }
  throw new Error('依赖自动补全超过上限');
}
const M = loadModule(mod => {
  const parsed = mod.parseExamPaperQuestions(previewDoc);
  mod.mergeExamPaperAnswers(parsed, []);
  mod.buildExamPaperExtractResult(parsed, 'preview');
  mod.recalculateExtractedMeta(mod.buildExamPaperExtractResult(parsed, 'preview'));
});
if (stubbed.length) console.log('[桩] 源码中不存在的依赖已打桩：' + stubbed.join(', '));

const fails = [];
const ok = (cond, msg) => { if (cond) console.log('✓ ' + msg); else { console.log('✗ ' + msg); fails.push(msg); } };

// ---- 1. 页面结构取证 ----
const liveDoc = new JSDOM(liveHtml).window.document;
const q0 = liveDoc.querySelector('.questionLi');
ok(!!q0.querySelector('input[name="answeredView"]'), '作答页存在 answeredView 隐藏域（干扰源）');
ok(q0.querySelector('input[name="answeredView"]').value === '1', 'answeredView 的值是 "1"（会被误当成我的答案）');
ok(!!q0.querySelector('input[name^="answer"]'), 'input[name^="answer"] 确实会先命中 answeredView');
const answerInputs = Array.from(q0.querySelectorAll('input[name]'))
  .filter(i => /^answer\d+$/.test(String(i.getAttribute('name'))));
ok(answerInputs.length === 1, '真正存作答值的是 name="answer<题号>"');
ok(answerInputs[0].value === '', '未作答时该 input 的 value 为空');

// ---- 2. applyExamEyeAnswer 不得把 answeredView 当成我的答案 ----
const probe = {
  myAnswer: '', correctAnswer: '', correctAnswerContent: [],
  explanation: '', difficulty: '', isWrong: false
};
M.applyExamEyeAnswer(probe, q0);
ok(probe.myAnswer === '', '未作答的题 myAnswer 保持为空（修复前是 "1"）');

const answered = new JSDOM(`<html><body><div class="questionLi">
  <input type="hidden" name="answeredView" value="1">
  <input type="hidden" name="answer892900953" value="B">
  <div class="eye_over"><span class="myanswer"></span><span class="yoursanswer">C</span></div>
</div></body></html>`).window.document.querySelector('.questionLi');
const probe2 = { myAnswer: '', correctAnswer: '', correctAnswerContent: [], explanation: '', isWrong: false };
M.applyExamEyeAnswer(probe2, answered);
ok(probe2.myAnswer === 'B', '已作答的题仍能从 answer<题号> 读到真实作答值');

// ---- 3. 整卷 80 题未作答 → 0 错题 ----
const baseList = M.parseExamPaperQuestions(previewDoc);
ok(baseList.length === 80, `整卷阅览接口解析出 80 题（实际 ${baseList.length}）`);

const liveOne = M.parseExamPaperQuestions(liveDoc);
ok(liveOne.length === 1, '单题作答页只解析出 1 题');
ok(baseList.every(q => !q.correctAnswer), '整卷阅览接口本身不带答案（答案由单题接口补）');
ok(liveOne[0].correctAnswer === 'C', '单题接口带正确答案');
ok(liveOne[0].myAnswer === '', '单题接口未作答时 myAnswer 为空');
const merged = M.mergeExamPaperAnswers(baseList, liveOne);
const built = M.buildExamPaperExtractResult(merged, 'preview');
ok(!!built, 'buildExamPaperExtractResult 返回非空');

const data = M.recalculateExtractedMeta(built);
const all = [];
Object.keys(data.results).forEach(k => data.results[k].forEach(q => all.push([k, q])));
ok(all.length === 80, '合并后 80 题');
ok(data.wrongCount === 0, `未作答时错题数为 0（实际 ${data.wrongCount}）`);
ok(all.every(([, q]) => q.isWrong === false), '没有任何一题被标记为错题');
ok(all.every(([, q]) => !q.myAnswer), '所有题 myAnswer 为空');
ok(data.hasMyAnswer === false, 'hasMyAnswer = false（未作答）');
ok(all.filter(([, q]) => q.correctAnswer).length === 1, '已合并的那 1 题拿到了正确答案');

// ---- 4. 反向用例：真答错仍要能判出来 ----
const wrongOne = M.parseExamPaperQuestions(new JSDOM(`<html><body><div class="questionLi">
  <input type="hidden" name="typeName1" value="单选题">
  <input type="hidden" name="start" value="0">
  <div class="mark_name"><span class="qnoRow"><span class="qnoText">1.</span></span><span class="colorShallow">(单选题)</span> 下列哪个是质数？</div>
  <div class="eye_over"><span class="myanswer">A</span><span class="yoursanswer">B</span></div>
</div></body></html>`).window.document);
ok(wrongOne.length === 1, '反向用例解析出 1 题');
const wrongBuilt = M.buildExamPaperExtractResult(wrongOne, 'preview');
const wrongData = M.recalculateExtractedMeta(wrongBuilt);
ok(wrongData.wrongCount === 1, '真答错（A vs B）仍判为错题');
ok(wrongData.hasMyAnswer === true, 'hasMyAnswer = true（已作答）');

fs.unlinkSync(modulePath);
console.log(fails.length ? `\n${fails.length} 项失败` : '\n全部通过');
process.exit(fails.length ? 1 : 0);
