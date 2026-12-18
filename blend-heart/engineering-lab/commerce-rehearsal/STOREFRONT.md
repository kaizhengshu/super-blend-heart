# 商品与库存：同一条四层主链

`商城 C 端 → 网关 → 商品基础 / 管理 → 库存`。四层各使用本机回环 HTTP；操作员只访问 C 端入口。商品详情、价格、下单/取消和候选 Trace 都用真实四层边界。「进阶业务验收」集中提供规格、套装、区域配送和合成待付款；试点版本台另提供商品管理与模拟付款，不会使用真实账户、发货或资金。

## 本地启动与重启演练

须支持 `node:sqlite` 的 Node 24。用固定 C 端端口和同一绝对 SQLite 文件，可在重启后保留同一浏览器入口及库存账。

```sh
node blend-heart/engineering-lab/commerce-rehearsal/storefront-chain-cli.mjs --port 43120 --state-file /absolute/bh-storefront.sqlite
node --test blend-heart/engineering-lab/commerce-rehearsal/storefront-{chain,features,recovery}.test.mjs
```

省略 `--state-file` 则是易失模式；不要将重启清空的易失模式当成持久化通过。SQLite 文件保存候选、款项事件模拟、库存及仓配快照；实时 Trace 缓存不作为长期归档，BH 验收会复制可核对的快照与日志。单机一个数据文件/一个进程所有者；不支持多机器共享网络盘或从同一旧备份启动两个写实例。真实生产容灾不在此试点范围。

## 六个需求采用的实现边界

| 项 | 进阶能力 |
|---|---|
| P01 规格上下架 | 可从 250 组合选择到第 250 项；按精确 SKU 看库存，网关/商品层不会把不存在的选择退回默认 SKU。版本化渠道改动及下架失效；仅演练渠道不等于真实多租户身份。 |
| P02 价格确认 | 详情报价随 revision 提交，改价拒绝旧版本且不占库。旧单保留原价，同键核对；没有生产折扣计价或独立报价时效凭据。 |
| P03 库存与恢复 | 多行一次预占，任何一行不满足则整单不落库；真实 SIGKILL 后原键核对原预占，结果不明且无原预占时明确停，不自动重派。未证明生产数据库故障切换。 |
| P04 扣减 | 独立合成 SKU，用模拟订单比较拍下预占、模拟付款后才扣；支付、取消、到期边界和补偿待办留在模拟台。无自动扣款退款。 |
| P05 套装 | 单层 BOM，按组件短板算可售；套装、普通买同一物理组件库存，取消按旧 BOM 恢复。无嵌套、复杂捆绑营销。 |
| P06 区域仓配 | 合成城市和专用区域库存，单仓优先、用户授权才可拆分、ETA 取最慢包，旧承诺失效要求重算、取消只归还原仓。无真实地址、运单或承运商接入。 |

## 浏览器回归

```sh
node blend-heart/engineering-lab/commerce-rehearsal/storefront-browser.mjs --out /absolute/browser-evidence --playwright /absolute/playwright-module-or-adapter
```

可选短 TTL `--reservation-ms 15000`；`--gateway-fault orders-unavailable` 验证网关 503 时库存无变化。正常请求由四层同 Trace 证实；网关直接拒绝只跨 C 端和网关。切换规格、数量或配送城市后，迟到旧报价不允许派工。运行时 BR 不猜单据结果。
