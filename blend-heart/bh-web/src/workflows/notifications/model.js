import { notificationContent, notificationTitle, notificationKindLabel } from "../../copy/notificationLabels.js";

export const filters = {
  all: "全部",
  workflow: "流程提醒",
  notification: "普通消息",
  "executable-prompt": "可执行",
};
export const statuses = { all: "全部", unread: "未读", read: "已读" };

export function listQuery(kind, status, page, limit) {
  return {
    source: kind === "workflow" ? "workflow" : kind === "notification" ? "ordinary" : undefined,
    messageKind: kind === "workflow" || kind === "all" ? undefined : kind,
    status: status === "all" ? undefined : status,
    offset: (page - 1) * limit,
    limit,
  };
}

export function inboxRoute(kind, status = "all") {
  return { path: "/notifications", query: {
    messageKind: kind === "all" ? undefined : kind,
    status: status === "all" ? undefined : status,
  } };
}

// Only the local source can link to a run. Never replay a notification's
// attempt, revision or proposed action. The workspace loads current state.
export function workflowTarget(row) {
  if(row.source?.kind==='batch'&&row.messageKind==='notification'&&typeof row.workflowActive==='boolean'&&
     row.metadata?.acceptanceToken&&row.metadata.jobId===row.source.id&&/^run-[a-z0-9-]+$/i.test(row.metadata.runId))
    return {path:'/batch/runs/'+row.metadata.runId,query:{}}
  const data = row.metadata?.workflow;
  if(row.source?.kind==='workflow' && row.messageKind==='notification' &&
    typeof row.workflowActive==='boolean' && /^proposal-[a-f0-9]{32}$/.test(data?.proposalId) &&
    row.source.id===data.proposalId)
    return {path:'/flows/smart',query:{proposal:data.proposalId}};
  if (row.source?.kind !== "workflow" || row.messageKind !== "notification" ||
      typeof row.workflowActive !== "boolean" || typeof data?.runId !== "string" ||
      data.runId !== row.source.id || !/^wf-[a-f0-9]{32}$/.test(data.runId)) return null;
  const { nodeId } = data;
  if (nodeId != null && (typeof nodeId !== "string" || !/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(nodeId))) return null;
  return {
    path: "/flows/instances/" + data.runId,
    query: nodeId ? { node: nodeId, inspect: "task" } : {},
  };
}

export function describe(row) {
  const flow = row.source?.kind === "workflow" || !!workflowTarget(row);
  const target = workflowTarget(row);
  const prompt = !flow && row.messageKind === "executable-prompt";
  const content = prompt ? String(row.metadata?.prompt || row.content || "") :
    flow ? String(row.content || "") : notificationContent(row);
  const title = flow ? String(row.title || "") : notificationTitle(row);
  const [template, reason] = content.split(/　(.*)/s);
  const time = row.createdAt || row.publishedAt;
  return {
    ...row, flow, prompt, target,
    active: !!target && row.workflowActive,
    label: !flow ? notificationKindLabel(row.messageKind) :
      !target ? "流程不可用" : row.workflowActive ? "待处理" : "历史提醒",
    heading: flow ? title.replace(/^流程待办\s*·\s*/, "") : title,
    original: content,
    body: flow && reason ? (row.workflowActive ? template + " · " + reason : template) : content,
    action: target?.path.startsWith("/batch/")?"查看验收":target?.query.proposal ? "查看提案" : target?.query.node ? "查看节点" : target ? "查看流程" : "查看",
    time: time ? new Date(time).toLocaleString("zh-CN", { hour12: false }) : "—",
  };
}
