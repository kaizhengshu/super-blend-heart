#!/usr/bin/env node
/**
 * bh-batch-runner — prompt agent/script · OpenCode 实连 · cancel · delivery
 *
 * BH_BATCH_STUB=1  → stub（显式模拟）
 * 默认 / BH_BATCH_STUB=0 → 尝试 OpenCode HTTP（control/batch/runner.yaml）
 */
import fs from "node:fs";
import {evaluate,review} from './acceptance.mjs'
import { publicationState } from './publication.mjs'
import { notifyAcceptance,sendJobSuccessNotification } from "../../.opencode/lib/bh-batch-notification-lib.js";
import path from "node:path";
import { spawn } from "node:child_process";
import { nowBeijingTime } from "../../.opencode/lib/bh-beijing-time-lib.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  registerActiveRun,
  unregisterActiveRun,
  cancelActiveRun,
} from "./active-runs.mjs";
import { runOpencodeAgent, probeOpencodeBase, resolveOpencodeBase, reloadOpencodeConfig } from "./opencode.mjs";
import { reconcileRunSession } from "../bh-token-meter/reconcile.mjs";
import { appendObservation, createObservation } from "../../.opencode/lib/bh-token-observation-lib.js";
import { recordMetric } from "../bh-console-api/bh-observability-lib.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const LIB = path.join(ROOT, ".opencode/lib");

const runIdArg = process.argv.find((a, i) => process.argv[i - 1] === "--run-id");
const rootArg = process.argv.find((a, i) => process.argv[i - 1] === "--root");
const BLEND_ROOT = path.resolve(rootArg || ROOT);

const runIdLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
const runsLib = runIdLib;
const jobsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const deliveryLib = await import(pathToFileURL(path.join(LIB, "bh-batch-delivery-lib.js")).href);
const loadLib = await import(pathToFileURL(path.join(LIB, "bh-batch-load-result-lib.js")).href);
const topicLib = await import(pathToFileURL(path.join(LIB, "bh-batch-topic-lib.js")).href);
const schedulerCfgLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);
const runtimeLoadLib = await import(
  pathToFileURL(path.join(LIB, "bh-batch-runtime-load-lib.js")).href
);

function useStub() {
  return process.env.BH_BATCH_STUB === "1";
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
function shouldAbort(blendHeartRoot, runId) {
  return () => runsLib.isCancelRequested(blendHeartRoot, runId);
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 * @param {Record<string, unknown>} job
 * @param {unknown} [loadResult]
 */
export async function executeRun(blendHeartRoot, runId, job, loadResult) {
  const logPath = runsLib.runLogPath(blendHeartRoot, runId);
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  /**
   * 结构化 run.log：log(level, cat, msg) 三参；兼容旧 log("一行") → info/runner。
   * @param {string} levelOrLine
   * @param {string} [category]
   * @param {string} [message]
   */
  const log = (levelOrLine, category, message) => {
    if (message === undefined) {
      runsLib.appendRunLog(blendHeartRoot, runId, "info", "runner", levelOrLine);
      return;
    }
    runsLib.appendRunLog(
      blendHeartRoot,
      runId,
      /** @type {any} */ (levelOrLine) || "info",
      category || "runner",
      message || "",
    );
  };
  const schedCfg = schedulerCfgLib.readSchedulerConfig(blendHeartRoot);
  const heartbeatIntervalMs = Number(schedCfg.heartbeatIntervalMs || 30000);
  /** @type {ReturnType<typeof setInterval>|null} */
  let heartbeatTimer = null;

  const startHeartbeat = () => {
    if (heartbeatTimer) return;
    heartbeatTimer = setInterval(() => {
      runsLib.touchHeartbeat(blendHeartRoot, runId);
    }, heartbeatIntervalMs);
  };
  const stopHeartbeat = () => {
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  };

  log("info", "runner", `开始执行 ${runId}（任务 ${job.id}）`);
  runsLib.touchHeartbeat(blendHeartRoot, runId);
  /** 运行前题目录快照：跑完后给本次新建且缺契约的目录自动补开题 */
  const topicDirsBefore =
    typeof topicLib.listTopicDirs === "function"
      ? topicLib.listTopicDirs(blendHeartRoot)
      : new Set();

  if (!useStub()) {
    const base = await resolveOpencodeBase(blendHeartRoot);
    const probe = await probeOpencodeBase(base);
    if (!probe.ok) {
      const msg = `OpenCode unreachable at ${base}: ${probe.error || "probe failed"}`;
      log("error", "runner", msg);
      runsLib.patchRun(blendHeartRoot, runId, {
        status: "skipped_opencode",
        finishedAt: new Date().toISOString(),
        error: msg,
        message: "OpenCode 不可用，未执行 Agent",
      });
      return { status: "skipped_opencode", error: msg };
    }
  }

  if (shouldAbort(blendHeartRoot, runId)()) {
    runsLib.markRunCancelled(blendHeartRoot, runId);
    return { status: "cancelled", error: "cancelled before start" };
  }

  const runRecord = runsLib.readRun(blendHeartRoot, runId);
  const runTopicId = runRecord?.topicId ?? job.topicId ?? null;

  const kind = String(job.kind || "prompt");
  const exec = kind === "script" ? "script" : String(job.exec || "agent");
  /** @type {{ status: string, outputText?: string, error?: string, deliveryError?: string, sessionId?: string }} */
  let result = { status: "error", error: "unknown exec" };

  try {
    if (exec === "script") {
      startHeartbeat();
      const scriptPath = String(job.scriptPath || "").trim().replace(/^superagent[\\/]cli[\\/](mission-tick|stub-node)\.mjs$/, "agentic-workflow/cli/$1.mjs");
      if (!scriptPath) throw new Error("scriptPath required");
      const abs = path.isAbsolute(scriptPath) ? scriptPath : path.join(blendHeartRoot, scriptPath);
      const cwd = job.workdir
        ? path.isAbsolute(String(job.workdir))
          ? String(job.workdir)
          : path.join(blendHeartRoot, String(job.workdir))
        : blendHeartRoot;
      log(`spawn ${abs} cwd=${cwd}`);
      runsLib.patchRun(blendHeartRoot,runId,{effectBoundary:"script"});
      const proc = spawn(process.execPath, [abs], {
        cwd,
        env: { ...process.env, BH_BATCH_RUN: "1" },
        stdio: ["ignore", "pipe", "pipe"],
      });
      registerActiveRun(runId, { kill: () => proc.kill("SIGTERM") });
      /** @type {string[]} */
      const chunks = [];
      proc.stdout?.on("data", (d) => chunks.push(String(d)));
      proc.stderr?.on("data", (d) => chunks.push(String(d)));
      const exitCode = await new Promise((resolve, reject) => {
        proc.on("error", reject);
        proc.on("close", resolve);
      });
      unregisterActiveRun(runId);
      if (shouldAbort(blendHeartRoot, runId)()) {
        result = { status: "cancelled", outputText: chunks.join(""), error: "cancelled" };
      } else {
        const outputText = chunks.join("");
        log(outputText);
        result =
          exitCode === 0
            ? { status: "success", outputText }
            : { status: "error", outputText, error: `exit ${exitCode}` };
      }
    } else {
      let lr = loadResult;
      const runTopicIdForLoad = runRecord?.topicId ?? job.topicId ?? null;
      let workflowPackId =
        kind === "workflow" && job.packId ? String(job.packId) : null;
      if (kind === "workflow" && runTopicIdForLoad) {
        const earlyBootstrap = topicLib.buildWorkflowBootstrap(
          blendHeartRoot,
          /** @type {any} */ (job),
          runTopicIdForLoad,
        );
        if (earlyBootstrap?.packId) workflowPackId = earlyBootstrap.packId;
      }
      if (!lr) {
        lr = loadLib.resolveBatchLoadResult(blendHeartRoot, {
          packId: workflowPackId,
          skillPaths: Array.isArray(job.skillPaths) ? job.skillPaths.map(String) : [],
          mode: kind === "workflow" ? "pack" : "guide",
          agentId: kind === "workflow" ? undefined : String(job.agentId || "build"),
        });
      }
      if (!loadLib.batchLoadResultOk(/** @type {any} */ (lr))) {
        runtimeLoadLib.appendLoadResultLog(log, /** @type {any} */ (lr));
        result = {
          status: "error",
          error: /** @type {any} */ (lr).errors?.join("; ") || "load failed",
          loadErrors: /** @type {any} */ (lr).errors || [],
        };
      } else {
        let prompt =
          kind === "workflow"
            ? topicLib.buildWorkflowPrompt(blendHeartRoot, /** @type {any} */ (job), runTopicId)
            : String(job.prompt || "").trim();
        const agentId =
          kind === "workflow"
            ? String(/** @type {any} */ (lr).coreSlot?.agent || "build")
            : String(job.agentId || /** @type {any} */ (lr).coreSlot?.agent || "build");
        const bootstrap =
          kind === "workflow"
            ? topicLib.buildWorkflowBootstrap(blendHeartRoot, /** @type {any} */ (job), runTopicId)
            : null;

        // 任务提示词统一由 composeRunPrompt 结构化组装（角色与目标 → 本次任务 → 执行要求）；
        // 无人值守约束摘要与完整任务执行规范见 opencode-completion-lib.mjs / control/batch/execution-standards.md，
        // 此处不再重复注入，避免同一约束多处出现。
        const jobLabel = job.name
          ? `${String(job.name).trim()}（${String(job.id || "")}）`
          : String(job.id || "");
        if (kind === "workflow" && runTopicId && !bootstrap?.topicContext) {
          const ctx = topicLib.resolveTopicContext(blendHeartRoot, {
            topicId: String(runTopicId),
            packId: job.packId ? String(job.packId) : null,
          });
          const detail =
            ctx.error ||
            (job.packId
              ? `题目 ${runTopicId} 不在 Pack「${job.packId}」产出目录下，请改任务 Pack 或换题目`
              : `题目 ${runTopicId} 未找到`);
          result = { status: "error", error: `topic context failed: ${detail}` };
        } else if (useStub()) {
          runtimeLoadLib.appendLoadResultLog(log, /** @type {any} */ (lr));

          const reload = useStub()
            ? { ok: true, status: "stub" }
            : await reloadOpencodeConfig(blendHeartRoot);
          log("info", "skills", reload.ok ? "技能配置重载：ok" : `技能配置重载：失败 ${reload.error || reload.status || ""}`);
          const outputText = [
            `[stub] kind=${kind} agent=${agentId}`,
            `[stub] skills=${/** @type {any} */ (lr).skills?.names?.length || 0}`,
            runTopicId ? `[stub] topicId=${runTopicId}` : "",
            bootstrap?.topicContext?.topicDir
              ? `[stub] topicDir=${bootstrap.topicContext.topicDir}`
              : "",
            "",
            prompt,
            "",
            `[stub] completed at ${nowBeijingTime()}`,
          ]
            .filter(Boolean)
            .join("\n");
          // Stub runs still emit an estimated observation so acceptance/simulation
          // can exercise the same budget and dashboard path without a provider.
          const estimatedInput = Math.ceil(prompt.length / 4);
          const estimatedOutput = Math.ceil(outputText.length / 4);
          const hasPack = Boolean(workflowPackId || job.packId);
          const baseInput = Math.floor(estimatedInput * (hasPack ? 0.25 : 0.2));
          const packInput = hasPack ? Math.floor(estimatedInput * 0.35) : 0;
          const taskInput = Math.max(0, estimatedInput - baseInput - packInput);
          appendObservation(
            blendHeartRoot,
            createObservation({
              eventType: "model.completed",
              hostType: "stub",
              scope: { packId: workflowPackId || job.packId || null, topicId: runTopicId || null, taskId: job.id || null, runId },
              model: { provider: "stub", modelId: "stub-model", agentId },
              usage: { inputTokens: estimatedInput, outputTokens: estimatedOutput },
              usageSource: "heuristic",
              usageConfidence: 0.35,
              attribution: {
                source: "stub-segment-ledger",
                input: { base: baseInput, pack: packInput, task: taskInput },
                output: { task: estimatedOutput },
                modules: {
                  "base.platform": baseInput,
                  ...(packInput ? { "pack.system": packInput } : {}),
                  "task.prompt": taskInput,
                  "task.output": estimatedOutput,
                },
              },
              classification: { context: taskInput, packSystem: packInput, unknown: estimatedOutput },
              result: { status: "success" },
              correlation: { logicalCallId: `stub:${runId}`, requestId: `stub:${runId}` },
            }),
          );
          log(outputText);
          const supervisorOn = /** @type {any} */ (job).supervisor?.enabled === true;
          if (supervisorOn) {
            const { handleIdleWithRongrong } = await import(
              pathToFileURL(path.join(LIB, "bh-agent-lib.js")).href
            );
            const rong = await handleIdleWithRongrong(blendHeartRoot, {
              runId,
              latestReply: outputText,
              agentId,
            });
            log("info", "supervisor", `融融监看（模拟）：${rong.action === "verified" ? "已验收" : rong.action === "needs_user" ? "需你确认" : rong.action}`);
            if (rong.action === "verified") {
              result = {
                status: "success",
                outputText,
                completionVerified: true,
                supervisorVerified: true,
              };
            } else if (rong.action === "needs_user") {
              result = { status: "needs_user", outputText, error: "needs_user" };
            } else if (rong.action === "exhausted") {
              result = {
                status: "supervisor_exhausted",
                outputText,
                error: "supervisor_exhausted",
              };
            } else {
              result = {
                status: "success",
                outputText,
                completionVerified: true,
                supervisorVerified: true,
              };
            }
          } else {
            result = {
              status: "success",
              outputText,
              completionVerified: true,
            };
          }
        } else {
          runtimeLoadLib.writeRuntimeLoad(blendHeartRoot, runId, /** @type {any} */ (lr));
          runtimeLoadLib.appendLoadResultLog(log, /** @type {any} */ (lr));

          const reload = await reloadOpencodeConfig(blendHeartRoot);
          log("info", "skills", reload.ok ? "技能配置重载：ok" : `技能配置重载：失败 ${reload.error || reload.status || ""}`);

          const abort = shouldAbort(blendHeartRoot, runId);
          registerActiveRun(runId, { abort: new AbortController() });
          startHeartbeat();
          const oc = await runOpencodeAgent(blendHeartRoot, {
            agentId,
            prompt,
            kind: String(job.kind || "prompt"),
            roleLabel: jobLabel,
            sessionMode: String(job.sessionMode || "new"),
            sessionId: job.sessionId ? String(job.sessionId) : null,
            timeoutMs: job.timeoutMs != null ? Number(job.timeoutMs) : null,
            runId,
            packId: workflowPackId || (job.packId ? String(job.packId) : null),
            skillPaths: Array.isArray(job.skillPaths) ? job.skillPaths.map(String) : [],
            topicDir: bootstrap?.topicContext?.topicDir ?? null,
            nativeOutput: !job.completionCheck?.userPrompt && !job.supervisor?.enabled,
            completionCheck: job.completionCheck || null,
            supervisorEnabled: /** @type {any} */ (job).supervisor?.enabled === true,
            log,
            logStructured: (level, category, message) =>
              runsLib.appendRunLog(blendHeartRoot, runId, level, category, message),
            logPromptBlock: (prompt) =>
              runsLib.appendRunLogBlock(
                blendHeartRoot,
                runId,
                "prompt",
                "==== 首次调度提示词 ====",
                prompt,
              ),
            onSessionReady: (sessionId) =>
              runsLib.patchRun(blendHeartRoot, runId, { sessionId, effectBoundary:"session" }),
            shouldAbort: abort,
          });
          unregisterActiveRun(runId);
          result = {
            status: oc.status,
            outputText: oc.outputText,
            ...(oc.executionResult && {executionResult:oc.executionResult}),
            sessionId: oc.sessionId,
            error: oc.error,
            supervisorVerified: oc.supervisorVerified === true,
          };
          if (oc.diagnostics && typeof oc.diagnostics === "object") {
            runsLib.patchRun(blendHeartRoot, runId, { diagnostics: oc.diagnostics });
          }
          if (
            oc.sessionId &&
            String(job.sessionMode || "new") === "bind"
          ) {
            // bind 会话失效自动补建后回写新 sessionId：job 里落盘的旧 id 若不更新，
            // 每次续跑都会先撞死会话、白等几十秒（旧 id 永远不会自愈）
            const jid = String(job.id || runRecord?.jobId || "");
            const bound = jid ? jobsLib.getJob(blendHeartRoot, jid) : null;
            if (!job.historical && bound && String(bound.sessionId || "") !== String(oc.sessionId)) {
              jobsLib.patchJob(blendHeartRoot, jid, (j) => ({
                ...j,
                sessionId: oc.sessionId,
              }));
              log(
                "warn",
                "session",
                `bind 会话 ${bound.sessionId || "-"} 已失效，job 回写新会话 ${oc.sessionId}`,
              );
            }
          }
        }
      }
    }
  } catch (e) {
    unregisterActiveRun(runId);
    result = {
      status: "error",
      error: String(e?.message || e),
      sessionId: result.sessionId,
      outputText: result.outputText,
    };
    log("error", "runner", result.error || "unknown error");
  } finally {
    stopHeartbeat();
    runtimeLoadLib.clearRuntimeLoad(blendHeartRoot, runId);
    try {
      const backfilled = topicLib.backfillRunCreatedTopics(blendHeartRoot, {
        before: topicDirsBefore,
      });
      if (backfilled.length) {
        log(
          "info",
          "topic",
          `本次运行自动补开题契约/账本 ${backfilled.length} 个：${backfilled
            .map((b) => `${b.packId}/${b.topic}`)
            .join("、")}`,
        );
      }
    } catch (e) {
      log("warn", "topic", `自动补契约失败：${String(e?.message || e)}`);
    }
  }

  // Token telemetry is best-effort and reconciles the durable OpenCode message
  // ledger after the run. It must never change the run outcome or block delivery.
  if (!useStub() && result.sessionId) {
    void reconcileRunSession(blendHeartRoot, {
        runId,
        sessionId: result.sessionId,
        packId: job.packId || null,
        topicId: runTopicId || null,
        taskId: String(job.id || runRecord?.jobId || "") || null,
        agentId: job.agentId || null,
        attribution: result.attribution || null,
      }).then((telemetry) => {
      if (telemetry?.written || telemetry?.duplicates || telemetry?.errors?.length) {
        log(
          telemetry.errors?.length ? "warn" : "info",
          "token-meter",
          `OpenCode usage 对账：写入 ${telemetry.written || 0}，重复 ${telemetry.duplicates || 0}，错误 ${telemetry.errors?.length || 0}`,
        );
      }
      }).catch((e) => {
      log("warn", "token-meter", `usage 对账失败（不阻塞交付）：${String(e?.message || e)}`);
      });
  }

  if(result.status==='success'&&!job.workflow?.bindingKey){
    let acceptance
    if(job.acceptCriteria)startHeartbeat()
    try{
      acceptance=await evaluate(job,result.outputText||'',(criteria,body)=>review(blendHeartRoot,criteria,body))
    }finally{stopHeartbeat()}
    if(acceptance){
      const current=runsLib.readRun(blendHeartRoot,runId)
      if(current?.status!=='running')return {status:current?.status||'cancelled'}
      if(current.cancelRequested){
        runsLib.markRunCancelled(blendHeartRoot,runId)
        return {status:'cancelled'}
      }
      result.acceptance=acceptance
      if(acceptance.status!=='passed'){
        result.status=acceptance.status==='rejected'?'supervisor_rejected':'needs_user'
        result.error=acceptance.reason
      }
    }
  }
  let delivery
  try {
    if(result.acceptance&&result.acceptance.status!=='passed')delivery={ok:false}
    else
    delivery = await deliveryLib.deliverRunResult(blendHeartRoot, job, {
    runId,
    jobId: String(job.id || runRecord?.jobId || ""),
    topicId: runTopicId ? String(runTopicId) : null,
    status: result.status,
    outputText: result.outputText,
    error: result.error,
    loadErrors: result.loadErrors || null,
    finishedAt: new Date().toISOString(),
    });
  } catch (error) {
    delivery = {ok:false, deliveryError:String(error?.message || error)}
  }
  if (delivery.deliveryError) result.deliveryError = delivery.deliveryError;

  const publication = publicationState(result, delivery, job)
  const saved = runsLib.patchRun(blendHeartRoot, runId, {
    status: result.status,
    publication,
    ...(publication.ready&&job.successNotification?.enabled&&{pendingNotice:{id:job.id,type:job.type,successNotification:job.successNotification}}),
    ...(result.acceptance&&{acceptance:result.acceptance,technicalStatus:'success',
      supervisorVerified:result.supervisorVerified===true,
      acceptanceJob:{id:job.id,type:job.type,delivery:job.delivery,successNotification:job.successNotification,
        historical:!!job.historical,scheduledAt:job.occurrence?.at}}),
    finishedAt:
      result.status === "pending_supervisor" || result.status === "needs_user"
        ? null
        : new Date().toISOString(),
    outputText: result.outputText,
    error: result.error,
    loadErrors: result.loadErrors || null,
    ...(result.executionResult && {executionResult:result.executionResult}),
    deliveryPath: /** @type {any} */ (delivery.results?.file)?.path || null,
    deliveryError: result.deliveryError || null,
    notificationId: result.notificationId || null,
    notificationError: result.notificationError || null,
    logPath: path.relative(blendHeartRoot, logPath).replace(/\\/g, "/"),
    sessionId: result.sessionId || null,
    supervisorVerified: result.supervisorVerified || null,
  });

  recordMetric(blendHeartRoot, { type: "run", runId,triggerId:runRecord?.triggerId||runId, taskId: String(job.id || ""), templateId: job.lineageId || null, packId: job.packId || null, status: result.status, outputs: result.outputText ? 1 : 0, durationMs: runRecord?.startedAt ? Date.now() - Date.parse(runRecord.startedAt) : 0 });

  if(notifyAcceptance(blendHeartRoot,saved))recordMetric(blendHeartRoot,{type:'notification',runId})
  if (saved && publication.ready) {
    const notification = sendJobSuccessNotification(blendHeartRoot, job, runId, result);
    if (!notification.skipped) {
      recordMetric(blendHeartRoot,{type:"notification",runId})
      result.notificationId = notification.id || null;
      result.notificationError = notification.ok ? null : notification.error;
      log(notification.ok ? "info" : "warn", "notification", notification.ok
        ? `成功通知已写入 ${notification.id}${notification.deduped ? "（已去重）" : ""}`
        : `任务执行成功，通知发送失败：${notification.error}`);
    }
    if (saved.pendingNotice || !notification.skipped) runsLib.patchRun(blendHeartRoot, runId, {
      pendingNotice:notification.ok ? null : saved.pendingNotice,
      notificationId: result.notificationId, notificationError: result.notificationError
    })

    if (!job.historical) jobsLib.maybeCloseJobOnSuccess(blendHeartRoot, job, {
      status: result.status,
      supervisorVerified: result.supervisorVerified === true,
      runId,
    });
  }

  return result;
}

/** CLI cancel helper */
export function cancelRun(runId) {
  return cancelActiveRun(runId);
}

if (runIdArg) {
  const run = runsLib.readRun(BLEND_ROOT, runIdArg);
  if (!run) {
    console.error("run not found:", runIdArg);
    process.exit(1);
  }
  const job = jobsLib.getJob(BLEND_ROOT, String(/** @type {any} */ (run).jobId));
  const jobSnap = job || { id: run.jobId, delivery: { type: "file", file: { path: `control/batch/deliveries/${run.jobId}/latest.txt` } } };
  const result = await executeRun(BLEND_ROOT, runIdArg, /** @type {any} */ (jobSnap));
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.status === "success" ? 0 : 1);
}
