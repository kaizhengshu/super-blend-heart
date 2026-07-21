# 子系统映射表

AI 要知道你的项目有哪些子系统、各自路径在哪。**本文件本机私有，勿提交。**

怎么改：

1. 保留需要的子系统行，删掉用不到的  
2. 把「路径」改成你本机真实路径（相对 `blend-heart/` 或绝对路径均可）  
3. 要加子系统：按同样格式加一行  
4. 进仓必读该仓根 `AGENTS.md`；「探索指南」列无则写 `-`，非标再填相对该仓的路径  

调用边（可共享）：[`systems-graph.md`](./systems-graph.md)。约定：[`../standards/dev/biz-repo-agents.md`](../standards/dev/biz-repo-agents.md)。  
模板：`project_map.example.md`。

| 系统 | 路径 | 角色 | 技术栈 | 探索指南 |
|------|------|------|--------|----------|
| mall-admin | ../test-blend-heart/test-project/mall-admin | 商城后管（商品 CRUD 页面） | Vue3/Vite | - |
| mallgoods | ../test-blend-heart/test-project/mallgoods | 品牌/类目/商品；调库存 | Java/SB3/MyBatis | - |
| mallstock | ../test-blend-heart/test-project/mallstock | 按商品维护库存 | Java/SB3/MyBatis | - |
