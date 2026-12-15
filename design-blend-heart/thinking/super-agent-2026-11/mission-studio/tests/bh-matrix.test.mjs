import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const E = require(path.join(__dirname, "..", "engine.js"));

console.log("BH 任务场景矩阵");

const rows = E.bhCoverage();
const failed = rows.filter((r) => !r.ok);

for (const r of rows) {
  const c = r.case;
  const got = r.result.status + (r.result.code ? " / " + r.result.code : "");
  const want = c.expect.status + (c.expect.code ? " / " + c.expect.code : "");
  console.log(
    `  ${r.ok ? "ok  " : "FAIL"} ${c.id.padEnd(28)} ${String(c.kind).padEnd(9)} ${String(c.trigger).padEnd(7)} ${got}${r.ok ? "" : "  ≠ " + want}`,
  );
}

assert.equal(failed.length, 0, "所有用例都应通过:\n" + failed.map((r) => r.case.id + " → " + r.result.status + "/" + r.result.code).join("\n"));

const statuses = new Set(rows.map((r) => r.result.status));
const kinds = new Set(rows.map((r) => r.case.kind));
const triggers = new Set(rows.map((r) => r.case.trigger));

assert.deepEqual([...kinds].sort(), ["prompt", "script", "workflow"]);
assert.deepEqual([...triggers].sort(), ["cron", "manual", "retry"]);

const required = [
  "success",
  "incomplete",
  "error",
  "cancelled",
  "timeout",
  "question_blocked",
  "needs_user",
  "supervisor_exhausted",
  "supervisor_rejected",
  "orphan_failed",
  "skipped_overlap",
  "skipped_global_busy",
  "skipped_pack_busy",
  "skipped_topic_busy",
  "skipped_opencode",
  "no_match",
  "paused",
  "replanning",
];
for (const s of required) assert.ok(statuses.has(s), "缺少状态覆盖：" + s);

const codes = new Set(rows.map((r) => r.result.code).filter(Boolean));
for (const c of [
  "contract_missing",
  "contract_invalid",
  "contract_errors",
  "output_mismatch",
  "topic_locked",
  "topic_not_found",
  "permission_denied",
  "budget_exceeded",
  "plan_rejected",
  "env_blocked",
  "delivery_failed",
  "heartbeat_stale",
  "J10_continue_without_topic",
]) {
  assert.ok(codes.has(c), "缺少错误码覆盖：" + c);
}

// 研发任务（workflow）的关键语义
const wf = rows.find((r) => r.case.id === "workflow-success");
assert.equal(wf.result.topicBound, true, "workflow 应绑定题目录");
const bindMissing = rows.find((r) => r.case.id === "session-bind-missing");
assert.equal(bindMissing.result.session, "new", "bind 会话失效时应新建");
const force = rows.find((r) => r.case.id === "prompt-force-complete");
assert.equal(force.result.blockedReason, "缺少 mvn / JAVA_HOME", "forceComplete 应保留 blocked_reason");
const resume = rows.find((r) => r.case.id === "workflow-resume");
assert.equal(resume.result.resumed, true, "续跑应标记 resumed");
const scriptDelivery = rows.find((r) => r.case.id === "script-delivery-webhook-fail");
assert.equal(scriptDelivery.result.delivery, "failed", "webhook 投递失败应记录");

console.log("\n--- 覆盖统计 ---");
console.log("cases:", rows.length);
console.log("kinds:", [...kinds].join(", "));
console.log("triggers:", [...triggers].join(", "));
console.log("statuses:", statuses.size, [...statuses].sort().join(", "));
console.log("codes:", codes.size);
console.log("\n" + (rows.length - failed.length) + "/" + rows.length + " cases passed");
