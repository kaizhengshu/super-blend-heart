import { writeMessage } from "./bh-notification-pool-lib.js";

export function validateSuccessNotification(config) {
  if (config == null) return null;
  if (typeof config !== "object" || Array.isArray(config) || typeof config.enabled !== "boolean") {
    return "通知设置须包含布尔值 enabled";
  }
  if (!config.enabled) return null;
  for (const [key, limit] of [["title", 20], ["content", 100]]) {
    if (config[key] != null && (typeof config[key] !== "string" || config[key].length > limit)) {
      return `${key === "title" ? "通知标题" : "通知内容"}须为文本且不超过 ${limit} 字符`;
    }
    if (config.enabled && !String(config[key] || "").trim()) return `${key === "title" ? "通知标题" : "通知内容"}不能为空`;
  }
  return null;
}

export function sendJobSuccessNotification(root, job, runId, result) {
  if (job.successNotification?.enabled !== true || result.status !== "success") {
    return { ok: true, skipped: true };
  }
  try {
    const invalid = validateSuccessNotification(job.successNotification);
    if (invalid) throw new Error(invalid);
    if (!runId) throw new Error("缺少实际执行编号");
    let output;
    try { output = JSON.parse(String(result.outputText || "")); } catch { /* 普通脚本可输出非 JSON 文本 */ }
    if (output?.ok === false) return { ok: true, skipped: true, reason: "script_reported_failure" };
    return writeMessage(root, {
      title: job.successNotification.title,
      content: job.successNotification.content,
      type: job.type || "other",
      level: "success",
      source: { kind: "batch", id: String(job.id) },
      dedupeKey: `batch:${job.id}:${runId}:success`,
      metadata: { jobId: String(job.id), runId: String(runId) },
    });
  } catch (error) {
    return { ok: false, error: String(error?.message || error) };
  }
}
