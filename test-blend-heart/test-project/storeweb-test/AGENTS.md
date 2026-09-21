# storeweb-test — Agent 导向图

> 商城后管 SPA：商品 CRUD 页面，经 Vite 代理调用 storegoods-test。**系统ID**：`storeweb-test`

## 栈

| 层 | 技术 |
|----|------|
| 语言 / 框架 | Vue 3 · Vite · TypeScript · vue-router 4 · axios |
| 存储 / 中间件 | 无（纯前端） |
| 类型 | 前端 |

## 分层（依赖只向下）

```text
views  →  api (axios)  →  storegoods-test (:8081) via /api proxy
```

## 关联

- **上游调用方**：浏览器（开发者/验收）
- **下游依赖**：`storegoods-test`（REST `/api/brands|categories|products`）
- **graph 边**：`storeweb-test → storegoods-test`

## 约定

- 先读本文件再改代码；路径由 blend-heart `overrides` 解析。
- 跨系统先看 `systems-graph` 对应边。
- API 字段名与 storegoods-test 契约对齐（camelCase：`brandId`、`initialQty`、`quantity`）。

## 命令

```bash
npm install
npm run dev
npm run build
```

## 先看哪里

| 任务 | 打开 |
|------|------|
| HTTP/页面入口 | `src/main.ts` · `src/App.vue` · `src/router/index.ts` |
| 核心业务 | `src/views/ProductList.vue` · `src/views/ProductForm.vue` |
| API 客户端 | `src/api/http.ts` · `src/api/product.ts` |
| 配置 / 端口 | `vite.config.ts`（5173，proxy `/api` → `8081`） |

## 约束

- MUST: 改代码前已读本文件
- MUST NOT: 写死个人盘符路径
- PREFER: 保持对外契约字段名稳定（夹具黄金数据对齐）
- VERIFY: `npm run dev` 后打开列表页；storegoods-test 未启动时错误应可见

## 非标补充（可选）

无。

