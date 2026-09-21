#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeMessage, getUnreadCount } from '../../../.opencode/lib/bh-notification-pool-lib.js';
import { loadWorkTypes } from '../../../.opencode/lib/bh-work-types-lib.js';
import { loadControlService } from '../../../.opencode/lib/bh-control-service-lib.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
async function main() {
  const { client, um } = await loadControlService(root);
  const list = await client.list({ um, limit: 200 });
  const allowedTypes = new Set(loadWorkTypes(root).map(item => item.id));
  let created = 0, deduped = 0;
  for (const item of list.messages) {
    if (item.id == null) throw new Error('上游通知缺少稳定 id，拒绝写入');
    const executable = item.messageKind === 'executable-prompt';
    const content = item.content || (executable ? '请查看平台通知并确认执行内容。' : '（未填写内容）');
    const result = writeMessage(root, {
      id: item.id, source: { kind: 'service-center', id: 'noticeMessage' },
      title: item.title || (executable ? '自定义可执行提示' : '自定义通知'), content,
      type: allowedTypes.has(item.type) ? item.type : 'other',
      level: item.level || 'info', priority: item.priority,
      metadata: { platformMessageId: item.id, platformCreatedAt: item.createTime, um,
        ...(executable ? { prompt: content, execution: { state: 'pending' } } : {}),
      },
    });
    if (!result.ok) throw new Error('通知 ' + item.id + ' 写入失败：' + result.error);
    if (result.created) created++;
    if (result.deduped) deduped++;
  }
  // 公司契约不支持 ACK，查询不更改平台状态。
  console.log(JSON.stringify({ ok: true, um, pulled: list.messages.length, total: list.total, truncated: list.total > list.messages.length, created, deduped, unread: getUnreadCount(root) }, null, 2));
}
main().catch(error => { console.error(error?.message || String(error)); process.exitCode = 1; });
