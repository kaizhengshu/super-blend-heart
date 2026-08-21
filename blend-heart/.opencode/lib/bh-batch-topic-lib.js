/**
 * 跑批 Topic 上下文 — §7.2 prompt 占位展开
 */
import fs from "node:fs";
import path from "node:path";
import {
  CONTRACT_FILE,
  findTopicDirectory,
  parseFrontmatterFile,
} from "./bh-topic-contract-lib.js";
import { TOPIC_PROGRESS_FILE } from "./bh-topic-progress-lib.js";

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

  const topicDirRel = path.relative(blendHeartRoot, found.dir).replace(/\\/g, "/");

  return {
    ok: true,
    error: null,
    topicId: String(meta.task_id || topicId),
    topicDir: topicDirRel,
    taskId: String(meta.task_id || topicId),
    topic: String(meta.topic || path.basename(found.dir)),
    packId: String(meta.pack_id || found.pack_id),
    systemIds,
    systemId: systemIds[0] || "",
    taskTopicPath: path.relative(blendHeartRoot, taskTopicPath).replace(/\\/g, "/"),
    topicProgressPath: path.relative(blendHeartRoot, topicProgressPath).replace(/\\/g, "/"),
  };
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
