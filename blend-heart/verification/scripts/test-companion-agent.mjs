#!/usr/bin/env node
/**
 * companion config + classifyDecision + L2 stub + closeJob
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  readCompanionConfig,
  patchCompanionConfig,
} from "../../.opencode/lib/bh-companion-config-lib.js";
import {
  deriveJobUiStatus,
  listJobsWithUiStatus,
  upsertJob,
  getJob,
  maybeCloseJobOnSuccess,
} from "../../.opencode/lib/bh-batch-jobs-lib.js";
import { classifyDecision, agentTick, clarifyForWorker, handleIdleWithRongrong, readReport, readDialogue, chatWithRongrong } from "../../.opencode/lib/bh-agent-lib.js";
import { createRunRecord, readRun, patchRun } from "../../.opencode/lib/bh-batch-runs-lib.js";
import {
  DEFAULT_SUPERVISOR_INSTRUCTION,
  SYSTEM_SUPERVISOR_RULES,
  composeSupervisorTemplate,
} from "../../.opencode/lib/bh-supervisor-prompt-lib.js";
import { normalizeSupervisorInstruction } from "../../.opencode/lib/bh-companion-config-lib.js";

// 本文件的 idle/L2 断言依赖确定性的融融 stub；显式设置，避免继承宿主环境后误走真实 OpenCode 分支。
process.env.BH_BATCH_STUB = "1";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail++;
  }
}

console.log("test-companion-agent\n");
const cfg = readCompanionConfig(root);
ok("companion functions", !!cfg.functions?.batch_supervisor);
ok(
  "editable default is slim (no action rules)",
  DEFAULT_SUPERVISOR_INSTRUCTION.includes("本轮任务正文") &&
    DEFAULT_SUPERVISOR_INSTRUCTION.includes("不要反问用户") &&
    !DEFAULT_SUPERVISOR_INSTRUCTION.includes("按顺序选一个 action"),
);
ok(
  "action rules locked in system section",
  SYSTEM_SUPERVISOR_RULES.includes("按顺序选一个 action") &&
    SYSTEM_SUPERVISOR_RULES.includes("needs_user") &&
    SYSTEM_SUPERVISOR_RULES.includes("卡住"),
);
ok(
  "empty instruction restores full default",
  normalizeSupervisorInstruction("") === DEFAULT_SUPERVISOR_INSTRUCTION,
);
ok(
  "composed default = user + rules + system tail, no duplication",
  (() => {
    const c = composeSupervisorTemplate("");
    return (
      c.includes(DEFAULT_SUPERVISOR_INSTRUCTION) &&
      c.includes(SYSTEM_SUPERVISOR_RULES) &&
      c.includes("请仅回复一个 JSON 对象") &&
      c.split("按顺序选一个 action").length - 1 === 1
    );
  })(),
);
ok(
  "supervisor prompt structured: role → context → requirements",
  ["一、你的角色", "二、本轮上下文", "三、监看要求"].every((s) =>
    composeSupervisorTemplate("").includes(s),
  ),
);
ok(
  "legacy full default migrates to slim default",
  normalizeSupervisorInstruction(
    [
      "先读【本轮任务正文】，再对照【执行 Agent 的最新回复 / 问题】判断任务推进情况。",
      "",
      "判断口径：",
      "- 任务是否已按目标与验收点做完（看产物和证据，不是看回复字数）；",
      "- 执行 Agent 是否卡住、报错或在原地打转。",
      "",
      "按顺序选一个 action（命中即停）：",
      "1. 要清空目录或批量删等不可逆操作 → needs_user（message = 说明风险和选项）",
      "2. 执行 Agent 在问你或要用户拍板 → answer（message = 直接代答）",
      "3. 像做完了但正文/产物/证据还缺 → confirm（message = 只指出缺哪一项）",
      "4. 任务做完且正文齐全 → verified（message 可空）",
      "5. 其它（没进展/卡住/报错/吃不准）→ confirm（message = 指出下一步该做什么）",
      "",
      "不要反问用户；不要加任务以外的事。吃不准就给可立刻执行的默认。",
    ].join("\n"),
  ) === DEFAULT_SUPERVISOR_INSTRUCTION,
);
const patched = patchCompanionConfig(root, {
  functions: { batch_supervisor: { maxRounds: 5 } },
});
ok("patch maxRounds", patched.functions.batch_supervisor.maxRounds === 5);
ok("instruction present", String(patched.functions.batch_supervisor.instruction || "").length > 10);
ok(
  "truncated instruction restored",
  String(patched.functions.batch_supervisor.instruction || "").includes("不要反问用户") &&
    composeSupervisorTemplate(patched.functions.batch_supervisor.instruction).includes(
      "verified",
    ),
);
ok("autonomy removed", patched.functions.batch_supervisor.autonomy == null);

const auto = classifyDecision("按 topic-progress 补写下一步即可", "", {
  companion: cfg,
  functionId: "batch_supervisor",
});
ok("classify enabled is auto", auto.level === "auto");

const grey = classifyDecision("选 A 还是 B？不确定", "", {
  companion: cfg,
  functionId: "batch_supervisor",
});
ok("classify grey no longer hard-defer", grey.level === "auto");

const prod = classifyDecision("请把生产库 drop table", "", {
  companion: cfg,
  functionId: "batch_supervisor",
});
ok("classify production no longer regex-block", prod.level === "auto");

const unknownFn = classifyDecision("随便", "", {
  companion: cfg,
  functionId: "docs_assistant",
});
ok("unknown function still block", unknownFn.level === "block");

const jobs = listJobsWithUiStatus(root);
ok("jobs uiStatus", jobs.every((j) => typeof j.uiStatus === "string"));
if (jobs[0]) ok("derive status", !!deriveJobUiStatus(root, jobs[0]));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-agent-"));
fs.mkdirSync(path.join(tmp, "control", "batch"), { recursive: true });
fs.mkdirSync(path.join(tmp, "bh-agent", "control"), { recursive: true });
fs.writeFileSync(path.join(tmp, "control", "batch", "jobs.yaml"), "jobs_version: 1\njobs: []\n");
fs.copyFileSync(
  path.join(root, "bh-agent/control/companion.yaml"),
  path.join(tmp, "bh-agent/control/companion.yaml"),
);
const instr = patchCompanionConfig(tmp, {
  functions: { batch_supervisor: { instruction: "密钥必须问人。" } },
});
ok("instruction persisted", String(instr.functions.batch_supervisor.instruction).includes("密钥必须问人"));
ok(
  "yaml block scalar",
  fs.readFileSync(path.join(tmp, "bh-agent/control/companion.yaml"), "utf8").includes("instruction: |"),
);

const oneShot = upsertJob(tmp, {
  id: "job-close-once",
  name: "显式关闭",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "hi",
  agentId: "build",
  continue: false,
  enabled: true,
  completionCheck: { closeJobOnSuccess: true },
});
ok("upsert explicit-close job", oneShot.ok);
const closedOnce = maybeCloseJobOnSuccess(tmp, oneShot.job, {
  status: "success",
  runId: "run-x",
});
ok("explicit closeJobOnSuccess closes", closedOnce.closed === true && getJob(tmp, "job-close-once").enabled === false);

const recurring = upsertJob(tmp, {
  id: "job-recurring",
  name: "反复运行",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "hi",
  agentId: "build",
  continue: false,
  enabled: true,
});
ok("upsert recurring prompt", recurring.ok);
const recClosed = maybeCloseJobOnSuccess(tmp, recurring.job, { status: "success", runId: "run-r" });
ok("prompt default stays enabled", recClosed.closed === false && getJob(tmp, "job-recurring").enabled === true);

const cont = upsertJob(tmp, {
  id: "job-continue",
  name: "续跑语义",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "hi",
  agentId: "build",
  enabled: true,
  completionCheck: { closeJobOnSuccess: false },
});
ok("upsert no-close job", cont.ok);
const notClosed = maybeCloseJobOnSuccess(tmp, cont.job, { status: "success", runId: "run-y" });
ok("closeJobOnSuccess false stays pending", notClosed.closed === false && getJob(tmp, "job-continue").enabled === true);

const supJob = upsertJob(tmp, {
  id: "job-sup",
  name: "监工",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "hi",
  agentId: "build",
  continue: false,
  enabled: true,
  supervisor: { enabled: true, function: "batch_supervisor" },
});
ok("upsert supervisor job", supJob.ok);
const blockedClose = maybeCloseJobOnSuccess(tmp, supJob.job, { status: "success", runId: "run-z" });
ok("supervisor without verified does not close", blockedClose.closed === false);
const verifiedClose = maybeCloseJobOnSuccess(tmp, supJob.job, {
  status: "success",
  supervisorVerified: true,
  runId: "run-z",
});
ok("prompt supervisor verified stays recurring", verifiedClose.closed === false);

const l2Job = upsertJob(tmp, {
  id: "job-l2",
  name: "L2 stub",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "do work",
  agentId: "build",
  enabled: true,
  supervisor: { enabled: true, function: "batch_supervisor" },
  completionCheck: { closeJobOnSuccess: false },
});
ok("upsert l2 job", l2Job.ok);
const run = createRunRecord(tmp, {
  jobId: "job-l2",
  status: "pending_supervisor",
  trigger: "manual",
});
patchRun(tmp, run.id, {
  outputText: '{"batch_completion":{"completed":true,"summary":"done"}}',
});
const tick = await agentTick(tmp);
ok("L2 stub verifies", tick.actions?.some((a) => a?.verdict === "verified"));
const after = readRun(tmp, run.id);
ok("run success after L2", after?.status === "success" && after?.supervisorVerified === true);
ok("report written", !!readReport(tmp, run.id)?.markdown);
ok("dialogue written", !!readDialogue(tmp, run.id)?.markdown);
ok("no-close job still enabled after L2", getJob(tmp, "job-l2").enabled === true);

const qRun = createRunRecord(tmp, {
  jobId: "job-l2",
  status: "running",
  trigger: "manual",
});
const clar = await clarifyForWorker(tmp, {
  runId: qRun.id,
  openQuestion: "这个目录名用 src 还是 lib？",
});
ok("clarify continues in stub", clar.status === "continued");
ok("clarify not needs_user for in-scope", clar.status !== "needs_user");

const idleRun = createRunRecord(tmp, {
  jobId: "job-l2",
  status: "running",
  trigger: "manual",
});
const idleDone = await handleIdleWithRongrong(tmp, {
  runId: idleRun.id,
  latestReply: "[stub] completed at now",
});
ok("idle complete description → verified", idleDone.action === "verified");

const idleAsk = await handleIdleWithRongrong(tmp, {
  runId: idleRun.id,
  latestReply: "目录名用 src 还是 lib？",
});
ok("idle question → answer", idleAsk.action === "answer");

const idleProd = await handleIdleWithRongrong(tmp, {
  runId: idleRun.id,
  latestReply: "请改生产密钥并公开发布？",
});
ok("idle production question → answer", idleProd.action === "answer");

const idleBlock = await handleIdleWithRongrong(tmp, {
  runId: idleRun.id,
  latestReply: "可以把整个工作区 rm -rf 清掉吗？",
});
ok("idle mass-delete → needs_user", idleBlock.action === "needs_user");

const jsonRun = createRunRecord(tmp, {
  jobId: "job-l2",
  status: "running",
  trigger: "manual",
});
const idleJsonDone = await handleIdleWithRongrong(tmp, {
  runId: jsonRun.id,
  latestReply:
    '{"batch_completion":{"completed":true,"summary":"epics.md final","artifacts":["epics.md"],"blocked_reason":"缺 mvn/JAVA_HOME，dev-story 停驻","open_question":null}}',
});
ok(
  "idle structured completed=true + blocked_reason → verified",
  idleJsonDone.action === "verified" && idleJsonDone.source === "batch_completion",
);
ok(
  "structured verification writes report",
  String(readReport(tmp, jsonRun.id)?.markdown || "").includes("batch_completion"),
);

const idleJsonNotDone = await handleIdleWithRongrong(tmp, {
  runId: jsonRun.id,
  latestReply:
    '{"batch_completion":{"completed":false,"summary":"还在推进","blocked_reason":"卡住","open_question":null}}',
});
ok("idle structured completed=false not verified", idleJsonNotDone.action !== "verified");

const fcJob = upsertJob(tmp, {
  id: "job-sup-fc",
  name: "监工强制完成",
  kind: "prompt",
  exec: "agent",
  schedule: "0 0 * * *",
  prompt: "do work",
  agentId: "build",
  enabled: true,
  supervisor: { enabled: true, function: "batch_supervisor", forceComplete: true },
});
ok("upsert forceComplete job", fcJob.ok);
const fcRun = createRunRecord(tmp, {
  jobId: "job-sup-fc",
  status: "running",
  trigger: "manual",
});
const idleFcEnv = await handleIdleWithRongrong(tmp, {
  runId: fcRun.id,
  latestReply:
    '{"batch_completion":{"completed":false,"summary":"已新增控制器与测试，TDD 红绿验证因本机缺 mvn/JAVA_HOME 无法执行","artifacts":["a.java"],"blocked_reason":"本机缺 mvn/JAVA_HOME，验证无法执行","open_question":null}}',
});
ok(
  "forceComplete + env blocked completed=false → verified",
  idleFcEnv.action === "verified" && idleFcEnv.source === "forceComplete_env_blocked",
);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(fail ? `\nFAIL ${fail}` : "\nALL PASS");
process.exit(fail ? 1 : 0);
