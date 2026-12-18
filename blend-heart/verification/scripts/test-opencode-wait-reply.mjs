#!/usr/bin/env node
/**
 * 回归测试（2026-08-28）：waitForAssistantReply 必须能正常轮询返回回复，
 * 且 waitForPromptLanded / waitForAssistantReply 依赖的 safePollFetch 必须在模块级存在。
 *
 * 历史故障：safePollFetch 只在 runOpencodeAgent 内部定义，两个模块级函数引用后
 * 一执行即抛 ReferenceError → 融融聊天 POST /agent/chat 500 {error:"internal"}，
 * 前端把 "internal" 当回复气泡展示后又被轮询覆盖（internal 闪现）；
 * 同一崩溃还会让 prompt_async 成功后被误判失败、兜底重发 /message，造成提问双写。
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const runner = fs.readFileSync(path.join(ROOT, "tools/bh-batch-runner/opencode.mjs"), "utf8");

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail += 1;
  }
}

console.log("test-opencode-wait-reply\n");

// 静态检查：模块级 safePollFetch 定义先于 waitForPromptLanded 函数定义
const defIdx = runner.indexOf("async function safePollFetch");
const firstUseIdx = runner.indexOf("async function waitForPromptLanded");
ok(
  "模块级 safePollFetch 定义先于 waitForPromptLanded 定义",
  defIdx >= 0 && firstUseIdx >= 0 && defIdx < firstUseIdx,
  `def@${defIdx} use@${firstUseIdx}`,
);
// runOpencodeAgent 内部的本地 safePollFetch（带 reconnect 状态）保留
ok(
  "runOpencodeAgent 本地 safePollFetch 保留",
  /const safePollFetch = async \(fn, label\) =>/.test(runner),
);

// 融融聊天 60s 超时：chatWithRongrong 调 ocPost 必须显式传 timeoutMs 60000，
// 兜底文案必须为「回复超时」，避免用户长时间卡在思考中。
const agentLib = fs.readFileSync(
  path.join(ROOT, ".opencode/lib/bh-agent-lib.js"),
  "utf8",
);
ok(
  "chatWithRongrong 等待回复 60s 超时",
  /ocPost\(base, sid, "bh-rongrong", text, \{\s*(?:system: [^\n]+,\s*)?pollMs: 500,\s*quietMs: 1200,\s*timeoutMs: 60000,\s*\}\)/.test(agentLib),
);
ok(
  "chatWithRongrong 超时兜底文案为「回复超时」",
  /回复超时（60 秒未收到回复），请再试一次。/.test(agentLib),
);

// 孤儿消息后台自愈：超时未完成的空壳不再算在途，读到即中止会话
ok(
  "waitForAssistantReply 将 orphanMs 透传给在途判定",
  /hasInFlightAssistant\(messages, \{ orphanMs: opts\.orphanMs \}\)/.test(runner),
);
ok(
  "ocPost 等待回复携带孤儿阈值（timeoutMs + 30s）",
  /orphanMs: waitMs \+ 30000/.test(agentLib),
);
ok(
  "chatWithRongrong 发送前自愈孤儿会话",
  /await healOrphanedRongrongSession\(base, sid\);/.test(agentLib),
);
ok(
  "readRongrongChat 检测孤儿并中止后 busy=false",
  /orphanStuck/.test(agentLib) && /busy = false/.test(agentLib),
);
ok(
  "融融孤儿阈值 90s 常量",
  /RONGRONG_ORPHAN_MS = 90000/.test(agentLib),
);

// 行为测试：waitForAssistantReply 对「user + 已完成的 assistant 回复」返回正文，不抛 ReferenceError
const sid = "ses_test-wait-reply";
const session = { id: sid, status: "idle" };
const messages = [
  {
    info: { id: "msg_u", role: "user", time: { created: 1000 } },
    parts: [{ type: "text", text: "你好" }],
  },
  {
    info: { id: "msg_a", role: "assistant", time: { created: 2000, completed: 3000 } },
    parts: [{ type: "text", text: "你好，我是融融。" }],
  },
];
const server = http.createServer((req, res) => {
  const url = req.url || "";
  res.setHeader("content-type", "application/json");
  res.setHeader("connection", "close");
  if (req.method === "GET" && url.includes("/message")) {
    res.end(JSON.stringify({ data: messages }));
    return;
  }
  if (req.method === "GET" && url.includes(`/session/${sid}`) && !url.includes("/message")) {
    res.end(JSON.stringify({ data: session }));
    return;
  }
  if (req.method === "POST" && url.includes("/wait")) {
    res.statusCode = 404;
    res.end("{}");
    return;
  }
  res.statusCode = 404;
  res.end("{}");
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = server.address().port;
try {
  const { waitForAssistantReply } = await import(
    pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode.mjs")).href
  );
  const reply = await waitForAssistantReply(`http://127.0.0.1:${port}`, sid, {
    beforeLast: "",
    timeoutMs: 5000,
    pollMs: 50,
    quietMs: 80,
  });
  ok("waitForAssistantReply 返回回复正文", reply === "你好，我是融融。", JSON.stringify(reply));
} catch (e) {
  ok(`waitForAssistantReply 不抛异常（当前: ${e?.message || e}）`, false);
} finally {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  // Windows/Node 24 退出期 libuv 断言：等句柄彻底关闭再退出
  await new Promise((resolve) => setTimeout(resolve, 100));
}

console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
