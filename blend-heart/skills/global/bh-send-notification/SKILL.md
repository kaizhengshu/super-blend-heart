---
name: bh-send-notification
description: 向融核本地消息中心主动发送普通通知；用于用户要求发消息，或定时任务约定的成功、失败和结果通知。
---

# 发送本地通知

通过控制台消息 API 写入，用户在消息中心和顶部未读铃铛查看。控制台须运行；连接失败时报告失败，不直接编辑消息存储。

1. 根据真实执行结果准备 UTF-8 JSON 文件，放在任务指定的临时/交付目录。成功通知须先确认业务步骤成功。
2. 从 `blend-heart/` 根目录执行（其他工作目录使用此脚本的绝对路径）：

```cmd
node skills/global/bh-send-notification/scripts/send-notification.mjs --file <消息文件.json>
```

3. 仅当退出码为 0 且返回 `ok: true` 和消息 `id` 时，报告通知成功；`deduped: true` 表示同一事件已发送。保留消息 ID 作为结果证据。

消息文件示例（替换占位内容和实际执行编号）：

```json
{
  "title": "执行历史归档完成",
  "content": "归档执行历史 12 条，已读消息 3 条，观测事件 0 条。",
  "type": "system-maintenance",
  "level": "success",
  "source": { "kind": "batch", "id": "任务ID" },
  "dedupeKey": "任务ID:实际执行编号:success",
  "metadata": { "jobId": "任务ID", "runId": "实际执行编号" }
}
```

`title`、`content` 必填；`level` 可选 `info`（默认）、`success`、`warning`、`error`。工作类型省略时为 `other`。同一执行重试使用相同 `dedupeKey`，不同执行使用不同编号；普通人工消息也可使用稳定事件 ID。

此入口只发送普通通知，`metadata` 用于结果关联，不接受 `metadata.prompt`。默认连接 `http://127.0.0.1:8787`，本机控制台端口不同可传 `--url http://127.0.0.1:<端口>` 或设置 `BH_CONSOLE_URL`。请求超时后若需重试，复用原去重键。
