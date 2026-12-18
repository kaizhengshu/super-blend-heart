---
name: bh-workflow
description: 通过本机 BH 控制台选择和发起公司或个人工作流，跟踪节点、审批、重试、查阅交付，或由流程助手起草和校验个人模板。用于用户明确要求工作流编排的任务。
---

# BH 工作流

从 `blend-heart/` 运行 `node skills/global/bh-workflow/scripts/workflow.mjs --help`。下文用 `workflow.mjs` 指代该脚本。默认连接本机 8787 端口，可用 `--url` 或 `BH_CONSOLE_URL` 指定本机控制台。请求与核对文件存入本次任务的本地临时目录，使用 UTF-8 JSON，不提交。

## 选择与发起

1. 用 `catalog` 查目录。按来源、标识、版本和摘要定位。遇到同名、缺项、停用或来源不明，先说明差异。公司模板只能填写本次参数。要改定义时先另存个人副本。
2. 准备请求。只导入用户指定的文件或目录，路径相对请求文件。目录递归读取普通 UTF-8 文本，限单份 256 KiB、合计 2 MiB。预览时会将资料副本送到本机控制台。各项按需填写，主需求可用文字或 `requirement` 文件。

```json
{
  "source": "team",
  "templateId": "05-verify-input",
  "digest": "从目录复制完整摘要",
  "inputs": {
    "requirement": "核对门店盘点需求",
    "instructions": "按仓库分组",
    "systemIds": [],
    "manualApprovals": []
  },
  "files": [
    {"path": "需求.md", "role": "requirement"},
    {"path": "执行要求.md", "role": "instruction"},
    {"path": "参考资料", "role": "reference"}
  ]
}
```

3. 运行 `preview --file request.json --out plan.json`。核对文件保存在输入目录外。向用户展示规范化需求、资料版本、流程步骤、写入系统、窗口和审批方式。允许代批的节点默认使用 AI，发起人可将节点 ID 放入 `manualApprovals` 改为人工。需要绑定系统的写节点可用 `inputs.assignments` 映射节点 ID 至已选系统 ID。
4. 用户确认本次预览后，运行 `launch --file plan.json --confirm <预览返回的 token>`。不要自动串联预览与确认。网络中断先查运行记录，重试复用同一核对文件。内容或模板发生变化则重新预览。拿到 `run.id` 后报告实例号和真实状态。

## 查阅与处理

- `runs` 列出记录。`get --run <实例号>` 获取最新详情。按 `controls.actions`、`controls.nodes[节点ID]` 呈现当前可用操作。遇到人工待办先呈现用户需判断的内容。
- `report --run <实例号>` 查看汇总。`artifact --run <实例号> --digest <摘要>` 打开凭据原文。`material --digest <摘要>` 核对需求或纪要。分清当前、待核实与历史结果，不能用会话空闲或派工成功代替交付。
- 动作文件示例为 `{"runId":"wf-…","revision":3,"type":"retry","nodeId":"api","note":"按会议意见补测"}`。用最新实例版本。用户明确决定后执行 `command --file action.json --confirm retry`，确认值与 `type` 一致。出现版本冲突时重新核对，不能自动换版本重放。
- `approve` 只填用户实际确认的清单项 `checked`。`reject` 填退回意见。可用 `minutesFile` 附一份纪要。`answer`、`resolve`、`reconcile` 的 `note` 分别记录答复、裁定依据、已人工核对停机与副作用的结果。禁止代填人工确认。
- `change` 带 `patch`，`rewind` 不带。先执行 `impact --file action.json` 展示范围，再按用户决定填写 `selected` 重跑清单和 `review` 是否重审。旧报告需核实后 `verify` 或 `retry` 补跑。回退不会逆转已写入的代码。流程级 `immediate` 按 `controls.advance` 固定当次的 `selected` 名单。

## 流程助手

- 起草或修改时用 `proposal --file ask.json --out draft.json`。请求含 `instruction` 和 `template`（新建填 `null`，修改填当前定义）。展示差异、检查和拟稿。拒绝时停止，可将拟稿作为下一次请求的 `template` 继续调整。
- 用 `trial --file draft.json --out checked.json` 隔离校验。手工草稿也可传 `{"template":{...}}`。仅在明确更新已有个人模板时，最初请求另填其原始 `baseDigest`。未填则另存个人模板。
- 展示校验结果、完整定义和保存目标。用户确认后执行 `apply --file checked.json --confirm <trialToken>`。保存不会发起流程。过期、未通过或不支持时说明原因，先重新校验，不能删去步骤强行通过。
