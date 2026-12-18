import { listJobs } from '../../.opencode/lib/bh-batch-jobs-lib.js';
import { listRuns } from '../../.opencode/lib/bh-batch-runs-lib.js';
import { readPersonalState } from './store.mjs';

const clean = value => String(value || '').replace(/[|\r\n]/g, ' ').slice(0, 120);
const statusNames = { running: '执行中', pending: '等待', completed: '已完成', success: '已完成', error: '失败', verified: '已验收', failed: '失败', needs_user: '需要你处理', pending_supervisor: '等待监看', stopped: '已停止', blocked: '受阻' };
export function readBHOverview(root) {
  const jobs = listJobs(root);
  const runs = listRuns(root, { limit: 12, summaryOnly: true });
  return { capturedAt: new Date().toISOString(), jobs: jobs.map(({ id, name, enabled, schedule, runAt }) => ({ id, name, enabled, schedule, runAt })), runs };
}
export function handleBHAction(root, text) {
  const command = String(text || '').trim();
  if (!/^\/bh\s+(状态|任务|今日|帮助)$/.test(command)) return null;
  try {
    if (command.endsWith('帮助')) return { reply: '融融的 BH 快捷功能：\n\n- `/bh 状态`：查看调度与最近执行概况\n- `/bh 任务`：列出已配置任务与最近执行\n- `/bh 今日`：查看你的个人委托与未读提醒\n\n底座体检可打开「设置 → 环境与能力 → 健康检查」。研发任务、执行调度、需求管理等页面也可以从「BH 快捷功能」直接进入。查询来自真实存储，不会执行或修改任务。' };
    if (command.endsWith('今日')) {
      const state = readPersonalState(root);
      const todo = state.commitments.filter(x => x.status === 'active');
      return { reply: `你的个人空间当前有 ${todo.length} 件进行中的事、${state.inbox.filter(x => !x.readAt).length} 条未读消息。\n\n${todo.length ? todo.slice(0, 12).map(x => `- ${clean(x.title)} · ${new Date(x.dueAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}（北京时间）`).join('\n') : '还没有委托。可以在「委托」新增，或说“明天早上9点提醒我交材料”。'}\n\n主动陪伴${state.settings.enabled ? '已开启' : '已暂停'}；模型工作时段 ${state.settings.nightStart}—${state.settings.nightEnd}。` };
    }
    const snapshot = readBHOverview(root);
    const active = snapshot.runs.filter(x => ['running', 'pending_supervisor', 'needs_user'].includes(x.status));
    const heading = `当前配置 ${snapshot.jobs.length} 个调度任务，其中 ${snapshot.jobs.filter(x => x.enabled !== false).length} 个开启；最近记录中有 ${active.length} 个待处理执行。`;
    const jobs = command.endsWith('任务') && snapshot.jobs.length ? '\n\n| 任务 | 状态 |\n| --- | --- |\n' + snapshot.jobs.slice(0, 15).map(x => `| ${clean(x.name || x.id)} | ${x.enabled === false ? '已关闭' : '已开启'} |`).join('\n') : '';
    const runs = snapshot.runs.length ? '\n\n最近执行：\n\n' + snapshot.runs.slice(0, 6).map(x => `- ${clean(x.jobName || x.jobId)}：${statusNames[x.status] || clean(x.status)} · ${clean(x.id)}`).join('\n') : '\n\n尚无最近执行记录。';
    return { reply: heading + jobs + runs + '\n\n以上为当前存储快照。运行环境体检请打开「健康检查」，具体执行日志可在「执行历史」查看。' };
  } catch (error) { return { reply: `暂时无法读取 BH 状态：${String(error.message || error).slice(0, 200)}。可以到对应页面检查，查询没有修改任务。` }; }
}
export function composeBHContext(root, message) {
  if (!/BH|底座|跑批|调度|任务进展|执行历史|健康检查|Pack/i.test(message)) return '';
  try { return `\nBH当前只读快照（不含任务提示词与密钥）：${JSON.stringify(readBHOverview(root))}\n这些只是查询事实，不代表你已创建、启动、修改或停止任何任务。需要操作时引导对应控制台页面，正式研发按既有Pack流程。`; }
  catch { return '\n本轮BH状态未能读取，不要编造具体任务或执行情况。'; }
}
