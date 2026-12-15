#!/usr/bin/env node
/** 探针：融融冷/热会话生成耗时分布（用于判断超时根因是模型速度还是会话冷启动） */
const oc = await import("../../tools/bh-batch-runner/opencode.mjs");

const base = "http://127.0.0.1:60719";
const PROMPT =
  '你是融融，验收跑批。只回复 JSON：{"action":"answer","message":"ok"}。不要解释。';

const { composeRongrongIdlePrompt } = await import(
  "../../.opencode/lib/bh-supervisor-prompt-lib.js"
);
const REAL_PROMPT = composeRongrongIdlePrompt({
  instruction: undefined,
  jobPrompt:
    "任务：在 D:/super-blend-heart/blend-heart/verification/reports/supervisor-e2e/B3/notes.md 写三段内容，标题分别为 目标 / 步骤 / 结果。",
  latestReply:
    '已完成\n- 目标\n- 步骤\n- 结果\n\n【本轮工具证据】\nwrite input={"content":"...","path":"D:/.../B3/notes.md"} out=Wrote file successfully: notes.md',
  round: 1,
  maxRounds: 5,
});

async function oneCall(tag, sid) {
  const t0 = Date.now();
  await oc.postUserMessage(base, sid, "bh-rongrong", PROMPT);
  const r = await oc.waitForAssistantReply(base, sid, {
    timeoutMs: 300000,
    pollMs: 2000,
    quietMs: 2000,
  });
  console.log(
    JSON.stringify({
      tag,
      ms: Date.now() - t0,
      len: String(r || "").length,
      preview: String(r || "").slice(0, 80),
    }),
  );
}

async function oneRealCall(tag, sid) {
  const t0 = Date.now();
  await oc.postUserMessage(base, sid, "bh-rongrong", REAL_PROMPT);
  const r = await oc.waitForAssistantReply(base, sid, {
    timeoutMs: 300000,
    pollMs: 2000,
    quietMs: 2000,
  });
  console.log(
    JSON.stringify({
      tag,
      ms: Date.now() - t0,
      len: String(r || "").length,
      preview: String(r || "").slice(0, 120),
    }),
  );
}

// 同一会话连发两轮：判断冷启动 vs 热会话
const sid = await oc.createSession(base, { title: "probe-rongrong-hot" });
await oc.switchSessionAgent(base, sid, "bh-rongrong").catch(() => false);
await oneCall("cold1", sid);
await oneCall("hot2", sid);

// 全新会话再发一轮：验证是否每次冷
const sid2 = await oc.createSession(base, { title: "probe-rongrong-cold" });
await oc.switchSessionAgent(base, sid2, "bh-rongrong").catch(() => false);
await oneCall("fresh3", sid2);

// 用真实 supervisor 提示词（长）：多轮全新会话采样方差
for (let i = 0; i < 5; i++) {
  const sid3 = await oc.createSession(base, { title: `probe-rongrong-real-${i}` });
  await oc.switchSessionAgent(base, sid3, "bh-rongrong").catch(() => false);
  await oneRealCall(`real-${i}`, sid3);
}
