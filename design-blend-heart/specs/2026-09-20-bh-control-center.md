# BH 控制中心

依据用户提供的服务中心接口截图实现。隐藏入口为侧栏 blend-heart 英文标识 1.2 秒内连续点击三次；路由 `/bh-control-center`，不加入导航。隐藏入口不是权限校验，正式服务负责认证授权。

## 交互与契约

- 推送记录：POST `/yqbMcp/blendHeartLogPage`，JSON 为可选 `um/startTime/endTime/page/limit`；默认第 1 页、10 条，最大 100。时间原样传 `yyyy-MM-dd HH:mm:ss`。读取 `data.total/pageNum/pageSize/pages/records`。记录只有 `um/behavior/createTime`；behavior 是 JSON 字符串，不假定所有记录均为日报，详情可查看格式化 JSON 或原文。
- 通知池：GET `/yqbMcp/noticeMessage/list`，查询 `limit/um`；status 仅预留，不传入或展示。默认 200，最多 200，不提供服务端分页。UM 留空只查全局，指定 UM 返回全局加该用户消息。界面如实显示已加载/总数和截断提示，不展示接口未返回的收件人。查询不改变状态，不调用 ACK。
- 新增：POST `/yqbMcp/noticeMessage/add`，字段 `title/content/messageKind/type/priority/level/um`。UM 空为全局；可选字段允许省略并沿用服务默认值。默认普通通知，业务类型 system-maintenance；可执行通知默认优先级 2、warning，否则 1、info。全局/定向范围明确展示，可执行消息内容供用户后续确认执行。
- 删除：POST `/yqbMcp/noticeMessage/delete`，JSON `{id}`。弹窗确认，deleted=false 显示“消息不存在或已删除”，随后重新查询。只删除平台池记录，不撤回本地消息。
- 所有响应采用 `{code:"000000",message,data}`，同时处理 HTTP 错误、业务错误、超时、格式异常。新增不自动重试，避免重复发布。

## 模拟与切换

页面 → fetch → 独立 HTTP 服务 → 持久化 JSON。模拟服务 `../test-blend-heart/bh-control-mock/index.mjs` 监听 loopback 8791，提供五个同路径接口和 `/health`，数据保存于 `../test-blend-heart/bh-control-mock/data/state.json`，与本地用户消息中心分离。`bh-web/public/bh-control-config.json` 中 baseUrl 默认 `http://127.0.0.1:8791`；替换为公司服务域名即可，页面不切换代码分支，始终真实 fetch。构建后也可直接修改 dist 中同名配置并刷新；public 源配置同时维护以保留后续构建。真实服务需允许控制台来源的 CORS，鉴权按公司实际部署处理，不在本次模拟中伪造。页面依据默认本机地址显示模拟标识。

## 本地消息去重

消息池保留原先未删除消息持续去重行为；补齐软删除后的 72 小时保护，以本地首次接收时间 createdAt 为窗口起点，重复拉取不滑动延长。已删除记录本身保留去重键，归档移走正文前将接收凭据保留在同一持久化文件中，重启仍有效。同源稳定 dedupeKey 优先，未提供键但有上游 id 时以来源和 id 生成键。不根据正文合并不同消息。

## 验证

接口契约测试覆盖分页、过滤、UM 可见性、默认值、重复删除、错误响应；本地测试覆盖删除/清理/重启/72 小时边界。浏览器检查三击、查询重置、详情、新增、删除取消与确认、刷新持久化及窄屏。构建与控制台重启采用 Node/cmd；现有构建批处理的 PowerShell 等待步骤不能运行，直接执行相同 Vite 构建并用 Node 启动控制台。

## 三任务联动补充

底座通知拉取脚本改用 GET noticeMessage/list，复用配置和当前 Windows UM，不 ACK；日报任务改用 POST /yqbMcp/blendHeartsync，按本次确认的 {um, behavior} 结构提交，behavior 为日报 JSON 字符串，并检查业务 code；归档任务在移走已读消息正文前保存独立 72 小时接收凭据。页面与任务统一读取构建产物配置，缺少构建文件时回退源配置。

UM 指 Windows 登录用户名，现通过 os.userInfo().username 获取，已取消最初的 demo.alpha 固定值；身份方法集中在 .opencode/lib/bh-control-service-lib.js 的 getControlUm()，本机 API /api/v1/control-center/identity 提供给浏览器。后续可在 Node 端替换为实际获取方法。

本机环境页只配置工具环境，不提供用户编号填写项；配置示例同步移除旧 identity.userId 字段，平台身份继续自动读取 Windows 用户名。

## 本机验收记录（2026-09-20）

通过真实 HTTP 模拟服务与现有调度器手动触发任务执行，未改动三个任务的 ID、Cron 与通知配置，未用 stub；不是等待定时时刻自然触发。

| 场景 | 证据与结果 |
| --- | --- |
| 通知拉取 | run-20260920-165223-b791b0：成功，7 条拉取、7 条新增；新增定向提示词后 run-20260920-165323-fccc94：8 条拉取、1 条新增、7 条去重 |
| 日报上报 | run-20260920-165235-afca2e：成功，POST 公司路径；查询页可见 UM demo.alpha、日报日期 2026-09-19 的 JSON。当天无使用事件，0 值按实际数据保留 |
| 真实归档 | run-20260920-165354-7ef6e5：成功，归档 8 条历史执行与 1 条已读测试通知；通知中心出现归档完成消息 |
| 重拉保护 | run-20260920-165415-5fa98c：成功，8 条拉取、0 新增、8 去重；已删除及已归档通知未复活 |
| 平台删除 | 页面先取消再确认删除 ID 10；平台列表不再返回，本地已接收消息仍存在且执行状态 pending |
| 页面 | 三击入口、分页/空结果/重置、JSON 详情、全局与定向新增、必填校验、删除取消/确认、重载持久化均检查；390px 窄屏无页面横向溢出，表格内部横向滚动 |

契约测试、真实 HTTP 测试、原消息池回归、任务成功通知回归均 PASS；Vite build 成功，bh-doctor 无错误无告警。控制台已重启为 LIVE。72 小时边界通过隔离时钟测试，不声称实际等待三天。公司网络、认证与真实服务尚未接入；本次验收对象为本机同契约 HTTP 服务。

### 身份与状态修正

页面默认查询、定向新增默认账号和后台任务统一读取真实 Windows 进程用户名；历史测试记录不改写。状态字段只保留协议兼容，不提供页面筛选、状态列或状态流转；客户端每次拉取当前可见消息，仍受接口最多 200 条限制。
