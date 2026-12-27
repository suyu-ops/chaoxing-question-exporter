// 一键运行全部回归测试。运行：node .test/run-all.js
const { spawnSync } = require('child_process');
const path = require('path');

const tests = ['parse.test.js', 'docx.test.js', 'ai.test.js', 'dialog.test.js', 'editor-ai.test.js', 'editor-flow.test.js', 'bank-normalize.test.js', 'bank-unsure-meta.test.js', 'bank-ai-reclassify.test.js', 'settings.test.js', 'ai-persist.test.js', 'export.test.js', 'export-flow.test.js', 'feedback-bugs.test.js', 'checkbox.test.js', 'pacing.test.js', 'declaration-order.test.js', 'smoke.test.js', 'type-infer.test.js', 'batch-progress.test.js', 'own-ui-exclusion.test.js', 'large-page-performance.test.js', 'matching-question.test.js', 'matching-live.test.js', 'export-regression.test.js', 'early-extract.test.js', 'work-preview.test.js', 'type-from-stem.test.js', 'batch-fixes.test.js', 'study-nested-iframe.test.js', 'practice-quiz-result.test.js', 'announcement-persistent.test.js', 'auto-extract.test.js', 'ceyan-work.test.js', 'extract-completeness.test.js', 'single-markitem.test.js', 'ui-enhancements.test.js', 'resize-clamp.test.js', 'checkbox-visibility.test.js', 'checkbox-behavior.test.js', 'reading-question.test.js', 'zuoye-answer.test.js', 'zuoye-19types.test.js', 'mark-24.test.js', 'exam-paper.test.js', 'selftest-unanswered.test.js', 'shortcut-safety.test.js', 'dialog-dark.test.js', 'bank-ai-undo.test.js', 'batch-failed-list.test.js', 'storage-mirror.test.js', 'batch-de.test.js', 'scope-closure.test.js', 'fix-regression.test.js', 'batch-silent.test.js'];
let failed = 0;

for (const file of tests) {
  console.log(`\n===== ${file} =====`);
  const result = spawnSync(process.execPath, [path.join(__dirname, file)], { stdio: 'inherit' });
  if (result.status !== 0) failed++;
}

console.log(failed ? `\n${failed} 个测试文件失败` : '\n全部测试文件通过');
process.exit(failed ? 1 : 0);
