/**
 * 批跑装载 override — resolveBatchLoadResult（不读写 control/pack-load.yaml）
 * Spec: design-blend-heart/specs/2026-08-06-控制台与跑批-design.md §4.6
 */
import { resolveLoadResult } from "./bh-load-result-lib.js";

/**
 * @typedef {{ packId?: string|null, skillPaths?: string[], mode?: "pack"|"guide", agentId?: string }} BatchLoadContext
 */

/**
 * @param {string} blendHeartRoot
 * @param {BatchLoadContext} [batchContext]
 */
export function resolveBatchLoadResult(blendHeartRoot, batchContext = {}) {
  const packId = batchContext.packId ? String(batchContext.packId) : null;
  const skillPaths = Array.isArray(batchContext.skillPaths)
    ? batchContext.skillPaths.map(String).filter(Boolean)
    : [];
  /** @type {"pack"|"guide"} */
  const mode = packId ? "pack" : batchContext.mode || "guide";

  if (packId) {
    return resolveLoadResult(blendHeartRoot, {
      mode: "pack",
      packIdOverride: packId,
      skillPathsOverride: skillPaths.length ? skillPaths : undefined,
    });
  }

  const lr = resolveLoadResult(blendHeartRoot, {
    mode,
    packIdOverride: packId || undefined,
    skillPathsOverride: skillPaths.length ? skillPaths : undefined,
  });

  if (mode === "guide") {
    const guideAgent = batchContext.agentId ? String(batchContext.agentId) : "bh-welcome";
    return {
      ...lr,
      selection: {
        ...lr.selection,
        packId: null,
        source: "batch-guide",
        mountMode: "guide",
      },
      coreSlot: {
        packId: null,
        module: null,
        entry: null,
        entry_type: null,
        agent: guideAgent,
        label: batchContext.agentId ? "提示词任务" : "开题引导",
        route_id: null,
      },
    };
  }

  return lr;
}

/**
 * @param {ReturnType<typeof resolveBatchLoadResult>} lr
 */
export function batchLoadResultOk(lr) {
  return !(lr.errors?.length);
}
