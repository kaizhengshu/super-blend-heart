import assert from 'node:assert/strict';
import { subscribeChat } from '../../bh-web/src/features/personal/chatTransport.js';
import { renderSafeMarkdown, splitStreamingMarkdown } from '../../bh-web/src/features/personal/safeMarkdown.js';

const requestId = 'browser-protocol-test';
const encoder = new TextEncoder();
function response(source, fragment = false) {
  const bytes = encoder.encode(source);
  return new Response(new ReadableStream({
    start(controller) {
      if (fragment) for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      else controller.enqueue(bytes);
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/event-stream' } });
}

const events = [];
let sent;
const result = await subscribeChat({ requestId, message: '你好', onEvent: (type, data) => events.push({ type, data }), fetchImpl: async (url, options) => {
  sent = { url, options };
  return response(`: heartbeat\r\n\r\nevent: delta\r\ndata: {"requestId":"${requestId}","text":"中文🙂"}\r\n\r\nevent: delta\ndata: {"requestId":"wrong-turn","text":"不可出现"}\n\nevent: done\r\ndata: {"requestId":"${requestId}",\r\ndata: "reply":"中文🙂","status":"done"}\r\n\r\n`, true);
} });
assert.equal(result.type, 'done');
assert.equal(result.data.reply, '中文🙂');
assert.equal(events.filter(item => item.type === 'delta').length, 1);
assert.equal(sent.options.method, 'POST');
assert.deepEqual(JSON.parse(sent.options.body), { requestId, message: '你好' });
console.log('PASS browser transport decodes byte-split UTF-8, CRLF and multiline data; wrong request IDs stay isolated');

let resumed;
const resumeResult = await subscribeChat({ requestId, resume: true, fetchImpl: async (url, options) => {
  resumed = { url, options };
  return response(`event: delta\ndata: {"text":"已保留正文"}\n\nevent: error\ndata: {"message":"上游生成失败","reply":"已保留正文"}\n\n`);
} });
assert.equal(resumed.options.method, 'GET');
assert.equal(resumed.options.body, undefined);
assert.ok(resumed.url.endsWith(`?requestId=${requestId}`));
assert.equal(resumeResult.type, 'error');
assert.equal(resumeResult.data.reply, '已保留正文');
console.log('PASS resubscription uses the original request ID via GET and preserves an explicit terminal error');

await assert.rejects(subscribeChat({ requestId, resume: true, fetchImpl: async () => response(': heartbeat\n\n') }), error => error.retryable === true && /中断/.test(error.message));
await assert.rejects(subscribeChat({ requestId, resume: true, fetchImpl: async () => response('event: delta\ndata: {bad}\n\n') }), error => error.retryable === false);
await assert.rejects(subscribeChat({ requestId, resume: true, fetchImpl: async () => new Response('{"message":"请求已过期"}', { status: 404, headers: { 'Content-Type': 'application/json' } }) }), error => error.status === 404 && error.retryable === false);
console.log('PASS missing terminal is recoverable; malformed protocol and expired turns cannot loop forever');

const attempts = [
  '<img src=x onerror="alert(1)">',
  '<script>alert(1)</script>',
  '<svg><a xlink:href="javascript:alert(1)">x</a></svg>',
  '[click](javascript:alert%281%29)',
  '[click](data:text/html;base64,PHNjcmlwdD4=)',
  '[click](java&#x73;cript:alert%281%29)',
  '![tracker](https://example.test/track)',
];
for (const value of attempts) {
  const output = renderSafeMarkdown(value);
  assert.ok(!/<(?:img|script|svg|iframe|object|embed|style)\b/i.test(output), output);
  assert.ok(!/<a[^>]+href=["']\s*(?:javascript|data):/i.test(output), output);
}
const valid = renderSafeMarkdown('**重点** [来源](https://example.test/report)\n\n```js\nconst sample = "<img onerror=bad>";\n```');
assert.ok(valid.includes('<strong>重点</strong>'));
assert.ok(valid.includes('rel="noopener noreferrer"'));
assert.ok(valid.includes('&lt;img'));
console.log('PASS Markdown renders useful formatting while rejecting raw HTML, dangerous URL schemes and remote image tracking');

const fragment = '完整的第一段。\n\n```js\nconst value = "尚未闭合";\n\n';
const split = splitStreamingMarkdown(fragment);
assert.deepEqual(split.blocks, ['完整的第一段。\n\n']);
assert.ok(split.tail.startsWith('```js'));
const completed = splitStreamingMarkdown(`${fragment}\`\`\`\n\n下一段`);
assert.equal(completed.blocks.length, 2);
assert.equal(completed.tail, '下一段');
assert.equal(split.blocks[0], completed.blocks[0]);
console.log('PASS compatibility splitting retains unfinished source and completed paragraph boundaries');
console.log('ALL PASS (5 browser protocol and safe rendering groups)');
