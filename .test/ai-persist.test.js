// 完整脚本离线回归。真实点击充值、题库和编辑器，只模拟网络、脚本存储和新标签页。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { SRC } = require('./extract');
const src = fs.readFileSync(SRC, 'utf8');
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
const tokenKey = 'xxt_ai_service_token_v1';
const pendingKey = 'xxt_ai_pending_order_v1';
const requestKey = 'xxt_ai_payment_request_v1';

function setup(gm = new Map()) {
  const w = new JSDOM('<!doctype html><body></body>', {
    url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/dowork',
    runScripts: 'outside-only', pretendToBeVisual: true
  }).window;
  const requests = [], errors = [], polls = new Map();
  const $ = selector => w.document.querySelector(selector);
  const click = selector => { assert.ok($(selector), selector); $(selector).click(); };
  const realTimer = w.setTimeout.bind(w), clear = w.clearTimeout.bind(w);
  let nextPoll = -1;
  w.setTimeout = (fn, ms, ...args) => {
    if (ms !== 4500) return realTimer(fn, ms, ...args);
    polls.set(--nextPoll, fn);
    return nextPoll;
  };
  w.clearTimeout = id => polls.delete(id) || clear(id);
  w.addEventListener('error', e => errors.push(e.message));
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.GM_getValue = (k, fallback) => gm.get(k) ?? fallback;
  w.GM_setValue = (k, v) => gm.set(k, v);
  w.GM_getResourceText = () => '';
  w.open = () => null;
  w.confirm = () => true;
  w.fetch = async () => { errors.push('意外 fetch 请求'); throw Error('离线'); };
  const state = { balance: 9, paid: false, chat: () => ({ answer: 'B', explanation: '示例解析', confidence: 0.9 }) };
  w.GM_xmlhttpRequest = req => {
    const url = new URL(req.url);
    if (url.origin !== 'https://tiqu.suyuwk.top') errors.push(url.origin);
    const path = url.pathname;
    const body = req.data ? JSON.parse(req.data) : null;
    requests.push({ path, body, headers: req.headers });
    const send = (data, status = 200, headers = '') => req.onload({
      status, responseText: JSON.stringify(data), responseHeaders: headers
    });
    if (path === '/api/announcement') return send({});
    if (path === '/api/pay/products') return send({
      available: true, products: [{ id: 'p1', name: '练习', quota: 9, price: '1.00' }], methods: ['alipay', 'wxpay']
    });
    if (path === '/api/me') return send({ balance: state.balance, account_id: 'acct' });
    if (path === '/api/pay/orders') {
      if (state.offline) return req.onerror();
      return send({ order_id: 'o1', account_id: 'acct', service_token: 'mock', checkout_url: '/pay/checkout/o1' });
    }
    if (path === '/api/pay/orders/o1') return send({
      order_id: 'o1', balance: state.balance, quota: 9, status: state.paid ? 'paid' : 'pending'
    });
    if (path === '/api/redeem') return send(state.redeem);
    if (path === '/api/ai/chat') {
      if (state.error) return send({ detail: '模拟错误' }, state.error);
      if (state.invalid) return send(state.invalid);
      const result = state.chat();
      const complete = () => send({ choices: [{ message: { content: JSON.stringify(result) } }] },
        200, 'X-Credit-Remaining: ' + (--state.balance) + '\r\n');
      if (state.hold) { state.complete = complete; state.hold = false; }
      else complete();
      return;
    }
    errors.push(path);
    send({}, 500);
  };
  w.eval(src.replace(/\}\)\(\);\s*$/, [
    'window.api = {createPanel, openAiSettings, xxtAiChat, loadQuestionBankState, saveQuestionBankState, makeEmptyQuestionBank,',
    'get balance() { return xxtAiCreditBalance; },',
    'setData(results) { resetExportQuestionSelection(); extractedData = createExtractedDataFromResults(results, Object.keys(results), "示例");',
    'renderStats({ stat: document.getElementById("xxt-stat") }); } };',
    '})();'
  ].join('\n')));
  w.api.createPanel();
  return { w, api: w.api, $, click, state, gm, polls, requests, errors,
    chats: () => requests.filter(r => r.path === '/api/ai/chat') };
}

async function payment(ctx) {
  const { w, $, click, gm, state, requests, chats, polls } = ctx;
  click('#xxt-bankBtn');
  click('[data-ai-action="run-selected"]');
  await tick();
  assert.equal(chats().length, 0);
  assert.match($('[data-ai-balance]').textContent, /尚未充值/);
  assert.equal($('[data-ai-product]').value, 'p1');
  assert.equal($('[data-ai-payment-type]').options.length, 2);
  $('[data-ai-payment-type]').value = 'wxpay';
  state.offline = true;
  click('[data-ai-create-order]');
  await tick();
  assert.match($('[data-ai-status]').textContent, /网络/);
  const first = JSON.parse(gm.get(requestKey));
  state.offline = false;
  w.open = () => ({ document: { write() {}, close() {} }, location: { replace() { throw Error('blocked'); } }, close() {} });
  click('[data-ai-create-order]');
  await tick();
  const orders = requests.filter(r => r.path === '/api/pay/orders');
  assert.equal(orders.length, 2);
  assert.equal(orders[0].headers['X-Request-ID'], first.id);
  assert.equal(orders[1].headers['X-Request-ID'], first.id);
  assert.equal(orders[1].body.payment_type, 'wxpay');
  assert.equal(orders[1].body.device_id, orders[0].body.device_id);
  assert.equal(gm.get(tokenKey), 'mock');
  assert.equal(gm.get(pendingKey), 'o1');
  assert.equal($('[data-ai-pay-link]').href, 'https://tiqu.suyuwk.top/pay/checkout/o1');
  assert.equal($('[data-ai-pay-link]').hidden, false);
  assert.match($('[data-ai-order-status]').textContent, /未自动打开/);
  assert.equal(polls.size, 1);
  click('[data-ai-cancel]');
  assert.equal(polls.size, 0);
  click('#xxt-bank-ai-account-button');
  await tick();
  assert.equal(polls.size, 1);
  state.paid = true;
  w.localStorage.setItem(pendingKey, 'old');
  await [...polls.values()][0]();
  assert.equal(gm.get(pendingKey), '');
  assert.equal(gm.get(requestKey), '');
  assert.equal(w.localStorage.getItem(pendingKey), null);
  assert.match($('[data-ai-order-status]').textContent, /已到账/);
  assert.equal(polls.size, 0);
  assert.match($('#xxt-bank-ai-state').textContent, /余额 9 次/);
  assert.equal(requests.find(r => r.path.endsWith('/orders/o1')).headers.Authorization, 'Bearer mock');
  click('[data-ai-cancel]');
  console.log('✓ 未充值引导、离线重试、订单幂等、手动支付链接、重开轮询与到账清理');
}

async function redeem({ w, api, $, click, gm, state, requests }) {
  api.openAiSettings();
  api.openAiSettings();
  await tick();
  assert.equal(requests.filter(r => r.path === '/api/pay/products').length, 1);
  state.redeem = { balance: 9 };
  $('[data-ai-card]').value = 'test';
  click('[data-ai-redeem]');
  await tick();
  assert.match($('[data-ai-status]').textContent, /凭据/);
  assert.equal($('[data-ai-card]').value, 'test');
  state.redeem = { balance: 9, account_id: 'acct', service_token: 'mock' };
  click('[data-ai-redeem]');
  await tick();
  assert.equal(gm.get(tokenKey), 'mock');
  assert.equal($('[data-ai-card]').value, '');
  assert.match($('[data-ai-balance]').textContent, /acct.*9/);
  state.redeem = { balance: 12, account_id: 'acct', service_token: null };
  $('[data-ai-card]').value = 'renew';
  click('[data-ai-redeem]');
  await tick();
  assert.equal(requests.filter(r => r.path === '/api/redeem').at(-1).headers.Authorization, 'Bearer mock');
  assert.match($('[data-ai-balance]').textContent, /acct.*12/);
  w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }));
  assert.equal($('[data-ai-card]'), null);
  console.log('✓ 激活卡缺凭据、首次兑换、续充共用账号、重复打开与 Esc 关闭');
}

async function bank({ w, api, $, click, state, gm, chats }) {
  gm.set(tokenKey, 'mock');
  const a = api.makeEmptyQuestionBank('A库'), b = api.makeEmptyQuestionBank('B库');
  a.results.单选 = [{ stem: '第一道', correctAnswer: 'A' }, { stem: '第二道', explanation: '保留' }];
  b.results.单选 = [{ stem: '另一题库', correctAnswer: 'C' }];
  a.typeOrder = b.typeOrder = ['单选'];
  api.saveQuestionBankState({ activeBankId: a.id, banks: [a, b] });
  const read = i => api.loadQuestionBankState(true).banks[i].results.单选[0];
  click('#xxt-bankBtn');
  await tick();
  const mode = $('#xxt-bank-ai-mode');
  mode.value = 'fill-explanation';
  click('[data-ai-action="run-selected"]');
  await tick();
  assert.equal(chats().length, 1);
  assert.match(chats()[0].body.messages[1].content, /正确答案：A/);
  assert.equal(read(0).correctAnswer, 'A');
  assert.equal(read(0).explanation, '示例解析');
  assert.match($('#xxt-bank-ai-state').textContent, /余额 8 次/);
  assert.equal($('[data-ai-action="undo"]').hidden, false);
  click('[data-ai-action="undo"]');
  assert.ok(!read(0).explanation);
  click('[data-ai-action="review-queue"]');
  assert.equal($('#xxt-bank-status-filter').value, 'review');
  $('#xxt-bank-status-filter').value = '';
  $('#xxt-bank-scope-filter').value = 'all';
  $('#xxt-bank-scope-filter').dispatchEvent(new w.Event('change'));
  click('[data-bank-id="' + b.id + '"] [data-bank-action="ai-explain"]');
  await tick();
  assert.match(chats().at(-1).body.messages[1].content, /另一题库/);
  assert.equal(read(1).explanation, '示例解析');
  assert.ok(!read(0).explanation);
  click('[data-ai-action="undo"]');
  assert.ok(!read(1).explanation);
  assert.equal(read(1).correctAnswer, 'C');
  console.log('✓ 实际执行只补缺失解析、保留答案、撤销、待审核和跨题库单题写回');
  $('#xxt-bank-scope-filter').value = 'bank';
  const current = api.loadQuestionBankState();
  current.banks[0].results.单选 = Array.from({ length: 8 }, (_, i) => ({ stem: '待处理题' + i }));
  api.saveQuestionBankState(current);
  mode.value = 'fill-missing';
  state.error = 402;
  const before = chats().length;
  click('[data-ai-action="run-selected"]');
  await tick();
  assert.equal(chats().length - before, 2);
  assert.match($('#xxt-bank-ai-progress').textContent, /自动停止.*\s*最近错误：.*HTTP 402.*模拟错误/);
  assert.ok(!read(0).correctAnswer);
  console.log('✓ 余额耗尽只处理已发出的两个并发请求，后续六题停止');
  click('#xxt-bank-close');
  api.setData({ 单选: current.banks[0].results.单选 });
  click('#xxt-btnEdit');
  click('[data-editor-ai="fill-missing"]');
  await tick();
  assert.equal(chats().length - before, 4);
  assert.match($('[data-editor-ai-status]').textContent, /自动停止.*HTTP 402/);
  state.error = 0;
  click('[data-editor-ai-one]');
  await tick();
  assert.equal($('.xxt-editor-answer').value, 'B');
  assert.equal($('.xxt-editor-explanation').value, '示例解析');
  assert.match($('[data-editor-ai-status]').textContent, /剩余 6 次/);
  const second = w.document.querySelectorAll('.xxt-editor-answer')[1];
  second.value = 'C';
  second.dispatchEvent(new w.Event('input', { bubbles: true }));
  const start = chats().length;
  click('[data-editor-ai="fill-explanation"]');
  await tick();
  assert.match(chats()[start].body.messages[1].content, /正确答案：C/);
  assert.equal(second.value, 'C');
  console.log('✓ 编辑器余额不足自动停止、单题填入答案与解析并显示剩余次数');
}

async function concurrent({ api, $, click, state, gm, chats }) {
  gm.set(tokenKey, 'mock');
  const a = api.makeEmptyQuestionBank('原题库'), b = api.makeEmptyQuestionBank('另一库');
  for (const bank of [a, b]) {
    bank.results.单选 = Array.from({ length: 5 }, (_, i) => ({ stem: '相同题干' + i }));
    bank.typeOrder = ['单选'];
  }
  api.saveQuestionBankState({ activeBankId: a.id, banks: [a, b] });
  click('#xxt-bankBtn');
  await tick();
  state.balance = 1;
  state.hold = true;
  state.chat = () => { state.error = 402; return { answer: 'C', confidence: 1 }; };
  click('[data-ai-action="run-selected"]');
  await tick();
  assert.equal(chats().length, 2);
  const current = api.loadQuestionBankState();
  current.activeBankId = b.id;
  api.saveQuestionBankState(current);
  state.complete();
  await tick();
  const saved = api.loadQuestionBankState(true);
  assert.equal(saved.banks[0].results.单选[0].correctAnswer, 'C');
  assert.equal(saved.banks[1].results.单选[0].correctAnswer, '');
  assert.match($('#xxt-bank-ai-progress').textContent, /写入 1 题.*失败 1 题.*自动停止/);
  click('[data-ai-action="undo"]');
  assert.equal(api.loadQuestionBankState(true).banks[0].results.单选[0].correctAnswer, '');
  console.log('✓ 并发请求先报 402，后返回的有效结果仍写入原题库，切库后可撤销');
}

async function transport({ w, api, state, gm, chats }) {
  await assert.rejects(api.xxtAiChat([]), /充值/);
  assert.equal(chats().length, 0);
  gm.set(tokenKey, 'mock');
  for (const code of [401, 402, 503]) {
    state.error = code;
    await assert.rejects(api.xxtAiChat([]), e => e.status === code && e.message.endsWith('模拟错误'));
  }
  assert.equal(new Set(chats().map(r => r.headers['X-Request-ID'])).size, 3);
  state.error = 0;
  state.invalid = { choices: [] };
  await assert.rejects(api.xxtAiChat([]), /内容为空/);
  state.invalid = { choices: [{ message: { content: {} } }] };
  await assert.rejects(api.xxtAiChat([]), /格式异常/);
  w.GM_xmlhttpRequest = undefined;
  w.fetch = async () => new Response('bad');
  await assert.rejects(api.xxtAiChat([]), /JSON/);
  w.fetch = async () => new Response(JSON.stringify({ choices: [{ text: 'ok' }] }), { headers: { 'X-Credit-Remaining': '3' } });
  assert.equal(await api.xxtAiChat([]), 'ok');
  assert.equal(api.balance, 3);
  console.log('✓ 认证、余额、服务故障、异常返回、独立请求编号与 fetch 余额头');
}

(async () => {
  for (const run of [payment, redeem, bank, concurrent, transport]) {
    const ctx = setup();
    try {
      await run(ctx);
      assert.deepEqual(ctx.errors, []);
    } finally { ctx.w.close(); }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
