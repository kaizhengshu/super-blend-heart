# storeweb-test

商城后管前端（Vue 3 + Vite + TypeScript）。系统 ID：`storeweb-test`。

通过 Vite 开发代理将 `/api` 转发到 **storegoods-test**（`http://127.0.0.1:8081`），提供商品列表、新建、编辑、删除。

## 前置

1. MySQL 已按夹具 `infra` 启动  
2. `storestock-test`（:8082）与 `storegoods-test`（:8081）已启动  

## 启动

```bash
npm install
npm run dev
```

浏览器打开 [http://127.0.0.1:5173](http://127.0.0.1:5173)。

## 脚本

| 命令 | 说明 |
|------|------|
| `npm run dev` | 开发服务器（端口 5173） |
| `npm run build` | 类型检查 + 生产构建 |
| `npm run preview` | 预览构建产物 |

## 路由

| 路径 | 页面 |
|------|------|
| `/` | 商品列表 |
| `/products/new` | 新建商品 |
| `/products/:id/edit` | 编辑商品 |

## 代理

`vite.config.ts`：`/api` → `http://127.0.0.1:8081`

