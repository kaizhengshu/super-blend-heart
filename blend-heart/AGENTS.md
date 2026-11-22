# blend-heart 业务开发底座规则

> 版本关系与环境渠道（主线本仓 ↔ 公司内网版、邮件附件流转、交付包格式）见根 [`AGENTS.md`](../AGENTS.md) §0，动手前先读。

## MUST DO

- 业务系统位置(系统仓库)`~\.config\blend-heart\project_map.md`，包含系统ID和本机路径等系统信息，任务按需读取。
- 跨项目读取和修改前，先读目标业务系统根目录的 `AGENTS.md`。
- Pack产物存储地址以各pack的pack.yaml的output为准，原则上只应该在super-blend-heart\design-docs\。

## MUST NOT

- 未经用户明确要求，不得执行 `git push`。
- 电脑无PowerShell执行权限，如需调用使用其他方式替代。
