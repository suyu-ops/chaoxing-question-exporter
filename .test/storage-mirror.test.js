// 回归：改名 / 重装后 GM 存储隔离域变化时，题库与批量进度都能从 localStorage 镜像恢复。
//
// 背景：ScriptCat 的 GM 存储按「脚本身份」隔离。改脚本名或重新安装后，
// 新脚本拿到新的 uuid，GM 里的数据全部读不到 —— 表现为「旧脚本有题库、
// 新脚本题库是空的」。localStorage 按域名共享，不随脚本身份变化，所以拿它当镜像。
//
// 这里用两套独立存储模拟「GM 域换了」：GM 指向新域（空），localStorage 保留旧数据。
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

// 模拟环境：GM 域与 localStorage 是两套独立存储，可分别清空来模拟改名。
function makeEnv() {
  const gm = new Map();
  const local = new Map();
  const code = `return (function () {
    const QUESTION_BANK_KEY = 'xxt_question_banks_v1';
    const QUESTION_BANK_MAX_BYTES = 8 * 1024 * 1024;
    const BATCH_PROGRESS_KEY = 'xxt_batch_progress_v1';
    const BATCH_PROGRESS_MAX_BYTES = 3 * 1024 * 1024;
    let batchProgressWriter = null;
    let gmStorageIsSync = null;
    const GM_getValue = (k, d) => (gm.has(k) ? gm.get(k) : d);
    const GM_setValue = (k, v) => { gm.set(k, v); };
    const localStorage = {
      getItem: k => (local.has(k) ? local.get(k) : null),
      setItem: (k, v) => { local.set(k, String(v)); },
      removeItem: k => { local.delete(k); }
    };
    const TextEncoder = globalThis.TextEncoder;
    const Blob = globalThis.Blob;
    ${extractFunction(src, 'readQuestionBankValue')}
    ${extractFunction(src, 'writeQuestionBankValue')}
    ${extractFunction(src, 'readBatchProgressValue')}
    ${extractFunction(src, 'writeBatchProgressValue')}
    return { readQuestionBankValue, writeQuestionBankValue, readBatchProgressValue, writeBatchProgressValue };
  })()`;
  // eslint-disable-next-line no-new-func
  const api = new Function('gm', 'local', code)(gm, local);
  return { api, gm, local };
}

const BANK_KEY = 'xxt_question_banks_v1';
const PROGRESS_KEY = 'xxt_batch_progress_v1';

// ==================== 1. 题库：正常写入是双写 ====================
{
  const { api, gm, local } = makeEnv();
  api.writeQuestionBankValue('{"banks":[]}');
  check('题库写进了 GM', JSON.parse(gm.get(BANK_KEY)).banks, []);
  check('保存的题库包含版本号', JSON.parse(gm.get(BANK_KEY)).storageRevision > 0, true);
  check('题库同时写进了 localStorage 镜像', local.get(BANK_KEY), gm.get(BANK_KEY));
}

// ==================== 2. 题库：改名后从镜像恢复 ====================
{
  const { api, gm, local } = makeEnv();
  api.writeQuestionBankValue('{"banks":[{"name":"旧题库"}]}');
  // 模拟改名：GM 隔离域换了，新域里什么都没有
  gm.clear();
  check('改名后 GM 读不到', gm.has(BANK_KEY), false);
  const value = api.readQuestionBankValue();
  check('从 localStorage 镜像捞回题库', JSON.parse(value).banks, [{ name: '旧题库' }]);
  check('捞回后回写进新 GM 域', gm.get(BANK_KEY), value);
}

// ==================== 3. 题库：GM 有值时以 GM 为准并同步镜像 ====================
{
  const { api, gm, local } = makeEnv();
  gm.set(BANK_KEY, '{"v":2}');
  local.set(BANK_KEY, '{"v":1}');
  const value = api.readQuestionBankValue();
  check('GM 有值时返回 GM 的值', value, '{"v":2}');
  check('陈旧镜像被 GM 覆盖', local.get(BANK_KEY), '{"v":2}');
}

// ==================== 4. 题库：两边都空 ====================
{
  const { api } = makeEnv();
  check('两边都空时返回空串', api.readQuestionBankValue(), '');
}

// ==================== 5. 题库：超过 8MB 仍然报错 ====================
{
  const { api } = makeEnv();
  let threw = '';
  try { api.writeQuestionBankValue('x'.repeat(9 * 1024 * 1024)); } catch (e) { threw = e.message; }
  check('超 8MB 抛错', /8MB/.test(threw), true);
}

// ==================== 6. 批量进度：正常写入是双写 ====================
{
  const { api, gm, local } = makeEnv();
  const ok = api.writeBatchProgressValue('{"nextIndex":3}');
  check('进度写入返回 true', ok, true);
  check('进度写进了 GM', gm.get(PROGRESS_KEY), '{"nextIndex":3}');
  check('进度同时写进了 localStorage 镜像', local.get(PROGRESS_KEY), '{"nextIndex":3}');
}

// ==================== 7. 批量进度：改名后从镜像恢复 ====================
{
  const { api, gm } = makeEnv();
  api.writeBatchProgressValue('{"nextIndex":3,"results":{"单选":[]}}');
  gm.clear(); // 模拟改名
  const value = api.readBatchProgressValue();
  check('从镜像捞回批量进度', value, '{"nextIndex":3,"results":{"单选":[]}}');
  check('捞回后回写进新 GM 域', gm.get(PROGRESS_KEY), '{"nextIndex":3,"results":{"单选":[]}}');
}

// ==================== 8. 批量进度：GM 有值时以 GM 为准并同步镜像 ====================
{
  const { api, gm, local } = makeEnv();
  gm.set(PROGRESS_KEY, '{"nextIndex":5}');
  local.set(PROGRESS_KEY, '{"nextIndex":2}');
  check('GM 有值时返回 GM 的值', api.readBatchProgressValue(), '{"nextIndex":5}');
  check('陈旧镜像被 GM 覆盖', local.get(PROGRESS_KEY), '{"nextIndex":5}');
}

// ==================== 9. 批量进度：两边都空 ====================
{
  const { api } = makeEnv();
  check('两边都空时返回空串', api.readBatchProgressValue(), '');
}

// ==================== 10. 批量进度：GM 写失败也返回 true（有镜像兜底） ====================
{
  const { api, local } = makeEnv();
  const code = `return (function () {
    const BATCH_PROGRESS_KEY = 'xxt_batch_progress_v1';
    const GM_setValue = () => { throw new Error('GM 不可用'); };
    const localStorage = { setItem: (k, v) => { local.set(k, String(v)); }, getItem: k => (local.has(k) ? local.get(k) : null), removeItem: k => local.delete(k) };
    ${extractFunction(src, 'writeBatchProgressValue')}
    return writeBatchProgressValue;
  })()`;
  // eslint-disable-next-line no-new-func
  const write = new Function('local', code)(local);
  check('GM 抛错时靠镜像仍返回 true', write('{"nextIndex":1}'), true);
  check('镜像确实写进去了', local.get(PROGRESS_KEY), '{"nextIndex":1}');
}

// ==================== 11. 源码接线 ====================
{
  check('题库写是双写', /function writeQuestionBankValue[\s\S]*?localStorage\.setItem\(QUESTION_BANK_KEY, serialized\)/.test(src), true);
  check('题库读有镜像兑底', /function readQuestionBankValue[\s\S]*?localStorage\.getItem\(QUESTION_BANK_KEY\)/.test(src), true);
  check('进度写已改为双写', /function writeBatchProgressValue[\s\S]*?localStorage\.setItem\(BATCH_PROGRESS_KEY, serialized\)/.test(src), true);
  check('进度写不再「GM 成功就直接 return」',
    /function writeBatchProgressValue[\s\S]*?if \(!result \|\| typeof result\.then !== 'function'\) return true;/.test(src), false);
  check('进度读有镜像兑底', /function readBatchProgressValue[\s\S]*?localStorage\.getItem\(BATCH_PROGRESS_KEY\)/.test(src), true);
  check('脚本名保持原名（改名会换 GM 隔离域）',
    src.includes('// @name         学习通-随堂测验/章节测试/作业/考试题目一键提取导出pdf/word/txt/markdown格式文档'), true);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
