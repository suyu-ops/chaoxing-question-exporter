// 回归：单 .mark_item 内含多个 type_tit 分区（真实 500 题作业页结构）。
//
// 用户反馈：「500 题全部识别为单选题」「我的答案是空的，但导出 JSON 含 "正确"」
// 「简答题无正确答案时解析被当成答案」。
//
// 根因：
//   1. 题型全归单选：页面只有 1 个 .mark_item，6 个 .type_tit 全在它里面。
//      markItem.querySelector('.type_tit') 永远只返回第一个「一. 单选题」，
//      192 道单选之后的所有题都继承了「单选」。
//      → 改为逐题取 .mark_name .colorShallow（与题目一一对应）。
//   2. typeOrder 缺项：旧代码用块级布尔标志 pushedType 防止重复 push，
//      标志一旦置 true 后续新题型不再登记，recalculateExtractedMeta 只遍历
//      typeOrder → total 只算到第一种题型（实测 500 题只显示 192）。
//      → 改为仅靠 typeOrder.includes() 去重。
//   3. myAnswer 变「正确」：.stuAnswerContent 存在但为空时，旧代码继续走
//      extractLabeledAnswerContent 整题文本兜底，从「我的答案:」截到
//      「正确答案:C」得到「正」，再被判断题词表命中。
//      → .mark_answer 里有我的答案容器就直接返回，不再兜底。
//   4. correctAnswer 变「答案」：.rightAnswerContent 存在但为空时同样走了
//      整题文本兜底，「正确答案：答案解析：…」截出「答案」。
//      → .mark_answer 里有正确答案容器就直接返回 []。
//   5. explanation 全是「难易度：x」：.analysis 选择器同时命中难易度/知识点块，
//      500 题里 444 道解析是假的。→ .qtAnalysis 优先 + 难易度/知识点跳过。
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

let failed = 0;
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${JSON.stringify(expected)}\n   实际: ${JSON.stringify(actual)}`);
  } else console.log(`✓ ${label}`);
}

const src = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');

// ============ 1. 源码静态断言 ============
console.log('--- 修复 1：逐题题型 ---');
check('逐题取 .mark_name .colorShallow',
  /const stemLabel = qLi\.querySelector\('\.mark_name \.colorShallow'\)\s*\n\s*\|\| qLi\.querySelector\('\.colorShallow'\);/.test(src), true);
check('走 detectTypeFromLabelText',
  /const stemType = stemLabel\s*\n\s*\? detectTypeFromLabelText\(stemLabel\.textContent \|\| ''\)\s*\n\s*: null;/.test(src), true);
check('questionType 回退到 sectionType',
  /const questionType = stemType \|\| sectionType;/.test(src), true);
check('不再用块级 pushedType 标志', /let pushedType = false;/.test(src), false);
check('typeOrder 只靠 includes 去重',
  /if \(!typeOrder\.includes\(questionType\)\) typeOrder\.push\(questionType\);/.test(src), true);

console.log('--- 修复 3：myAnswer 不兜底 ---');
check('.stuAnswerContent 存在即返回（不管是否为空）',
  /const mySpan = markKey\.querySelector\('\.colorDeep \.stuAnswerContent'\);[\s\S]{0,400}?if \(mySpan\) return mySpan\.textContent\.trim\(\);/.test(src), true);
check('填空容器存在即返回',
  /if \(spans\.length > 0 \|\| deepFill\.querySelector\('dd'\)\) \{/.test(src), true);
check('有我的答案容器就返回空串',
  /if \(markAnswer\.querySelector\('\.mark_key \.colorDeep, \.mark_fill\.colorDeep'\)\) return '';/.test(src), true);

console.log('--- 修复 4：correctAnswer 不兜底 ---');
check('有正确答案容器就返回 []',
  /const hasAnswerSlot = !!markAnswer\.querySelector\(\s*\n\s*'\.rightAnswerContent, \.mark_key \.colorGreen, \.mark_fill\.colorGreen'\s*\n\s*\);\s*\n\s*if \(hasAnswerSlot\) return \[\];/.test(src), true);

console.log('--- 修复 5：explanation ---');
check('.qtAnalysis 排第一', /'\.qtAnalysis', '\.mark_analysis'/.test(src), true);
check('选择器清单不含裸 .analysis', /'\.analysis', '\.answerAnalysis'/.test(src), false);
check('新增标签容器选择器',
  /const XXT_EXPLANATION_LABEL_SELECTORS = \[\s*\n\s*'\.analysisDiv > \.analysis', '\.analysis'\s*\n\s*\];/.test(src), true);
check('新增非解析标签正则',
  src.includes('const XXT_NOT_EXPLANATION_RE = /^\\s*(?:难易度|知识点|得分|分值|本题得分)\\s*[：:]/;'), true);
check('新增 stripExplanationLabel', /function stripExplanationLabel\(content\) \{/.test(src), true);

// ============ 2. 行为验证：真实页面 fixture ============
const fixtureDir = path.join(__dirname, '_live500');
const fixture = path.join(fixtureDir, '查看详情.html');
if (!fs.existsSync(fixture)) {
  console.log('⚠ 缺少 _live500/查看详情.html（2MB 真实页面），跳过行为验证');
  console.log(failed ? `\n${failed} 项失败` : '\n静态断言全部通过');
  process.exit(failed ? 1 : 0);
}

const dom = new JSDOM(fs.readFileSync(fixture, 'utf8'), {
  url: 'https://mooc1.chaoxing.com/mooc-ans/mooc2/work/view',
  pretendToBeVisual: true, runScripts: 'outside-only'
});
const w = dom.window;
const d = w.document;
Array.from(d.querySelectorAll('[class*="xxt-"]')).forEach(e => e.remove());
Array.from(d.querySelectorAll('style')).forEach(st => {
  if (/xxt-/.test(st.textContent || '')) st.remove();
});

w.GM_getValue = () => undefined; w.GM_setValue = () => {}; w.GM_xmlhttpRequest = () => {};
w.GM_getResourceText = () => ''; w.docx = {};
w.fetch = () => Promise.reject(new Error('no net'));
w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });

let s = src.replace('recalculateExtractedMeta(extractedData);',
  'window.__extractedData = extractedData;\n        recalculateExtractedMeta(extractedData);');
s = s.replace('autoExtract: true,', 'autoExtract: false,');
let evalError = null;
try { w.eval(s.replace(/^[\s\S]*?\(function \(\) \{/, '(function () {')); }
catch (e) { evalError = e; }
check('脚本加载不抛错', evalError ? evalError.message : null, null);

// 页面结构前置确认
console.log('--- 页面结构 ---');
check('只有 1 个 .mark_item', d.querySelectorAll('.mark_item').length, 1);
check('有 6 个 .type_tit', d.querySelectorAll('.type_tit').length, 6);
check('500 道 .questionLi', d.querySelectorAll('.questionLi').length, 500);

setTimeout(() => {
  const btn = d.querySelector('#xxt-btnExtract');
  if (!btn) { console.log('✗ 面板未创建'); dom.window.close(); process.exit(1); }
  btn.click();

  setTimeout(() => {
    console.log('--- 提取结果 ---');
    const data = w.__extractedData;
    const status = ((d.querySelector('#xxt-status') || {}).textContent || '').trim();
    console.log(`status: ${status}`);
    if (!data) { console.log('✗ extractedData 为 null'); dom.window.close(); process.exit(1); }

    check('total 500', data.total, 500);
    check('typeOrder 5 个分区', data.typeOrder, ['单选', '多选', '填空', '判断', '简答']);
    check('单选 192', (data.results['单选'] || []).length, 192);
    check('多选 119', (data.results['多选'] || []).length, 119);
    check('填空 3', (data.results['填空'] || []).length, 3);
    check('判断 78', (data.results['判断'] || []).length, 78);
    check('简答 108（107 简答 + 1 计算题）', (data.results['简答'] || []).length, 108);
    check('待归类 0', (data.results['不确定'] || []).length, 0);
    check('status 显示 500 道', /成功提取\s*500\s*道题目/.test(status), true);

    // 与页面 .colorShallow 标签逐题核对
    const labelCount = {};
    Array.from(d.querySelectorAll('.questionLi')).forEach(q => {
      const sEl = q.querySelector('.mark_name .colorShallow');
      const t = sEl ? (sEl.textContent || '').replace(/\s+/g, ' ').trim() : '(无)';
      labelCount[t] = (labelCount[t] || 0) + 1;
    });
    check('页面标签分布', labelCount, {
      '(单选题)': 192, '(多选题)': 119, '(填空题)': 3,
      '(判断题)': 78, '(简答题)': 107, '(计算题)': 1
    });

    // 质量统计
    const all = [];
    Object.keys(data.results).forEach(t => all.push(...data.results[t]));
    check('空题干 0', all.filter(q => !String(q.stem || '').trim()).length, 0);
    check('选择题选项 < 2 的 0',
      all.filter(q => (q.type === '单选' || q.type === '多选'
        || String(q.stem || '').match(/[（(]单选|[（(]多选/)) && (q.options || []).length < 2).length, 0);
    check('myAnswer 为「正确」的 0',
      all.filter(q => String(q.myAnswer || '').trim() === '正确').length, 0);
    check('myAnswer 全部为空（未作答）',
      all.every(q => !String(q.myAnswer || '').trim()), true);
    check('correctAnswer 为「答案」的 0',
      all.filter(q => String(q.correctAnswer || '').trim() === '答案').length, 0);
    check('explanation 为「解析：」的 0',
      all.filter(q => /^解析[：:]\s*$/.test(String(q.explanation || '').trim())).length, 0);
    check('explanation 不含「难易度」',
      all.filter(q => /难易度/.test(String(q.explanation || ''))).length, 0);
    check('explanation 不含「知识点」',
      all.filter(q => /^\s*知识点/.test(String(q.explanation || ''))).length, 0);

    // 页面 qtAnalysis 有内容的 30 题必须都拿到解析
    const qs = Array.from(d.querySelectorAll('.questionLi'));
    let pageHas = 0, scriptHas = 0;
    qs.forEach((pq, i) => {
      const qa = pq.querySelector('.qtAnalysis');
      if (qa && (qa.textContent || '').trim()) {
        pageHas++;
        if (all[i] && String(all[i].explanation || '').trim()) scriptHas++;
      }
    });
    check('页面有解析 30 道', pageHas, 30);
    check('脚本都拿到了', scriptHas, 30);

    // 简答题：页面无正确答案的 67 道必须也为空
    const jianDa = data.results['简答'] || [];
    const pageJianDa = qs.filter(q => {
      const sEl = q.querySelector('.mark_name .colorShallow');
      return sEl && /简答/.test(sEl.textContent || '');
    });
    let pageEmpty = 0, scriptFilled = 0;
    jianDa.slice(0, pageJianDa.length).forEach((q, i) => {
      const ra = pageJianDa[i].querySelector('.rightAnswerContent');
      const empty = !ra || !(ra.textContent || '').trim();
      if (empty) {
        pageEmpty++;
        if (String(q.correctAnswer || '').trim()) scriptFilled++;
      }
    });
    check('简答页面无答案 67 道', pageEmpty, 67);
    check('脚本也没编造答案', scriptFilled, 0);

    // 错题数：389 个 marking_cuo
    check('wrongCount 389', data.wrongCount, 389);

    dom.window.close();
    console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
    process.exit(failed ? 1 : 0);
  }, 12000);
}, 4000);
