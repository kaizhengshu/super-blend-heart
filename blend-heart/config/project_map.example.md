# 子系统映射表

AI 要知道你的项目有哪些子系统、各自路径在哪。**本文件本机私有，勿提交。**

怎么改：

1. 保留需要的子系统行，删掉用不到的  
2. 把「路径」改成你本机真实路径（相对 `blend-heart/` 或绝对路径均可）  
3. 要加子系统：按同样格式加一行  
4. 进仓必读该仓根 `AGENTS.md`（角色 / 技术栈写在那里）；「探索指南」列无则写 `-`，非标再填相对该仓的路径  

调用边与依赖：写在各仓根 `AGENTS.md`（或团队知识库）。约定：[`../standards/dev/biz-repo-agents.md`](../standards/dev/biz-repo-agents.md)。  
模板：`config/project_map.example.md`。

| 系统 | 路径 | 探索指南 |
|------|------|----------|
| mall-admin | ../test-blend-heart/test-project/mall-admin | - |
| mallgoods | ../test-blend-heart/test-project/mallgoods | - |
| mallstock | ../test-blend-heart/test-project/mallstock | - |
