/** Add tool metadata here; query implementations live in queries.mjs. */
const tools = Object.freeze([
  { id: 'today', title: '今日重点', description: '看今天到期和已经逾期的个人事项', kind: 'query', category: '工作速览' },
  { id: 'attention', title: '待我处理', description: '汇合逾期、错误和需要你处理的执行', kind: 'query', category: '工作速览' },
  { id: 'results', title: '最近成果', description: '找回整理回报和最近完成的执行记录', kind: 'query', category: '工作速览' },
  { id: 'work-summary', title: '工作小结', description: '用近七天真实记录整理一份小结草稿', kind: 'query', category: '工作速览' },
  { id: 'workspace-status', title: '底座概况', description: '查看调度配置和最近执行状态', kind: 'query', category: '工作速览' },
  { id: 'new-reminder', title: '新建提醒', description: '把时间和要记挂的事交代清楚', kind: 'form', form: 'reminder', category: '随手交代' },
  { id: 'new-research', title: '交给融融', description: '交代一项需要整理或分析的委托', kind: 'form', form: 'research', category: '随手交代' },
  { id: 'remember', title: '记住一件事', description: '保存以后还会用到的偏好或事实', kind: 'form', form: 'memory', category: '随手交代' },
].map(tool => Object.freeze(tool)));

export function getToolbox() { return { version: 1, tools: tools.map(tool => ({ ...tool })) }; }
export function findTool(id) { return tools.find(tool => tool.id === id); }
