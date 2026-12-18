# 融核研发验证实验室

在独立运行目录复制融核和三个项目，通过真实 BH 系统导入 API 登记商城结算、库存可售和履约运费。**不会读取本机凭据，不会连接真实商城或发布环境，也不会推送 Git。**

## 使用

先准备仓库所支持的 OpenCode **1.18.19** 原生 CLI、Node.js（实验使用 24.24.0）、Git，并按 BH 自身指引准备依赖。Linux x64 可把固定版本安装到独立目录，不修改全局 PATH：

```sh
npm install --prefix ./opencode-v1 --ignore-scripts --save-exact opencode-ai@1.18.19 opencode-linux-x64@1.18.19
./opencode-v1/node_modules/opencode-linux-x64/bin/opencode --version
node blend-heart/engineering-lab/run.mjs --runtime /absolute/isolated-runs --opencode ./opencode-v1/node_modules/opencode-linux-x64/bin/opencode
```

`--preview 3000` 启动本机产品页面并保持到退出。在第二个、独立的输出目录加 `--fault missing-design`，验证缺件会拦在 Matt 的设计阶段，开发不派工。运行摘要、模型夹具日志、原始 BH 工作流实例、产物报告和每个门禁的审核证据都写进新建的独立目录。项目自身及 QA 控制台可在不启动 BH 时单独测试，参见 [平台文档](platform/README.md)。

## 复现商城返工与双审批

在上面的命令末尾追加 `--scenario mall-loop`。同一版商城用例先以旧封顶运行，观察 4 通过、1 失败；流程保持等待人工选返工范围。验收脚本重启 BH 确认状态仍在，通过和 UI 相同的接口只派一次修复，用同一组用例复跑到 5/5。复验通过后归档仍未派工，旧页面版本的审批提交被拒绝，只有用当前版本批准才归档。失败报告只留在节点历史里；归档按标准协议绑定第二次尝试发布的报告摘要。方案审批和归档审批均留下意见。

另在独立输出目录追加 `--scenario mall-loop-limit`，把总轮次限制为 1。预期初验失败后停在「达到上限」，没有修复派工，也没有进入发布审批或归档。两种场景均保留 `engineering-run.json`（结果汇总）及 `bh-run.json`（最终实例）；关键门禁也保存独立快照。场景使用内置本地模型夹具和预置商城补丁，不允许接外部模型；自动提交的审批只验机制，不是人工签字。

## 设计选择

- **Pack 的工作文件不等于交付。** 已声明的键才参与下游接线；命名、类型和来源阶段由模板校验，提示词只补充执行内容。未参与协议的文件可留在题目中，不自动扔给下游。
- **协议清单是唯一依据。** 捕获时绑定生产节点、阶段、尝试与内容摘要。普通报告按该阶段的契约命名，仍可在只读设计权限下提交。Pack 题目文件按精确相对路径采集，最后核对原文件没有被替换或删掉。最终验收完成才对下一节点开放；下游派工锁住实际收到的版本。没有「没找到就取第一份」的兜底。撤回影响未来派工，曾经已使用的版本作为记录保留。
- **保留旧模板。** 新模板显式选择新版协议。设计器不允许新旧交接混填；文档工作台区分全部产出和标准交接，可直接打开来源阶段的原版。
- **企业流程用公开实践校准，不冒充内部制度。** [阿里云云效](https://help.aliyun.com/zh/yunxiao/product-overview/what-is-cloud-effect)的需求、代码评审、流水线、用例管理分层；[公开持续交付实践](https://help.aliyun.com/zh/yunxiao/use-cases/how-to-achieve-continuous-delivery-quickly)的环境与验证关卡。AI 侧参考 [Dify/A2A 命名交付](https://docs.dify.ai/zh/cloud/use-dify/build/new-agent/prepare-external-agents#返回结果)、[ADK 产物版本](https://adk.dev/artifacts/)及 [Mastra 恢复时校验](https://mastra.ai/docs/workflows/suspend-and-resume)；不引入外部调度引擎。

## 范围和限制

真实执行：OpenCode 进程、会话和流式接口；BH 派工、采集、阶段验收、反向缺件阻断、下游版本绑定；独立商城 Git 工作区实际改动及提交；源码审查和规范检查、单测覆盖率、安装包、独立测试服务、HTTP E2E、OpenAPI 发现、健康检查。打包后的相同字节用于部署和测试；测试进程按门禁可重启。

模拟：Agent 回复和设计文档生成使用 localhost 确定性夹具；实验室操作员代做流程按钮验收，不是人工业务发布批准；公司平台是本地 HTTP 接口；商城用合成规则和商品数据。独立 CR 是 AI 复核，不能算人工签字。这里的业务 E2E 是黑盒 HTTP API，不是商城浏览器 UI。

接商用模型属于下一层验证；只允许显式实验室配置。不要把 API 密钥发到聊天。只读阶段要验证真实模型交付时，先用「节点正文」的报告协议，不要解除真实工作区的写入限制。
