# 融核研发实验室：业务项目与验证平台

三个可独立导入的 Node.js 项目：

| 项目 | 接口 | 需求 |
| --- | --- | --- |
| `mall` 商城结算 | POST `/api/checkout/quote` | 优惠券门槛、折扣上限、过期、精确到分、数量规则 |
| `inventory` 库存可售 | POST `/api/inventory/availability` | 已预留库存不可二次分配、可售边界 |
| `fulfillment` 履约运费 | POST `/api/fulfillment/rate` | 首公斤基础价与超重进位 |

每个项目可通过 `node server.mjs` 单独启动，发布地址以标准输出为准。只绑定回环网络，不写业务数据库、不接真实商城或生产凭据。Node.js 24。以下命令从仓库根目录执行（将绝对路径替换为一个本次运行独享的可写目录）：

```sh
node blend-heart/engineering-lab/platform/verify.mjs --project mall --out /absolute/lab-evidence
node --test blend-heart/engineering-lab/platform/qa.test.mjs blend-heart/engineering-lab/platform/verify.test.mjs
```

- 编排调用可加 `--gate` 逐门验证：`requirements → design → development → review → ci → package → deploy → e2e → health`。可加 `--source` 指向隔离环境中导入 BH 的实际项目。所有门禁使用同一个证据目录，返工应开新的证据目录，不覆盖已验收的跑次。
- 输出人读 Markdown 和机器读 JSON；单门禁失败仍落对应失败报告，以非零状态退出。`all` 生成 `verification.json/.md`。
- 包含项目源代码与单元测试的摘要贯穿证据。打包后，后续各门禁只能使用该次打包通过留下的归档；校对归档摘要，解包后逐个比对文件摘要。分开运行的门禁会启动同一摘要的测试环境进程，结束后停止，部署目录和报告仍保留。不会为健康检查或 E2E 临时重打包。
- 用例平台和待测应用是两个不同的 HTTP 服务。QA 用例预期在 `cases/` 定义，部署应用不携带它们。用例平台在一轮执行前支持按已发现的响应契约新增用例；只允许一次提交每个结果。运行时实际读取部署后的 OpenAPI、通过 HTTP 执行用例，再把真实响应发给 QA 平台判定。该报告是 API 黑盒端到端，不冒充浏览器 UI 自动化。
- 本项目的 `review` 门禁报告只代表程序级语法与源码空白规范检查，不是独立业务 CR。单元测试覆盖率针对领域模块，不等于全服务端到端覆盖率。
