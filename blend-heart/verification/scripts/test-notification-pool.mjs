#!/usr/bin/env node
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadWorkTypes } from "../../.opencode/lib/bh-work-types-lib.js";
import {
  MESSAGE_KINDS,
  ensureNotificationStore,
  getUnreadCount,
  listMessages,
  markAllRead,
  markRead,
  markUnread,
  writeMessage,
} from "../../.opencode/lib/bh-notification-pool-lib.js";

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "bh-notification-pool-"));
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

try {
  fs.mkdirSync(path.join(tempRoot, "registry"), { recursive: true });
  fs.copyFileSync(path.resolve(import.meta.dirname, "../..", "registry/work-types.yaml"), path.join(tempRoot, "registry/work-types.yaml"));
  const leaves = loadWorkTypes(tempRoot).filter((item) => item.selectable);
  assert(leaves.length === 24, `首版叶子类型应为 24，实际 ${leaves.length}`);
  assert(MESSAGE_KINDS.join(",") === "notification,executable-prompt", "消息格式不是两种首版格式");

  const welcome = ensureNotificationStore(tempRoot);
  assert(welcome.messages.filter((item) => item.seedId === "welcome-ronghe").length === 1, "欢迎消息未幂等初始化");
  for (const [index, type] of leaves.entries()) {
    const messageKind = index % 2 ? "executable-prompt" : "notification";
    const input = {
      title: `模拟 ${type.id}`,
      content: "测试消息",
      type: type.id,
      messageKind,
      dedupeKey: `fixture:${type.id}`,
      ...(messageKind === "executable-prompt" ? { metadata: { prompt: "测试提示词", execution: { state: "pending" } } } : {}),
    };
    const first = writeMessage(tempRoot, input, { source: { kind: "test" } });
    assert(first.ok && first.created, `${type.id} 首次写入失败`);
    const second = writeMessage(tempRoot, input, { source: { kind: "test" } });
    assert(second.ok && second.deduped && second.id === first.id, `${type.id} 去重失败`);
  }

  const all = listMessages(tempRoot, { limit: 100 });
  assert(all.total === leaves.length + 1, `消息总数错误：${all.total}`);
  assert(new Set(all.messages.map((item) => item.messageKind)).size === 2, "读取结果未归一到两种消息格式");
  assert(listMessages(tempRoot, { messageKind: "executable-prompt", limit: 100 }).total === Math.floor(leaves.length / 2), "可执行筛选错误");
  assert(listMessages(tempRoot, { messageKind: "notification", limit: 100 }).total === Math.ceil(leaves.length / 2) + 1, "普通消息筛选错误");

  // 旧消息格式只在读取时归并为普通消息，不改写原文件。
  const storePath = path.join(tempRoot, "control/notifications/messages.json");
  const raw = JSON.parse(fs.readFileSync(storePath, "utf8"));
  raw.messages.push({ id: "legacy", title: "旧消息", content: "旧数据", messageKind: "digest", createdAt: new Date().toISOString(), readAt: null, deletedAt: null });
  fs.writeFileSync(storePath, JSON.stringify(raw, null, 2) + "\n", "utf8");
  const legacy = listMessages(tempRoot, { messageKind: "notification", limit: 100 }).messages.find((item) => item.id === "legacy");
  assert(legacy?.messageKind === "notification", "旧消息格式未兼容为普通消息");
  assert(JSON.parse(fs.readFileSync(storePath, "utf8")).messages.find((item) => item.id === "legacy").messageKind === "digest", "旧消息被意外改写");

  // 列表以收到时间倒序为主：较新的低优先级消息必须排在较旧的高优先级消息之前。
  const orderRaw = JSON.parse(fs.readFileSync(storePath, "utf8"));
  orderRaw.messages.push(
    { id: "order-old-high", title: "旧高优先级", content: "旧", messageKind: "notification", priority: 9, createdAt: "2026-01-01T00:00:00.000Z", readAt: null, deletedAt: null },
    { id: "order-new-low", title: "新低优先级", content: "新", messageKind: "notification", priority: 1, createdAt: "2026-01-02T00:00:00.000Z", readAt: null, deletedAt: null },
  );
  fs.writeFileSync(storePath, JSON.stringify(orderRaw, null, 2) + "\n", "utf8");
  const ordered = listMessages(tempRoot, { limit: 100 }).messages.map((item) => item.id);
  assert(ordered.indexOf("order-new-low") < ordered.indexOf("order-old-high"), "列表未按收到时间倒序，低优先级新消息被高优先级旧消息压后");
  orderRaw.messages = orderRaw.messages.filter((item) => !["order-old-high", "order-new-low"].includes(item.id));
  fs.writeFileSync(storePath, JSON.stringify(orderRaw, null, 2) + "\n", "utf8");

  const target = all.messages.find((item) => item.id !== "msg-welcome-ronghe");
  markRead(tempRoot, target.id);
  assert(getUnreadCount(tempRoot) === leaves.length + 1, `标记已读或未读数错误: ${getUnreadCount(tempRoot)}`);
  markUnread(tempRoot, target.id);
  assert(getUnreadCount(tempRoot) === leaves.length + 2, "标记未读失败");
  markAllRead(tempRoot);
  assert(getUnreadCount(tempRoot) === 0, "全部已读失败");

    console.log(JSON.stringify({ ok: true, checks: ["welcome", "24 types", "two formats", "dedupe", "legacy compatibility", "time-order", "lifecycle"] }, null, 2));
} catch (error) {
  console.error(String(error?.stack || error));
  process.exitCode = 1;
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
