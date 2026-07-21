# 16 — CLI 安装与 doctor

## 1. 这块解决什么问题

如何把 OmO **装进** OpenCode（及可选 Codex），并在运行前用 **doctor** 把坏安装/坏配置拦在门外；对标 BH 的 `bh-doctor`。

## 2. 关键设计

```
bunx oh-my-openagent install [--platform=opencode|codex|both]
  → 检测 opencode 二进制 / provider
  → generate + write oh-my-openagent.jsonc
  → add plugin 到 opencode.json
  → provider auth / bun install
  （Codex：lazycodex / omo-codex 写 ~/.codex）

bunx oh-my-openagent doctor [--verbose|--json|--status]
  → 并行检查 System/Config/TUI/Tools/Models/Telemetry/Team…
  → exit 0 | 1(error) | 2(warn-only)
```

安装哲学：Ultimate 步骤多，文档建议 **让 LLM agent 按 installation.md 代装**；Light 用 `npx lazycodex-ai install`。

## 3. 关键实现

### CLI 面（`cli/AGENTS.md`）

| 命令 | 作用 |
|------|------|
| `install` | TUI（@clack）或非交互；`--platform` |
| `doctor` | 健康检查 |
| `run` | 非交互会话；agent 解析链 |
| `mcp oauth` | MCP 登录 |
| `boulder` / `cleanup` / `ulw-loop` | 状态检视、Codex 清理、Codex 循环 |
| version / get-local-version / refresh-model-capabilities | 版本与模型缓存 |

### Install 流水（`config-manager/`）

1. ensure `.opencode/`  
2. detect 现有配置  
3. 验 opencode binary  
4. npm dist-tags 定版本  
5. `generate-omo-config` → `write-omo-config`  
6. `add-plugin-to-opencode-config`  
7. provider keys / auth plugins  
8. bun/npm install  

JSONC 读写保注释；支持 legacy 插件名迁移语境。

### Doctor

- `runner`：并行、单检 ~30s 超时  
- 类别（现行 `getAllCheckDefinitions`）：**System**（critical）、**Config**、**TUI Plugin**、**Tools**、**Models**、**Telemetry**、**Team Mode**；另有 Codex 专用检查集  
- System：binary≥阈值、plugin 已注册、版本一致  
- Config：JSONC + Zod  
- Tools：ast-grep、LSP、gh、MCP 可达  
- Models：cache、每 agent fallback 解析  

## 4. 与 OpenCode 的融合点

| 动作 | 写哪里 |
|------|--------|
| 注册插件 | `opencode.json` / `.opencode/opencode.json` plugin 数组 |
| 行为配置 | `.opencode/oh-my-openagent.jsonc`（及用户级） |
| 依赖 | 项目/全局包安装 |
| 验证 | doctor 读上述文件 + PATH 工具 |

不改 OpenCode 源码；安装器只做配置投影。

## 5. 对标 blend-heart

| | OmO doctor/install | BH |
|--|---------------------|-----|
| 安装 | 交互式 CLI，写宿主 plugin | 仓内自带 `.opencode/plugins`，少「装 npm 插件」 |
| 体检 | 宿主+模型+MCP+Team 广 | `bh-doctor`：packs/插件/agents/产物根/overrides |
| 输出 | ok/warn/error + exit code | 脚本打印 |
| 多平台 | OpenCode + Codex | OpenCode 为主 |

**可学**：检查分类 + critical 标记；`--json` 供 CI；install 步骤纯函数化（config-manager）；版本匹配防「装了但未加载」。  
**BH 增强点**：doctor 查重复 plugin、Pack mount 与 `opencode.json` skills.paths 一致性、AGENTS 红线文件存在。

## 6. 优质提取

1. **Install 步骤清单可测、可非交互**  
2. **Doctor 并行 + 分级 exit code**  
3. **System critical：plugin 注册与版本**  
4. **Models 检查走完整 fallback 解析**（安装时配得了，运行时才发现没用）  
5. **安装文档可被 agent 粘贴执行**  

## 7. 风险 / 不适合直接抄

- Codex autonomous 权限默认危险，公司环境禁用。  
- 安装器与改名（opencode/openagent）并存期易混。  
- bh-doctor 应保持「公司底座语义」，勿膨胀成 OmO 模型探测副本。

## 8. 下一模块带着的问题

multi-harness（omo-codex / Core 分层）如何切 Ultimate vs Light？对 BH「只深耕 OpenCode」的启示？
