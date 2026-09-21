import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createControlClient, defaultEndpoints, parseBehavior } from "../../bh-web/src/features/control-center/client.js";
import { createMockTransport, MOCK_KEY } from "../../../test-blend-heart/bh-control-mock/store.mjs";
import { writeMessage, deleteMessage, markRead, clearReadMessages, NOTIFICATION_DEDUPE_MS } from "../../.opencode/lib/bh-notification-pool-lib.js";

const values = new Map();
const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value) };
const transport = createMockTransport(storage);
const calls = [];
const client = createControlClient({ baseUrl: "" }, async (url, options) => { calls.push({ url, ...options }); return transport(url, options); });
const page1 = await client.logs({ page: 1, limit: 10 });
const page2 = await client.logs({ page: 2, limit: 10 });
assert.equal(page1.total, 37);
assert.equal(page2.records.length, 10);
assert.notDeepEqual(page1.records, page2.records);
assert.equal(calls[0].method, "POST");
assert.equal(calls[0].url, defaultEndpoints.logs);
assert.deepEqual(JSON.parse(calls[0].body), { page: 1, limit: 10 });
const selectedTime = page1.records[0].createTime;
const filtered = await client.logs({ um: "demo.alpha", startTime: selectedTime, endTime: selectedTime, limit: 100 });
assert.equal(filtered.total, 1);
assert.equal(filtered.records[0].createTime, selectedTime);
assert.equal((await client.logs({ um: "nobody" })).total, 0);
assert.equal((await client.logs({ limit: 999 })).pageSize, 100);
assert.equal(parseBehavior("bad json").parsed, false);
assert.equal(parseBehavior('{"events":2}').parsed, true);

const all = await client.list({ status: "pending", limit: 200, um: "" });
assert(!calls.at(-1).url.includes("um="));
assert.equal(calls.at(-1).method, "GET");
const mine = await client.list({ um: "demo.alpha", status: "pending", limit: 200 });
assert(mine.total > all.total);
assert.deepEqual(await client.list({ um: "demo.alpha", status: "pending", limit: 200 }), mine, "查询不改变消息状态");
const one = await client.list({ status: "pending", limit: 1 });
assert.equal(one.messages.length, 1);
assert.equal(one.total, all.total);
const created = await client.add({ content: "请检查", um: "qa.user", messageKind: "executable-prompt" });
const userMessages = await client.list({ um: "qa.user" });
const createdRow = userMessages.messages.find((row) => row.id === created.id);
assert.equal(createdRow.title, "自定义可执行提示");
assert.equal(createdRow.level, "warning");
assert.equal(createdRow.priority, 2);
assert.equal(createdRow.type, "system-maintenance");
assert(!Object.hasOwn(createdRow, "um"), "不伪造真实接口未返回的收件人字段");
assert(!(await client.list({})).messages.some((row) => row.id === created.id));
assert(!(await client.list({ um: "other.user" })).messages.some((row) => row.id === created.id));
const persisted = createControlClient({}, createMockTransport(storage));
assert((await persisted.list({ um: "qa.user" })).messages.some((row) => row.id === created.id));
assert.deepEqual(await client.remove(created.id), { deleted: true });
assert.deepEqual(await client.remove(created.id), { deleted: false });
assert(!(await persisted.list({ um: "qa.user" })).messages.some((row) => row.id === created.id));
const normal = await client.add({});
const normalRow = (await client.list()).messages.find((row) => row.id === normal.id);
assert.equal(normalRow.title, "自定义通知");
assert.equal(normalRow.priority, 1);
assert.equal(normalRow.level, "info");
assert(storage.getItem(MOCK_KEY));

for (const [response, expected] of [
  [new Response("oops", { status: 500 }), /HTTP 500/],
  [new Response("oops"), /JSON/],
  [new Response(JSON.stringify({ code: "NO", message: "无访问权限" })), /无访问权限/],
  [new Response(JSON.stringify({ code: "000000", data: {} })), /格式/],
]) {
  await assert.rejects(createControlClient({}, async () => response).logs(), expected);
}
let remoteCall;
await createControlClient({ baseUrl: "https://service.example/" }, async (url, options) => {
  remoteCall = { url, ...options };
  return new Response(JSON.stringify({ code: "000000", data: { deleted: false } }));
}).remove(123);
assert.equal(remoteCall.url, "https://service.example/yqbMcp/noticeMessage/delete");
assert.deepEqual(JSON.parse(remoteCall.body), { id: 123 });

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bh-control-dedupe-"));
const actualNow = Date.now;
try {
  const input = { title: "通知", content: "内容", type: "other", dedupeKey: "qa:72h" };
  const first = writeMessage(tempRoot, input);
  assert(first.created);
  const receivedAt = Date.parse(first.message.createdAt);
  markRead(tempRoot, first.id);
  assert(writeMessage(tempRoot, input).deduped);
  deleteMessage(tempRoot, first.id);
  Date.now = () => receivedAt + NOTIFICATION_DEDUPE_MS - 1;
  const repeated = writeMessage(tempRoot, input);
  assert(repeated.deduped, "删除后 72 小时内应去重");
  assert.equal(repeated.message.createdAt, first.message.createdAt, "重复拉取不能滑动延长窗口");
  // 独立模块实例读取同一个磁盘存储，模拟重启后重拉。
  const restarted = await import(`../../.opencode/lib/bh-notification-pool-lib.js?restart=${actualNow()}`);
  assert(restarted.writeMessage(tempRoot, input).deduped);
  Date.now = () => receivedAt + NOTIFICATION_DEDUPE_MS;
  assert(writeMessage(tempRoot, input).created, "已删除记录在 72 小时边界允许重新入库");
  Date.now = actualNow;
  const remote = { title: "远端通知", content: "正文", type: "other", id: 0, source: { kind: "service", id: "pool" } };
  const remoteFirst = writeMessage(tempRoot, remote);
  assert(writeMessage(tempRoot, remote).deduped, "上游稳定 id 应可作为去重键");
  assert(writeMessage(tempRoot, { ...remote, source: { kind: "another-service", id: "pool" } }).created);
  markRead(tempRoot, remoteFirst.id);
  clearReadMessages(tempRoot);
  assert(writeMessage(tempRoot, remote).deduped, "清理已读后仍须去重");
} finally {
  Date.now = actualNow;
  // 仅删除本测试直接生成的临时目录。
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
console.log("PASS control-center: API contract, paging, filters, UM visibility, defaults, persistence, deletion, errors, 72h dedupe + restart");
