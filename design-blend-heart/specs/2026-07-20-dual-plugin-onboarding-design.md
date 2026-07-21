# Design: 生产双插件开题（挂载 + 引导）

**Status:** Accepted（已落地）→ **2026-07-20 修订：生产三插件**（见下）  
**Date:** 2026-07-20  
**Principles:** 新人少学 · Pack 隔离 · SSOT · YAGNI  

**Related:** [`2026-07-17-clean-base-hardcut-design.md`](./2026-07-17-clean-base-hardcut-design.md) · [`2026-07-20-bh-dev-assist-omo-plan-build-design.md`](./2026-07-20-bh-dev-assist-omo-plan-build-design.md) · `config/packs.yaml` · `config/user.yaml`

## Problem

`.opencode/plugins` 对新人认知负担偏重：引导、Pack 挂载、Superpowers bootstrap、TUI 占位、测试插件并存；文档与 `bh-doctor` 仍要求注册 `superpowers.js`，与「默认打开就能做需求」目标不一致。

挂载逻辑**不能**改成「主流程里再调一个可选 tool」：OpenCode 的 `skills.paths` / `permission.skill` 须在 **config 加载时**注入；会话内再挂通常仍要 reload。正确模型是：静默动态加载 + 人机引导；改 Pack → 写盘 → reload → 再加载。

## Goal

新人路径：开会话 →（可选）选 Pack → 立即可用 → `@bh-dev-assist`（或所选 Pack 入口）开始需求。  
不要求先学挂载、doctor、插件分工。

## Decision（选项 A → 三插件修订）

原决策：生产只注册挂载 + 欢迎。  
**修订（OmO plan-build 机制移植）**：增加第三生产插件 `bh-dev-runtime.js`（仅 `bh-dev-assist` 重逻辑；其它 Pack no-op）。新人叙事仍是「选 Pack 开干」；runtime 对用户透明。

| 顺序 | 插件 | 职责 |
|------|------|------|
| ① | `bh-pack-skills.js` | 按 `user.active_pack` + `packs.yaml` 注入 `skills.paths` 与 `permission.skill` |
| ② | `bh-session-welcome.js` | 空会话开题选 Pack；写 `active_pack`；**立即 reload**；必要时切主 Agent |
| ③ | `bh-dev-runtime.js` | bh-dev-assist：managers→tools→hooks（门禁 / start-work；续跑与 Background 分期） |

库文件（**不**单独注册为生产插件）：

- `bh-pack-mount-lib.js` — `resolveMount` SSOT  
- `bh-route-lib.js` — 路由、写盘、reload、CLI 共用  
- `bh-dev-runtime/*` — runtime 装配核  

### 事件流

```text
OpenCode 启动 | reload
    → ① pack-skills（config hook）按当前 active_pack 注入
    → ② welcome：空会话则引导选 Pack
    → ③ bh-dev-runtime：若 active_pack=bh-dev-assist 则挂门禁/工具
人选 Pack
    → write user.active_pack
    → reloadOpencodeInstance
    → 再次 ①③
    → 入口 Agent（bh-dev-assist 壳 → bh-plan / bh-build）
```

约束（沿用现有）：

- 换 Pack 须 **新开 session**（同 topic 禁止中途切换）。  
- 默认 Pack：见 `config/user.yaml`。

## Remove from production surface

| Item | Action |
|------|--------|
| `./plugins/superpowers.js` | **不再**出现在 `opencode.json` / `HOST_PLUGINS` / doctor 必检列表。bootstrap 并入 `bh-pack-skills`。 |
| `bh-session-welcome-tui.js` | **已删** |
| `bh-skill-test.js` | **已删** |

**说明：**「禁止第三生产插件」原指禁止恢复 `superpowers.js`；`bh-dev-runtime` 是另议题接受的第三插件。

## Superpowers without dedicated plugin

整包 Superpowers 仍通过 active_pack + packs.yaml skills + commands；bootstrap 在 `bh-pack-skills`。

## Docs / doctor / route sync

1. `.opencode/opencode.json` → 三插件：pack-skills、welcome、bh-dev-runtime  
2. `bh-route-lib.js` → `HOST_PLUGINS` 同上  
3. `bh-doctor` → 必检上述三者 + `bh-plan` / `bh-build`  
4. plugins README / howto 三插件叙事  

## Non-goals

- 功能菜单 / 工具箱（另开）  
- 会话内无 reload 热换 Pack  
- 欢迎+挂载+runtime 合成单巨石  

## Acceptance

- [x] 生产去掉独立 `superpowers.js`；bootstrap 并入 pack-skills  
- [x] 生产含 `bh-dev-runtime`；doctor 检三插件  
- [ ] 空会话引导 → 选 Pack → reload 后 skill 与 `active_pack` 一致（人工验）  

## Out of scope follow-ups

- OpenCode 命令面板「工具箱」  
- welcome 文案进一步产品化  
