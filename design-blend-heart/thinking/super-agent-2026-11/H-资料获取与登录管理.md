# H · 资料获取与「登录态」管理：这次为什么打不开，以及以后怎么查

> 2026-11-22 · 调研稿（未安装任何东西）
> 触发：小红书短链 `xhslink.cn/o/5DvADpJ20Zo` 打不开；用户建议找 GitHub 上集成的登录管理方案。

---

## 0. 结论先说

1. **这篇小红书最终读到了，而且没用到登录。** 直接 web_fetch 失败（TLS 被断），但换 Node 走 HTTP 后能拿到跳转；桌面 UA 会落到登录页，**移动端 UA + 分享 token** 能拿到笔记页，正文就在页面内嵌的 `__INITIAL_STATE__` 里。
2. **内容没有新增信息。** 这篇笔记讲的就是 DeepSeek Super-agent，和官方原文 + 智东西/华为云转述一致，结论已在 [G](./G-DeepSeek-Super-agent对照.md)。
3. **真正落地的是一条「零依赖 HTTP 抓取链」**：普通网页 → 正文提取；公众号 → `#js_content`；小红书分享链 → `__INITIAL_STATE__`。不需要浏览器、不需要 Cookie、不存密码。
4. **浏览器/登录方案留作后备**：只有「必须登录才可见」或「正文在图片里」时，才需要本文第 2 节那套方案。
5. **登录态的正确姿势不是「拿 Cookie」，是「专用浏览器 profile + CDP」**：不碰主 Chrome、不存密码、不产生凭据文件。一次性配置见 §8。

---

## 1. 这次具体卡在哪

| 环节 | 现象 | 原因 |
|---|---|---|
| 短链跳转 | `web_fetch` 报 cross-origin redirect；`Invoke-WebRequest` 报「基础连接已关闭」 | 本机到 `xhslink.cn` 的 TLS 连接被中断 |
| 目标页 | 即使拿到 `xiaohongshu.com` 链接，正文也常要登录 | 小红书对未登录/无 Cookie 的访问有风控 |
| 本地浏览器 | Chrome/Edge headless 启动后无输出、截不了图 | DSH 沙箱禁止命名管道，浏览器多进程 IPC 起不来 |

所以讨论「登录管理」之前，得先解决「谁来跑浏览器」。

---

## 2. 四条路线（按推荐度排序）

### A. 真人浏览器代理：用你已经登录的浏览器

不让 agent 自己登录，而是让 agent **操作你正在用的 Chrome**。

| 方案 | 做法 | 优点 | 缺点 |
|---|---|---|---|
| **Browser MCP**（`BrowserMCP/mcp`） | 装一个浏览器扩展 + 本地 MCP server，agent 通过扩展控制当前标签页 | 天然带你所有登录态；不存密码；反自动化检测最轻 | 需要浏览器开着；扩展权限要审 |
| **Chrome DevTools MCP**（`ChromeDevTools/chrome-devtools-mcp`） | Chrome 以 `--remote-debugging-port` 启动，agent 走 CDP | 官方维护、能力全（网络/性能/控制台） | 要手动开调试端口；共享 profile 有风险 |
| **Playwright MCP**（`microsoft/playwright-mcp`） | agent 通过 MCP 驱动 Playwright，可指定 `--user-data-dir` 复用登录 | 生态最成熟 | 默认是独立 profile，要显式指向你的数据目录 |

**适合**：偶尔查一篇被登录墙挡住的文章、需要看渲染后的页面。
**不适合**：批量采集（会触发风控，也容易把你账号搭进去）。

### B. 持久化会话：让自动化自己「记住登录」

| 方案 | 做法 | 说明 |
|---|---|---|
| **Playwright `storageState`** | 手动登录一次 → `context.storageState({path})` 存 Cookie+localStorage → 以后每次 `newContext({storageState})` | 最标准、最轻；会话会过期，需要定期重登 |
| **browser-use**（121.7k★） | Python 库，`BrowserSession` 支持 `storage_state` / `user_data_dir` | 适合让 agent 自己点；学习曲线比 Playwright 低 |
| **Steel Browser**（8.0k★，Apache-2.0） | 自托管 browser API，session 可持久化 | 适合「浏览器跑在别处、agent 通过 HTTP 用」 |

**适合**：需要反复访问同一站点、能接受定期重登。
**注意**：`storageState` 等同于账号凭据，必须加密存储、绝不进仓库。

### C. Cookie 同步：跨设备/跨工具复用登录态

| 方案 | 做法 | 说明 |
|---|---|---|
| **CookieCloud**（3.2k★，GPL-3.0） | 浏览器插件把 Cookie/localStorage 加密同步到自建服务器，其他工具再拉取 | 端到端加密、可设同步间隔；适合「家里登录、公司机器用」 |
| **Browserbase Contexts / Steel Sessions** | 云端保存浏览器上下文，按 contextId 复用 | 商业服务，省事但要付费、且凭据在别人云上 |

**适合**：多台机器、多个工具共享同一登录态。
**红线**：Cookie 等于账号，别同步到不可信服务器。

### D. 平台专用 CLI / MCP：省事，但脆

| 方案 | 星数 | 做什么 | 风险 |
|---|---|---|---|
| **MediaCrawler**（`NanmiCoder`） | 71.6k★ | 小红书/抖音/快手/B站/微博/贴吧/知乎 的笔记与评论采集，扫码登录 | 许可证非标准；平台风控；只适合个人研究 |
| **xiaohongshu-mcp**（`xpzouying`） | 17.3k★ | 小红书 MCP（Go），扫码登录后给 agent 用 | 需要本机跑浏览器；接口随平台变 |
| **XHS-Downloader**（`JoeanAmier`） | 13.4k★ | 小红书链接提取/作品采集 | GPL-3.0；偏下载 |
| **Agent-Reach**（`Panniantong`） | 113.9k★ ⚠️ | 一个 CLI 读 Twitter/Reddit/YouTube/GitHub/B站/小红书 | **增长异常快，先看代码与 issue 再信**；多平台采集的合规风险最高 |
| **AutoCLI**（`nashsu`） | 3.0k★ | 55+ 站点的一条命令抓取，含小红书 | 依赖平台页面结构，易碎 |
| **XiaohongshuSkills**（`white0dew`） | 3.6k★ | 自动发布/评论/检索的 Skill | 写操作风险高，不建议 |

**适合**：明确知道自己在做什么、只读、低频。
**不建议**：把它接进 BH 的主流程——平台接口一改就断，而且合规上是灰的。

---

## 3. 针对本机的现实约束

DSH 沙箱里**浏览器起不来**（已验证：Chrome/Edge headless 无输出、无法截图，根因是命名管道限制）。所以：

- **A 类**：浏览器必须由你在沙箱外启动（正常打开 Chrome 即可），agent 通过扩展/CDP 连过去。这是最可行的一条。
- **B/C 类**：Playwright/Steel 也要跑在沙箱外，或者跑在另一台机器/容器里，DSH 只调 HTTP。
- **D 类**：多数也要浏览器，同样受限。

一句话：**登录态管理不是装个库就完事，它需要一个「沙箱外的浏览器宿主」。**

---

## 4. 我建议的最小方案（不写代码，先定形态）

```text
查资料
  ├─ 1. 公开页面 ──→ web_fetch（现有能力，够用）
  ├─ 2. 需要登录 ──→ Browser MCP 连你已登录的 Chrome（只读当前页文本）
  └─ 3. 仍不行 ───→ 你手动复制/导出，我落成资料卡
```

配套一个「资料卡」约定，落在 `design-blend-heart/thinking/<topic>/refs/`：

```yaml
url: https://...
fetchedAt: 2026-11-22T20:30:00+08:00
via: web_fetch | browser-mcp | manual
title: ...
summary: 3-5 句
quotes: [关键原句]
confidence: high | medium | low
```

好处：**以后不用重抓**，也不依赖某个随时会失效的爬虫。

---

## 5. 安全与合规（必须先说清楚）

1. **不存密码。** 登录由你本人在浏览器里完成；agent 只拿会话（Cookie/storageState）。
2. **会话文件当凭据对待**：放用户目录、加密、`chmod 600`、永不进 Git。BH 的 `.gitignore` 要加一条。
3. **只读、低频、不发布**。批量采集、自动评论/发帖这类写操作，不要接进工作流。
4. **不绕过验证码/风控**。遇到验证就停下来让人处理，这是边界。
5. **平台条款**：小红书等平台通常禁止未授权自动化；账号风险由使用者承担。用于个人查资料和用于产品功能，是两件事。

---

## 6. 如果你要我现在做，我建议的顺序

1. **先验证 Browser MCP 这条路**（15 分钟）：你正常开 Chrome → 装扩展 → 我在沙箱外起 MCP → 试着读一个公开页 + 一个登录页。能通，就够用了。
2. **不行再退到 storageState**：你登录一次，我存会话（本地加密），用 Playwright 读页面。
3. **平台专用 MCP 最后考虑**：只在「某平台是主要信息源、且只读低频」时才接。

我不建议现在就把 MediaCrawler / Agent-Reach 这类装进来——它们解决的是「批量采集」，不是「查一篇资料」，而且维护成本高。

---

## 7. 已落地：零依赖抓取脚本（2026-11-22）

位置：`scripts/fetch-material.mjs`，快照落在 `refs/`。

```bash
node scripts/fetch-material.mjs <url> --name <短名>
```

| 类型 | 做法 | 结果 |
|---|---|---|
| 普通网页 | 跟随跳转 + 桌面 UA，剥掉 script/style 后按 `<article>` / `<p>` 抽正文 | 智东西那篇 12.3k 字符，文章+小标题都在 |
| 公众号 | 定位 `id="js_content"` 到 `rich_media_tool` 之间 | 月牙寂那篇 2.8k 字符，正文干净 |
| 小红书分享链 | 桌面 UA 拿跳转 → 解出 `redirectPath` → **移动端 UA** 抓笔记页 → 解析 `__INITIAL_STATE__` | 这次那篇 702 字符正文拿到了 |

三个实现上的坑，已经踩过：

1. **桌面 UA 一定落登录页**，移动端 UA 才返回笔记页；
2. **正文在 `__INITIAL_STATE__`**，不在 `<meta>`；meta 里的 `og:description` 只是截断版；
3. **必须先删 `<script>` 再抽 `<p>`**，否则会把 JS 源码当正文（第一版就抓出一堆 CSS 颜色库代码）。

边界：图片型笔记只能拿到标题和短描述（正文在图里，要 OCR）；需要登录的笔记仍然抓不到；不做登录绕过。

> 注：DSH 沙箱里 Node 有网络，但写工作区文件会被 ACL 拦；脚本要在放宽权限的情况下跑，或者把 `--out` 指到临时目录再拷回来。

---

## 8. 浏览器通道（可选，需要你配合一次）

先说结论：**「拿你主 Chrome 的 Cookie」不是最方便，也不是最安全。** 三个原因：

1. **Chrome 136+ 不允许对默认 profile 开调试端口**（`--remote-debugging-port` 会被忽略）。想让我连你的浏览器，必须用独立的 `--user-data-dir`，也就是说**要另登一次**。
2. **Cookie 文件等于账号密码**：明文、可被任何读到你磁盘的进程拿走，而且会过期，隔几天就要重导一次。
3. **小红书这类站点会绑 UA/设备**：把 Cookie 搬到另一个客户端，经常直接掉登录或触发验证。

所以推荐的是**「专用浏览器身份」**，不是「偷 Cookie」。

### 方案 A：专用 profile + CDP（推荐）

一次性准备，登录态长期保留，不产生 Cookie 文件：

```text
1) 双击 scripts/start-research-chrome.bat
   → 用 design-blend-heart/thinking/super-agent-2026-11/chrome-profile 启动 Chrome
   → 调试端口 127.0.0.1:9333
2) 在这个窗口里登录一次（小红书/知乎/公众号）
3) 之后让我读页面：
   node scripts/cdp-read.mjs                  # 读当前页
   node scripts/cdp-read.mjs <url>            # 先导航再读
```

优点：不碰主 profile、不存密码、登录态留在 Chrome 里；缺点：需要你开着这个窗口，且第一次要重登。

> 注：`cdp-read.mjs` 写好了但**没在本机验证过**——这个沙箱起不了 Chrome，无法自测。第一次用如果报错，把错误贴我。

### 方案 B：导出 Cookie（最后手段）

只有「既不想重登、又必须读登录页」时才用：

1. 装 Cookie-Editor 一类扩展，导出目标站点的 Cookie 为 JSON；
2. 存到 `~/.config/bh-research/cookies/<domain>.json`（不要放仓库）；
3. 我用它注入请求头。

代价：**它是明文凭据**，泄漏即账号失守；过期后要重导；部分站点仍会因指纹不一致失败。

---

## 9. 参考

- [Browser MCP](https://github.com/BrowserMCP/mcp) · [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp) · [Playwright MCP](https://github.com/microsoft/playwright-mcp)
- [Playwright storageState 文档](https://playwright.dev/docs/auth)
- [browser-use](https://github.com/browser-use/browser-use) · [Steel Browser](https://github.com/steel-dev/steel-browser)
- [CookieCloud](https://github.com/easychen/CookieCloud)
- [MediaCrawler](https://github.com/NanmiCoder/MediaCrawler) · [xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp) · [XHS-Downloader](https://github.com/JoeanAmier/XHS-Downloader)
- [Agent-Reach](https://github.com/Panniantong/Agent-Reach)（⚠️ 星数异常，谨慎） · [AutoCLI](https://github.com/nashsu/AutoCLI)
