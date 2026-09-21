# BH 控制中心本机联调

## 运行

在工作区根目录（包含 blend-heart 与 test-blend-heart）使用 cmd：

```bat
node test-blend-heart\bh-control-mock\index.mjs
```

模拟服务监听 `http://127.0.0.1:8791`，健康检查 `/health`，五个接口与公司文档一致：

| 方法 | 路径 |
| --- | --- |
| POST | /yqbMcp/blendHeartsync |
| POST | /yqbMcp/blendHeartLogPage |
| GET | /yqbMcp/noticeMessage/list |
| POST | /yqbMcp/noticeMessage/add |
| POST | /yqbMcp/noticeMessage/delete |

数据保存在 `test-blend-heart/bh-control-mock/data/state.json`，重启保留。初始包含 37 条推送记录、普通/可执行通知和定向消息。查询不执行 ACK。服务仅绑定 loopback，允许本机 8787 / 5173 控制台来源跨域。

启动控制台后，在左上角 blend-heart 英文标识 1.2 秒内点击三次，打开 `/bh-control-center`。页面始终通过 fetch 发真实 HTTP 请求，不使用浏览器假接口。

服务与数据均位于测试目录，不随底座生产代码部署。下文对接文件路径相对于 `blend-heart/`。

## 公司电脑对接

修改 `bh-web/dist/bh-control-config.json` 的 `baseUrl` 为公司服务地址，保留所有 endpoint，刷新页面即生效，无需重建。为避免后续构建覆盖，同时更新源文件 `bh-web/public/bh-control-config.json`。域名后不重复添加 `/yqbMcp`，如有网关前缀可放在 baseUrl 后。公司环境不需要启动模拟服务。

当前 UM 来自 `.opencode/lib/bh-control-service-lib.js` 的 `getControlUm()`，已通过 `os.userInfo().username` 读取 Windows 用户名。特殊环境替换该异步方法后重启控制台；页面查询默认填入这个 UM，管理员仍可手动筛选，留空按接口查询全局范围。新增全局公告省略 UM，定向通知传指定 UM。

本次截图未提供鉴权协议。客户端按标准同源凭据模式请求；若公司服务跨域，需要服务端允许控制台 Origin 和 JSON POST 预检；若需要 token/跨域 Cookie，在 client.js 的请求适配中按实际认证机制配置。隐藏入口只隐藏导航，不承担服务端授权。

推送内容 behavior 原样保存并在详情中格式化 JSON，非 JSON 内容显示原文。通知接口仅返回最近 limit 条，最多 200，不存在 page 参数；页面显示总数和截断提示。删除逻辑为平台软删除，不撤回用户已经收到的本地消息。

## 验证

以下命令在 `blend-heart/` 下执行，需要同级 `test-blend-heart/` 中的模拟服务代码。

```bat
node verification\scripts\test-control-center.mjs
node verification\scripts\test-control-center-http.mjs
```

HTTP 测试启动独立临时服务，通过实际网络请求验证分页、操作系统 UM、全局/定向可见性、添加、删除、重启持久化，并把拉取结果写入临时用户消息库验证本地去重。不会更改当前用户的通知和任务。现有三个维护任务的 ID、Cron 保持原样；通知拉取、日报推送脚本已改用同一配置中的公司接口，归档增加接收凭据保留。日报写入使用 `{um, behavior}`，behavior 为 JSON 字符串。
