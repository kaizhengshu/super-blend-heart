#!/usr/bin/env node
import http from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { writeMessage, getUnreadCount } from "../../../.opencode/lib/bh-notification-pool-lib.js";
import { loadWorkTypes } from "../../../.opencode/lib/bh-work-types-lib.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "../../..");
const service = process.env.PLATFORM_SIM_URL || "http://localhost:8099";

function normalizeType(type) {
  const t = String(type || "").trim();
  if (!t) return "other";
  return t;
}

function validType(rootPath, type) {
  const types = loadWorkTypes(rootPath);
  const allow = new Set((types || []).map((item) => String(item.id || item.path || "")));
  return allow.has(type) ? type : "other";
}

function toMessage(item) {
  const id = String(item.id || "");
  const type = validType(root, normalizeType(item.type || item.workType || "system-maintenance"));
  const base = {
    source: {
      kind: "platform-sim",
      id: id || "platform-sim",
    },
    title: String(item.title || "平台消息"),
    content: String(item.content || ""),
    type,
    level: String(item.level || "info"),
    priority: Number(item.priority || 1),
    dedupeKey: String(item.dedupeKey || id || `platform:${type}:${Date.now()}`),
    createdAt: String(item.createdAt || new Date().toISOString()),
    metadata: Object.assign({}, item.metadata || {}),
  };

  if (item.messageKind === "executable-prompt") {
    base.content = String(base.content || "请执行后续任务。");
    base.metadata = {
      ...(base.metadata || {}),
      prompt: String(base.metadata.prompt || base.content),
      execution: {
        state: "pending",
      },
    };
  }

  return base;
}

function requestJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method: options.method || "GET", headers: options.headers || {} }, (res) => {
      let raw = "";
      res.on("data", (chunk) => (raw += String(chunk)));
      res.on("end", () => {
        const payload = raw ? JSON.parse(raw) : {};
        if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) resolve(payload);
        else reject(new Error(payload?.error || `request failed ${res.statusCode}`));
      });
    });
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

function hasValidPayload(data) {
  return data && typeof data === "object" && Number(data.total) >= 0 && Array.isArray(data.messages);
}

async function main() {
  const listUrl = new URL("/api/messages?status=pending&limit=200", service);
  const list = await requestJson(listUrl);
  if (!hasValidPayload(list)) throw new Error("invalid message list payload");

  if (!list.total) {
    console.log(JSON.stringify({ ok: true, pulled: 0, unread: getUnreadCount(root) }, null, 2));
    return;
  }

  const ids = [];
  for (const item of list.messages) {
    const message = toMessage(item);
    const result = writeMessage(root, message, { source: { kind: "platform-sim", id: "job-bh-base-notifications-custom" } });
    ids.push(item.id);
    console.log(JSON.stringify({ id: item.id, created: result.created, deduped: result.deduped }));
  }

  const ackUrl = new URL("/api/messages/ack", service);
  await requestJson(ackUrl, {
    method: "POST",
    body: JSON.stringify({ ids }),
    headers: {
      "content-type": "application/json",
      "content-length": String(Buffer.byteLength(JSON.stringify({ ids }))),
    },
  });

  console.log(JSON.stringify({ ok: true, pulled: ids.length, unread: getUnreadCount(root) }, null, 2));
}

main().catch((error) => {
  console.error(error?.message || String(error));
  process.exitCode = 1;
});
