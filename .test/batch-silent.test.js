// 在真实脚本面板里模拟课程服务，禁止任何外部请求。
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { SRC } = require('./extract');
const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures', name + '.html'), 'utf8');
const cards = fixture('study-cards');
const work = fixture('study-work');
const sample = new JSDOM(cards.replace(/<style[\s\S]*?<\/style>/gi, ''));
const doc = sample.window.document;
const value = id => doc.getElementById(id).value;
const courseId = value('courseId'), clazzId = value('clazzId'), chapter = value('knowledgeId');
const qp = new URLSearchParams({ courseid: courseId, clazzId, cpi: value('cpi') });
const original = 'https://mooc2-ans.chaoxing.com/mooc2-ans/mycourse/stu?' + qp;
const catalog = '<div class="posCatalog_select" id="cur' + chapter + '"><span class="posCatalog_name" onclick="getTeacherAjax(' +
  [courseId, clazzId, chapter].join(',') + ')">第一节</span></div><div class="posCatalog_select" id="cur99999">第二节</div>';
// 保留任务卡真实的翻译、标注、朗读控件，只替换正文及编号，模拟越界模板。
doc.querySelector('#pageDiv').innerHTML = '<p>&nbsp;\u200b<br></p>';
doc.querySelector('#cardId').value = '0';
doc.querySelectorAll('script').forEach(el => el.remove());
const emptyTemplate = doc.body.outerHTML.replace('</body>', '<script>var mArg = "";</script></body>');
sample.window.close();
const dom = new JSDOM('<!doctype html><body></body>', { url: original, runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
const $ = selector => w.document.querySelector(selector);
const click = selector => $(selector).click();
const check = (msg, ok) => { assert.ok(ok, msg); console.log('✓ ' + msg); };
const gm = new Map(), requests = [], errors = [];
let aborted = 0, handler;
w.addEventListener('error', event => errors.push(event.message));
w.matchMedia = () => ({ matches: false, addEventListener() {} });
w.GM_getResourceText = () => '';
w.GM_getValue = (key, fallback) => gm.get(key) ?? fallback;
w.GM_setValue = (key, val) => gm.set(key, val);
w.GM_xmlhttpRequest = req => {
  const url = new URL(req.url);
  requests.push({ url, method: req.method });
  const response = handler(url);
  if (response !== null) queueMicrotask(() => req.onload({ status: 200, finalUrl: req.url, ...response }));
  return { abort() { aborted++; req.onabort(); } };
};
function serve(url) {
  if (url.pathname.endsWith('/studentstudycourselist')) return { responseText: catalog };
  if (url.pathname === '/mooc2/work/list') return { responseText: w.homeworkListHtml };
  if (url.pathname === '/mooc-ans/mooc2/work/task') return { responseText: work };
  if (url.pathname.endsWith('/cards')) {
    const num = Number(url.searchParams.get('num'));
    return { responseText: ['<p>学习目标</p>', '<iframe data="{}" src="/video"></iframe>', cards, cards][num] || '' };
  }
  if (url.pathname.endsWith('/api/work')) return { responseText: work };
  throw Error('未知请求');
}
handler = serve;
const tick = () => new Promise(resolve => setImmediate(resolve));
const mode = val => {
  $('#xxt-batch-mode').value = val;
  $('#xxt-batch-mode').dispatchEvent(new w.Event('change', { bubbles: true }));
};
const src = fs.readFileSync(SRC, 'utf8')
  .replace('async function silentWork(run, context, entry, task) {', '$& if (window.quizMock) return window.quizMock(entry);')
  .replace('async function waitForBatchRun(run, duration) {', 'async function waitForBatchRun(run, duration) { duration = 1;')
  .replace('function startBatchDialogGuard() {', 'function startBatchDialogGuard() { window.touched = true;')
  .replace('function clickBatchBlockingDialogNext(host) {', 'function clickBatchBlockingDialogNext(host) { window.touched = true;')
  .replace('function activateBatchTaskPoint(entry, context) {', '$& window.touched = true; if (window.pageMock) { window.visited = entry.knowledgeId; return true; }')
  .replace('function navigateBatchVisibleTask(run, entry) {', '$& window.touched = true; if (window.pageMock) return;')
  .replace('function drainBatchBlockingDialogs(timeout = 2500) {', '$& if (window.pageMock) return;')
  .replace('function waitForBatchTaskPointActive(entry, timeout = 3500) {', '$& if (window.pageMock) return true;')
  .replace('function resolveBatchTaskPointTasks(entry) {', '$& if (window.pageMock) return [{ label: entry.label }];')
  .replace('function waitForBatchVisibleQuestions(run, previousSignature, previousMessageAt, timeout = 30000) {',
    '$& if (window.pageMock) return window.pageMock;')
  .replace("batchMode.addEventListener('change', refreshBatchScan);",
    'window.api={ startBatchExtraction: options => startBatchExtraction({ confirmed: true, ...(options || {}) }), startBatchHomeworkExtraction, silentHomeworkCatalog, stopBatchExtraction, silentWorkFrame, silentPage, getBatchCourseContext, ' +
    'serializeBatchRun, saveBatchProgress, adoptSavedBatchProgress, clearBatchResumeCooldown, loadSettings, get data(){return extractedData},' +
    'get run(){return batchExtractionRun}, get last(){return lastBatchRun}, get paused(){return batchPausedRun},get entries(){return batchEntries}}; $&');
w.eval(src);
async function main() {
  await tick();
  const api = w.api;
  w.document.title = '戏剧学-学习通';
  requests.length = 0;
  check('同时提供章节测验与作业的独立批量入口', $('#xxt-btnBatchExtract').textContent === '批量提取章节测验' &&
    $('#xxt-btnBatchHomework').textContent === '批量提取作业' &&
    $('#xxt-batch-title').textContent === '选择章节测验');
  handler = () => null;
  click('#xxt-btnBatchExtract');
  check('新批次默认接口静默，只发一次目录请求', $('#xxt-batch-mode').value === 'silent' &&
    requests.length === 1 && requests[0].url.pathname.endsWith('/studentstudycourselist'));
  check('加载目录时不能开始', $('#xxt-batch-start').disabled);
  mode('page');
  check('切换模式取消未完成的目录请求', aborted === 1);
  mode('silent');
  click('#xxt-batch-close');
  check('关闭面板取消目录请求', aborted === 2);
  handler = () => ({ status: 500 });
  click('#xxt-btnBatchExtract');
  await tick();
  check('目录接口失败显示原因和切换按钮，不自动翻页', $('#xxt-batch-note').textContent.includes('500') &&
    !$('#xxt-batch-page-fallback').classList.contains('xxt-hidden') && $('#xxt-batch-mode').value === 'silent' && !w.touched);
  w.document.body.insertAdjacentHTML('afterbegin', catalog);
  const beforeSwitch = requests.length;
  click('#xxt-batch-page-fallback');
  check('切换仅扫描可见目录，等待确认开始', $('#xxt-batch-mode').value === 'page' && api.entries.length === 1 &&
    !api.run && !w.touched && requests.length === beforeSwitch && $('#xxt-batch-page-fallback').classList.contains('xxt-hidden'));
  click('#xxt-batch-close');
  handler = () => ({ status: 429 });
  click('#xxt-btnBatchExtract');
  await tick();
  check('重新打开默认静默，遇到访问限制先提示恢复访问', $('#xxt-batch-mode').value === 'silent' &&
    $('#xxt-batch-note').textContent.includes('429') && $('#xxt-batch-page-fallback').classList.contains('xxt-hidden'));
  click('#xxt-batch-close');
  handler = serve;
  click('#xxt-btnBatchExtract');
  await tick();
  check('去重后识别两个章节', api.entries.length === 2 && api.entries[0].knowledgeId === chapter);
  click('[data-batch-select="1"]');
  requests.length = 0;
  await api.startBatchExtraction();
  check('从真实任务卡和测验页面提取四题', api.data?.total === 4);
  check('输出文件名包含课程名称和章节测验', api.data.title === '戏剧学－章节测验' &&
    $('#xxt-panel .xxt-filename').value.startsWith('戏剧学－章节测验'));
  check('只读所选章节，跳过文字、视频，重复卡片终止', requests.length === 5 &&
    requests.every(r => r.method === 'GET' && r.url.searchParams.get('knowledgeid') === chapter) &&
    requests[4].url.pathname === '/mooc-ans/api/work');
  const taskUrl = (workId, answerId, taskCourseId = courseId) => {
    const url = new URL('/mooc-ans/mooc2/work/task', 'https://mooc1.chaoxing.com');
    url.search = new URLSearchParams({ courseId: taskCourseId, classId: clazzId, workId, answerId, enc: 'SYNTHETIC-' + answerId }).toString();
    return url;
  };
  const homeworkRow = (workId, answerId, label, taskCourseId = courseId) => {
    const data = JSON.stringify({ url: taskUrl(workId, answerId, taskCourseId).href });
    return `<li role="link" data="${data.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"><div class="right-content"><p class="overHidden2">${label}</p></div><span class="status">待完成</span><span class="time">截止日期：2026-12-31</span></li>`;
  };
  const noListRequests = requests.length;
  click('#xxt-btnBatchHomework');
  await tick();
  check('未打开课程作业页时不猜接口地址并说明如何继续', $('#xxt-batch-note').textContent.includes('先在课程导航中点开“作业”') &&
    requests.length === noListRequests);
  click('#xxt-batch-close');
  const homeworkListUrl = new URL('/mooc2/work/list', 'https://mooc1.chaoxing.com');
  homeworkListUrl.search = new URLSearchParams({ courseId, classId: clazzId, cpi: value('cpi'), ut: 's', enc: 'LIST-SIGNATURE' }).toString();
  const listFrame = w.document.createElement('iframe');
  listFrame.setAttribute('src', homeworkListUrl.href);
  w.document.body.appendChild(listFrame);
  w.homeworkListHtml = '<ul>' + homeworkRow('49910728', 'answer-1', '第一份练习') +
    homeworkRow('49910728', 'answer-2', '第二份练习') + homeworkRow('49910728', 'answer-2', '重复入口') +
    '<li role="link" data="{&quot;url&quot;:&quot;https://example.org/mooc-ans/mooc2/work/task?workId=external&quot;}"><p>外部作业</p></li>' +
    homeworkRow('99999999', 'wrong-course', '其他课程作业', '99999999') + '</ul>';
  click('#xxt-btnBatchHomework');
  await tick();
  check('作业列表从当前课程 iframe 官方地址读取并去重', api.entries.length === 2 &&
    api.entries[0].label === '第一份练习' && api.entries[0].workUrl.includes('SYNTHETIC-answer-1') &&
    $('#xxt-batch-title').textContent === '选择作业' && $('#xxt-batch-mode').classList.contains('xxt-hidden'));
  $('[data-batch-select="0"]')?.click();
  requests.length = 0;
  await api.startBatchHomeworkExtraction({ confirmed: true });
  check('只请求勾选的官方作业详情并提取题目', api.data?.total === 4 && api.data.title === '戏剧学－作业' &&
    requests.length === 1 && requests[0].method === 'GET' && requests[0].url.searchParams.get('workId') === '49910728' &&
    requests[0].url.searchParams.get('enc') === 'SYNTHETIC-answer-2' && requests[0].url.pathname === '/mooc-ans/mooc2/work/task' &&
    $('.xxt-batch-live-title').textContent === '作业提取进度');
  check('作业详情授权链接仅保存在当前页面会话', !Array.from({ length: w.localStorage.length }, (_, i) => w.localStorage.getItem(w.localStorage.key(i)) || '')
    .some(value => value.includes('SYNTHETIC-answer-')));
  click('#xxt-btnBatchHomework');
  await tick();
  $('[data-batch-select="1"]')?.click();
  handler = url => url.pathname === '/mooc-ans/mooc2/work/task' ? { status: 403 } : serve(url);
  await api.startBatchHomeworkExtraction({ confirmed: true });
  check('作业访问受限时暂停并保留当前作业进度', api.paused?.kind === 'homework' && api.paused.pauseReason.includes('403') &&
    api.paused.nextIndex === 0 && !Array.from({ length: w.localStorage.length }, (_, i) => w.localStorage.getItem(w.localStorage.key(i)) || '')
      .some(value => value.includes('SYNTHETIC-answer-')));
  handler = serve;
  await api.startBatchHomeworkExtraction({ resume: true, confirmed: true });
  check('暂停后可继续同一份作业并生成结果', api.data?.title === '戏剧学－作业' && api.data.total === 4 && !api.paused);
  click('#xxt-btnBatchHomework');
  await tick();
  $('[data-batch-select="1"]')?.click();
  handler = url => url.pathname === '/mooc-ans/mooc2/work/task' ? null : serve(url);
  const stoppedHomework = api.startBatchHomeworkExtraction({ confirmed: true });
  await tick();
  api.stopBatchExtraction();
  await stoppedHomework;
  check('手动暂停作业时进度详情使用作业单位', $('.xxt-batch-live-title').textContent === '作业提取进度' &&
    $('.xxt-batch-live-detail').textContent.includes('份作业') && !$('.xxt-batch-live-detail').textContent.includes('个测验'));
  handler = serve;
  await api.startBatchHomeworkExtraction({ resume: true, confirmed: true });
  check('手动暂停的单份作业仍可恢复', api.data?.total === 4 && !api.paused);
  aborted = 0;
  listFrame.remove();
  check('不改地址、不点击原生页面、不挂载 iframe', w.location.href === original && !w.touched && !$('iframe'));
  click('#xxt-btnBatchExtract');
  await tick();
  $('[data-batch-select="1"]')?.click();
  check('作业批次完成后仍可打开章节提取并重新选择模式', !$('#xxt-batch-mode').disabled);
  click('#xxt-batch-close');
  check('运行日志逐条显示，计数与条目一致', Number($('[data-batch-live-log-count]').textContent) ===
    $('[data-batch-live-log]').childElementCount && $('[data-batch-live-log]').textContent.includes('150 毫秒'));
  check('首次打开默认选中快速档，实际间隔与设置一致', $('[data-pacing="fast"]').classList.contains('active') &&
    $('#xxt-pacing-info').textContent.includes('150ms') && api.loadSettings().batchPacing === 'fast');
  click('[data-pacing="safe"]');
  check('手动改选保守档后仍能保存', api.loadSettings().batchPacing === 'safe' &&
    $('#xxt-pacing-info').textContent.includes('400ms'));
  click('[data-pacing="fast"]');
  check('设置同步显示快速档的静默间隔', $('#xxt-pacing-info').textContent.includes('150ms'));
  const frame = w.document.createElement('iframe');
  frame.setAttribute('data', '{"workid":"ok"}');
  for (const [name, raw] of [['缺失链接', ''], ['外部地址','https://example.org/mooc-ans/api/work?workId=ok'],
    ['错误路径','/mooc-ans/api/other?workId=ok'], ['错章','/mooc-ans/api/work?workId=ok&knowledgeid=99999'],
    ['错卷','/mooc-ans/api/work?workId=no']]) {
    frame.setAttribute('_src', raw);
    check('拒绝' + name, !api.silentWorkFrame(frame, 'https://mooc1.chaoxing.com', api.getBatchCourseContext(), api.entries[0]).workUrl);
  }
  handler = () => null;
  const pending = api.startBatchExtraction();
  await tick();
  const abortedBeforeChapterPause = aborted;
  api.stopBatchExtraction();
  await pending;
  check('暂停终止请求且保留当前章节', aborted === abortedBeforeChapterPause + 1 && api.paused?.nextIndex === 0 && api.paused.failed === 0);
  handler = () => ({ status: 429 });
  await api.startBatchExtraction({ resume: true });
  check('限流停止，不推进或误报失败', api.paused?.nextIndex === 0 && api.paused.failed === 0 && api.paused.pauseReason.includes('429'));
  check('快速档遇到限流仍冷却并降档', $('#xxt-batch-start').disabled && api.paused.logs.some(l => l.message.includes('降档')));
  check('限流降档后按钮、间隔和保存的设置同步', $('[data-pacing="normal"]').classList.contains('active') &&
    $('#xxt-pacing-info').textContent.includes('250ms') && api.loadSettings().batchPacing === 'normal');
  api.clearBatchResumeCooldown();
  handler = () => ({ responseText: '<input type="password">' });
  await api.startBatchExtraction({ resume: true });
  check('登录失效暂停，不跳转', api.paused?.pauseReason.includes('登录已失效') && w.location.href === original);
  api.clearBatchResumeCooldown();
  handler = serve;
  await api.startBatchExtraction({ resume: true });
  check('恢复后仅合并一次', !api.paused && api.data?.total === 4 && api.entries[0].tasks[0].state === 'done');
  const stored = api.serializeBatchRun({ silent: true, courseKey: courseId + '/' + clazzId,
    selectedTaskPoints: api.entries, results: api.data.results });
  const restored = api.adoptSavedBatchProgress(stored);
  check('断点保留接口模式、课程和测验完成状态', restored.silent && restored.courseKey === courseId + '/' + clazzId &&
    restored.selectedTaskPoints[0].tasks[0].state === 'done');
  check('断点不存测验请求链接与签名', !/ktoken=|\/api\/work\?|workUrl/.test(JSON.stringify(stored)));
  // 实际 HTTP 响应里只有 module/data，_src 要到学习通渲染后才有。
  const moduleHtml = '<input id="cardId" value="100"><iframe module="work" class="ans-module ans-work-module" ' +
    'data=\'{"workid":"w1","jobid":"j1","title":"章节测试"}\'></iframe>';
  handler = url => url.pathname.endsWith('/cards') ? { responseText: moduleHtml } : serve(url);
  const waitCard = async () => {
    for (let i = 0; i < 100 && !$('[data-xxt-batch-frame]'); i++) await new Promise(resolve => setTimeout(resolve, 5));
    return $('[data-xxt-batch-frame]');
  };
  const dynamic = api.startBatchExtraction();
  const live = await waitCard();
  check('无链接的原生测验临时加载对应卡片', live && new URL(live.src).pathname === '/mooc-ans/knowledge/cards' &&
    new URL(live.src).searchParams.get('knowledgeid') === chapter && live.inert);
  const ids = { courseId, clazzId, knowledgeId: chapter, jobId: 'j1' };
  const send = (identity, origin = 'https://mooc1.chaoxing.com') => w.dispatchEvent(new w.MessageEvent('message', {
    source: live.contentWindow, origin, data: { type: 'xxt-iframe-result', context: { workIdentity: identity },
      data: { typeOrder: ['判断'], results: { 判断: [{ stem: '动态题目', options: [] }] } } }
  }));
  send({ ...ids, jobId: 'other' });
  send(ids, 'https://example.org');
  await new Promise(resolve => setTimeout(resolve, 230));
  check('拒绝其他任务或其他来源的回传', live.isConnected && !w.__xxt_iframe_data);
  send(ids);
  await dynamic;
  check('跨域卡片回传正确题目且自动清理', api.data.total === 1 && api.entries[0].tasks[0].state === 'done' &&
    !live.isConnected && !w.__xxt_iframe_data && w.location.href === original);
  const rendered = api.startBatchExtraction();
  const renderedFrame = await waitCard();
  const childDoc = renderedFrame.contentDocument;
  childDoc.open();
  childDoc.write(work.replace(/<script\b[\s\S]*?<\/script>/gi, '').replace(/<style\b[\s\S]*?<\/style>/gi, ''));
  childDoc.close();
  childDoc.querySelector('#jobid').value = 'j1';
  await rendered;
  check('可访问时直接读取渲染后的题目并移除卡片', api.data.total === 4 && !renderedFrame.isConnected);
  const interrupted = api.startBatchExtraction();
  const abortedFrame = await waitCard();
  api.stopBatchExtraction();
  await interrupted;
  check('暂停立即清理卡片并保留当前章节', !abortedFrame.isConnected && api.paused.nextIndex === 0 && api.paused.failed === 0);
  handler = serve;
  await api.startBatchExtraction({ resume: true });
  check('恢复时旧任务消失仍保留失败提示，其余可读测验正常提取', api.entries[0].state === 'failed' &&
    api.entries[0].tasks.some(t => t.state === 'done') && w.document.body.textContent.includes('重新扫描未找到上次未完成的测验'));
  click('[data-fail-close]');
  const invalid = w.document.createElement('iframe');
  invalid.setAttribute('module', 'work');
  invalid.setAttribute('data', '{"workid":"w1","jobid":"j1"}');
  invalid.setAttribute('_src', 'https://example.org/mooc-ans/api/work?workId=w1');
  const rejected = api.silentWorkFrame(invalid, 'https://mooc1.chaoxing.com', api.getBatchCourseContext(), api.entries[0]);
  check('无效链接不可触发原生卡片加载', !rejected.workUrl && !rejected.dynamic);
  const twoWorks = '<input id="cardId" value="100"><iframe _src="/mooc-ans/api/work?workId=one"></iframe>' +
    '<iframe _src="/mooc-ans/api/work?workId=two"></iframe>';
  const workReads = [];
  let pauseSecond = true;
  handler = url => {
    if (url.pathname.endsWith('/cards')) return { responseText: twoWorks };
    if (url.pathname.endsWith('/api/work')) {
      const id = url.searchParams.get('workId');
      workReads.push(id);
      if (pauseSecond && id === 'two') return { status: 403 };
      return { responseText: work };
    }
    return serve(url);
  };
  await api.startBatchExtraction();
  check('同章第二份测验受限时，保留第一份和本章断点', api.paused?.nextIndex === 0 && api.paused.completed === 1 &&
    api.paused.selectedTaskPoints[0].tasks[0].state === 'done');
  pauseSecond = false;
  api.clearBatchResumeCooldown();
  await api.startBatchExtraction({ resume: true });
  check('重新读卡后跳过已完成测验，合并重复题', workReads.join(',') === 'one,two,two' && api.data.total === 4);
  const serveBoth = handler;
  handler = url => url.pathname.endsWith('/cards') ? { responseText: twoWorks }
    : { status: url.searchParams.get('workId') === 'one' ? 500 : 429 };
  await api.startBatchExtraction();
  check('同节先失败再限流时保留失败记录', api.paused?.failedList.length === 1 && api.paused.nextIndex === 0);
  handler = serveBoth;
  api.clearBatchResumeCooldown();
  await api.startBatchExtraction({ resume: true });
  check('恢复后两份测验成功，结果中不再保留上次失败记录', api.entries[0].tasks.every(t => t.state === 'done') &&
    api.last.failed === 0 && !api.last.failedList?.length && !$('#xxt-batch-note').textContent.includes('失败'));
  const requestCount = requests.length;
  w.history.replaceState({}, '', '?courseId=77777&clazzid=88888');
  await api.startBatchExtraction();
  check('课程变更后阻止旧目录运行', requests.length === requestCount && $('#xxt-batch-note').textContent.includes('课程已改变'));
  w.history.replaceState({}, '', original);
  handler = url => url.pathname.endsWith('/cards')
    ? { responseText: twoWorks.replace(' _src="/mooc-ans/api/work?workId=one"', ' data=\'{"workid":"one"}\'') }
    : serve(url);
  await api.startBatchExtraction();
  check('无链接单独列为失败，其余测验仍提取', api.entries[0].tasks.map(t => t.state).join(',') === 'failed,done' &&
    w.document.body.textContent.includes('卡片缺少有效的测验链接') && $('[data-fail-retry]'));
  check('失败项使用整行布局，长文本允许折行', w.getComputedStyle($('.xxt-batch-issues .xxt-dialog-opt')).display === 'block' &&
    w.getComputedStyle($('.xxt-batch-issues .xxt-dialog-opt')).overflowWrap === 'anywhere');
  handler = url => url.pathname.endsWith('/cards') ? { responseText: twoWorks } : serve(url);
  requests.length = 0;
  click('[data-fail-retry]');
  click('[data-preflight-confirm]');
  for (let i = 0; api.run && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 5));
  check('重试失败章节只取之前遗漏的测验', !api.run && requests.filter(r => r.url.pathname.endsWith('/api/work'))
    .map(r => r.url.searchParams.get('workId')).join(',') === 'one');
  handler = url => url.pathname.endsWith('/cards') ? {
    responseText: twoWorks.replace('value="100"', 'value="card-' + url.searchParams.get('num') + '"')
  } : serve(url);
  requests.length = 0;
  await api.startBatchExtraction();
  check('达到扫描上限只写普通日志，重复测验仅请求一次', $('[data-batch-live-log]').textContent.includes('1 节读满 12 张卡片') &&
    requests.filter(r => r.url.pathname.endsWith('/cards')).length === 12 &&
    requests.filter(r => r.url.pathname.endsWith('/api/work')).length === 2);
  check('已提取的章节读满卡片仍显示完成，不弹窗', api.entries[0].state === 'done' &&
    api.data.total === 4 && !$('[data-fail-close]') && !w.document.body.textContent.includes('待核对'));
  const series = pages => url => url.pathname.endsWith('/cards')
    ? { responseText: pages[Number(url.searchParams.get('num'))] ?? '<p>不应继续请求</p>' }
    : serve(url);
  const cardReads = () => requests.filter(r => r.url.pathname.endsWith('/cards')).length;
  handler = series([twoWorks, emptyTemplate]);
  requests.length = 0;
  await api.startBatchExtraction();
  check('带工具栏、脚本及占位编号的空模板停止扫描，12 次降至 2 次', cardReads() === 2 &&
    api.entries[0].state === 'done' && api.entries[0].tasks.length === 2 && api.data.total === 4 && !$('[data-fail-close]'));
  const configOnly = '<div id="pageDiv"></div><script>mArg = {"defaults":{"cardid":"813"}};</script>';
  handler = series([configOnly, configOnly]);
  requests.length = 0;
  await api.startBatchExtraction();
  check('仅有原生配置编号的卡片重复时停止', cardReads() === 2 && api.entries[0].state === 'noQuiz');
  handler = series(['<div id="pageDiv">文字卡</div>', '<div id="pageDiv"><video></video></div>',
    '<input id="cardId" value="0"><iframe _src="/mooc-ans/api/work?workId=one"></iframe>',
    '<div id="pageDiv"><img src="image.png"></div>',
    '<input id="cardId" value="0"><iframe _src="/mooc-ans/api/work?workId=two"></iframe>',
    '<input id="cardId" value="null"><div class="func-pop">写笔记</div><script>var x=1</script>']);
  requests.length = 0;
  await api.startBatchExtraction();
  check('文字、视频、图片及重复占位 ID 不截断后续测验', cardReads() === 6 &&
    api.entries[0].tasks.map(t => t.workId).join(',') === 'one,two' && api.entries[0].state === 'done');
  handler = series(['<p>只读资料</p>', '<div id="pageDiv">暂无更多内容</div>']);
  await api.startBatchExtraction();
  check('完整扫描未发现测验只记为跳过', api.entries[0].state === 'noQuiz' &&
    $('#xxt-batch-note').textContent.includes('1 节无测验') && !$('[data-fail-close]'));
  check('所有小节都无测验时可从进度面板切换核对', !$('[data-batch-live-page]').classList.contains('xxt-hidden') &&
    $('[data-batch-live-detail]').textContent.includes('切换到页面跳转'));
  handler = series(Array.from({ length: 12 }, (_, i) => '<p>阅读资料' + i + '</p>'));
  await api.startBatchExtraction();
  check('读满未找到测验不弹窗，不断言已扫完整节，仍可手动切换', api.entries[0].state === 'scanned' &&
    !$('#xxt-batch-note').textContent.includes('无测验') && !$('[data-fail-close]') &&
    !$('[data-batch-live-page]').classList.contains('xxt-hidden'));
  handler = series(['<p>资料</p>', '<input id="cardId" value="-1"><div id="pageDiv"></div>服务器错误']);
  await api.startBatchExtraction();
  check('错误提示即使在空正文外也按失败处理', api.entries[0].state === 'failed' && $('[data-fail-retry]'));
  click('[data-fail-close]');
  handler = series(['<p>资料</p>', '<input id="knowledgeId" value="99999"><div id="pageDiv"></div>']);
  await api.startBatchExtraction();
  check('错章空模板不能当作正常结束', api.entries[0].state === 'failed' && api.entries[0].detail.includes('不匹配'));
  click('[data-fail-close]');
  const savedReview = api.serializeBatchRun({ silent: true, selectedTaskPoints: [
    { knowledgeId: chapter, scanLimited: true, state: 'done' }
  ], noQuizCount: 2, results: {} });
  const resumedReview = api.adoptSavedBatchProgress(savedReview);
  check('扫描范围仅用于断点日志，不生成警告清单', resumedReview.noQuizCount === 2 &&
    resumedReview.selectedTaskPoints[0].scanLimited && !savedReview.scanWarnings && !resumedReview.failedList.length);
  const legacy = api.adoptSavedBatchProgress({ silent: true, scanWarnings: [{ knowledgeId: chapter }],
    taskPoints: [{ knowledgeId: chapter, state: 'review', detail: '待核对', tasks: [{ state: 'done' }] }],
    logs: [{ message: '第 1 节：已读取 12 张卡片，未确认章节结束' }] });
  check('2.1.3 旧存档的成功章节恢复为已提取，清除旧警告', legacy.selectedTaskPoints[0].state === 'done' &&
    !legacy.logs.length && !legacy.selectedTaskPoints[0].detail.includes('待核对'));
  const oldReview = api.adoptSavedBatchProgress({ silent: true, failed: 3, taskPoints: api.entries,
    failedList: [
      { chapterIndex: 0, knowledgeId: chapter, reason: '已读取 12 张卡片，未确认章节结束，可能有遗漏，请用页面模式核对' },
      { chapterIndex: 0, knowledgeId: chapter, reason: '未发现章节测验任务' },
      { chapterIndex: 1, knowledgeId: '99999', reason: '等待题目超时' }
    ] });
  check('旧断点去掉重复警告且保留测验失败', oldReview.failed === 1 && oldReview.failedList[0].knowledgeId === '99999' &&
    oldReview.selectedTaskPoints[0].scanLimited && oldReview.noQuizCount === 0 && oldReview.selectedTaskPoints[0].state !== 'review');
  click('[data-batch-select="1"]');
  handler = url => url.searchParams.get('knowledgeid') === chapter
    ? { responseText: '<p>第' + url.searchParams.get('num') + '张资料</p>' } : { status: 500 };
  await api.startBatchExtraction();
  check('读满卡片与真实错误并存时仅列出失败小节', $('[data-fail-retry]')?.textContent.includes('1 章') &&
    $('#xxt-batch-note').textContent.includes('1 处失败') && !w.document.body.textContent.includes('待核对') &&
    w.document.querySelectorAll('.xxt-batch-issues .xxt-dialog-opt').length === 1);
  handler = series(['<p>阅读资料</p>', '<script>var x=1</script>']);
  requests.length = 0;
  click('[data-fail-retry]');
  click('[data-preflight-confirm]');
  for (let i = 0; api.run && i < 100; i++) await new Promise(resolve => setTimeout(resolve, 5));
  check('重试只处理失败章节，成功后不再弹窗', cardReads() === 2 && requests.every(r => r.url.searchParams.get('knowledgeid') === '99999') &&
    !$('[data-fail-close]') && !$('#xxt-batch-note').textContent.includes('待核对'));
  // 复现用户的 44 节课程，最后一节只有资料，另外 43 节共 157 题。
  const all = Array.from({ length: 44 }, (_, i) => '<div class="posCatalog_select" id="cur' + (10000 + i) + '">第' + (i + 1) + '节</div>').join('');
  handler = url => {
    if (url.pathname.endsWith('/studentstudycourselist')) return { responseText: all };
    const id = url.searchParams.get('knowledgeid');
    const n = url.searchParams.get('num');
    return { responseText: '<input id="cardId" value="c' + n + '">' + (n === '0' && id !== '10043'
      ? '<iframe _src="/mooc-ans/api/work?workId=' + id + '"></iframe>' : '<p>章节资料</p>') };
  };
  w.quizMock = entry => ({ typeOrder: ['判断'], results: { 判断: Array.from({ length: Number(entry.knowledgeId) < 10028 ? 4 : 3 },
    (_, i) => ({ stem: '示例题' + entry.knowledgeId + '-' + i, options: [] })) } });
  mode('silent');
  await tick();
  await api.startBatchExtraction();
  check('44 节全部达到上限时，43 个测验、157 题正常完成且无弹窗', api.entries.length === 44 &&
    api.entries.every(e => e.scanLimited) && api.data.total === 157 && !$('[data-fail-close]') &&
    $('[data-batch-live-current]').textContent === '批量提取完成：43 个章节测验，累计 157 题');
  check('仅在日志汇总一次扫描范围，没有误报', $('[data-batch-live-log]').textContent.includes('44 节读满 12 张卡片') &&
    !w.document.body.textContent.includes('待核对') && $('[data-batch-live-page]').classList.contains('xxt-hidden'));
  w.quizMock = null;
  handler = serve;
  mode('silent');
  await tick();
  click('[data-batch-select="1"]');
  handler = series(['<p>资料</p>', '<input id="cardId" value=""><div id="pageDiv"></div>请完成安全验证']);
  await api.startBatchExtraction();
  check('验证页触发暂停', api.paused?.pauseReason.includes('验证码') && api.paused.nextIndex === 0);
  check('暂停时没有自动翻页', !w.touched && !$('[data-fail-page]'));
  api.clearBatchResumeCooldown();
  handler = serve;
  await api.startBatchExtraction({ resume: true });
  click('[data-batch-select="1"]');
  handler = url => url.searchParams.get('knowledgeid') === '99999' ? { status: 500 } : serve(url);
  await api.startBatchExtraction();
  check('静默部分成功时可切换页面补提', api.data.total === 4 && $('[data-fail-page]'));
  click('[data-fail-page]');
  check('异常小节未匹配时不扩大范围，提示展开后重扫', !api.entries.some(e => e.selected) &&
    $('#xxt-batch-start').disabled && $('#xxt-batch-note').textContent.includes('1 节未匹配'));
  $('#cur99999').setAttribute('onclick', 'getTeacherAjax(' + [courseId, clazzId, '99999'].join(',') + ')');
  click('#xxt-batch-rescan');
  check('补提仅预选失败小节，等待确认且保留原题', $('#xxt-batch-mode').value === 'page' &&
    api.entries.filter(e => e.selected).map(e => e.knowledgeId).join(',') === '99999' && !w.touched && api.data.total === 4);
  const firstType = api.data.typeOrder[0];
  w.pageMock = { typeOrder: [firstType], results: { [firstType]: [
    api.data.results[firstType][0], { stem: '页面补提的一道新题', options: ['新选项一', '新选项二'] }
  ] } };
  await api.startBatchExtraction();
  check('确认后只翻到指定小节，原有四题与新增一题合并去重', w.visited === '99999' && w.touched &&
    api.data.total === 5 && api.data.title === '戏剧学－章节测验' && !$('[data-fail-page]'));
  const requestBeforeResume = requests.length;
  api.saveBatchProgress({ id: 'paused-page', running: false, stopped: true, silent: false, courseKey: courseId + '/' + clazzId,
    selectedTaskPoints: api.entries, results: api.data.results, typeOrder: api.data.typeOrder, completed: 1 });
  click('#xxt-btnBatchExtract');
  check('恢复页面跳转断点时沿用原方式，不发静默请求', api.paused && !api.paused.silent &&
    $('#xxt-batch-mode').value === 'page' && $('#xxt-batch-mode').disabled &&
    $('#xxt-batch-start').textContent === '继续提取' && requests.length === requestBeforeResume);
  check('界面无运行异常', errors.length === 0);
}
main().catch(err => {
  console.error(err, errors, $('#xxt-batch-note')?.textContent, $('#xxt-batch-progress')?.textContent,
    w.api?.entries.map(e => e.detail));
  process.exitCode = 1;
}).finally(() => w.close());
