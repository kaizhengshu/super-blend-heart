import { readPersonalState } from '../store.mjs';
import { readBHOverview } from '../bh-actions.mjs';
import { listRuns, readRun } from '../../../.opencode/lib/bh-batch-runs-lib.js';
import { listJobs, isBaseMaintenanceJob, isSystemMaintenanceJob } from '../../../.opencode/lib/bh-batch-jobs-lib.js';
import { markdownText as text, timestamp, statusText, runTime, newestFirst, runPath, limitedNote } from './format.mjs';

const complete = new Set(['completed', 'success', 'verified']);
const needsAttention = new Set(['needs_user', 'failed', 'error', 'blocked', 'incomplete']);
const personalAction = { label: '打开融融个人空间', path: '/agent/companion' };
const active = state => state.commitments.filter(item => item.status === 'active');
const byDue = (a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt) || String(a.id).localeCompare(String(b.id));
const name = item => text(item.title || item.jobName || item.jobId || item.id || '未命名记录');
const safeRuns = root => {
  const jobs = new Map(listJobs(root).map(job => [job.id, job]));
  return listRuns(root, { limit: 500, summaryOnly: true }).flatMap(summary => {
  if (!runPath(summary)) return [];
  const record = readRun(root, summary.id);
  if (!record || typeof record !== 'object' || Array.isArray(record)) return [];
  const job = jobs.get(record.jobId || summary.jobId);
  if (isSystemMaintenanceJob(record) || isSystemMaintenanceJob(job) || isBaseMaintenanceJob(job)) return [];
  return [{ ...summary, ...record, id: summary.id }];
  });
};
const runAction = run => ({ label: `查看执行 ${run.id}`, path: runPath(run) });
const runLine = run => `- ${name(run)} · ${statusText(run.status)} · ${timestamp(runTime(run))}`;
const resultMessages = state => state.inbox.filter(item => item.kind !== 'reminder').sort(newestFirst(item => item.createdAt));

function today(root, now) {
  const state = readPersonalState(root);
  const shanghaiDate = new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
  const dayEnd = Date.parse(`${shanghaiDate}T23:59:59.999+08:00`);
  const items = active(state).filter(item => Date.parse(item.dueAt) <= dayEnd).sort(byDue);
  const shown = items.slice(0, 12);
  return {
    body: `今天到期及逾期的进行中个人事项${limitedNote(items.length, shown.length)}。\n\n${shown.length ? shown.map(item => `- ${name(item)} · ${Date.parse(item.dueAt) < now ? '已逾期' : '今日到期'} · ${timestamp(item.dueAt)}${item.kind === 'reminder' ? ' · 提醒' : ' · 整理委托'}`).join('\n') : '今天没有到期或逾期的进行中个人事项。'}\n\n来源：个人委托与提醒；按北京时间当日截止时间筛选、按到期时间排序。`,
    actions: [personalAction],
  };
}

function attention(root, now) {
  const state = readPersonalState(root);
  const items = active(state).filter(item => item.lastError || Date.parse(item.dueAt) < now).sort(byDue);
  const snapshot = readBHOverview(root);
  const runs = snapshot.runs.filter(run => needsAttention.has(run.status));
  return {
    body: `### 个人事项${limitedNote(items.length, Math.min(items.length, 10))}\n\n${items.length ? items.slice(0, 10).map(item => `- ${name(item)} · ${Date.parse(item.dueAt) < now ? '已逾期' : '处理异常'} · ${timestamp(item.dueAt)}${item.lastError ? `；错误：${text(item.lastError, 260)}` : ''}`).join('\n') : '暂未发现逾期或带有错误的进行中个人事项。'}\n\n### BH 最近执行\n\n${runs.length ? runs.map(runLine).join('\n') : '最近记录中没有需要用户处理、失败、受阻或未完成的执行。'}\n\n来源：个人委托，以及 BH 当前最近 ${snapshot.runs.length} 条执行索引记录（最多 12 条）；这里只汇总记录状态，不重新执行任务。`,
    actions: [personalAction, ...runs.filter(run => runPath(run) && readRun(root, run.id)).slice(0, 5).map(runAction), { label: '打开执行历史', path: '/batch/runs' }],
  };
}

function results(root) {
  const messages = resultMessages(readPersonalState(root));
  const runs = safeRuns(root).filter(run => complete.has(run.status)).sort(newestFirst(runTime));
  return {
    body: `### 个人整理回报${limitedNote(messages.length, Math.min(messages.length, 5))}\n\n${messages.length ? messages.slice(0, 5).map(item => `- ${name(item)} · ${timestamp(item.createdAt)}\n  ${text(item.body, 320) || '该回报未记录正文。'}`).join('\n\n') : '还没有整理、研究或日常回顾的回报。'}\n\n### BH 已完成执行${limitedNote(runs.length, Math.min(runs.length, 5))}\n\n${runs.length ? runs.slice(0, 5).map(runLine).join('\n') : '当前索引中没有仍可打开详情的已完成执行记录。'}\n\n来源：个人非提醒消息，以及 BH 索引最新最多 500 条记录中仍可打开详情的完成/验收记录；不含已识别的系统运维执行与归档。回报或执行完成不代表用户工作目标已经验收。`,
    actions: [personalAction, ...runs.slice(0, 5).map(runAction)],
  };
}

function workSummary(root, now) {
  const state = readPersonalState(root);
  const start = now.getTime() - 7 * 86400000;
  const inRange = value => { const date = Date.parse(value); return date >= start && date <= now; };
  const messages = resultMessages(state).filter(item => inRange(item.createdAt));
  const reminders = state.inbox.filter(item => item.kind === 'reminder' && inRange(item.createdAt));
  const done = state.commitments.filter(item => item.status === 'done' && inRange(item.updatedAt));
  const runs = safeRuns(root).filter(run => inRange(runTime(run))).sort(newestFirst(runTime));
  const finished = runs.filter(run => complete.has(run.status));
  const attentionRuns = runs.filter(run => needsAttention.has(run.status));
  const examples = [...messages.slice(0, 3).map(item => `- 个人回报：${name(item)} · ${timestamp(item.createdAt)}`), ...finished.slice(0, 3).map(runLine)];
  return {
    body: `### 工作小结草稿\n\n记录范围：${timestamp(new Date(start).toISOString())} 至 ${timestamp(now.toISOString())}（最近 168 小时）。\n\n- 个人整理/研究/回顾回报：${messages.length} 条。\n- 已投递的提醒记录：${reminders.length} 条。\n- 期间更新且当前为完成状态的个人事项：${done.length} 件；其中提醒 ${done.filter(item => item.kind === 'reminder').length} 件、整理委托 ${done.filter(item => item.kind === 'research').length} 件。\n- BH 执行记录：${runs.length} 条，其中完成/已验收 ${finished.length} 条、需处理/失败/受阻/未完成 ${attentionRuns.length} 条，其余状态 ${runs.length - finished.length - attentionRuns.length} 条。\n- 当前仍进行中的个人事项：${active(state).length} 件。\n\n### 可核对的记录\n\n${examples.length ? examples.join('\n') : '这段时间没有可列入小结的个人回报或 BH 完成执行记录。'}\n\n来源：个人委托、主动消息，以及 BH 索引最新最多 500 条且仍有详情的执行记录。不含已识别的系统运维执行与归档，仅覆盖已登记信息。提醒投递和回报产生不等于工作目标完成；请核对成果后再使用这份草稿。`,
    actions: [personalAction, { label: '核对执行记录', path: '/batch/runs' }],
  };
}

function workspaceStatus(root) {
  const snapshot = readBHOverview(root);
  const enabled = snapshot.jobs.filter(item => item.enabled !== false).length;
  const counts = new Map();
  for (const run of snapshot.runs) counts.set(run.status, (counts.get(run.status) || 0) + 1);
  return {
    body: `### 调度配置\n\n当前配置 ${snapshot.jobs.length} 项任务，已启用 ${enabled} 项，已关闭 ${snapshot.jobs.length - enabled} 项。\n\n### 最近执行\n\n${snapshot.runs.length ? [...counts].map(([status, count]) => `- ${statusText(status)}：${count} 条。`).join('\n') : '当前没有最近执行记录。'}\n\n来源：现有 BH 调度配置及最近 ${snapshot.runs.length} 条执行索引记录（最多 12 条）。这是存储快照，运行环境连通性请在健康检查页核对。`,
    actions: [{ label: '查看调度任务', path: '/batch/jobs' }, { label: '查看执行历史', path: '/batch/runs' }, { label: '打开健康检查', path: '/config/doctor' }],
  };
}

export const queryHandlers = Object.freeze({ today, attention, results, 'work-summary': workSummary, 'workspace-status': workspaceStatus });
