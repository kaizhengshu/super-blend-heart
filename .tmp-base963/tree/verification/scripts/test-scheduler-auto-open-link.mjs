/**
 * 到点自动开启链接 — 调度器无人值守全局策略验收（stub 无关，纯调度层 + 注入 opener）
 *
 * 背景：opencode 关闭/未拉起（含用户手动「关闭链接」）时，只要本 tick 确有到点工作
 * （cron due / trigger-queue / 重试候选），调度器应自动触发「开启链接」（等价顶栏按钮），
 * 拉起成功后继续执行；无到点工作则不开链接、不误报阻塞。
 *
 * 做法：live 语义（BH_BATCH_STUB=0），用 opts.openOpencode 注入假 opener 避免真正 spawn；
 * gate 探测基于临时 root 的 opencode-link.json，状态确定（无真实 opencode → 闸门不放行）。
 *
 * 用法: node verification/scripts/test-scheduler-auto-open-link.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();
const LIB = path.join(ROOT, ".opencode", "lib");
const results = [];
function check(name, cond, detail = "") {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? "  -- " + detail : ""}`);
}

// 确保 live 语义（只影响本进程）
const prevStub = process.env.BH_BATCH_STUB;
process.env.BH_BATCH_STUB = "0";

const schedLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);
const jobsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-jobs-lib.js")).href);
const runsLib = await import(pathToFileURL(path.join(LIB, "bh-batch-runs-lib.js")).href);
const triggerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-trigger-lib.js")).href);

function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "bh-auto-open-"));
  fs.mkdirSync(path.join(root, "control", "batch"), { recursive: true });
  fs.mkdirSync(path.join(root, "control", "batch", "runs"), { recursive: true });
  return root;
}

async function addScriptJob(root, id, schedule) {
  const mk = jobsLib.upsertJob(root, {
    id,
    name: id,
    kind: "script",
    scriptPath: "verification/scripts/fixtures/p1-e2e-echo.mjs",
    schedule,
    enabled: true,
  });
  if (!mk.ok) throw new Error(`upsertJob failed: ${JSON.stringify(mk.errors || [])}`);
}

// ── S1：用户手动关闭链接（enabled:false）+ cron 到点 → 自动开链接成功 → run 真执行
{
  const root = makeRoot();
  try {
    const now = new Date();
    fs.writeFileSync(
      path.join(root, "control", "batch", "opencode-link.json"),
      JSON.stringify({ enabled: false, lastPort: 0 }, null, 2),
      "utf8",
    );
    await addScriptJob(root, "auto-open-cron", `${String(now.getMinutes()).padStart(2, "0")} * * * *`);

    let openerCalls = 0;
    const runnerRuns = [];
    const tick = await schedLib.schedulerTick(root, {
      now,
      openOpencode: async () => {
        openerCalls++;
        return { ok: true };
      },
      executeRunner: async (run) => {
        runnerRuns.push(run.id);
        runsLib.patchRun(root, run.id, { status: "success", finishedAt: new Date().toISOString() });
      },
    });
    const runs = runsLib.listRuns(root, { limit: 50 });
    check("S1 关闭链接+cron到点 → 触发自动开链接", openerCalls === 1, `calls=${openerCalls}`);
    check("S1 关闭链接+cron到点 → 不再 opencodeBlocked", tick.opencodeBlocked !== true, JSON.stringify(tick.opencodeBlocked));
    check("S1 关闭链接+cron到点 → autoOpened 上报", tick.autoOpened === true, JSON.stringify(tick.autoOpened));
    check("S1 关闭链接+cron到点 → run 真执行且成功", runnerRuns.length === 1 && runs.some((r) => r.status === "success"), `runnerRuns=${runnerRuns.length}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// ── S2：链接从没开过（无 link 文件）+ trigger-queue 有活 → 自动开链接
{
  const root = makeRoot();
  try {
    const now = new Date();
    triggerLib.enqueueTrigger(root, { jobId: "manual-no-link", jobSnapshot: null, topicIds: [], trigger: "manual" });
    await addScriptJob(root, "manual-no-link", "0 4 * * *");

    let openerCalls = 0;
    const tick = await schedLib.schedulerTick(root, {
      now,
      openOpencode: async () => {
        openerCalls++;
        return { ok: true };
      },
      executeRunner: async (run) => {
        runsLib.patchRun(root, run.id, { status: "success", finishedAt: new Date().toISOString() });
      },
    });
    check("S2 从未开链接 + trigger 有活 → 触发自动开链接", openerCalls === 1, `calls=${openerCalls}`);
    check("S2 trigger 被消费", triggerLib.listTriggers(root).length === 0, `left=${triggerLib.listTriggers(root).length}`);
    check("S2 autoOpened 上报", tick.autoOpened === true, JSON.stringify(tick.autoOpened));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// ── S3：无到点工作（cron 未到点、无 trigger）→ 不开链接、不误报阻塞
{
  const root = makeRoot();
  try {
    const now = new Date();
    const offMinute = (now.getMinutes() + 30) % 60;
    fs.writeFileSync(
      path.join(root, "control", "batch", "opencode-link.json"),
      JSON.stringify({ enabled: false, lastPort: 0 }, null, 2),
      "utf8",
    );
    await addScriptJob(root, "idle-cron", `${String(offMinute).padStart(2, "0")} * * * *`);

    let openerCalls = 0;
    const tick = await schedLib.schedulerTick(root, {
      now,
      openOpencode: async () => {
        openerCalls++;
        return { ok: true };
      },
    });
    check("S3 无到点工作 → 不触发自动开链接", openerCalls === 0, `calls=${openerCalls}`);
    check("S3 无到点工作 → 不误报 opencodeBlocked", tick.opencodeBlocked !== true, JSON.stringify(tick.opencodeBlocked));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// ── S4：到点工作但自动开链接失败 → opencodeBlocked + 明确消息，不误建 run
{
  const root = makeRoot();
  try {
    const now = new Date();
    fs.writeFileSync(
      path.join(root, "control", "batch", "opencode-link.json"),
      JSON.stringify({ enabled: true, lastPort: 0 }, null, 2),
      "utf8",
    );
    await addScriptJob(root, "open-fail-cron", `${String(now.getMinutes()).padStart(2, "0")} * * * *`);

    let openerCalls = 0;
    const runnerRuns = [];
    const tick = await schedLib.schedulerTick(root, {
      now,
      openOpencode: async () => {
        openerCalls++;
        return { ok: false, error: "spawn failed (injected)" };
      },
      executeRunner: async (run) => runnerRuns.push(run.id),
    });
    check("S4 开链接失败 → 尝试过自动开链接", openerCalls === 1, `calls=${openerCalls}`);
    check("S4 开链接失败 → opencodeBlocked=true", tick.opencodeBlocked === true, JSON.stringify(tick.opencodeBlocked));
    check("S4 开链接失败 → 消息含失败原因", String(tick.opencodeMessage || "").includes("自动开启链接失败"), tick.opencodeMessage);
    check("S4 开链接失败 → 不误执行 run", runnerRuns.length === 0, `runnerRuns=${runnerRuns.length}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// ── S5：托管归属守卫 canAutoOpenManagedOpencode（避免只读/独立进程重复 spawn）
{
  const managedLib = await import(
    pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/opencode-managed-lib.mjs")).href
  );
  const root = makeRoot();
  try {
    // 临时 root、非托管持有方、链接未关闭 → 不允许代为拉起
    check("S5 只读进程+链接启用 → 不允许自动拉起", managedLib.canAutoOpenManagedOpencode(root) === false);
    // 显式关闭（用户手动「关闭链接」落盘 enabled:false）→ 允许到点自动拉起
    fs.writeFileSync(
      path.join(root, "control", "batch", "opencode-link.json"),
      JSON.stringify({ enabled: false, lastPort: 0 }, null, 2),
      "utf8",
    );
    check("S5 链接显式关闭 → 允许到点自动拉起", managedLib.canAutoOpenManagedOpencode(root) === true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (prevStub == null) delete process.env.BH_BATCH_STUB;
else process.env.BH_BATCH_STUB = prevStub;

const failed = results.filter((r) => !r.ok);
console.log("");
console.log(`SUMMARY ${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.log("FAILED: " + failed.map((f) => f.name).join(", "));
  process.exitCode = 1;
}
