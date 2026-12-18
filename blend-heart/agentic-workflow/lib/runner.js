/**
 * runner.js — Mission 运行器（CLI 与控制台端点共用）：
 * - registerMission：模板实例化 → 注册入口定时 job + 节点一次性 job → 落 Mission 状态；
 * - tickOne：一次幂等 tick（派工 → 回读 → 收口禁用 + 产出聚合）。
 */
import fs from "node:fs";
import path from "node:path";
import { Mission, createMission } from "./engine.js";
import { nodeJobOf, entryJobOf, createConsolePort, collectConsoleOutputs } from "./bh.js";
import { stateDir, missionDir, saveMission } from "./state.js";
import { createTranscriptStore, createLocalChannel } from "./channel.js";

const SUCCESS = new Set(["succeeded", "done", "completed", "success"]);
const FAILED = new Set(["failed", "error", "cancelled", "stopped", "rejected", "timeout", "incomplete"]);
const TERMINAL = new Set(["succeeded", "failed", "cancelled"]);

export function listMissions() {
  const dir = path.join(stateDir(), "missions");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, "context.json")));
}

export function missionContext(missionId) {
  const file = path.join(stateDir(), "missions", missionId, "context.json");
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

/** 注册 Mission：入口定时 job（cron 归调度器）+ 节点一次性 job（默认禁用，触发权归 Mission） */
export async function registerMission(plan, { cron = "0 21 * * *", client, autoApprove = false }) {
  const missionId = plan.id;
  const e = await client.createJob(entryJobOf(plan, missionId, cron));
  if (e.status !== 201 && e.status !== 200) return { ok: false, error: e.body };
  const jobIds = {};
  for (const node of plan.nodes) {
    const r = await client.createJob(nodeJobOf(node, missionId));
    if (r.status !== 201 && r.status !== 200) return { ok: false, error: r.body, partialJobIds: jobIds };
    jobIds[node.id] = r.body.id;
  }
  const port = createConsolePort({ client });
  const m = createMission(plan, { id: missionId, port, mode: "console", autoApprove });
  m.entryJobId = e.body.id;
  m.jobIds = jobIds;
  saveMission(m.toJSON());
  return { ok: true, missionId, entryJobId: e.body.id, jobIds };
}

/** 一次幂等 tick：派工（启用→run）→ 回读 run → failOnce 重试 → 收口禁用 + 产出聚合。opts.now 注入时刻（测试/演示夜间窗口） */
export async function tickOne(missionId, client, opts = {}) {
  const json = missionContext(missionId);
  if (!json) return { ok: false, error: "mission_not_found", missionId };
  if (TERMINAL.has(json.status)) return { ok: true, missionId, status: json.status, skipped: true };

  const port = createConsolePort({ client });
  // 准入事实：从已完成节点的证据产物推导（artifacts=证据 basename；checks 由报告声明）
  const facts = { artifacts: [], checks: {} };
  const nodesArr = Array.isArray(json.nodes) ? json.nodes : Object.values(json.nodes || {});
  for (const n of nodesArr) {
    if (!["done", "skipped_manual", "skipped_stuck"].includes(n.status)) continue;
    const ev = (n.report && n.report.evidence && n.report.evidence.length ? n.report.evidence : n.evidence) || [];
    for (const p of ev) facts.artifacts.push(path.basename(String(p)));
    for (const c of n.report?.checks || []) facts.checks[c] = true;
  }
  const m = Mission.restore(json, { port, mode: "console", facts });
  const transcripts = createTranscriptStore(path.join(missionDir(missionId), "sessions"));
  m.opts.channel = createLocalChannel({ port, transcripts });
  if (m.status === "draft") m.start();
  m.tick(1000, opts.now ? new Date(opts.now) : new Date());

  // 派工
  for (const n of Object.values(m.nodes)) {
    if (n.status !== "running" || n.jobStarted) continue;
    const jobId = m.jobIds[n.id];
    if (!jobId) { m.emit("warn", n.id, "缺 job 映射，跳过派工"); continue; }
    const en = await client.patchJob(jobId, { enabled: true });
    if (en.status !== 200 && en.status !== 201) { m.emit("warn", n.id, "启用 job 失败：" + JSON.stringify(en.body)); continue; }
    const r = await client.runJob(jobId);
    if (r.status === 202 || r.status === 200) {
      n.jobStarted = true;
      m.emit("dispatch", n.id, "run 已发控制台 " + jobId);
    } else {
      m.emit("warn", n.id, "触发失败：" + JSON.stringify(r.body));
    }
  }

  // 回读
  for (const n of Object.values(m.nodes)) {
    if (n.status !== "running" || !n.jobStarted) continue;
    const jobId = m.jobIds[n.id];
    const rr = await client.listRuns(jobId);
    const runs = Array.isArray(rr.body.runs) ? rr.body.runs : [];
    const latest = runs[0];
    if (!latest) continue;
    const st = String(latest.status || "");
    if (SUCCESS.has(st)) {
      m.applyReport(n.id, { status: "success", output: latest.output || "run 完成", tokens: latest.tokens || 0, memory: n.reportMemory || {}, evidence: n.evidence || [] });
      await client.patchJob(jobId, { enabled: false });
    } else if (FAILED.has(st)) {
      m.applyReport(n.id, { status: "failed", output: latest.error || st });
      await client.patchJob(jobId, { enabled: false });
    }
  }

  // failOnce 自动重试
  for (const n of Object.values(m.nodes)) {
    if (n.status === "failed" && n.failOnce && n.attempt < (n.maxAttempts ?? 3)) {
      m.retry(n.id);
      m.nodes[n.id].jobStarted = false;
    }
  }

  // 收口：禁用节点 job + 产出聚合
  let finalOutputs = null;
  if (TERMINAL.has(m.status)) {
    for (const n of Object.values(m.nodes)) {
      const jobId = m.jobIds[n.id];
      if (jobId) await client.patchJob(jobId, { enabled: false });
    }
    finalOutputs = m.aggregateOutputs();
    try { finalOutputs.console = await collectConsoleOutputs(m, client); } catch { /* 聚合失败不阻断收口 */ }
  }

  const js = m.toJSON();
  if (finalOutputs) js.final = { ...(js.final || {}), outputs: finalOutputs };
  saveMission(js);
  return { ok: true, missionId, status: m.status, state: m.state() };
}
