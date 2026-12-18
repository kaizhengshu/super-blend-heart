import {readRun} from './bh-batch-runs-lib.js';
/**
 * 批跑 Pack 装载运行时通道 — control/batch/runtime-load.json
 * 真源：runner 写入；bh-pack-skills config hook 读取；跑完清理。
 * 不读写 control/pack-load.yaml（IDE 路径不变）。
 */
import fs from "node:fs";
import path from "node:path";
import { resolveLoadResult, toLoadResultPublic } from "./bh-load-result-lib.js";
import { nowBeijingTime } from "./bh-beijing-time-lib.js";
import { readSessionLoadHandoff } from "./bh-pack-mount-lib.js";

export const RUNTIME_LOAD_REL = "control/batch/runtime-load.json";

/**
 * @param {string} blendHeartRoot
 */
export function runtimeLoadPath(blendHeartRoot) {
  return path.join(blendHeartRoot, RUNTIME_LOAD_REL);
}

/**
 * @param {string} blendHeartRoot
 */
export function readRuntimeLoad(blendHeartRoot) {
  const abs = runtimeLoadPath(blendHeartRoot);
  if (!fs.existsSync(abs)) return null;
  try {
    const j = JSON.parse(fs.readFileSync(abs, "utf8"));
    if (!j || typeof j !== "object" || !j.runId || !j.loadResult) return null;
    return j;
  } catch {
    return null;
  }
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 * @param {ReturnType<typeof resolveLoadResult>} loadResult
 */
export function writeRuntimeLoad(blendHeartRoot, runId, loadResult) {
  const abs = runtimeLoadPath(blendHeartRoot);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(
    abs,
    `${JSON.stringify(
      {
        runId: String(runId),
        writtenAt: new Date().toISOString(),
        loadResult,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

/**
 * @param {string} blendHeartRoot
 * @param {string} runId
 */
export function clearRuntimeLoad(blendHeartRoot, runId) {
  const abs = runtimeLoadPath(blendHeartRoot);
  if (!fs.existsSync(abs)) return;
  try {
    const j = JSON.parse(fs.readFileSync(abs, "utf8"));
    if (String(j?.runId || "") === String(runId)) {
      fs.unlinkSync(abs);
    }
  } catch {
    try {
      fs.unlinkSync(abs);
    } catch {
      // ignore
    }
  }
}

/**
 * IDE vs batch：pack-skills / pack-system 共用。
 * @param {string} blendHeartRoot
 */
export function resolveEffectiveLoadResult(blendHeartRoot) {
  const rt = readRuntimeLoad(blendHeartRoot);
  if (rt?.loadResult?._mount && /^[a-zA-Z0-9_-]+$/.test(rt.runId)) {
    // A completed worker can leave its runtime file behind after an interruption.
    // Never let its temporary skill selection shadow a later interactive session.
    const owner=readRun(blendHeartRoot,rt.runId);
    if (!owner || owner.status==="running") return rt.loadResult;
  }
  const handoff = readSessionLoadHandoff(blendHeartRoot);
  if (handoff?.packId) {
    return resolveLoadResult(blendHeartRoot, {
      mode: "pack",
      packIdOverride: handoff.packId,
    });
  }
  return resolveLoadResult(blendHeartRoot, { mode: "guide" });
}

/**
 * @param {(line: string) => void} logFn
 * @param {ReturnType<typeof resolveLoadResult>} loadResult
 */
export function appendLoadResultLog(logFn, loadResult) {
  const ts = () => nowBeijingTime();
  const pub = toLoadResultPublic(loadResult);
  const packId = pub.selection?.packId;
  const modeHint = pub.coreSlot?.label === "提示词任务" ? "提示词任务" : "开题引导";
  const packLabel = packId ? `Pack=${packId}` : `无 Pack（${modeHint}）`;
  const agent = pub.coreSlot?.agent ?? "—";
  const agentLabel = pub.coreSlot?.label ? `${agent}（${pub.coreSlot.label}）` : agent;
  const names = pub.skills?.names ?? [];
  const namesStr =
    names.length <= 20
      ? names.join("、") || "无"
      : `${names.slice(0, 20).join("、")} 等共 ${names.length} 个`;
  logFn(`[${ts()}] 装载：${packLabel}；入口 ${agentLabel}`);
  logFn(`[${ts()}] 技能：${namesStr}`);
  const paths = pub.skills?.paths ?? [];
  if (paths.length) {
    logFn(`[${ts()}] 技能目录：`);
    for (const p of paths) logFn(`  - ${p}`);
  }
  const errs = pub.errors?.length ? pub.errors.join("；") : "无";
  logFn(`[${ts()}] 装载错误：${errs}`);
}
