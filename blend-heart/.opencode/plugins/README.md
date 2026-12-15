# .opencode/plugins

生产插件顺序由 `lib/bh-route-lib.js` 的 `HOST_PLUGINS` 定义，与 `opencode.json` 一致。

| 插件 | 当前职责 |
|------|----------|
| `bh-pack-skills.js` | 宿主 guide 基线；`skill` 工具按 session Pack 解析目录、权限与内容；注入 Pack 上下文 |
| `bh-session-welcome.js` | `/bh-start-topic` 开题或续跑，绑定 session 的题与 Pack，切换登记的入口 Agent |
| `bh-dev-runtime.js` | 共用邻近 AGENTS、压缩保全、弱催办和工人防递归；提供 `bh_continuation_stop` |

`bh-dev-runtime` 是共用运行时的现有插件标识，不代表某个 Pack。其能力按会话和配置启用，开发流程由当前 Pack 负责。

当前官方 Pack 为 chat、superpowers、mattpocock。同一会话不换 Pack；新任务通过开题菜单选择，续跑从题契约恢复。

验证：`node verification/scripts/verify-opencode-plugins-flow.mjs` 和 `node tools/bh-doctor/index.mjs`。
