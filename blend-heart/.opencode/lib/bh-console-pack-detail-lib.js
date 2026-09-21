/**
 * Pack 配置详情 — 对齐 Demo config-pack-detail（文件树 / 能力 / doc-index）
 */
import fs from "node:fs";
import path from "node:path";
import { loadPackConfig, loadYaml } from "./bh-pack-mount-lib.js";
import {
  loadPlatformCatalog,
  loadPackPlatform,
  resolvePlatformEffective,
  PLATFORM_CATALOG_REL,
  PACK_SYSTEM_CAPABILITIES_REL,
} from "./bh-platform-lib.js";
import {
  loadDocIndexFile,
  mergeDocIndexDocs,
  resolveEffectiveDocIndex,
  resolvePackDocIndexRel,
  resolvePublicDocIndexRel,
} from "./bh-doc-index-lib.js";

import { PLATFORM_CAP_DISPLAY_META } from "./bh-platform-cap-meta.js";

const CAP_META = {
  ...PLATFORM_CAP_DISPLAY_META,
};

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {Record<string, any>} def
 */
export function buildPackInfoTree(blendHeartRoot, packId, def) {
  const { packsDoc } = loadPackConfig(blendHeartRoot);
  const defaults = packsDoc?.defaults || {};
  const wa = String(defaults.welcome_after || "welcome-after.md");
  const psn = String(defaults.pack_system_nudge || "system-nudge.md");
  const un = def?.usage_note ? String(def.usage_note) : null;
  return [
    {
      id: "registry",
      label: "登记层（底座共用） · registry/",
      children: [
        {
          key: `packs/${packId}/pack.yaml`,
          label: "pack.yaml",
          required: true,
          remark: "Pack 独有 manifest：名称、版本、入口、Agent、产物目录等登记信息",
        },
        {
          key: "registry/packs.yaml",
          label: "packs.yaml",
          required: true,
          remark: "工作方式登记真源：含本 Pack 的 label / entry / output / route_id 等登记块",
        },
        {
          key: "registry/system-nudge.md",
          label: "system-nudge.md",
          required: true,
          remark: "全 Pack 共用系统提示 → input.system（[bh-system-nudge]）",
        },
        {
          key: "registry/welcome-boot.md",
          label: "welcome-boot.md",
          required: true,
          remark: "开题 boot 提示词 → session.prompt",
        },
        {
          key: "registry/doc-index.yaml",
          label: "doc-index.yaml",
          required: true,
          remark: "公共文档发现清单（跨 Pack 工作流必备）",
        },
      ],
    },
    {
      id: "pack-protocol",
      label: `Pack 配置（本 Pack 独有 · 均可选覆盖） · packs/${packId}/`,
      children: [
        {
          key: `packs/${packId}/${wa}`,
          label: wa,
          required: false,
          remark: "选 Pack 后对用户的口播说明（Markdown）；未建或 welcome_after: false 则跳过",
        },
        ...(un
          ? [
              {
                key: `packs/${packId}/${un}`,
                label: un,
                required: false,
                remark:
                  "本 Pack 使用说明（依赖/底座已自动/需用户自行安装/使用方式）；未建或 usage_note: false 则跳过",
              },
            ]
          : []),
        {
          key: `packs/${packId}/${psn}`,
          label: psn,
          required: false,
          remark: "本 Pack 叠加系统提示 → input.system；未建或 pack_system_nudge: false 则跳过",
        },
        {
          key: `packs/${packId}/system-capabilities.yaml`,
          label: "system-capabilities.yaml",
          required: false,
          remark: "覆盖 registry 默认：挂载哪些系统基础能力",
        },
        {
          key: `packs/${packId}/compaction-preserve.yaml`,
          label: "compaction-preserve.yaml",
          required: false,
          remark: "Pack 级压缩保全覆盖（未建则用 control/compaction-preserve）",
        },
        {
          key: `packs/${packId}/continuation.yaml`,
          label: "continuation.yaml",
          required: false,
          remark: "空闲提醒话术覆盖（未建则用 control/continuation）",
        },
        {
          key: `packs/${packId}/doc-index.yaml`,
          label: "doc-index.yaml",
          required: false,
          remark: "本 Pack 文档发现叠加（未建则仅用公共 registry/doc-index）",
        },
      ],
    },
  ];
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {string} relPath
 */
export function readPackConfigFile(blendHeartRoot, packId, relPath) {
  const norm = String(relPath || "").replace(/\\/g, "/");
  const allowed =
    norm.startsWith("registry/") || norm.startsWith(`packs/${packId}/`);
  if (!allowed) {
    return { ok: false, error: "invalid_path", path: norm };
  }
  const abs = path.join(blendHeartRoot, norm);
  if (!fs.existsSync(abs)) {
    return {
      ok: true,
      path: norm,
      content: `（文件不存在）\n\n请在仓库创建：\`${norm}\``,
      missing: true,
      isMarkdown: norm.endsWith(".md"),
      isYaml: norm.endsWith(".yaml") || norm.endsWith(".yml"),
    };
  }
  const content = fs.readFileSync(abs, "utf8");
  return {
    ok: true,
    path: norm,
    content,
    missing: false,
    isMarkdown: norm.endsWith(".md"),
    isYaml: norm.endsWith(".yaml") || norm.endsWith(".yml"),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function buildPackCapabilitiesView(blendHeartRoot, packId) {
  const resolved = resolvePlatformEffective(blendHeartRoot, packId);
  const packFile = loadPackPlatform(blendHeartRoot, packId);
  const catalog = resolved.catalog?.capabilities || {};
  const rows = Object.keys(catalog).map((id) => {
    const meta = CAP_META[id] || { title: id, summary: catalog[id]?.summary || "" };
    const globalDefault = catalog[id]?.default === true;
    const packVal = packFile.capabilities?.[id];
    const packMount = typeof packVal === "boolean" ? packVal : null;
    const effective = resolved.effective[id] === true;
    return {
      id,
      title: meta.title,
      summary: meta.summary || String(catalog[id]?.summary || ""),
      globalDefault,
      packMount,
      effective,
      hasOverride: id !== "proximity_agents",
    };
  });
  return { rows, warnings: resolved.warnings || [], errors: resolved.errors || [] };
}

/**
 * @param {Record<string, any>} entry
 */
function formatDocEntry(id, entry, source) {
  return {
    id,
    summary: String(entry?.summary || ""),
    when: String(entry?.when || ""),
    path: String(entry?.path || ""),
    source,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {string} scope effective|public|pack
 */
export function buildPackDocIndexView(blendHeartRoot, packId, scope = "effective") {
  const { packs } = loadPackConfig(blendHeartRoot);
  const def = packs[packId];
  if (!def) return null;

  const publicRel = resolvePublicDocIndexRel(blendHeartRoot);
  const publicLoaded = loadDocIndexFile(blendHeartRoot, publicRel);
  const publicDoc = publicLoaded?.doc || {};
  const packRel = resolvePackDocIndexRel(packId, def);
  const packLoaded = packRel ? loadDocIndexFile(blendHeartRoot, packRel) : null;
  const packDoc = packLoaded?.doc || null;

  const merged = mergeDocIndexDocs(publicDoc, packDoc);
  const publicIds = new Set(Object.keys(publicDoc.entries || {}));
  const packIds = new Set(Object.keys(packDoc?.entries || {}));

  let list = [];
  if (scope === "public") {
    list = Object.entries(publicDoc.entries || {}).map(([id, e]) =>
      formatDocEntry(id, e, "公共"),
    );
  } else if (scope === "pack") {
    list = Object.entries(packDoc?.entries || {}).map(([id, e]) =>
      formatDocEntry(id, e, publicIds.has(id) && packIds.has(id) ? "覆盖公共" : "Pack"),
    );
  } else {
    list = Object.entries(merged.entries || {}).map(([id, e]) => {
      const overrides = publicIds.has(id) && packIds.has(id);
      let source = publicIds.has(id) ? "公共" : "Pack";
      if (overrides) source = "Pack 覆盖";
      return formatDocEntry(id, e, source);
    });
  }

  return {
    scope,
    publicRel,
    packRel,
    counts: {
      effective: Object.keys(merged.entries || {}).length,
      public: Object.keys(publicDoc.entries || {}).length,
      pack: Object.keys(packDoc?.entries || {}).length,
    },
    entries: list.sort((a, b) => a.id.localeCompare(b.id)),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function buildPackCapOverrideView(blendHeartRoot, packId, capId) {
  const readRel = (rel) => {
    const abs = path.join(blendHeartRoot, rel);
    if (!fs.existsSync(abs)) return { content: "", missing: true };
    return { content: fs.readFileSync(abs, "utf8"), missing: false };
  };
  const continuationRel = `packs/${packId}/continuation.yaml`;
  const compactionRel = `packs/${packId}/compaction-preserve.yaml`;
  if (capId === "weak_continuation") {
    const packFile = readPackConfigFile(blendHeartRoot, packId, continuationRel);
    let packNudge = "";
    if (!packFile.missing) {
      try {
        const doc = loadYaml(path.join(blendHeartRoot, continuationRel));
        packNudge = String(doc?.nudge?.message || "").trim();
      } catch {
        packNudge = "";
      }
    }
    const globalContinuation = readRel("control/continuation/continuation.yaml");
    return {
      capId,
      mounted: resolvePlatformEffective(blendHeartRoot, packId).effective.weak_continuation === true,
      globalNudge: globalContinuation.content,
      packNudge,
      packFileRel: continuationRel,
    };
  }
  if (capId === "compaction_preserve") {
    const packFile = readPackConfigFile(blendHeartRoot, packId, compactionRel);
    const globalFile = readRel("control/compaction-preserve/compaction-preserve.yaml");
    return {
      capId,
      mounted: resolvePlatformEffective(blendHeartRoot, packId).effective.compaction_preserve === true,
      globalContent: globalFile.content,
      packContent: packFile.ok ? packFile.content : "",
      packFileRel: compactionRel,
    };
  }
  return {
    capId,
    mounted: resolvePlatformEffective(blendHeartRoot, packId).effective[capId] === true,
    note: "无 Pack 级参数字段。读什么、怎么找见平台能力 › 就近读规范。",
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function getConfigPackDetailExtended(blendHeartRoot, packId) {
  const { packs } = loadPackConfig(blendHeartRoot);
  const def = packs[packId];
  if (!def) return null;

  const capView = buildPackCapabilitiesView(blendHeartRoot, packId);
  const docIndex = buildPackDocIndexView(blendHeartRoot, packId, "effective");
  const usageNote = (() => {
    const raw = def?.usage_note;
    if (raw === false || raw == null) return null;
    const rel = String(raw).trim().replace(/\\/g, "/");
    if (!rel || rel === "false" || path.isAbsolute(rel) || rel.split("/").includes("..")) return null;
    return `packs/${packId}/${rel}`;
  })();

  return {
    id: packId,
    label: def?.label ? String(def.label) : packId,
    routeId: def?.route_id != null ? String(def.route_id) : null,
    agent: def?.agent ? String(def.agent) : null,
    entry: def?.entry ? String(def.entry) : null,
    entryType: def?.entry_type ? String(def.entry_type) : null,
    output: def?.output ? String(def.output) : null,
    skills: Array.isArray(def?.skills) ? def.skills.map(String) : [],
    usageNote,
    infoTree: buildPackInfoTree(blendHeartRoot, packId, def),
    capabilities: capView.rows,
    capSummary: `${capView.rows.filter((r) => r.effective).length}/${capView.rows.length}`,
    docIndexCount: docIndex?.counts?.effective ?? 0,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function readRepoRelativeFile(blendHeartRoot, relPath) {
  const norm = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!norm || norm.includes("..")) {
    return { ok: false, error: "invalid_path", path: norm };
  }
  const abs = path.join(blendHeartRoot, norm);
  if (!fs.existsSync(abs)) {
    return {
      ok: true,
      path: norm,
      content: `（文件不存在）\n\n\`${norm}\``,
      missing: true,
      isMarkdown: norm.endsWith(".md"),
      isYaml: norm.endsWith(".yaml") || norm.endsWith(".yml"),
    };
  }
  const content = fs.readFileSync(abs, "utf8");
  return {
    ok: true,
    path: norm,
    content,
    missing: false,
    isMarkdown: norm.endsWith(".md"),
    isYaml: norm.endsWith(".yaml") || norm.endsWith(".yml"),
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 */
export function packCapSummary(blendHeartRoot, packId) {
  const capView = buildPackCapabilitiesView(blendHeartRoot, packId);
  return `${capView.rows.filter((r) => r.effective).length}/${capView.rows.length} 已挂载`;
}

/**
 * @param {string} fileText
 */
function extractYamlHeaderComments(fileText) {
  const lines = String(fileText || "").split(/\r?\n/);
  const header = [];
  for (const line of lines) {
    if (line.startsWith("#") || line.trim() === "") header.push(line);
    else break;
  }
  return header.join("\n").trim();
}

/**
 * @param {string} blendHeartRoot
 * @param {string} capId
 * @param {boolean} enabled
 */
export function patchPlatformCapDefault(blendHeartRoot, capId, enabled) {
  const catalog = loadPlatformCatalog(blendHeartRoot);
  if (catalog._missing || !catalog.capabilities?.[capId]) {
    return { ok: false, error: "unknown_capability", capId };
  }
  const abs = path.join(blendHeartRoot, PLATFORM_CATALOG_REL);
  let text = fs.readFileSync(abs, "utf8");
  const blockRe = new RegExp(
    `(^  ${capId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*\\n(?:    [^\\n]+\\n)*?    default:\\s*)(true|false)`,
    "m",
  );
  if (!blockRe.test(text)) {
    return { ok: false, error: "parse_failed", capId, file: PLATFORM_CATALOG_REL };
  }
  text = text.replace(blockRe, `$1${enabled ? "true" : "false"}`);
  fs.writeFileSync(abs, text, "utf8");
  return { ok: true, file: PLATFORM_CATALOG_REL, capId, enabled: enabled === true };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {string} capId
 * @param {boolean} enabled
 */
export function patchPackCapMount(blendHeartRoot, packId, capId, enabled) {
  const catalog = loadPlatformCatalog(blendHeartRoot);
  if (catalog._missing || !catalog.capabilities?.[capId]) {
    return { ok: false, error: "unknown_capability", capId };
  }
  const { packs } = loadPackConfig(blendHeartRoot);
  if (!packs[packId]) {
    return { ok: false, error: "pack_not_found", packId };
  }

  const rel = PACK_SYSTEM_CAPABILITIES_REL(packId);
  const abs = path.join(blendHeartRoot, rel);
  const existing = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "";
  const header = existing
    ? extractYamlHeaderComments(existing)
    : `# ${packId} · 加载哪些系统基础能力（挂不挂）`;
  const doc = loadYaml(abs) || { system_capabilities_version: 1, capabilities: {} };
  const packFile = loadPackPlatform(blendHeartRoot, packId);
  /** @type {Record<string, boolean>} */
  const caps = {};
  for (const id of Object.keys(catalog.capabilities)) {
    if (id === capId) caps[id] = enabled === true;
    else if (typeof packFile.capabilities[id] === "boolean") caps[id] = packFile.capabilities[id];
    else if (typeof doc.capabilities?.[id] === "boolean") caps[id] = doc.capabilities[id];
    else caps[id] = catalog.capabilities[id]?.default === true;
  }

  const ver = doc.system_capabilities_version || 1;
  const lines = [];
  if (header) lines.push(header, "");
  lines.push(`system_capabilities_version: ${ver}`, "", "capabilities:");
  for (const id of Object.keys(catalog.capabilities)) {
    if (typeof caps[id] === "boolean") lines.push(`  ${id}: ${caps[id]}`);
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, lines.join("\n") + "\n", "utf8");
  return { ok: true, file: rel, capId, enabled: enabled === true };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} packId
 * @param {string} capId
 * @param {{ layer?: string, enabled?: boolean }} patch
 */
export function patchPackCapability(blendHeartRoot, packId, capId, patch) {
  const layer = String(patch?.layer || "");
  if (typeof patch?.enabled !== "boolean") {
    return { ok: false, error: "invalid_enabled" };
  }
  if (layer === "global") {
    const result = patchPlatformCapDefault(blendHeartRoot, capId, patch.enabled);
    if (!result.ok) return result;
  } else if (layer === "pack") {
    const result = patchPackCapMount(blendHeartRoot, packId, capId, patch.enabled);
    if (!result.ok) return result;
  } else {
    return { ok: false, error: "invalid_layer", layer };
  }
  const detail = getConfigPackDetailExtended(blendHeartRoot, packId);
  const row = detail?.capabilities?.find((r) => r.id === capId) || null;
  return { ok: true, capability: row, capabilities: detail?.capabilities || [], capSummary: detail?.capSummary };
}
