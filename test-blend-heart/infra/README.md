# infra

夹具 MySQL。

## Docker（若已装 Docker）

```bash
docker compose up -d
```

会执行 `sql/init.sql` 建库 `mall_goods` / `mall_stock`，用户 `mall`/`mall`。

## 本机已装 MySQL Server

也可用本仓旁挂数据目录（开发机已用）：

- 配置：`../../tools/my.ini`
- 启动：`mysqld --defaults-file=...\tools\my.ini`
- 初始化 SQL：`sql/init.sql`
