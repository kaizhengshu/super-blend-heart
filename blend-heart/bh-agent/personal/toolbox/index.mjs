import { personalError } from '../store.mjs';
import { findTool, getToolbox } from './registry.mjs';
import { queryHandlers } from './queries.mjs';
import { timestamp } from './format.mjs';

export { getToolbox };

/** Fixed local queries only. This is not a command, prompt, or parameter execution endpoint. */
export function executeToolbox(root, id, input = {}, { now = new Date() } = {}) {
  const tool = findTool(id);
  if (!tool) throw personalError('没有这个宝箱工具。', 404);
  if (tool.kind !== 'query') throw personalError('这个工具需要填写表单后提交。', 422);
  if (!input || typeof input !== 'object' || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input)) || Object.keys(input).length) throw personalError('宝箱查询只接收空对象，不接受命令或其他参数。', 400);
  const at = new Date(now);
  if (!Number.isFinite(at.getTime())) throw personalError('快照时间无效。', 400);
  const result = queryHandlers[id](root, at);
  return { toolId: tool.id, title: tool.title, body: `${result.body}\n\n数据快照：${timestamp(at.toISOString())}（北京时间）。`, generatedAt: at.toISOString(), actions: result.actions || [] };
}
