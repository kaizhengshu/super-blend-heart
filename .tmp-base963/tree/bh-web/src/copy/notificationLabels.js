const TYPE_LABELS = Object.freeze({
  "system-maintenance": "系统维护",
  engineering: "研发工作",
  other: "其他",
});

const EXECUTION_STATE_LABELS = Object.freeze({
  pending: "待处理",
  accepted: "已接受",
  queued: "已排队",
  running: "执行中",
  success: "已完成",
  failed: "执行失败",
  rejected: "已拒绝",
  cancelled: "已取消",
  canceled: "已取消",
  incomplete: "未完成",
});

export function workTypeLabel(type) {
  const value = String(type || "other").trim();
  return TYPE_LABELS[value] || "其他";
}

export function notificationKindLabel(kind) {
  return String(kind) === "executable-prompt" ? "可执行" : "普通消息";
}

export function executionStateLabel(state) {
  const value = String(state || "pending");
  return EXECUTION_STATE_LABELS[value] || "待处理";
}

export function localizeNotificationText(text, type) {
  const value = String(text || "");
  const rawType = String(type || "").trim();
  if (!rawType || rawType === "other") return value.replace(/\bother\b/g, "其他");
  return value.split(rawType).join(workTypeLabel(rawType));
}

export function notificationTitle(row) {
  const title = localizeNotificationText(row?.title, row?.type);
  if (title === "模拟底座通知" && row?.type) return `${title}：${workTypeLabel(row.type)}`;
  return title;
}

export function notificationContent(row) {
  return localizeNotificationText(row?.content, row?.type);
}
