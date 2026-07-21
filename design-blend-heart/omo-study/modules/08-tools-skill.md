# 08 — Skill 工具与加载

## 1. 这块解决什么问题

把多来源 SKILL.md（内置 / 配置 / Claude / OpenCode / agents / shared）**发现→合并→禁用→暴露为 `skill` 工具**，并在执行时做权限询问、agent 限制、可选 MCP 能力附加。

## 2. 关键设计

```
多源 discover*Skills (并行)
        ↓ filter: browser provider 门闩 / disabled aliases
        ↓ mergeSkills（scope 优先级）
createSkillContext → mergedSkills + availableSkills
        ↓
createSkillTool → OpenCode tool("skill")
        ├ description = 公开技能+命令目录（异步可刷新）
        └ execute(name) → ask(permission:skill) → body (+ MCP info)
```

Scope 优先级（数字越大越优先，见 skills-loader-core）：

`builtin/shared(1) < config(2) < user(3) < opencode(4) < project(5) < opencode-project(6)`

特殊：同为 `config` scope 时，**宿主 `opencode.json` skills.paths 覆盖插件 config skills**（先 plugin 再 host 写入 Map）。

## 3. 关键实现

### 上下文装配（`plugin/skill-context.ts`）

并行发现：

| 源 | 函数 |
|----|------|
| 插件 skills 配置 | `discoverConfigSourceSkills(pluginConfig.skills)` |
| 宿主 skills.paths/urls | `readOpencodeConfigSkills` / `hostSkills` |
| Claude user/project | `discoverUserClaudeSkills` / `discoverProjectClaudeSkills`（可关） |
| OpenCode global/project | `discoverOpencodeGlobalSkills` / `discoverOpencodeProjectSkills` |
| `.agents` skills | project/global agents skills |
| shared 包 | `discoverSharedSkills` |
| 内置 | `resolveActiveBuiltinSkills`（含 team-mode、browser MCP 名） |

另：`PROVIDER_GATED_SKILL_NAMES`（agent-browser / dev-browser / playwright）只保留与 `browser_automation_engine.provider` 匹配的一项。

产出：`mergedSkills`、`availableSkills`（喂编排 prompt）、`disabledSkills` Set。

### Skill 工具（`tools/skill/tools.ts`）

- 基于 `@opencode-ai/plugin` 的 `tool({ description, args, execute })`  
- **description getter**：列出公开技能（`definition.agent` 限定的不出现在目录）+ slash commands  
- **nativeSkills**：可与宿主原生技能合并  
- **execute**：  
  1. 按名匹配（支持去 `/`）  
  2. `ctx.ask({ permission: "skill", patterns: [name] })`  
  3. agent 限制：`definition.agent !== ctx.agent` → throw  
  4. `extractSkillBody`；`git-master` 可注入配置  
  5. 可选 `mcpManager` → 附加 MCP capabilities 说明  

### Core 包

`packages/skills-loader-core`：发现、去重、merger、disable、path resolver — harness 中立逻辑；omo-opencode 的 `features/opencode-skill-loader` 为适配层。

### 与 hooks 协同

`createSkillHooks`：`category-skill-reminder`、`auto-slash-command`（用 mergedSkills）。

## 4. 与 OpenCode 的融合点

| 点 | OmO |
|----|-----|
| 原生 skill 工具 | 自建同名能力工具，并合并 nativeSkills |
| `opencode.json` skills.paths | 作为 host 配置源，且赢过插件 config |
| permission | 执行前 `ask(permission:"skill")` — 与宿主权限模型对齐 |
| 多插件 | 注释明确：hostSkills 可含「其他插件注入的 runtime paths」 |

融合策略：**发现面尽量宽（Claude 兼容 + OpenCode + agents）**，再用 disable / scope / agent 限制收口。

## 5. 对标 blend-heart

| | OmO | BH（`bh-pack-skills`） |
|--|-----|------------------------|
| 挂载 | 多源 merge + skill 工具 | `resolveMount` → 写 `config.skills.paths` + Pack permission |
| 控制面 | `disabled_skills` + scope | `packs.yaml` + `user.yaml` active_pack |
| 加载方式 | 模型调 `skill` 工具拉正文 | 宿主原生 skill + 可选 bootstrap 注入（superpowers） |
| Agent 限制 | skill.definition.agent | permission.skill 白名单为主 |
| 浏览器技能 | provider 互斥门闩 | 无对等 |

**可学**：scope 优先级表；host 覆盖 plugin；agent-restricted skills 不进 description；执行时再 ask permission。  
**BH 已更强处**：Pack SSOT 挂载更清晰；可吸收 OmO 的「多源发现 + 明确冲突规则」文档化。

## 6. 优质提取

1. **多源并行 discover + mergeSkills**  
2. **Host skills 覆盖 plugin config（同 scope）**  
3. **Description 隐藏 agent-restricted skills**（防误导）  
4. **execute 时 permission ask + agent 校验**  
5. **skills-loader-core 抽出** — BH 可复用思路做 Pack skill 解析库

## 7. 风险 / 不适合直接抄

- 来源过多易「同名技能幽灵」；必须有 merge 规则与 doctor。  
- Claude skills 兼容增加攻击面 — 公司环境可默认关。  
- 巨型 description 目录占 tool schema 空间。

## 8. 下一模块带着的问题

Task / Todo / SlashCommand 工具如何与 skill、continuation、Atlas 计划执行串起来？
