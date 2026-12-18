// 在 jsdom 中运行完整用户脚本，覆盖跨组件的数据保真和交互。
// node .test/fix-regression.test.js
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const { SRC } = require('./extract');

const dom = new JSDOM('<!doctype html><body></body>', {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork',
  runScripts: 'outside-only',
  pretendToBeVisual: true
});
const w = dom.window;
const gm = new Map();
const downloads = [];
const errors = [];
w.addEventListener('error', event => errors.push(event.message));
w.GM_getValue = (key, fallback) => gm.get(key) ?? fallback;
w.GM_setValue = (key, value) => { gm.set(key, value); };
w.GM_getResourceText = () => '';
w.GM_xmlhttpRequest = () => { throw Error('离线测试不允许发起网络请求'); };
w.matchMedia = () => ({ matches: false, addEventListener() {} });
w.URL.createObjectURL = blob => { downloads.push(blob); return 'blob:test'; };
w.URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = () => {};

// 只在测试窗口暴露接口，不修改用户脚本。
const src = fs.readFileSync(SRC, 'utf8');
w.eval(src.replace(/\}\)\(\);\s*$/, `
  window.testApi = {
    extractFromRoot, makeEmptyQuestionBank, mergeExtractedDataIntoBank, mergeBatchChapterResult,
    findIncompleteQuestions, normalizeWrongBookQuestion, normalizeBankQuestion, normalizeQuestionBankState,
    createExtractedDataFromResults, mergeExamPaperAnswers, buildPdfHTML, generateWordBlob,
    parseExamPaperQuestions, buildExamPaperExtractResult,
    xxtUnzip, xxtReadZipEntry, saveHistory, loadHistory, createPanel, getSelectedQuestionCount,
    applyEditorAiAnswer, xxtChooseExportOptions, readQuestionBankValue, writeQuestionBankValue,
    get data() { return extractedData; },
    setData(results) {
      resetExportQuestionSelection();
      extractedData = createExtractedDataFromResults(results, Object.keys(results), '示例');
      renderStats({ stat: document.getElementById('xxt-stat') });
    },
    resetStorage() { gmStorageIsSync = null; },
    bankKey: QUESTION_BANK_KEY
  };
})();`));
const api = w.testApi;
const $ = selector => w.document.querySelector(selector);
const click = selector => $(selector).click();
const rich = text => [{ type: 'text', text }];
const flat = data => Object.values(data.results).flat();
const counts = data => {
  const list = flat(data);
  return [list.length, list.filter(q => q.subQuestions?.length).length,
    list.reduce((n, q) => n + (q.subQuestions?.length || 0), 0)];
};
const fixture = name => new w.DOMParser().parseFromString(
  fs.readFileSync(path.join(__dirname, 'fixtures', name + '.html'), 'utf8'), 'text/html'
);
let failed = 0;
function check(label, actual, expected) {
  if (JSON.stringify(actual) === JSON.stringify(expected)) console.log('✓ ' + label);
  else {
    failed++;
    console.error('✗ ' + label, { expected, actual });
  }
}

async function exportFile(format, withAnswers, withExplanation) {
  const before = downloads.length;
  click('#xxt-btnDownload');
  click('[data-fmt="' + format + '"] input');
  for (const [key, value] of Object.entries({ withAnswers, withExplanation })) {
    const input = $('[data-opt="' + key + '"]');
    if (input.checked !== value) input.click();
  }
  click('[data-dialog-ok]');
  await new Promise(resolve => setTimeout(resolve, 0));
  check(format + ' 生成文件', downloads.length, before + 1);
  return downloads.at(-1).text();
}

async function run() {
  const data = api.extractFromRoot(fixture('zuoye-19types'));
  const expected = [62, 7, 21];
  check('样例整题、复合题和小题数', counts(data), expected);
  const merged = api.mergeExtractedDataIntoBank(api.makeEmptyQuestionBank('本地'), data);
  check('入库保留所有复合题', counts(merged.bank), expected);
  const exam = api.buildExamPaperExtractResult(api.parseExamPaperQuestions(fixture('preview-24')), 'preview');
  const examBank = api.mergeExtractedDataIntoBank(api.makeEmptyQuestionBank('整卷'), exam);
  check('试卷中的重复题只在入库时合并', counts(examBank.bank), [23, 3, 12]);
  check('两道同题干、不同小题的阅读题仍独立', flat(examBank.bank).filter(q => [13, 14].includes(q.qnum)).length, 2);
  check('第 17 和 18 题的题面确实相同', flat(exam).filter(q => [17, 18].includes(q.qnum))
    .every(q => q.stem === examBank.skippedDetails[0].stem && !q.options.length), true);
  const batch = { results: {}, typeOrder: [], added: 0, skipped: 0, answersFilled: 0 };
  api.mergeBatchChapterResult(batch, data, { label: '第一章' });
  check('章节合并保留所有复合题', counts(batch), expected);
  check('完形填空按小题校验选项', api.findIncompleteQuestions(data).length, 0);
  const cloze = flat(data).find(q => q.compositeType === '完型填空');
  const wrongCloze = api.normalizeWrongBookQuestion(cloze);
  check('错题本保留空题干小题', wrongCloze.subQuestions?.length, cloze.subQuestions.length);
  const missing = structuredClone(cloze);
  missing.subQuestions[0].options = [];
  check('仍能识别真正缺选项的小题', api.findIncompleteQuestions({ results: { 单选: [missing] } }).length, 1);

  const scored = score => ({ stem: '分数测试', myAnswer: 'B', score, maxScore: 5, options: [] });
  const graded = api.createExtractedDataFromResults({ 单选: [scored(0), scored(2), scored(5), scored(null)] }, ['单选']);
  check('仅满分允许用作答推导答案', graded.results.单选.map(q => q.correctAnswer), ['', '', 'B', '']);
  check('错题汇总不能把错误作答列为正确答案', graded.textWrong.includes('正确答案: B'), false);
  const sub = { stem: '小题一', subType: '单选', myAnswer: 'B', correctAnswer: 'KEY_A',
    correctAnswerContent: rich('KEY_A'), explanation: '完整解析', judgeState: 'wrong' };
  const paper = { qid: '100', stem: '阅读文章', compositeType: '阅读理解',
    subQuestions: [{ stem: sub.stem, subType: sub.subType, options: [] }] };
  const filled = { ...paper, subQuestions: [sub] };
  const combined = api.mergeExamPaperAnswers([paper], [filled])[0].subQuestions[0];
  check('合并整卷小题的答案、作答和解析', [combined.correctAnswer, combined.myAnswer, combined.explanation],
    ['KEY_A', 'B', '完整解析']);
  const wrong = api.createExtractedDataFromResults({ 不确定: [filled] }, ['不确定'], '示例');
  const pdf = api.buildPdfHTML(wrong.results, wrong.typeOrder, '试卷', false, true);
  for (const [format, text] of [['TXT', wrong.textWrong], ['MD', wrong.textWrongMD], ['PDF', pdf]]) {
    check(format + ' 错题汇总展示小题和正确答案', text.includes('小题一') && text.includes('KEY_A'), true);
  }
  for (const bank of [false, true]) {
    const blob = await api.generateWordBlob(wrong.results, wrong.typeOrder, '测试', true, true, bank, true);
    const xml = await api.xxtReadZipEntry(await api.xxtUnzip(await blob.arrayBuffer()), 'word/document.xml');
    check((bank ? '题库导入' : '普通') + ' DOCX 保留小题答案和解析',
      [xml.split('KEY_A').length - 1, xml.includes('完整解析')], [bank ? 1 : 2, true]);
  }

  const option = { letter: 'B', text: 'A cat', content: rich('A cat') };
  check('已标选项保留英文冠词', api.normalizeBankQuestion({ stem: '题目', options: [option] }).options[0].text, 'A cat');
  check('布尔答案保留真假', [false, true].map(answer => api.normalizeBankQuestion({ stem: '题目', answer }).correctAnswer), ['错', '对']);
  const bank = { results: { 判断: [{ stem: '同一题' }, { stem: '同一题' }] } };
  check('多题库使用相同去重规则', api.normalizeQuestionBankState({ banks: [bank, bank] }).banks.map(b => b.results.判断.length), [1, 1]);
  api.saveHistory([{ title: '旧记录' }]);
  check('拒绝超限新记录', api.saveHistory([{ title: 'x'.repeat(530000) }, ...api.loadHistory()]), false);
  check('旧历史未丢失', api.loadHistory(), [{ title: '旧记录' }]);
  api.saveHistory([]);

  api.createPanel();
  api.setData(exam.results);
  const rawExam = JSON.parse(await exportFile('json', false, false)).banks[0];
  check('直接导出保留 24 题及全部小题', counts(rawExam), [24, 3, 12]);
  check('直接导出同时保留第 17 和 18 题', flat(rawExam).filter(q => [17, 18].includes(q.qnum)).length, 2);
  api.setData({ 判断: [{ stem: '判断一' }], 简答: [{ stem: '简答一' }, { stem: '简答二' }] });
  click('[data-stat-type="判断"]');
  click('#xxt-btnEdit');
  $('.xxt-editor-stem').value = '编辑后';
  click('#xxt-editor-save');
  if ($('#xxt-clearTypeFilter')) click('#xxt-clearTypeFilter');
  check('保存筛选分区不删除其他题型', flat(api.data).map(q => q.stem), ['编辑后', '简答一', '简答二']);
  click('[data-stat-type="判断"]');
  click('#xxt-btnEdit');
  click('.xxt-editor-card-head .xxt-editor-remove');
  click('#xxt-editor-save');
  check('删除筛选中的全部题目后仍可导出其他分区', api.getSelectedQuestionCount(), 2);
  api.setData({ 简答: [{ stem: '问答' }] });
  click('#xxt-btnEdit');
  api.applyEditorAiAnswer($('.xxt-editor-card'), { answer: '测试', explanation: '模型依据', confidence: 0.9 });
  $('.xxt-editor-explanation').value = '人工解析';
  $('.xxt-editor-explanation').dispatchEvent(new w.Event('input', { bubbles: true }));
  click('#xxt-editor-save');
  check('人工改写的解析优先', api.data.results.简答[0].explanation, '人工解析');
  api.setData({ 简答: [{ stem: '同名题' }, { stem: '同名题' }] });
  click('#xxt-btnEdit');
  $('.xxt-editor-select').click();
  click('#xxt-editor-save');
  check('同题面只勾一题只导出一题', api.getSelectedQuestionCount(), 1);

  api.setData({ 不确定: [filled] });
  const redacted = await exportFile('json', false, false);
  check('JSON 可排除小题答案及解析', [redacted.includes('KEY_A'), redacted.includes('完整解析')], [false, false]);
  const full = await exportFile('json', true, true);
  const imported = api.normalizeQuestionBankState(JSON.parse(full)).banks[0].results.不确定[0].subQuestions[0];
  check('JSON 重新导入保留答案和解析', [imported.correctAnswer, imported.explanation], ['KEY_A', '完整解析']);
  const txt = await exportFile('txt', true, true);
  check('首次 TXT 导出含解析', txt.includes('完整解析'), true);
  click('#xxt-historyBtn');
  const before = downloads.length;
  click('.xxt-history-download');
  check('历史重下载生成文件', downloads.length, before + 1);
  check('历史重下载保留解析', await downloads.at(-1).text(), txt);

  const options = api.xxtChooseExportOptions({ defaultValue: 'word', showBankImport: true, showWrong: true, showShuffle: true });
  click('[data-opt="bankImport"]');
  click('[data-fmt="txt"] input');
  check('切换到 TXT 解锁全部选项', ['withAnswers', 'shuffle', 'withWrong'].some(k => $('[data-opt="' + k + '"]').disabled), false);
  click('[data-dialog-cancel]');
  await options;
  for (const close of ['叉号', '遮罩', 'Escape']) {
    const pending = api.xxtChooseExportOptions();
    if (close === 'Escape') w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
    else click(close === '叉号' ? '[data-dialog-close]' : '.xxt-dialog-overlay');
    check(close + ' 关闭弹窗返回取消', await Promise.race([pending, new Promise(r => setTimeout(() => r('超时'), 100))]), null);
  }

  api.setData({ 简答: Array.from({ length: 100 }, (_, i) => ({ stem: '题目编号' + i })) });
  $('input[name="xxt-fmt"][value="txt"]').checked = true;
  $('#xxt-chkShuffle').checked = true;
  $('#xxt-chkAnswers').checked = false;
  let seed = 314;
  w.Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  click('#xxt-btnPreview');
  const page = () => $('#xxt-preview-content').textContent;
  const first = page();
  click('#xxt-preview-next');
  check('预览确实翻页', first !== page(), true);
  click('#xxt-preview-prev');
  check('乱序预览回退仍显示同一页', page() === first, true);

  const originalWrite = w.GM_setValue;
  gm.set(api.bankKey, JSON.stringify({ banks: [{ name: '旧题库' }] }));
  w.GM_setValue = () => { throw Error('模拟 GM 写入失败'); };
  api.writeQuestionBankValue({ banks: [{ name: '新题库' }] });
  w.GM_setValue = originalWrite;
  api.resetStorage();
  const latest = api.readQuestionBankValue();
  check('GM 恢复后保留新镜像', JSON.parse(latest).banks[0].name, '新题库');
  check('较新镜像已同步回 GM', gm.get(api.bankKey), latest);
  check('无浏览器运行时错误', errors, []);
  if (failed) process.exitCode = 1;
}
run().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => w.close());

