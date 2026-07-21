# 测试夹具三系统重做设计（Approach A）

> 日期：2026-07-20  
> 状态：已落地（2026-07-20 自主实现）  
> 目的：替换 `test-blend-heart/test-project` 旧 8 仓，做成可从前端到 MySQL 跑通的最小商城夹具，供 blend-heart 模拟验收。

## 1. 目标与非目标

**目标**

- 仅保留 **3 个系统**：后管页面、商品服务、库存服务。  
- 首期功能：**商品增删改查**；保存/变更商品时由商品服务调用库存服务维护库存。  
- 调用链：**mall-admin → mallgoods → mallstock → MySQL**。  
- 持久化：**MySQL + MyBatis**；无则用 Docker 安装。  
- 验收：页面可操作列表/新建/编辑/删除，刷新后数据仍在；库存表有对应记录。

**非目标（首期不做）**

- 独立 `mall-admin-api` BFF、Dubbo、Redis、RocketMQ、PDP/C 端。  
- 完整产线多模块拆分（biz/dal/facade…）；夹具用**可跑的单模块/薄模块**即可，结构可参考产线但不复刻全树。  
- 复杂权限、促销、订单。

## 2. 系统边界

| 系统 ID | 目录（相对 test-project） | 技术 | 端口 | 职责 |
|---------|---------------------------|------|------|------|
| `mall-admin` | `mall-admin/` | Vue 3 + Vite + TS | **5173** | 后管页面：商品 CRUD；经代理调 mallgoods |
| `mallgoods` | `mallgoods/` | Java 17 · Spring Boot 3.2 · MyBatis | **8081** | 品牌/类目（种子）+ 商品 CRUD；写商品时调 mallstock |
| `mallstock` | `mallstock/` | Java 17 · Spring Boot 3.2 · MyBatis | **8082** | 按 `productId` 维护库存数量 |

**删除：** 现有 `mall-mobile-web`、`mall-detail-query`、`mall-item`、`mall-meta`、`mall-inventory`、`mall-price`、`mall-admin-web`、`mall-admin-api` 整仓。

## 3. 调用与数据

```text
浏览器
  → mall-admin (:5173)  /api/* 代理
    → mallgoods (:8081)  REST
      → mallstock (:8082) REST（创建/改库存）
        → MySQL (:3306)
             ├── mall_goods（brand / category / product）
             └── mall_stock（stock）
```

**商品保存时序（新建）**

1. 后管提交商品表单 → `POST /api/products` → mallgoods。  
2. mallgoods 写 `product` 表。  
3. mallgoods `POST mallstock /api/stocks`（productId + qty，默认 0 或表单数量）。  
4. 任一步失败：返回错误（首期可不做分布式事务；删除商品时尽力删库存）。

**表（最小）**

- `brand(id, name)` · `category(id, name)` · 种子各若干条。  
- `product(id, name, brand_id, category_id, price, status, created_at, updated_at)`  
- `stock(id, product_id UNIQUE, quantity, updated_at)`

## 4. API 草表（首期）

**mallgoods**

| Method | Path | 说明 |
|--------|------|------|
| GET | `/api/brands` | 列表（下拉） |
| GET | `/api/categories` | 列表（下拉） |
| GET | `/api/products` | 分页或全量列表（含库存快照可选） |
| GET | `/api/products/{id}` | 详情（可附带 stock qty） |
| POST | `/api/products` | 创建（body 可含 initialQty） |
| PUT | `/api/products/{id}` | 更新 |
| DELETE | `/api/products/{id}` | 删除并通知 mallstock |

**mallstock**

| Method | Path | 说明 |
|--------|------|------|
| GET | `/api/stocks/{productId}` | 查库存 |
| PUT | `/api/stocks/{productId}` | 设置数量（upsert） |
| POST | `/api/stocks` | 创建 |
| DELETE | `/api/stocks/{productId}` | 删除 |

## 5. 基础设施

- `infra/docker-compose.yml` **只保留 MySQL 8**（去掉 Redis/RocketMQ 依赖）。  
- 库：`mall_goods`、`mall_stock`（或同实例两 schema）；账号 `mall`/`mall`。  
- SQL：各服务 `resources/schema.sql` + `data.sql`（或统一 `infra/sql/`）。  
- 一键说明：`test-project/README.md`（起 MySQL → 两后端 → 前端）。

## 6. 底座登记同步

- `config/systems-graph.md`：仅 `mall-admin → mallgoods → mallstock`。  
- `config/project_map.example.md` + 本机 `project_map.md`：三行。  
- `test-blend-heart` 文档 / `map-wire` / 依赖旧 8 仓的 scenario：**改为三系统**或标废弃。  
- 每仓根 `AGENTS.md`（按 `biz-agents-template`）。

## 7. 验收标准（Done）

1. `docker compose up -d` MySQL healthy。  
2. `mallgoods`、`mallstock`、`mall-admin` 可启动。  
3. 浏览器打开后管：可列出商品；新建一条；编辑；删除；刷新后一致。  
4. MySQL 中 `product` 与 `stock` 行对应。  
5. blend-heart 地图/图与夹具目录一致；doctor / map-wire 不因旧仓失败。

## 8. 实现顺序（确认后执行）

1. 写实现计划 → 删旧仓 → 建三仓骨架 + SQL + compose。  
2. 实现 mallstock → mallgoods（含调用）→ mall-admin 页面。  
3. 更新地图/图/文档 → 端到端手测 → 修到通。
