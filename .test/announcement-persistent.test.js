// 公告由服务端管理，用户不能将公告关闭或永久隐藏。
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', '学习通题目导出.user.js'), 'utf8');
let failed = 0;
function check(label, actual, expected) {
  if (actual !== expected) {
    failed++;
    console.log(`✗ ${label}\n   期望: ${expected}\n   实际: ${actual}`);
  } else console.log(`✓ ${label}`);
}

check('公告模板没有用户关闭按钮', src.includes('class="xxt-announcement-close"'), false);
check('公告标题栏没有隐藏/重新打开按钮', src.includes('id="xxt-announcement-toggle"'), false);
check('公告不再读取本地已关闭清单', /xxtAnnouncementDismissed|XXT_ANNOUNCEMENT_DISMISSED_KEY/.test(src), false);
check('公告轮播使用服务端当前公告列表', /const visible = xxtAnnouncementItems;/.test(src), true);
check('有公告时始终显示公告组件', /box\.hidden = false;/.test(src), true);
check('保留上一条公告按钮', /box\.querySelector\('\[data-announcement-prev\]'\)\.onclick/.test(src), true);
check('保留下一条公告按钮', /box\.querySelector\('\[data-announcement-next\]'\)\.onclick/.test(src), true);
check('保留定时轮播', /xxtAnnouncementRotationTimer = setInterval[\s\S]{0,500}8000/.test(src), true);

if (failed) process.exit(1);
console.log('\n全部通过');
