/**
 * 跑批 Topic 上下文 — §7.2 prompt 占位展开
 */
import fs from "node:fs";
import path from "node:path";
import {
  CONTRACT_FILE,
  CONTRACT_VERSION,
  findTopicDirectory,
  formatTaskTopicMarkdown,
  inferPackIdFromPath,
  loadPackOutputs,
  parseFrontmatterFile,
  workflowOwner,
} from "./bh-topic-contract-lib.js";
import {
  TOPIC_PROGRESS_FILE,
  writeTopicProgress,
} from "./bh-topic-progress-lib.js";

/**
 * @param {string} blendHeartRoot
 * @param {{ topicId?: string|null, packId?: string|null }} opts
 */
export function resolveTopicContext(blendHeartRoot, opts = {}) {
  const topicId = String(opts.topicId || "").trim();
  if (!topicId) {
    return {
      ok: false,
      error: "topicId required",
      topicId: null,
      topicDir: null,
      taskId: null,
      topic: null,
      packId: opts.packId ? String(opts.packId) : null,
      systemIds: [],
      systemId: "",
      taskTopicPath: null,
      topicProgressPath: null,
    };
  }

  const packHint = opts.packId ? String(opts.packId) : "";
  let found = findTopicDirectory(blendHeartRoot, topicId, packHint);
  if (!found && packHint) {
    found = findTopicDirectory(blendHeartRoot, topicId, "");
  }
  if (!found) {
    return {
      ok: false,
      error: `topic_not_found: ${topicId}`,
      topicId,
      topicDir: null,
      taskId: null,
      topic: null,
      packId: packHint || null,
      systemIds: [],
      systemId: "",
      taskTopicPath: null,
      topicProgressPath: null,
    };
  }

  const taskTopicPath = path.join(found.dir, CONTRACT_FILE);
  const topicProgressPath = path.join(found.dir, TOPIC_PROGRESS_FILE);
  let meta = { task_id: topicId, topic: path.basename(found.dir), pack_id: found.pack_id };
  if (fs.existsSync(taskTopicPath)) {
    const parsed = parseFrontmatterFile(fs.readFileSync(taskTopicPath, "utf8"));
    if (parsed?.meta) meta = { ...meta, ...parsed.meta };
  }

  const systemIds = Array.isArray(meta.system_ids)
    ? meta.system_ids.map(String)
    : meta.system_id
      ? [String(meta.system_id)]
      : [];
  const workflow = workflowOwner(meta);

  return {
    ok: true,
    error: null,
    topicId: String(meta.task_id || topicId),
    // 续跑提示词里的路径必须用绝对路径：执行 Agent 会话根是 blend-heart，
    // 题目文件在其上一级 design-docs，相对路径 `..` 会越出会话根被文件工具拒绝。
    topicDir: found.dir.replace(/\\/g, "/"),
    taskId: String(meta.task_id || topicId),
    topic: String(meta.topic || path.basename(found.dir)),
    packId: String(meta.pack_id || found.pack_id),
    systemIds,
    systemId: systemIds[0] || "",
    taskTopicPath: taskTopicPath.replace(/\\/g, "/"),
    topicProgressPath: topicProgressPath.replace(/\\/g, "/"),
    workflow,
    workflowOwnerPending: !workflow &&
      (Object.hasOwn(meta, "workflow_id") || Object.hasOwn(meta, "workflow_node")),
  };
}

export const WORKFLOW_OWNED_TOPIC = "该研发题由流程编排管理，请从所属流程处理，不允许用普通定时续跑。";

export const WORKFLOW_OWNER_PENDING = "该研发题的流程归属待核实，暂不允许普通定时或派工。";

export function batchTopicOwner(blendHeartRoot, topicId, packId) {
  if (!topicId) return null;
  // A standalone scheduler root may have no installed Pack registry.
  if (!fs.existsSync(path.join(blendHeartRoot, "registry", "packs.yaml"))) return null;
  const ctx = resolveTopicContext(blendHeartRoot, { topicId, packId });
  if (ctx.workflow) return { workflow: ctx.workflow, message: WORKFLOW_OWNED_TOPIC };
  return ctx.workflowOwnerPending ? { message: WORKFLOW_OWNER_PENDING } : null;
}

/**
 * @param {string} template
 * @param {ReturnType<typeof resolveTopicContext>} ctx
 */
export function expandPromptPlaceholders(template, ctx) {
  let text = String(template || "");
  if (!ctx?.ok) return text;
  const map = {
    topicDir: ctx.topicDir || "",
    taskId: ctx.taskId || "",
    topicId: ctx.topicId || "",
    topic: ctx.topic || "",
    packId: ctx.packId || "",
    systemId: ctx.systemId || "",
    systemIds: (ctx.systemIds || []).join(", "),
    taskTopicPath: ctx.taskTopicPath || "",
    topicProgressPath: ctx.topicProgressPath || "",
  };
  for (const [key, val] of Object.entries(map)) {
    text = text.replace(new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, "g"), val);
  }
  return text;
}

/**
 * workflow 首条消息固定追加的题目上下文，避免模型在多个题目录间猜路径。
 * @param {ReturnType<typeof resolveTopicContext>} ctx
 */
function buildTopicContextBlock(ctx) {
  if (!ctx?.ok) return "";
  const lines = [
    "",
    "【跑批题目上下文】",
    `topicId: ${ctx.topicId || ""}`,
    `taskTopicPath: ${ctx.taskTopicPath || ""}`,
    `topicProgressPath: ${ctx.topicProgressPath || ""}`,
    `packId: ${ctx.packId || ""}`,
    `topic_output: ${ctx.topicDir || ""}`,
    "本题 Pack 交付文档写入 topic_output 或其子目录；Pack 自带的文档输出根替换为此目录，保留相对布局。业务代码与项目原有文档仍在目标项目修改。",
  ];
  if (Array.isArray(ctx.systemIds) && ctx.systemIds.length) {
    lines.push(`systemIds: ${ctx.systemIds.join(", ")}`);
  }
  lines.push(
    "",
    "只操作上述题目的 task-topic.md 与 topic-progress.md；不要搜索或修改其它题目的同名文件。",
  );
  return lines.join("\n");
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {string|null|undefined} runTopicId
 */
export function buildWorkflowPrompt(blendHeartRoot, job, runTopicId) {
  const topicId = runTopicId || job.topicId || null;
  const kind = String(job.kind || "prompt");
  if (kind !== "workflow" || !topicId) {
    return String(job.prompt || "");
  }
  const ctx = resolveTopicContext(blendHeartRoot, {
    topicId: String(topicId),
    packId: job.packId ? String(job.packId) : null,
  });
  if (!ctx.ok) {
    return String(job.prompt || "");
  }
  const expanded = expandPromptPlaceholders(String(job.prompt || ""), ctx).trim();
  const contextBlock = buildTopicContextBlock(ctx).trim();
  return expanded ? `${expanded}\n\n${contextBlock}` : contextBlock;
}

/**
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @param {string|null|undefined} runTopicId
 */
export function buildWorkflowBootstrap(blendHeartRoot, job, runTopicId) {
  const topicId = runTopicId || job.topicId || null;
  const ctx = topicId
    ? resolveTopicContext(blendHeartRoot, {
        topicId: String(topicId),
        packId: job.packId ? String(job.packId) : null,
      })
    : null;
  return {
    prompt: buildWorkflowPrompt(blendHeartRoot, job, runTopicId),
    topicContext: ctx?.ok ? ctx : null,
    packId: ctx?.ok ? ctx.packId : job.packId ? String(job.packId) : null,
  };
}

/**
 * workflow 续跑：Pack 跟随题目 task-topic.md
 * @param {string} blendHeartRoot
 * @param {Record<string, unknown>} job
 * @returns {{ ok: boolean, job: Record<string, unknown>, errors?: { code: string, message: string }[] }}
 */
export function syncWorkflowPackFromTopic(blendHeartRoot, job) {
  if (String(job.kind) !== "workflow") return { ok: true, job };
  const topicId = String(job.topicId || "").trim();
  if (!topicId) return { ok: true, job };
  const ctx = resolveTopicContext(blendHeartRoot, {
    topicId,
    packId: job.packId ? String(job.packId) : "",
  });
  if (!ctx.ok) {
    return {
      ok: false,
      job,
      errors: [{ code: "J12", message: `研发Id 不存在：${topicId}` }],
    };
  }
  return { ok: true, job: { ...job, packId: ctx.packId } };
}

/**
 * 扫描各 Pack 产物根下现有题目录（与 listTopicsNewestFirst 同口径：一层目录、跳过已知聚合目录）。
 * @param {string} blendHeartRoot
 * @returns {Set<string>} 绝对路径集合
 */
export function listTopicDirs(blendHeartRoot) {
  const dirs = new Set();
  const outputs = loadPackOutputs(blendHeartRoot);
  for (const info of Object.values(outputs)) {
    if (!fs.existsSync(info.outputAbs)) continue;
    let entries;
    try {
      entries = fs.readdirSync(info.outputAbs, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isDirectory() || ent.name.startsWith(".")) continue;
      if (["planning-artifacts", "implementation-artifacts", "specs", "plans"].includes(ent.name)) {
        continue;
      }
      dirs.add(path.join(info.outputAbs, ent.name));
    }
  }
  return dirs;
}

/**
 * 跑批收尾兜底：本次运行新建且缺契约的题目录 → 补最小 task-topic.md + topic-progress.md。
 * 适用「提示词任务 Agent 自行决定借用 Pack 能力 / 落 Pack 产物根，但没有开题」的场景：
 * 落 design-docs 即开题，保证研发任务列表里的条目有契约、可续跑。
 * @param {string} blendHeartRoot
 * @param {{ before?: Set<string> }} [opts] before：运行开始前的题目录快照（listTopicDirs 返回）
 * @returns {Array<{ dir: string, packId: string, taskId: string, topic: string }>}
 */
export function backfillRunCreatedTopics(blendHeartRoot, opts = {}) {
  const before = opts.before instanceof Set ? opts.before : new Set();
  const created = [];
  const after = listTopicDirs(blendHeartRoot);
  for (const dir of after) {
    if (before.has(dir)) continue;
    const contractPath = path.join(dir, CONTRACT_FILE);
    const hasContract = fs.existsSync(contractPath);
    const hasProgress = fs.existsSync(path.join(dir, TOPIC_PROGRESS_FILE));
    if (hasContract && hasProgress) continue;
    const packId = inferPackIdFromPath(blendHeartRoot, dir);
    if (!packId) continue;
    const topic = path.basename(dir);
    if (!hasContract) {
      const taskId = `legacy-${packId}-${topic}`;
      fs.writeFileSync(
        contractPath,
        formatTaskTopicMarkdown(
          {
            task_id: taskId,
            pack_id: packId,
            topic,
            contract_version: CONTRACT_VERSION,
            locked: true,
          },
          "（批跑自动补契约：提示词任务落 Pack 产物根时兜底开题，请核对 system_ids 与产物）",
        ),
        "utf8",
      );
      created.push({ dir: dir.replace(/\\/g, "/"), packId, taskId, topic });
    }
    if (!hasProgress) {
      try {
        writeTopicProgress(dir, {
          summary: "批跑完成后自动开题，待核对",
          next: "人工核对：产物是否为目标交付、system_ids 是否准确；确认后按需续跑",
          blendHeartRoot,
        });
      } catch {
        // 账本失败不阻断补契约
      }
    }
  }
  return created;
}
