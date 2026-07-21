# 07 — 模型类别路由与 variant

## 1. 这块解决什么问题

委托时不绑死「某个模型字符串」，而是选 **category（意图类）** → 解析出 model / variant / temperature / prompt_append / 工具限制；再叠加 fallback 链与 `chat.params` 的 variant 注入。

## 2. 关键设计

```
task(category="visual-engineering", load_skills=[…])
        ↓
mergeCategories(user ⊕ DEFAULT_CATEGORIES)  − disable
        ↓
CategoryConfig { model, variant, fallback_models, prompt_append, tools, … }
        ↓
model-core: CATEGORY_MODEL_REQUIREMENTS.fallbackChain（可用性解析）
        ↓
spawn Junior（或 category agent）+ 类别专用 prompt_append
```

内置类别名（Schema）：

`visual-engineering` · `ultrabrain` · `deep` · `artistry` · `quick` · `unspecified-low` · `unspecified-high` · `writing`

哲学（agent-model-matching）：**模型像不同性格的开发者**；编排用 Claude/Kimi，视觉偏 Gemini，深推理偏 GPT 高 effort——靠类别分工，而不是「一个最强模型打天下」。

## 3. 关键实现

### 配置形状

`config/schema/categories.ts`：`CategoryConfig` 含 description、model、fallback_models、variant、采样参数、thinking/reasoningEffort、tools、prompt_append、max_prompt_tokens、`is_unstable_agent`、`disable`。  
用户可 `categories` 覆盖；自定义名也允许（`z.record`）。

### 默认类别来源

`tools/delegate-task/builtin-categories.ts` 聚合：

- `GOOGLE_CATEGORIES` / `OPENAI_*` / `ANTHROPIC_*` / `KIMI_*`  
→ `DEFAULT_CATEGORIES` + `CATEGORY_DESCRIPTIONS` + `CATEGORY_PROMPT_APPENDS`（及按模型 resolve 的 append）

例：`visual-engineering` 的 `prompt_append` 强制设计系统三阶段工作流（先读现有 UI，禁止硬编码垃圾）。

### 合并 SSOT

`shared/merge-categories.ts`：`{...DEFAULT, ...user}` 后滤掉 `disable: true`。  
`plugin/available-categories.ts`：给 prompt/tools 用的轻量 `AvailableCategory[]`（name/description/model）。

### Fallback / 能力核

`packages/model-core`：

- `CATEGORY_MODEL_REQUIREMENTS`：每类别 **provider×model×variant** fallbackChain  
- 另有 resolver / availability / capabilities snapshot — 供运行时选「当前账号能用的下一档」

### Variant 注入宿主

`shared/agent-variant.ts`：

- `resolveAgentVariant`：agent override.variant，或 agent.category → categories[name].variant  
- `applyAgentVariant`：在 `chat.params` 里若 message 未设 variant 则写入  
- `resolveVariantForModel`：按当前 provider+model 在 AGENT/CATEGORY requirements 链上找匹配 variant

`agent-builder.buildAgent`：若 agent 带 `category` 字段，可继承类别的 model/temperature/variant。

### 与委托文案耦合

`delegate-task/constants.ts` 的 PLAN prepend：**强制**计划输出 dependency graph + parallel 分析 + **category+skills 推荐**——规划阶段就把「意图类」写进产物。

## 4. 与 OpenCode 的融合点

| 点 | 机制 |
|----|------|
| 会话参数 | `chat.params` → `applyAgentVariant` |
| Agent 配置 | category 继承进 `AgentConfig` |
| 工具协议 | `task(category=…)` 由 delegate-task 解析类别 |
| 用户配置 | `oh-my-openagent.json` 的 `categories` / `agents.*.category` |
| 跨 harness | senpi-task 等复用同类 DEFAULT_CATEGORIES 概念（Core 方向） |

用户几乎不改模型名；改的是「这类活用哪类脑」。

## 5. 对标 blend-heart

| | OmO | BH |
|--|-----|-----|
| 路由键 | category（意图） | Pack `route_id` / skills（方法） |
| 模型 | 类别→fallback 链 | 基本跟宿主默认 / 用户选 |
| 提示追加 | category `prompt_append` | skill / agent md |
| 不稳定模型 | `is_unstable_agent` → 后台看护 | 无对等 |

**可学**：在 Pack/capabilities 上加「意图类→推荐模型/技能」层；计划产物强制写类别建议；variant 经 chat.params 统一注入。  
**勿混**：BH 的 route 是公司流程路由，OmO category 是模型能力路由——可并存，不要互相替代。

## 6. 优质提取

1. **委托选 category 不选 model** — 配置演进不影响编排话术。  
2. **DEFAULT ⊕ user merge + disable** — 可裁剪内置类。  
3. **类别级 prompt_append** — 同 Junior 不同纪律（视觉强制设计系统）。  
4. **CATEGORY_MODEL_REQUIREMENTS 链** — 账号缺模型时自动降级。  
5. **计划强制推荐 category+skills** — 规划与执行同一词汇表。

## 7. 风险 / 不适合直接抄

- Fallback 链强依赖外部模型上市节奏，维护成本高。  
- 类别过多导致编排幻觉选错类 — 需描述清晰 + 测试。  
- `prompt_append` 极长会挤上下文。

## 8. 下一模块带着的问题

Skill 工具如何发现/合并/按 agent 限制？与 `load_skills`、native OpenCode skills paths 如何叠？
