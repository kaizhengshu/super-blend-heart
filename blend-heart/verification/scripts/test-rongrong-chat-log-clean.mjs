#!/usr/bin/env node
/**
 * 回归测试（2026-08-28）：融融聊天日志必须干净——
 * ① 同一提问被 OpenCode 双写时，界面只展示一条；
 * ② OpenCode 运行时注入的「已加载邻近 AGENTS.md」等系统通知不得当聊天内容展示。
 *
 * 实测样例：`GET /session/:id/message` 对一次提问返回两条相同 user 消息
 * （created 相差 7ms），另有一条 user 消息正文为
 * `【blend-heart】已加载邻近 AGENTS.md\nAGENTS.md`（读目录时运行时自动注入）。
 * 展示链 `sessionMessagesToChatLog` 必须折叠/过滤这两类杂讯。
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { sessionMessagesToChatLog } = await import(
  pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode-message-lib.mjs")).href
);

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail += 1;
  }
}

console.log("test-rongrong-chat-log-clean\n");

// 真实场景夹具：OpenCode 双写 user 消息 + 运行时注入 AGENTS.md 通知 + 正常回复
const rawDup = [
  {
    info: { id: "msg_dup1", role: "user", time: { created: 1787893922442 } },
    parts: [{ type: "text", text: "给我一个每小时运行的Cron" }],
  },
  {
    info: { id: "msg_dup2", role: "user", time: { created: 1787893922449 } },
    parts: [{ type: "text", text: "给我一个每小时运行的Cron" }],
  },
  {
    info: { id: "msg_notice", role: "user", time: { created: 1787893925336 } },
    parts: [{ type: "text", text: "【blend-heart】已加载邻近 AGENTS.md\nAGENTS.md" }],
  },
  {
    info: {
      id: "msg_reply",
      role: "assistant",
      time: { created: 1787893929535, completed: 1787893934909 },
    },
    parts: [{ type: "text", text: "每小时运行的 cron（5 段：分 时 日 月 周）：\n- `0 * * * *`" }],
  },
];
const out = sessionMessagesToChatLog(rawDup);
const users = out.filter((m) => m.role === "user");

ok("双写提问只展示一条", users.length === 1 && users[0].text === "给我一个每小时运行的Cron");
ok(
  "相邻同文本 user 折叠保留时间最早的",
  users[0]?.time === 1787893922442,
);
ok("系统通知（已加载邻近 AGENTS.md）不进聊天", !out.some((m) => /已加载邻近/.test(m.text)));
ok("融融回复保留", out.some((m) => m.role === "rongrong" && m.text.includes("每小时运行的 cron")));
ok(
  "输出顺序仍按时间升序",
  out.map((m) => m.time).every((t, i) => i === 0 || out[i - 1].time <= t),
);

// 反例：同一句话隔了融融回复再问，属正常对话，不能被折叠
const legitRepeat = [
  { type: "user", time: { created: 10 }, text: "你好" },
  { type: "assistant", time: { created: 20, completed: 30 }, content: [{ type: "text", text: "在的" }] },
  { type: "user", time: { created: 40 }, text: "你好" },
  { type: "assistant", time: { created: 50, completed: 60 }, content: [{ type: "text", text: "又来了？" }] },
];
const legitOut = sessionMessagesToChatLog(legitRepeat);
ok(
  "隔回复的重复提问不折叠",
  legitOut.filter((m) => m.role === "user").length === 2,
);

console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
