/** Encode dynamic text before Markdown tokenization, including auto-link punctuation. */
export function markdownText(value, limit = 180) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit)
    .replace(/[&<>"'\\`*_[\]{}()#+.!|~:=/@-]/g, char => `&#${char.codePointAt(0)};`);
}
export const timestamp = value => {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '时间未记录';
  return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(time));
};
const statuses = Object.freeze({ running: '执行中', pending: '等待', completed: '已完成', success: '已完成', verified: '已验收', failed: '失败', error: '失败', needs_user: '需要你处理', pending_supervisor: '等待监看', stopped: '已停止', blocked: '受阻', incomplete: '未完成' });
export const statusText = value => statuses[value] || markdownText(value || '未记录');
export const runTime = run => Number.isFinite(Date.parse(run.finishedAt)) ? run.finishedAt : run.startedAt;
export const newestFirst = field => (a, b) => (Date.parse(field(b)) || 0) - (Date.parse(field(a)) || 0);
export const runPath = run => typeof run.id === 'string' && /^[\w-]+$/.test(run.id) ? `/batch/runs/${encodeURIComponent(run.id)}` : null;
export const limitedNote = (count, shown) => count > shown ? `（共 ${count} 条，此处展示最近 ${shown} 条）` : `（${count} 条）`;
