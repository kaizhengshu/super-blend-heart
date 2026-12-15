---
name: bh-notification-pool
description: 操作融核消息池，拉取、写入、查看、已读和删除通知。
---

# 融核消息池

所有消息必须通过消息池接口写入，不能直接编辑运行态文件。当前模拟拉取入口：

```powershell
node skills/hourly/bh-notification-pool/scripts/notification-pool.mjs pull-simulated
```

模拟数据覆盖系统管理、研发工作、产品工作、知识研究、运营流程、AI 协作和其他类型，但消息格式只保留两种：普通消息、可执行提示词。真实接口接入时只替换脚本中的 Provider 拉取逻辑。
