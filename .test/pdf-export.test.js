// node .test/pdf-export.test.js
// 离线验证分页与 PDF 对象偏移。模拟画布不检查实际字体或浏览器打印窗口。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { SRC } = require('./extract');

async function run() {
  const dom = new JSDOM('<!doctype html><body></body>', {
    url: 'https://mooc1.chaoxing.com/mycourse/studentstudy',
    runScripts: 'outside-only', pretendToBeVisual: true
  });
  const w = dom.window;
  try {
    w.GM_getValue = (_, fallback) => fallback;
    w.GM_setValue = () => {};
    w.GM_getResourceText = () => '';
    w.GM_xmlhttpRequest = () => {};
    w.matchMedia = () => ({ matches: false, addEventListener() {} });
    w.Blob = Blob;
    const downloads = [], pages = [];
    let lines = [];
    w.URL.createObjectURL = blob => { downloads.push(blob); return 'blob:offline'; };
    w.URL.revokeObjectURL = () => {};
    w.HTMLAnchorElement.prototype.click = () => {};
    w.HTMLCanvasElement.prototype.getContext = () => ({
      scale() {}, fillRect() {},
      measureText: text => ({ width: text.length * 14 }),
      fillText(text, x, y) {
        if (y < 1090) lines.push(text);
      }
    });
    w.HTMLCanvasElement.prototype.toBlob = function (done) {
      assert.equal(this.width, 1588);
      assert.equal(this.height, 2246);
      assert.ok(lines.length);
      pages.push(lines);
      lines = [];
      done(new Blob([new Uint8Array([255, 216, 0, 255, 217])], { type: 'image/jpeg' }));
    };
    const src = fs.readFileSync(SRC, 'utf8');
    w.eval(src.replace(/\}\)\(\);\s*$/, 'window.pdfTest = {generatePdf, normalizeBankRichContent, xxtChooseExportOptions};})();'));
    const api = w.pdfTest;
    const options = api.xxtChooseExportOptions({ defaultValue: 'pdf' });
    const mode = w.document.querySelector('[data-pdf-mode]');
    assert.equal(mode.value, 'auto');
    mode.value = 'print';
    mode.dispatchEvent(new w.Event('change'));
    w.document.querySelector('[data-dialog-ok]').click();
    assert.equal((await options).pdfMode, 'print');

    const url = 'data:image/png;base64,' + 'A'.repeat(8000);
    assert.equal(api.normalizeBankRichContent([{ type: 'image', url }])[0].url, url);
    const questions = Array.from({ length: 296 }, (_, i) => ({
      stem: '题目' + i,
      options: Array.from('ABCD', letter => ({ letter, text: '选项' + i })),
      correctAnswer: 'A', explanation: '解析' + i
    }));
    const longText = '超长题目跨页检查。'.repeat(800);
    const results = { 单选: questions, 简答: [{ stem: longText }] };
    const args = [results, Object.keys(results), '测试', true, false, 'sample.pdf', true];
    const info = await api.generatePdf(...args);
    assert.equal(downloads.length, 1);
    assert.equal(info.pageCount, pages.length);
    assert.ok(pages.length > 30);
    for (const [i, q] of questions.entries()) {
      const page = pages.find(rows => rows.includes((i + 1) + '. ' + q.stem));
      assert.ok(page?.includes('解析：' + q.explanation), '普通题应整题同页 ' + i);
    }
    assert.ok(pages.flat().join('').includes(longText));
    const pdf = Buffer.from(await downloads[0].arrayBuffer()).toString('latin1');
    const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
    assert.equal(pdf.slice(xref, xref + 4), 'xref');
    const offsets = Array.from(pdf.matchAll(/^(\d{10}) 00000 n /gm), m => Number(m[1]));
    assert.equal(offsets.length, 3 + pages.length * 2);
    offsets.forEach((offset, i) => assert.ok(pdf.slice(offset).startsWith((i + 1) + ' 0 obj\n')));
    w.HTMLCanvasElement.prototype.toBlob = done => done(null);
    await assert.rejects(api.generatePdf(...args), /图像生成失败/);
    assert.equal(downloads.length, 1, '失败不应生成残缺文件');
    assert.equal(w.__xxt_pdf_debug.status, 'failed');
    console.log('PDF 分页、长题、模式切换、内嵌图片、文件结构和失败保护通过');
  } finally { w.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
