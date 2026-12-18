export const bhActions = [
  { id: 'overview', title: 'BH 运行概况', description: '从真实记录看调度与最近执行', kind: 'prompt', prompt: '/bh 状态' },
  { id: 'tasks', title: '看看我的任务', description: '查询已配置任务和执行结果', kind: 'prompt', prompt: '/bh 任务' },
  { id: 'today', title: '今天有哪些事', description: '个人委托、提醒与未读回报', kind: 'prompt', prompt: '/bh 今日' },
  { id: 'doctor', title: '底座健康检查', description: '打开体检页检查环境', kind: 'route', path: '/config/doctor' },
  { id: 'research', title: '研发任务', description: '查看已经开题的研发进展', kind: 'route', path: '/pack/topics' },
  { id: 'schedule', title: '执行调度', description: '查看与调整定时任务', kind: 'route', path: '/batch/jobs' },
  { id: 'runs', title: '执行历史', description: '查看日志、异常和产出', kind: 'route', path: '/batch/runs' },
  { id: 'help', title: '融融使用帮助', description: '查看聊天指令和功能说明', kind: 'prompt', prompt: '/bh 帮助' },
];
