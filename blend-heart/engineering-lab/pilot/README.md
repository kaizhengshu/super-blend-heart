# 融核企业试点：一条四层链，多个真实业务需求
此为**可复跑的隔离试点**，不是生产部署或六套业务全量实现。四个共享项目实际导入 BH：`storefront`（C 端）、`gateway`（网关）、`catalog`（商品基础/管理）、`inventory`（库存）。六条工作流基于公开行业实践，复用这四个登记项目；付款、财务、逆向、跨境等补充行为由隔离 HTTP 用例验证，不把真实外部系统挂到主链。

## 启动与验收

需要 Node 24、已安装的 OpenCode v1 可执行文件。要用界面，请先在 `blend-heart/bh-web` 运行 `npm ci && npm run build`。从仓库根目录执行：

```sh
node blend-heart/engineering-lab/pilot/run.mjs --runtime /your/safe/local/pilot-runs --opencode /path/to/opencode --web
```

- 自动验收六条流程，在每个运行目录保留审批证据、交付索引、源码包、Trace、覆盖率等。审批由隔离验收脚本模拟；上线仅执行新副本的启动和健康检查。默认不需要商业 API 密钥。
- `--case coupon-quote` 单跑优惠场景，包含第一轮真实旧版本失败、自动返工和第二次部署复验。`--fixed` 关闭动态附件，只验证固定交接。
- `--case multi-warehouse --p06-workers` 将可达性与拆仓承诺两个独立进程放进 P06 的隔离端到端验收节点。两者使用冻结包中的同版本源码；复核发现注入的错误承诺时只重跑拆仓。验收页面在本轮证据上显示运行次数，仍需验收通过和保留原有的人工放行。其他案例和未传开关的运行保持原行为。
- `--prepare --web` 仅准备模板和工作台，不替操作员签字。终端给出的工作目录内打开 `local-access.json` 的 BH 和版本台入口。模板启动时选择对应需求；每次到“人工部署”先在版本台部署，再回 BH 核对与确认。已部署的候选可从版本台打开实际 C 端商品页和商品管理页（改价走网关、商品系统）。版本台是回环服务，相关入口包含本次操作凭据，不要转发。
- 版本台区分「处理中」「结果待核实」「已部署」。如果部署已登记、控制器重启却没有原受理回执，只能核对原请求；页面、旧表单和控制器都不允许把它当成未派工直接再发。若找到受理回执，仍用原制品恢复测试环境。该规则只描述本试点，未连接公司发布平台。
- `--hold` 在自动验收后保持页面可访问，Ctrl+C 退出。多个试跑都保存在不同目录，不清除前一轮。Windows 参数提供绝对目录与实际 `opencode.exe`；本版记录只证明 Linux 云隔离运行成功，未认证 Windows。
- 用户下载验收包时仅交付公开源码和脱敏证据；不包括模型 home、会话配置、进程令牌、真实公司数据。
- 完整六例结束后，可以**不启动任何服务**离线核对原运行目录：`node blend-heart/engineering-lab/pilot/verify-archive.mjs <运行目录> dynamic`；用 `--fixed` 跑的那批在核对时传 `fixed`。工具重新计算源码包、每份接收文件、CI/部署/QA/放行正文的摘要，检查 B 的文件与 A 发布、部署原意图与受理、QA Trace 与最后放行都来自这一版；还会回读按源码版本保存的 CI 原始输出，核对通过数、失败/跳过数及三项覆盖率。输出不含地址、运行标识或凭据。只用于本试点生成的可信归档；不能证明有正式人员签署或生产放行，也不是归档的防篡改签名。

- 可用 `node blend-heart/engineering-lab/pilot/report-archive.mjs <运行目录> dynamic` 重新验包并在标准输出生成脱敏中文 Markdown；固定交接改用 `fixed`。损坏或模式错误退出非零且 stdout 为空。先保存到临时文件，命令成功后再发布或替换已有汇报；同一份冻结源码的 CI 不重复计数。

## 节点和证据

```mermaid
flowchart LR
PRS[产品 PRD] --> DISC[范围与验收讨论]
DISC --> DES[Matt Pack 详细设计]
DES --> HUM[评审稿: 产品 / 研发 / 测试]
DES --> TECH[机器契约 + 按需附件]
HUM --> ACK[B 核对实际版本]
TECH --> ACK
ACK --> DEV[候选源码]
DEV --> CI[独立检查与 CI]
CI --> STG[版本台部署与人工确认]
STG --> QA[端到端和同 Trace 日志]
QA -->|失败且未达上限| DEV
QA -->|通过| SIGN[QA 与上线门禁]
SIGN --> REL[模拟上线并重新验证]
REL --> AR[代码、文档与证据归档]
```

评审稿始终留在 A 看，不转给模型节点。技术方案固定必交，动态附件受模板事先约束，案例夹具会按实际需要分别传 3、1、2 份。B 的签收具有版本号及内容摘要。回滚设计需要分别证明部署回退与库存/资金等状态补偿；本试点没有执行真实生产回滚。

## 方法与 Pack / Skill

实际运行使用已登记的 Matt Pack、提示词、程序节点及人工节点；新增两项小 Skill：`bh-dual-design`（人机产物双轨）和 `bh-handoff-verify`（签收核对），B 另配置 Superpowers 的完成前验证。夹具模拟模型输出，**没有用模型工具自动改写业务代码，也不证明夹具实际执行了每个 Skill 的工具**。
- [GitHub Spec Kit](https://github.github.io/spec-kit/) 用于需求→计划→分解及验收骨架；[BMad Plan the Work](https://docs.bmad-method.org/plan/plan-the-work/) 用于 PRD、架构、故事拆分。不要让两种规划框架在同一节点重复生成全文。
- BH 已有 Pstack、Superpowers、QA E2E Pack。实际业务开发可把 B 后的候选实现节点替换为 Pstack 或 TDD 技能；代码冻结、CI 和 QA 独立保留，不能用实现模型的结论放行。
- [Medusa 固定版本](https://github.com/medusajs/medusa/tree/8966ff0b1a28dc807c84e8d8b532e21445803e4b) 用作大型电商源码参考，约 78.6 万非空源码物理行（排除常见依赖/生成/测试目录，含注释）；[Dify 固定版本](https://github.com/langgenius/dify/tree/84722f29fa6495b1ae50fc05be1f8a9782b51837) 用于参考工作流工程组织。两者都不当作单个 10 万行 Skill。没有安装未经审核的大型包；[Agent Skills 官方规范](https://agentskills.io/specification#progressive-disclosure) 倾向简短入口加按需引用。

## 本轮总计划与进阶验收

先读 [总计划与实证台账](MASTER-PLAN.md)。同一套四层应用增加了 SKU、按价格版本二次确认、SQLite 进程重启恢复、两类合成库存扣减、共享组件套装、区域仓布置；在部署候选的商城首页打开 **进阶业务验收**。版本台可修改测试价及注入明确的合成付款事件。

进阶四层检查在旗舰测试闸门前运行同一冻结候选的隔离数据实例，并在模拟上线时重新启动同包抽检。CI 是实际从冻结源码快照解包后执行，不用开发目录的旧绿灯替代本轮。只允许固定的本地可信解包来源，不将 Node 导入当作运行不可信代码的沙箱。
