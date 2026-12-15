/**
 * 控制台 · 平台能力展示元数据（overlay registry/system-capabilities.yaml）
 * 新增能力：先在 registry 登记 default/summary，再在此补 title / paramFile / detailKey（可选）
 */

/** @type {Record<string, { title?: string, summary?: string, paramFile?: string|null, implFile?: string|null, detailKey?: string|null, detailIntro?: string|null }>} */
export const PLATFORM_CAP_CONSOLE_META = {
  proximity_agents: {
    title: "就近读规范",
    implFile: ".opencode/lib/bh-agents-proximity.js",
    detailKey: "proximity_agents",
  },
  weak_continuation: {
    title: "空闲提醒",
    paramFile: "control/continuation/continuation.yaml",
    detailIntro: "弱续跑 / 空闲提醒全局参数；Pack 可在能力详情覆盖话术。",
  },
  compaction_preserve: {
    title: "压缩保全",
    paramFile: "control/compaction-preserve/compaction-preserve.yaml",
    detailIntro: "read_in_order / resume_hint — 压缩后 Agent 须按序 read 的文件。",
  },
};

/** Pack 能力详情表格用（与控制台 title 对齐） */
export const PLATFORM_CAP_DISPLAY_META = Object.fromEntries(
  Object.entries(PLATFORM_CAP_CONSOLE_META).map(([id, m]) => [
    id,
    { title: m.title || id, summary: m.summary || "" },
  ]),
);

/**
 * @param {string} id
 * @param {Record<string, unknown>} [registryEntry]
 */
export function resolveCapDisplayMeta(id, registryEntry = {}) {
  const overlay = PLATFORM_CAP_CONSOLE_META[id] || {};
  const regSummary = registryEntry.summary != null ? String(registryEntry.summary) : "";
  return {
    id,
    title: overlay.title || id,
    summary: regSummary || overlay.summary || "",
    default: registryEntry.default === true,
    paramFile: overlay.paramFile ?? null,
    implFile: overlay.implFile ?? null,
    detailKey: overlay.detailKey ?? null,
    detailIntro: overlay.detailIntro ?? null,
  };
}

/**
 * @param {Record<string, Record<string, unknown>>} catalogCaps
 */
export function listCapabilitiesFromCatalog(catalogCaps = {}) {
  return Object.keys(catalogCaps)
    .sort()
    .map((id) => resolveCapDisplayMeta(id, catalogCaps[id]));
}
