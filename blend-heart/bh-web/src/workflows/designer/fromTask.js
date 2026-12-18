import { ElMessageBox } from 'element-plus'
import { getBatchTemplates } from '../../api.js'
import { request } from '../client.js'

export async function fromTask(catalog, id, signal) {
  const row = catalog.taskTemplates?.find(item => item.id === id)
  if (!row || row.compatible || row.kind !== 'prompt')
    return request('/templates/from-task', { taskId: id }, { signal })

  // Keep the normal conversion strict. Only offer an explicit text copy for
  // independent prompts whose role or skills cannot follow them into a flow.
  const data = await getBatchTemplates()
  if (signal?.aborted) return
  const matches = ['platform', 'custom'].flatMap(source =>
    (data[source] || []).filter(t => source + '-' + t.id === id))
  const task = matches[0]
  if (matches.length !== 1 || task.kind !== 'prompt' || task.visibility === 'maintenance' ||
      task.sessionMode === 'bind' || task.continue === true ||
      !(task.skillPaths?.length || (task.agentId && task.agentId !== 'build')) ||
      !/^[a-zA-Z0-9_.-]{1,91}$/.test(task.id) || typeof task.prompt !== 'string' ||
      !task.prompt.trim() || task.prompt.length > 16000 || row.name.length > 100)
    throw Error(row.reason || '请先整理为独立提示词')

  const warning = '只复制名称和提示词，不带入专属角色、技能、会话、定时和审批设置。请核对执行要求后再运行。'
  const confirmed = await ElMessageBox.confirm(warning, '「' + row.name + '」依赖角色或技能', {
    confirmButtonText: '仅复制提示词', cancelButtonText: '取消', type: 'warning',
  }).then(() => true, () => false)
  if (!confirmed || signal?.aborted) return
  return {
    node: { id: 'task-' + task.id, name: row.name, kind: 'prompt', prompt: task.prompt,
      expected: '执行记录.md', acceptance: '完成任务说明并提供可核对的依据' },
    changes: [warning],
  }
}
