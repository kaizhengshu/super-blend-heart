# Diagram Design 按需包装（手动 Skill）

> skill_id: `bh-hourly-diagram-design`  
> 官方真源：`vendor/diagram-design/skills/diagram-design/SKILL.md`（升级换 vendor；品牌 token 见下方注意）  
> 来源：官方包 diagram-design v2.0（本仓镜像，不依赖外网）

## 说明

把官方 **diagram-design**（27 种编辑风 HTML+SVG 图）收成一个 hourly 入口：默认**不**灌进上下文；只有显式启用本包装后，再读官方 `SKILL.md` 执行。

适用：架构图、流程图、时序、象限、泳道、甘特等，需要可直接打开的自包含 HTML 图。

## 触发

用户说例如：

- 「启用 bh-hourly-diagram-design」  
- 「用 diagram-design 画一张架构图」  
- 「按官方 diagram-design skill 出图」

然后 Agent：先读本文件 → 再 `read` 官方 SKILL → 严格按官方步骤执行。

## 官方真源

路径均相对 `blend-heart/`：

| 用途 | 读 |
|------|-----|
| 主入口（选型 + 清单） | `vendor/diagram-design/skills/diagram-design/SKILL.md` |
| 类型细则 | `vendor/diagram-design/skills/diagram-design/references/type-<name>.md` |
| 品牌/配色 | `vendor/diagram-design/skills/diagram-design/references/style-guide.md` |
| 品牌 onboarding | `vendor/diagram-design/skills/diagram-design/references/onboarding.md` |
| 导出 PNG/SVG | `vendor/diagram-design/skills/diagram-design/references/export.md` |
| 图库预览 | `vendor/diagram-design/skills/diagram-design/assets/index.html` |

## blend-heart 叠加约束（包装才加的）

官方步骤之上，**额外**遵守：

1. 产物默认写入 **`../design-docs/diagrams/`**（相对 blend-heart；见 `standards/dev/paths.md`）；  
   文件名用 kebab-case 英文，如 `mall-order-architecture.html`。  
2. 不擅自改业务仓；图是 `design-docs` 契约物，勿提交进 blend-heart。  
3. 官方要求的 **style-guide 首跑闸门**有效：未定制且未征得「用默认」前，不直接出品牌图。  
4. 品牌 token 若 onboard 到 `style-guide.md`，落在 vendor 内；升级 `vendor/diagram-design` 前先备份该文件，升级后补回。勿「顺手改」其它官方 reference。  
5. 导出 PNG 需本机 Playwright（`pip install playwright && playwright install chromium`）；只交付 HTML 时可跳过。

## 步骤（通用）

1. 确认用户要画什么（架构 / 流程 / 时序 / …）。未点类型则由官方 SKILL 选型指南决定。  
2. `read` `vendor/diagram-design/skills/diagram-design/SKILL.md`。  
3. 按官方清单：style-guide 闸门 → 选型 → 读对应 `type-*.md` → 写 HTML。  
4. 产出路径：`../design-docs/diagrams/<name>.html`；交接时写明**相对 blend-heart 的路径**与图类型。

## 与直接读 vendor 的关系

| 方式 | 何时 |
|------|------|
| 本包装 `bh-hourly-diagram-design` | 会话中按需出图（推荐） |
| 直接打开 vendor 图库 | 浏览 27 种示例与模板 |
