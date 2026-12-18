import assert from 'node:assert/strict';
import { renderSafeMarkdownBlocks } from '../../bh-web/src/features/personal/safeMarkdown.js';

let blocks = renderSafeMarkdownBlocks('这段先到。\n\n第二段正在');
const stable = blocks[0];
blocks = renderSafeMarkdownBlocks('这段先到。\n\n第二段正在继续。', blocks);
assert.equal(blocks[0], stable);
assert.ok(blocks[1].html.includes('第二段正在继续。'));
assert.equal(renderSafeMarkdownBlocks('这段先到。\n\n第二段正在继续。', blocks)[1], blocks[1]);
console.log('PASS stable semantic blocks retain identity while the active block grows and on terminal reuse');

let code = renderSafeMarkdownBlocks('```js\nconst answer = "<safe>";');
assert.ok(code[0].html.includes('<pre data-scrollable><code>'));
assert.ok(code[0].html.includes('&lt;safe&gt;'));
assert.ok(code[0].html.includes('data-copy-code'));
assert.ok(!code[0].html.includes('```'));
const open = code[0].html;
code = renderSafeMarkdownBlocks('```js\nconst answer = "<safe>";\nconsole.log(answer);\n```', code);
assert.ok(code[0].html.includes('console.log(answer);'));
assert.equal(open.slice(0, open.indexOf('<pre')), code[0].html.slice(0, code[0].html.indexOf('<pre')));
console.log('PASS incomplete fences already render as safe code with stable language/copy chrome');

const list = renderSafeMarkdownBlocks('1. 第一项\n\n2. 第二项\n\n3. 第三项');
assert.equal(list.filter(block => block.html.includes('<ol>')).length, 1);
assert.equal((list.map(block => block.html).join('').match(/<li>/g) || []).length, 3);
const table = renderSafeMarkdownBlocks('| 项目 | 状态 |\n| --- | --- |\n| 流式 | 已收到 |');
assert.ok(table[0].html.includes('<table>'));
console.log('PASS long spaced lists keep one sequence and streaming tables retain semantic markup');

let reference = renderSafeMarkdownBlocks('[资料][source]\n\n[source]: https://example.test/first');
assert.ok(reference[0].html.includes('href="https://example.test/first"'));
const previousReference = reference[0];
reference = renderSafeMarkdownBlocks('[资料][source]\n\n[source]: https://example.test/updated', reference);
assert.notEqual(reference[0], previousReference);
assert.ok(reference[0].html.includes('href="https://example.test/updated"'));
assert.ok(!reference[0].html.includes('https://example.test/first'));
console.log('PASS document-wide reference definitions resolve and invalidate cached blocks when corrected');

for (const attack of ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<svg onload=alert(1)>', '[x](javascript:alert%281%29)', '[x](data:text/html;base64,PHNjcmlwdD4=)', '![tracker](https://evil.test/track)', '```html\n<img src=x onerror=alert(1)>']) {
  const html = renderSafeMarkdownBlocks(attack).map(block => block.html).join('');
  assert.ok(!/<(?:script|svg|img|iframe|object|embed|style)\b/i.test(html), html);
  assert.ok(!/href=["'](?:javascript|data):/i.test(html), html);
}
console.log('PASS semantic block rendering uses the same hardened renderer as complete messages');
console.log('ALL PASS (5 semantic streaming rendering groups)');
