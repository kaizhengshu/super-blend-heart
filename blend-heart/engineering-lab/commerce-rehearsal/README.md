# 企业电商多系统：隔离业务演练

这六套业务验证用的是合成交易及规则，不使用真实客户、订单、款项、渠道或供应链凭据。系统均启动在本地回环随机端口。真实的是跨 HTTP 服务调用、响应断言、共享 Trace、固定种子、验收判定和持久化证据。不是对生产商城的测试，不发起真实退款、结算、报关、物流或支付。

| 场景 | 跨系统操作 | 失败或边界检查 |
| --- | --- | --- |
| 大促抢库存 | 库存原子预占 → 仓库按预占记录拣货 | 两个请求竞争，库存只够一个 |
| 优惠报价 | 商城计价 → 订单按结果确认 | 过期券拒绝；旧封顶版本可复现红灯 |
| 多仓分单 | 订单 → 库存配额 → 分箱 → 两地运费 | 库存不足拒绝，不产生部分分配 |
| 退货退款 | 合成订单 → 仓库验收 → 模拟账本 | 已使用商品退货拒绝；重复请求仅一笔模拟账目 |
| 商家结算 | 订单汇总 → 模拟账本计费 → 商家对账 | 手续费、退款与运费拆项，整数分自校核 |
| 跨境履约 | 合成出口订单 → 模拟单证核验 → 承运报价 | 单证不齐不能请求有效的跨境运费 |

```sh
node blend-heart/engineering-lab/commerce-rehearsal/run.mjs --out /absolute/rehearsal --probe-legacy
node --test blend-heart/engineering-lab/commerce-rehearsal/rehearsal.test.mjs
```

以新的输出目录重跑：`seeds.json` 固定此次期望，`commerce-summary.json/.md` 分别用于机读和验收阅读，`traces/<traceId>.json` 记录每一步真实 HTTP 请求/响应、摘要、状态、耗时与断言。证据摘要用于核对完整性，不是防篡改签名。已有证据可从同一目录重新读取；业务计算是测试跑次级内存隔离，不是生产持久账本，也不对跨进程业务调用承诺恰好一次。

## 本地接口

入口：`startCommercePlatform({evidenceDir,enableLegacyCoupon:false}) → {url,token,close}`。所有外部路由需 Bearer 令牌。令牌只给本地集成方，不进证据。

- `GET /v1/scenarios` 查看六个场景与系统范围。
- `POST /v1/scenarios/:id/run` 按不可变种子运行，无自定义正文。
- `GET /v1/traces/:traceId` 取精确 Trace 证据；报告请求响应可散列对照。
- 仅启动时主动允许 `enableLegacyCoupon` 后，`coupon-quote/run?variant=coupon-cap-legacy` 才能演练旧封顶 1000 分；正常候选按 1500 分核验。业务断言失败依旧 HTTP 200 返回证据，但 `status` 是 `failed`，流程调用方不得当作验收通过。
