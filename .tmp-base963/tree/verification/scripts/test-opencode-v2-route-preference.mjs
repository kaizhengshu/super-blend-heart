#!/usr/bin/env node
/**
 * 回归测试（2026-08-24 教训）：OpenCode HTTP 调用必须 v2 路由优先。
 *
 * opencode 1.18.19 旧 `/api/session/:id/*` 路由有缺陷：
 *  - `POST /api/session/:id/prompt` 无视模型配置 → 空完成（0 token）→ 批跑 empty_idle；
 *  - `GET /api/session/:id/message` 只回部分消息 → 监督/展示缺正文。
 *
 * 规则见 `.cursor/rules/opencode-http-v2-first.mdc`；
 * 背景见 `design-blend-heart/specs/2026-08-24-opencode-api-v2路由-教训.md`。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failed += 1;
};

// 1) 批跑发送：v2 prompt_async 必须先于旧 /api/session/:id/prompt
const runner = read("tools/bh-batch-runner/opencode.mjs");
const postAsync = runner.indexOf("/session/${sid}/prompt_async");
const postLegacy = runner.indexOf("/api/session/${sid}/prompt");
check(
  "postUserMessage: v2 prompt_async 先于旧 /prompt",
  postAsync >= 0 && postLegacy >= 0 && postAsync < postLegacy,
  `async@${postAsync} legacy@${postLegacy}`,
);

// 2) 批跑发送兜底：v2 同步 /session/:id/message 也必须在旧 /prompt 之前（旧路由最后兜底）
const postSync = runner.indexOf("{ path: `/session/${sid}/message`");
check(
  "postUserMessage: v2 同步 /message 先于旧 /prompt",
  postSync >= 0 && postLegacy >= 0 && postSync < postLegacy,
  `v2message@${postSync} legacy@${postLegacy}`,
);

// 3) 批跑拉取：v2 /session/:id/message 必须先于旧 /api/session/:id/message
const fetchV2 = runner.indexOf("/session/${sessionId}/message");
const fetchLegacy = runner.indexOf("/api/session/${sessionId}/message");
check(
  "fetchSessionMessages: v2 /message 先于旧 /api/message",
  fetchV2 >= 0 && fetchLegacy >= 0 && fetchV2 < fetchLegacy,
  `v2@${fetchV2} legacy@${fetchLegacy}`,
);

// 4) 控制台 SSE（实时 Agent 回复）：v2 /session/:id/message 必须先于旧 /api/session/:id/message
const api = read("tools/bh-console-api/index.mjs");
const sseV2 = api.indexOf("/session/${sessionId}/message");
const sseLegacy = api.indexOf("/api/session/${sessionId}/message");
check(
  "agent-messages SSE: v2 /message 先于旧 /api/message",
  sseV2 >= 0 && sseLegacy >= 0 && sseV2 < sseLegacy,
  `v2@${sseV2} legacy@${sseLegacy}`,
);

// 5) 消息解析：agentReplyRows 必须兼容 v2 的 info.id（前端去重稳定）
const msgLib = read("tools/bh-batch-runner/opencode-message-lib.mjs");
check("agentReplyRows 兼容 v2 info.id", /info\?\.id/.test(msgLib));

console.log(failed ? `\nFAIL ${failed}` : "\nALL PASS");
process.exit(failed ? 1 : 0);
