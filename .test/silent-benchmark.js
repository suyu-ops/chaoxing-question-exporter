// 仅本地模拟接口和动态 iframe，保留真实调度和等待，用于版本间比较。
// node .test/silent-benchmark.js [safe|normal|fast] [章节数] [template]
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { SRC } = require('./extract');
const profile = process.argv[2] || 'safe';
const chapterCount = Number(process.argv[3] ?? 3);
assert.ok(['safe', 'normal', 'fast'].includes(profile));
assert.ok(Number.isInteger(chapterCount) && chapterCount > 0 && chapterCount <= 50);
const dom = new JSDOM('<body></body>', {
  url: 'https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/stu?courseid=12345&clazzid=12346',
  runScripts: 'outside-only', pretendToBeVisual: true
});
const w = dom.window;
const chapters = Object.fromEntries(Array.from({ length: chapterCount }, (_, i) => [String(10001 + i), i % 3 ? 2 : 3]));
const template = process.argv[4] === 'template';
const noQuiz = new Set(template ? Object.keys(chapters).slice(-2) : []);
const expected = Object.entries(chapters).reduce((sum, [id, n]) => sum + (noQuiz.has(id) ? 0 : n + 1), 0);
const expectedReads = Object.values(chapters).reduce((sum, n) => sum + n + 1, 0);
const catalog = Object.keys(chapters).map(id => '<div class="posCatalog_select" id="cur' + id + '">章节' + id + '</div>').join('');
let reads = 0, renders = 0, outstanding = 0, peak = 0;
w.Math.random = () => 0.5; // 使用各档区间中值
w.matchMedia = () => ({ matches: false, addEventListener() {} });
w.GM_getResourceText = () => '';
w.GM_getValue = (_, value) => value;
w.GM_setValue = () => {};
w.GM_xmlhttpRequest = req => {
  const url = new URL(req.url);
  let body = catalog;
  if (url.pathname.endsWith('/cards')) {
    const id = url.searchParams.get('knowledgeid');
    const index = Number(url.searchParams.get('num'));
    const n = Math.min(index + 1, chapters[id]);
    if (template && index >= chapters[id]) {
      body = '<input id="cardId" value=""><div class="func-pop">标注</div><div id="pageDiv">&nbsp;</div>' +
        '<div class="translationBox">翻译</div><script>var mArg = "";</script>';
    } else body = '<input id="cardId" value="c' + n + '">' + (n < chapters[id] || noQuiz.has(id) ? '<p>介绍</p>'
      : '<iframe module="work" data=\'{"jobid":"job' + id + '","workid":"w' + id + '"}\'></iframe>');
    reads++;
  } else assert.ok(url.pathname.endsWith('/studentstudycourselist'));
  peak = Math.max(peak, ++outstanding);
  const timer = setTimeout(() => {
    outstanding--;
    req.onload({ status: 200, responseText: body, finalUrl: req.url });
  }, 80);
  return { abort: () => clearTimeout(timer) };
};
new w.MutationObserver(records => {
  for (const r of records) for (const frame of r.addedNodes) {
    if (!frame.matches?.('iframe[data-xxt-batch-frame]')) continue;
    renders++;
    const knowledgeId = new URL(frame.src).searchParams.get('knowledgeid');
    const workIdentity = { courseId: '12345', clazzId: '12346', knowledgeId, jobId: 'job' + knowledgeId };
    const items = Array.from({ length: chapters[knowledgeId] + 1 }, (_, i) =>
      ({ stem: '题目' + knowledgeId + '-' + i, options: [] }));
    setTimeout(() => w.dispatchEvent(new w.MessageEvent('message', {
      origin: 'https://mooc1.chaoxing.com', source: frame.contentWindow,
      data: { type: 'xxt-iframe-result', context: { workIdentity }, data: { typeOrder: ['判断'], results: { 判断: items } } }
    })), 315);
  }
}).observe(w.document.body, { childList: true });
// 直接点界面按钮，不覆盖批量逻辑、计时器或等待函数。
w.eval(fs.readFileSync(SRC, 'utf8'));
const $ = selector => w.document.querySelector(selector);
async function until(done) {
  const deadline = Date.now() + 10000 + 9000 * chapterCount;
  while (!done()) {
    if (Date.now() > deadline) throw Error('测试超时');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}
setImmediate(async () => {
  try {
    $('[data-pacing="' + profile + '"]').click();
    $('#xxt-btnBatchExtract').click();
    assert.equal($('#xxt-batch-mode').value, 'silent');
    await until(() => !$('#xxt-batch-start').disabled);
    const start = performance.now();
    $('#xxt-batch-start').click();
    await until(() => $('#xxt-batch-progress').textContent.includes('批量提取完成'));
    const status = $('#xxt-batch-progress').textContent;
    console.log({ profile, ms: Math.round(performance.now() - start), status, reads, renders, peak });
    assert.ok(status.includes((chapterCount - noQuiz.size) + ' 个章节测验，累计 ' + expected + ' 题'));
    if (template) assert.ok(status.includes(noQuiz.size + ' 节无测验'));
    assert.equal($('[data-fail-close]'), null);
    assert.equal(renders, chapterCount - noQuiz.size);
    assert.equal(reads, expectedReads);
    assert.equal(peak, 1);
    assert.equal(w.document.querySelectorAll('iframe[data-xxt-batch-frame]').length, 0);
    const log = $('[data-batch-live-log]');
    assert.ok(log.childElementCount <= 120 && log.textContent.includes('批量提取结束'));
    assert.equal(log.childElementCount, Number($('[data-batch-live-log-count]').textContent));
  } catch (err) { console.error(err); process.exitCode = 1; }
  finally { w.close(); }
});
