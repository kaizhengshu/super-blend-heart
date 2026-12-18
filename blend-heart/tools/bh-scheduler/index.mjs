#!/usr/bin/env node
/**
 * bh-scheduler — 跑批调度守护
 *
 * 用法:
 *   node tools/bh-scheduler/index.mjs --once
 *   node tools/bh-scheduler/index.mjs --loop
 */
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const LIB = path.join(ROOT, ".opencode/lib");

const once = process.argv.includes("--once");
const loop = process.argv.includes("--loop");
const rootArg = process.argv.find((a, i) => process.argv[i - 1] === "--root");
const BLEND_ROOT = path.resolve(rootArg || ROOT);

const schedulerLib = await import(pathToFileURL(path.join(LIB, "bh-batch-scheduler-lib.js")).href);
const runnerMod = await import(pathToFileURL(path.join(ROOT, "tools/bh-batch-runner/index.mjs")).href);

/**
 * @param {Record<string, unknown>} run
 * @param {Record<string, unknown>} job
 * @param {unknown} [loadResult]
 */
async function executeRunner(run, job, loadResult) {
  await runnerMod.executeRun(BLEND_ROOT, String(run.id), job, loadResult);
}

async function tick() {
  const result = await schedulerLib.schedulerTick(BLEND_ROOT, { executeRunner });
  console.log(
    JSON.stringify(
      {
        at: new Date().toISOString(),
        orphans: result.orphans.length,
        timedOut: result.timedOut?.length ?? 0,
        cancelled: result.cancelled?.length ?? 0,
        started: result.startedRuns.length,
        skipped: result.skippedRuns.length,
        triggerBlocks: result.triggerBlocks ?? [],
      },
      null,
      2,
    ),
  );
  return result;
}

if (!once && !loop) {
  console.error("Usage: bh-scheduler --once | --loop");
  process.exit(1);
}

if (once) {
  await tick();
  process.exit(0);
}

const cfg = schedulerLib.readSchedulerConfig(BLEND_ROOT);
const interval = Number(cfg.tickIntervalMs || 60000);
console.log(`bh-scheduler loop every ${interval}ms root=${BLEND_ROOT}`);
await tick();
setInterval(() => {
  tick().catch((e) => console.error(e));
}, interval);
