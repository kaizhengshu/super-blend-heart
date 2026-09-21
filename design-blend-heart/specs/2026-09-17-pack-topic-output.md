# Pack 文档产物按题目录生成

状态：已实现，完成确定性测试和 OpenCode 真实模型文件验证。

## 契约

注册表及其 manifest 的 output 是 Pack 产物根，按 blend-heart 根解析；当前 task-topic.md 所在的题目录是本次文档产物根。两者由运行时验证，绝对路径只进入会话上下文，不写入可分发配置。沿用已有 topic 契约，不增加第二份路径真源。

Pack 的规格、计划、调研、报告等任务交付文档位于题目录内，可保留 specs/plans/reports 等相对布局。第三方技能指定的 docs/superpowers、自定义目录或绝对 output_folder 是原生输出根；执行时以本题产物根替换，保留其下文件名与子目录。不改 vendor，不按扩展名拦截编辑；业务代码、测试、配置和业务仓原有文档仍在其项目内修改。

## 注入链

新增 bh-topic-output-lib.js，复用 loadPackOutputs、parseFrontmatterFile，验证题契约与注册目录一致。sessionID 只读取该会话的 topic_rel，禁止回退全局交接、最新题或默认 Pack；缺绑定不注入其他会话路径。契约无效返回明确上下文错误，要求修复绑定后生成文档。

2026-09-20 修订：人工/续跑通过 bh-pack-skills 的 experimental.chat.system.transform，将精简的目录上下文追加到 output.system，用户消息保持原样。每次请求仍校验题绑定与注册 output，暂不缓存路径，避免配置变化后使用旧目录；替换已有目录块并与跑批 system 去重，保留其他系统提示。没有 sessionID 的宿主请求保持原 system。子会话沿 SDK parentID 查找父会话题绑定，最多八层并检测循环，不借用全局交接。使用专用 system Hook，不依赖 chat.params input.system。

最终系统上下文模板（占位符由运行时替换，不写共享文件）：

```text
[bh-topic-output]
topic_output: <本题绝对目录>
本题 Pack 交付文档必须写入上述绝对目录。替换 Pack/技能的原生文档输出根（含 docs/superpowers、自定义目录、绝对 output_folder），保留文件名和 specs/plans/reports 等相对子目录；流程与内容仍遵循 Pack。
调用生成工具时，将 output_dir/output/output_folder 等输出参数设为此目录，并传给子任务。
业务代码、测试、配置和项目已有 README/接口文档仍在目标项目原位修改，不按 .md 扩展名归为本题产物。
[/bh-topic-output]
```

目录参数仍由模型按上述规则传给工具，运行时不强制重写工具参数，不拦截文件写入。

跑批官方 system 字段使用同一格式化函数；workflow prompt 也声明 topicDir，确保首次启动一致。静态 system-nudge 只描述目录契约，不动态写盘。

这是一项输出上下文协议，不是文件系统沙箱。任意 shell 脚本可能忽略参数，不能通过提示词保证恶意或不配合的 Pack；脚本需要传入 output 参数或使用题目录作为文档工作目录。验证必须分别报告确定性测试与实际模型行为，不将提示词断言当作端到端成功。

## 兼容与历史数据

保留 native_hint 和控制台读取历史旁路产物的兼容，不删改旧文件、不自动迁移猜测归属。新目录上下文只影响新生成文档。变量目录场景使用通用合成 Pack，不依赖已删除的 Pack。

### 错放产物的记录与展示（2026-09-20 复验修订）

正常交付仍以题目录为根，允许保留原生子目录。发生错放时不搬迁、不阻断代码开发：`native_hint` 写入统一绝对路径，历史相对路径仅在读取/更新入口解析一次。合并更新不再截断到 24 条而丢失历史路标。

文件树与预览共用本题产物索引：题目录扫描 + `native_hint` 明确登记的实际文件。题根固定，外置产物用稳定文件标识访问，并返回真实绝对路径、错放标记；不能把访问根扩大到公共父目录。历史 Pack 根相对链接继续按精确索引兼容。未登记的外部文件、其他题目录、运行时/凭据文件和符号链接越界不可通过任意路径请求读取；外部目录 hint 不递归扩大授权。明确登记的普通文档和 `.state.json` 等状态文件允许展示，缺失路径显示缺失状态。

兼容已有 Pack output 内的目录 hint，按相同过滤规则展开；Pack output 外的目录 hint 不展开，只接受明确文件。

2026-09-20 扩展复验后优化：祖先目录校验仅在一次索引构建内复用，跨请求重新读取文件系统与账本；新增其他题标记、撤销 hint、删除/恢复文件必须立即生效。重复收录的文件先去重，再进行检查。前端仅为重名的题外产物补充最短可区分父目录，完整绝对路径仍保留在提示和预览中。

生成器/shell 的旁路输出仍须通过进度技能登记实际文件；不把所有业务仓写入误当文档产出。系统输出上下文与会话隔离保持现有实现；此次收敛的是路径规范化、产出树与预览的重复推导。

## 验收

覆盖 v1/v2 注册、中文空格路径、自定义相对/绝对 output、普通/固定目录/变量目录 Pack、两个并发会话、无题和失效绑定、重复注入和续跑、业务代码与 README 原位修改。测试需在独立临时根创建真实契约，避免改变用户真实路由状态。实际模型生成文档后检查文件内容、实际位置和原生错误目录未出现；不能运行时记录阻塞。

## OpenCode 调研与真实验证结论

2026-09-20 系统提示迁移复验：15 项确定性测试通过；OpenCode 1.18.19 / deepseek-v4-flash 直接加载生产插件，六类隔离 Pack 全部落盘通过（夹具标识 bh-output-live-NEiBGq），生成器续跑保留原文并更新同一报告。另以 bh-output-live-gJXXTo 的 hooks.jsonl 记录系统 Hook 输出，确认目录块进入 system。业务代码与 README 原位修改、原生错误路径无文件。体检 49 项、batch-topic 测试与 Vite 构建通过，控制台及宿主已重启。

迁移中发现并修复：宿主保留 system 数组引用，必须用 splice 原位更新；替换 output.system 属性会导致提示未进入请求。已加入数组引用保持断言。六类夹具共用技能挂载时普通场景误选生成器 skill，普通场景现关闭 skill/fixture_generate 工具，生成器场景保留真实 skill 调用。此前两次失败记录不计为通过。下列 messages.transform 调研是 2026-09-17 历史结论，当前入口已改为 system.transform。

- 运行宿主为 OpenCode 1.18.19，模型为 deepseek-v4-flash。实测 messages.transform 收到空 input，sessionID 可从最新 user 的 info.sessionID 取得；与本地插件 SDK 的 Hooks 类型定义一致。
- 宿主缓存已加载的插件模块。首次旧进程实验仍把报告写到原生根；隔离跟踪确认旧模块没有新 hook。刷新宿主后，直接加载生产 bh-pack-skills.js 的实验通过。重载页面不能代替刷新插件进程。
- 实际读取六类测试落盘文件并复核注册 output、task-topic、topic-progress。最后验收的模拟 Agent 禁用 bash/task，实际工具记录无 bash；不依赖 PowerShell。

| 特殊 Pack 场景 | 实际结果 |
| --- | --- |
| 原生输出当前目录，注册到自定义 deliveries | 报告在注册根下本题目录 |
| 原生 docs/superpowers/specs，注册根含中文空格 | 保留 specs 子目录，根改为本题目录 |
| 原生自定义目录/planning-artifacts，注册绝对 output，跑批 system | 报告在本题 planning-artifacts |
| 原生绝对输出目录 | reports 子目录正确挂到注册根下本题 |
| 子会话没有直接题绑定 | 通过 SDK parentID 找父会话题，文档归父题 |
| 真实 SKILL.md 指定 native-generated，要求调用生成工具 | 实际 skill + fixture_generate 调用通过，output_dir 为本题目录 |
| 特殊 Pack 续跑，不再次提供路径 | 生成工具更新原报告，保留原内容并追加标记 |

所有场景同时检查业务 index.js 与已有 README 原位修改，原生文档错误位置没有副本。测试是隔离注册的合成 Pack，覆盖目录约定类型；不是对所有第三方 Pack 工作流做完整功能验收。

## 可复跑验证

在 blend-heart 下使用 Node（cmd 环境）：

- `node verification/scripts/test-topic-output.mjs`：15 项通过，含 v1/v2、双会话隔离、幂等续跑、错误绑定、父会话循环与系统提示去重。
- `node verification/scripts/live-topic-output.mjs`：创建隔离注册表、特殊 Pack、业务文件和真实模型会话；默认直接加载生产插件。`--special` 只跑技能与生成工具场景；`--trace` 用于诊断钩子载荷，不作为生产直接加载验收的替代。
- `node verification/scripts/continue-topic-output-live.mjs <fixture>`：对特殊 Pack 原会话续跑。
- `node verification/scripts/audit-topic-output-live.mjs <fixture...>`：重新读取实际文件、契约、注册目录与工具记录，六类场景通过。
- `node verification/scripts/test-batch-topic-lib.mjs`：通过；`node tools/bh-doctor/index.mjs`：49 项通过。
- Vite 构建通过；控制台及 OpenCode 已重启，健康状态 ready、实连模式、模型探测通过。
- `test-blend-heart/node run.mjs`：三个旧 smoke 用例失败，原因为缺少 mall-* 业务夹具及其 project_map 项；该入口与现存 store*-test 夹具不一致，本次未修改或伪造这些夹具。

初次新增技能夹具在初始化时超时（未产生模型结果），改用生产 batch runtime-load 装载交接后通过；初始化失败不计入有效通过场景。历史产物保留原位置，本次不做迁移。
