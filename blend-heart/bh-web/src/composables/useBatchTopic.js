/**
 * 对齐 Demo topicTimerStatus / jobForTopic / topicTimerActions
 */

export function jobForTopic(jobs, topicId) {
  return (
    jobs.find(
      (j) =>
        j.kind === "workflow" &&
        j.continue === true &&
        String(j.topicId || "") === String(topicId || ""),
    ) || null
  );
}

export function topicHasRunHistory(runs, topicId) {
  return runs.some((r) => String(r.topicId || "") === String(topicId || ""));
}

// An unavailable lookup is not evidence that there is no schedule or no history.
export function topicTimerStatus(topic, jobs, runs, availability = {}) {
  const jobsKnown = availability.jobs !== false;
  const historyKnown = availability.runs !== false;
  const related = jobsKnown ? jobs.filter(j =>
    j.kind === "workflow" && j.continue === true &&
    String(j.topicId || "") === String(topic.id || "")) : [];
  const enabled = related.find(j => j.enabled !== false);
  if (enabled) {
    return { kind: "enrolled", label: "已配置", hint: enabled.schedule || enabled.name || "" };
  }
  if (related.length) {
    return { kind: "disabled", label: "已停用", hint: related[0].schedule || related[0].name || "" };
  }
  const hasRuns = historyKnown && topicHasRunHistory(runs, topic.id);
  if (!jobsKnown) {
    return { kind: "unknown", label: "配置未知", hint: hasRuns ? "有跑批记录" : "" };
  }
  if (hasRuns) return { kind: "has_runs", label: "有跑批记录", hint: "" };
  return { kind: "none", label: "未配置", hint: historyKnown ? "" : "历史暂不可用" };
}

// Publish independent read results immediately, but only to the request that
// still owns the view. A late success, failure or completion cannot update it.
export function createLatestListRead() {
  let version = 0;
  return {
    invalidate() { version++; },
    async load(reads, publish, finish) {
      const id = ++version;
      await Promise.all(Object.entries(reads).map(async ([name, read]) => {
        let result;
        try { result = { ok: true, value: await read() }; }
        catch (error) { result = { ok: false, error }; }
        if (id === version) publish(name, result);
      }));
      if (id === version) finish?.();
    },
  };
}

export function topicShowRunHistory(jobs, runs, topicId) {
  return !!jobForTopic(jobs, topicId) || topicHasRunHistory(runs, topicId);
}

export function enrollJobDefaults(topicId, topic) {
  return {
    kind: "workflow",
    continue: true,
    topicId: String(topicId),
    packId: topic?.packId || topic?.pack_id || "chat",
    name: `${topic?.title || topicId} · 长期跟进`,
    schedule: "0 4 * * *",
    maxRetries: 3,
    timeoutMs: null,
    sessionMode: "new",
    enabled: true,
    exec: "agent",
    prompt: "长期跟进本题：读 topic-progress.md，按 next 推进并更新进度。",
  };
}

import { validateCron } from "../../../.opencode/lib/bh-cron-lib.js";

export function cronHuman(schedule) {
  if (!schedule) return "";
  const s = String(schedule).trim();
  const parsed = validateCron(s);
  if (!parsed.ok) return s;
  const { minute, hour, dom, mon, dow } = parsed.fields;
  const pad = (n) => String(n).padStart(2, "0");
  const days = "日一二三四五六";
  const date = [
    mon && `${mon.join("、")}月`,
    dom && `${dom.join("、")}日`,
    dow && `每周${dow.map((n) => days[n]).join("、")}`,
  ].filter(Boolean).join("，");
  if (hour?.length === 1 && minute?.length === 1) {
    return `${date || "每天"} ${pad(hour[0])}:${pad(minute[0])}`;
  }
  if (!hour && !minute) return `${date ? `${date}，` : ""}每分钟`;
  const time = [
    hour ? `${hour.map(pad).join("、")}时` : "每小时",
    minute ? `第 ${minute.map(pad).join("、")} 分钟` : "每分钟",
  ].join("，");
  return `${date ? `${date}，` : ""}${time}`;
}

export function cronHint(schedule) {
  return cronHuman(schedule);
}

export function isOneTimeJob(job) {
  return job?.runOnce === true;
}

export function jobScheduleLabel(job) {
  if (!job) return "";
  if (isOneTimeJob(job)) {
    const at = job.runAt ? new Date(job.runAt) : null;
    if (at && !Number.isNaN(at.getTime())) {
      return `一次性 · ${at.toLocaleString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })}`;
    }
    return "一次性";
  }
  return cronHint(job.schedule);
}

export function displayJobKind(job) {
  if (String(job?.kind) === "script") return "脚本";
  if (String(job?.kind) === "workflow") return "任务包";
  if (String(job?.kind) === "prompt") return "提示词";
  return String(job?.kind || "—");
}

const JOB_UI_STATUS = {
  running: "运行中",
  pending: "待跑",
  completed: "已完成",
  closed: "已关闭",
};

export function jobUiStatusLabel(status) {
  return JOB_UI_STATUS[status] || status || "—";
}

export function displayJobTopicId(job) {
  if (String(job?.kind) === "prompt") return "—";
  const raw = job?.topicId;
  const id =
    raw != null && typeof raw === "object"
      ? ""
      : String(raw || "").trim();
  if (!id || id === "[object Object]") {
    return "执行时选题";
  }
  return id;
}

export function statusTagType(status) {
  if (status === "running" || status === "pending_supervisor") return "warning";
  if (status === "success") return "success";
  if (status === "needs_user" || status === "incomplete" || status === "workflow_owned") return "warning";
  if (status === "question_blocked") return "danger";
  if (
    status === "queued" ||
    status === "skipped_overlap" ||
    status === "skipped_topic_busy" ||
    status === "skipped_global_busy" ||
    status === "skipped_pack_busy" ||
    status === "no_match" ||
    status === "cancelled"
  ) return "info";
  if (status === "timeout" || status === "orphan_failed") return "danger";
  return "danger";
}

export function runStatusLabel(v, batchCopy) {
  const b = batchCopy?.runs || {};
  if (v === "running") return b.statusRunning || "运行中";
  if (v === "queued") return "排队中";
  if (v === "success") return b.statusSuccess || "成功";
  if (v === "failed" || v === "error" || v === "orphan_failed") return b.statusFailed || "失败";
  if (v === "timeout") return "超时";
  if (v === "cancelled") return "已取消";
  if (v === "incomplete") return b.statusIncomplete || "未完成";
  if (v === "pending_supervisor") return b.statusPendingSupervisor || "待融融验收";
  if (v === "needs_user") return b.statusNeedsUser || "待你确认";
  if (v === "question_blocked") return "已拦截（禁止提问）";
  if (v === "workflow_owned") return "已拦截（未派工）";
  if (v === "supervisor_rejected") return b.statusSupervisorRejected || "验收未通过";
  if (v === "supervisor_exhausted") return b.statusSupervisorExhausted || "验收轮次用尽";
  if (v === "skipped_overlap") return "已跳过（重复执行）";
  if (v === "skipped_topic_busy") return "已跳过（题目占用）";
  if (v === "skipped_global_busy") return "已跳过（全局繁忙）";
  if (v === "skipped_pack_busy") return "已跳过（任务包占用）";
  if (v === "no_match") return "未匹配题目";
  return v || "—";
}

