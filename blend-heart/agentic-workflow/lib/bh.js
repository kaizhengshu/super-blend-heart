/**
 * bh.js — superagent 与 BH 控制台的合作层（解耦边界）。
 *
 * 原则：
 * - 本文件不 import 任何 .opencode/lib 内部实现，只通过 console-api 的 HTTP 接口合作；
 * - 与「定时任务」合作：Mission 入口 = 一条 kind=script 的普通定时 job（cron 归调度器）；
 * - 与「研发任务」合作：每个节点 = 一条普通 job（runOnce 一次性、无独立 cron），Pack 照常执行；
 * - Mission 状态仍归 superagent 自己（control/superagent/），不写 BH 的 jobs 语义之外的东西。
 */
import { buildPrompt } from "./port.js";

export function createConsoleClient(baseUrl = process.env.BH_CONSOLE_URL || "http://127.0.0.1:8787") {
  const j = async (path, opts = {}) => {
    const res = await fetch(baseUrl + path, { headers: { "Content-Type": "application/json" }, ...opts });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  };
  return {
    baseUrl,
    health: () => j("/api/v1/health"),
    listJobs: () => j("/api/v1/batch/jobs"),
    createJob: (payload) => j("/api/v1/batch/jobs", { method: "POST", body: JSON.stringify(payload) }),
    patchJob: (id, patch) => j(`/api/v1/batch/jobs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }),
    getJob: (id) => j(`/api/v1/batch/jobs/${encodeURIComponent(id)}`),
    deleteJob: (id) => j(`/api/v1/batch/jobs/${encodeURIComponent(id)}`, { method: "DELETE" }),
    runJob: (id, topicIds = []) => j(`/api/v1/batch/jobs/${encodeURIComponent(id)}/run`, { method: "POST", body: JSON.stringify({ topicIds }) }),
    listRuns: (jobId) => j(`/api/v1/batch/runs?jobId=${encodeURIComponent(jobId)}`),
    topicFiles: (taskId) => j(`/api/v1/pack/topics/${encodeURIComponent(taskId)}/files`),
    agentChat: (payload) => j("/api/v1/agent/chat", { method: "POST", body: JSON.stringify(payload) }),
    deleteRuns: (ids) => j("/api/v1/batch/runs/batch-delete", { method: "POST", body: JSON.stringify({ ids }) }),
    openRunUrl: (jobId) => `${baseUrl}/batch/runs?jobId=${encodeURIComponent(jobId)}`,
  };
}

/**
 * 节点 → 普通研发 job。
 * BH 控制台模型要求每个 job 有 cron（J05）：
 * - schedule 取节点「可执行时间段」的 cron 表达（默认夜间 21:00），语义 = 不早于；
 * - 创建即禁用（enabled:false），触发权归 Mission：mission-tick 派工时 PATCH 启用 → 手动 run → 完成后禁用。
 */
export function nodeJobOf(node, missionId) {
  const kind = node.kind === "script" ? "script" : node.kind === "workflow" ? "workflow" : "prompt";
  const job = {
    name: `[Mission] ${node.name || node.id}`,
    kind,
    exec: kind === "script" ? "script" : "agent",
    schedule: node.schedule || "0 21 * * *",
    enabled: false,
    runOnce: true,
    scope: "superagent",
    managedBy: missionId,
    prompt: buildPrompt(node),
    maxRetries: node.maxAttempts || 1,
  };
  if (kind === "workflow") {
    job.packId = node.pack || "core";
    job.continue = false; // 一次性 workflow：成功后自动关闭（替代 closeJobOnSuccess）
  }
  if (kind === "script") {
    job.scriptPath = node.scriptPath || "agentic-workflow/cli/stub-node.mjs";
    job.prompt = node.prompt || node.name;
  }
  return job;
}

/** Mission 入口 = 普通定时 job（cron 归 BH 调度器；触发权在 Mission，节点不单独 cron） */
export function entryJobOf(plan, missionId, schedule = "0 21 * * *") {
  return {
    name: `[Mission] ${plan.title || plan.id}`,
    kind: "script",
    exec: "script",
    scriptPath: "agentic-workflow/cli/mission-tick.mjs",
    schedule,
    enabled: true,
    scope: "superagent",
    managedBy: missionId,
    prompt: `missionId=${missionId}`,
  };
}

/** console 模式：收集每个节点 job 的题目录产物（Pack output）与 run 深链，供交付台聚合展示 */
export async function collectConsoleOutputs(mission, client) {
  const files = [];
  for (const [nodeId, jobId] of Object.entries(mission.jobIds || {})) {
    const jr = await client.getJob(jobId);
    const topicId = jr.body && jr.body.topicId ? String(jr.body.topicId) : "";
    if (topicId) {
      const fr = await client.topicFiles(topicId);
      for (const f of fr.body?.files || []) {
        files.push({ nodeId, pack: mission.nodes?.[nodeId]?.pack || "core", path: f.path || f.name || String(f), kind: "pack" });
      }
    }
    files.push({ nodeId, kind: "run", path: client.openRunUrl(jobId) });
  }
  return files;
}

/** 引擎端口（console 模式）：checkAdmission 走事实；runNode 由外部 run 回报驱动 */
export function createConsolePort({ client, facts = {}, onNodeRun, channel = null }) {
  return {
    kind: "console",
    client,
    checkAdmission(node, ctx = {}) {
      const req = node?.admission?.requires || {};
      const missing = [];
      for (const a of req.artifacts || []) {
        if (!(ctx.facts?.artifacts || []).includes(a)) missing.push("缺产物 " + a);
      }
      const checks = Array.isArray(req.check) ? req.check : [req.check];
      for (const c of checks) {
        if (c && ctx.facts?.checks?.[c] !== true) missing.push("检查未通过 " + c);
      }
      return { ok: missing.length === 0, missing };
    },
    runNode() {
      // console 模式下引擎不主动执行：dispatch 后由 mission-tick 经 HTTP 触发 run
      return { status: "success", output: "console 模式：run 由控制台回报", tokens: 0, memory: {} };
    },
    openRunUrl(node, missionId) {
      const jobId = `job-${node.id}`;
      return client.openRunUrl(jobId);
    },
    facts,
    onNodeRun,
    channel,
  };
}
