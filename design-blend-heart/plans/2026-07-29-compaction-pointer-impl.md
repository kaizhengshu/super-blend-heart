# Compaction Pointer（按 Pack 续跑配置）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (this session: inline). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `compaction_preserve` 从 bh-dev-assist `topicStage` 硬依赖，改成「系统框架纪律 + 按 Pack 的续跑配置文件，提示 AI 按序 read」。

**Architecture:** 新增 `bh-compaction-pointer-lib.js` 解析有效配置（`control/compaction-pointer/<pack>.yaml` 整份覆盖 `packs/<pack>/compaction-pointer.yaml`）。`compaction-preserve.js` 只依赖 `blendHeartRoot` + `client`：压缩时把有效配置路径与 `read_in_order` 写入 context；恢复时注入短 prompt（纪律 → read 配置 → 按序 read → resume_hint）。不切 Agent、不扫 plan.md/agent_status。

**Tech Stack:** Node ESM、现有 `loadYaml` / `readActivePack`、verification `node *.mjs` 脚本。

## Global Constraints

- Schema v1 字段仅：`compaction_pointer_version` · `summary` · `read_in_order` · `resume_hint`
- `read_in_order` 条目只允许文件路径（相对 blend-heart 根或绝对路径）；目录视为无效并跳过（可记入 errors）
- 本机覆盖：整份替换，不做字段合并
- 压缩不切换 Agent；恢复 `session.prompt` 不传 `agent`
- 不提交 git（除非用户另行要求）
- 对齐社区实践：checkpoint/配置是指针；活文件为准；恢复 prompt 保持短

## File Map

| 文件 | 职责 |
|------|------|
| `.opencode/lib/bh-compaction-pointer-lib.js` | 解析有效续跑配置 |
| `.opencode/lib/bh-dev-runtime/compaction-preserve.js` | 压缩/恢复钩子（去 topicStage） |
| `.opencode/lib/bh-dev-runtime/create-runtime.js` | 只传 root/client |
| `packs/<id>/compaction-pointer.yaml` | 各 Pack 默认（含 `_template`） |
| `control/compaction-pointer/README.md` | 本机覆盖说明 + example |
| `control/README.md` | 登记新目录 |
| `verification/scripts/test-bh-compaction-pointer.mjs` | 解析库单测 |
| `verification/scripts/test-bh-compaction-preserve.mjs` | 钩子单测改写 |

---

### Task 1: `bh-compaction-pointer-lib` + 测试

**Files:**
- Create: `blend-heart/.opencode/lib/bh-compaction-pointer-lib.js`
- Create: `blend-heart/verification/scripts/test-bh-compaction-pointer.mjs`

**Interfaces:**
- Produces:
  - `COMPACTION_POINTER_PACK_REL(packId)` → `packs/${id}/compaction-pointer.yaml`
  - `COMPACTION_POINTER_CONTROL_REL(packId)` → `control/compaction-pointer/${id}.yaml`
  - `resolveCompactionPointer(blendHeartRoot, packId?)` →  
    `{ packId, source: "control"|"pack"|"none", configRel, configAbs, summary, resume_hint, read_in_order: string[], errors: string[] }`
  - `resolvePathAgainstRoot(root, relOrAbs)` → absolute path string

- [x] **Step 1: 实现解析库**

```js
// bh-compaction-pointer-lib.js — 要点
import fs from "node:fs";
import path from "node:path";
import { loadYaml, readActivePack } from "./bh-pack-mount-lib.js";

export const COMPACTION_POINTER_VERSION = 1;

export function compactionPointerPackRel(packId) {
  return `packs/${packId}/compaction-pointer.yaml`;
}
export function compactionPointerControlRel(packId) {
  return `control/compaction-pointer/${packId}.yaml`;
}

export function resolvePathAgainstRoot(root, p) {
  const s = String(p || "").trim();
  if (!s) return null;
  return path.isAbsolute(s) ? path.normalize(s) : path.resolve(root, s);
}

function normalizeDoc(doc, errors) {
  const summary = doc?.summary != null ? String(doc.summary) : "";
  const resume_hint = doc?.resume_hint != null ? String(doc.resume_hint) : "";
  const raw = Array.isArray(doc?.read_in_order) ? doc.read_in_order : [];
  const read_in_order = [];
  for (const item of raw) {
    const s = String(item || "").trim();
    if (!s) continue;
    read_in_order.push(s); // 存在性/是否目录在 resolve 时或 preserve 侧校验
  }
  const ver = Number(doc?.compaction_pointer_version || 0);
  if (doc && ver !== COMPACTION_POINTER_VERSION) {
    errors.push(`unsupported compaction_pointer_version=${ver}`);
  }
  return { summary, resume_hint, read_in_order };
}

export function resolveCompactionPointer(blendHeartRoot, packId) {
  const errors = [];
  const root = path.resolve(blendHeartRoot);
  const id = String(packId || readActivePack(root) || "").trim();
  if (!id) {
    return {
      packId: "",
      source: "none",
      configRel: null,
      configAbs: null,
      summary: "",
      resume_hint: "",
      read_in_order: [],
      errors: ["no active pack"],
    };
  }
  const controlRel = compactionPointerControlRel(id);
  const packRel = compactionPointerPackRel(id);
  const controlAbs = path.join(root, controlRel);
  const packAbs = path.join(root, packRel);
  let source = "none";
  let configRel = null;
  let configAbs = null;
  let doc = null;
  if (fs.existsSync(controlAbs)) {
    source = "control";
    configRel = controlRel;
    configAbs = controlAbs;
    doc = loadYaml(controlAbs) || {};
  } else if (fs.existsSync(packAbs)) {
    source = "pack";
    configRel = packRel;
    configAbs = packAbs;
    doc = loadYaml(packAbs) || {};
  }
  const norm = normalizeDoc(doc, errors);
  // 过滤目录 / 不存在：记 errors，不进入有效列表
  const files = [];
  for (const rel of norm.read_in_order) {
    const abs = resolvePathAgainstRoot(root, rel);
    if (!abs) continue;
    if (!fs.existsSync(abs)) {
      errors.push(`missing: ${rel}`);
      files.push(rel); // 仍提示 AI 去读（可能稍后创建出）；或只保留存在的——约定：保留原配置顺序条目，缺失记 error
      continue;
    }
    if (fs.statSync(abs).isDirectory()) {
      errors.push(`not a file (dir skipped): ${rel}`);
      continue;
    }
    files.push(rel);
  }
  // 最终 read_in_order：跳过目录；缺失仍列出（让 AI 尝试），仅目录剔除
  const read_in_order = norm.read_in_order.filter((rel) => {
    const abs = resolvePathAgainstRoot(root, rel);
    if (!abs || !fs.existsSync(abs)) return true; // keep missing
    return !fs.statSync(abs).isDirectory();
  });
  return {
    packId: id,
    source,
    configRel,
    configAbs,
    summary: norm.summary,
    resume_hint: norm.resume_hint,
    read_in_order,
    errors,
  };
}
```

（实现时把「缺失仍保留 / 目录剔除」写成清晰注释；与上一致即可。）

- [x] **Step 2: 写测试并跑通**

`verification/scripts/test-bh-compaction-pointer.mjs`：用临时目录或仓库内 fixture——优先在 `verification/fixtures/compaction-pointer/` 写最小 yaml，或用 `os.tmpdir` 拷贝结构。断言：
1. 仅 pack 文件 → `source===pack`
2. control 存在 → `source===control` 且 summary 来自 control
3. `read_in_order` 含目录 → 被剔除且 `errors` 有记录
4. 无 packId/无文件 → `source===none`

Run: `node verification/scripts/test-bh-compaction-pointer.mjs`  
Expected: `all passed`

---

### Task 2: 重写 `compaction-preserve.js`

**Files:**
- Modify: `blend-heart/.opencode/lib/bh-dev-runtime/compaction-preserve.js`
- Modify: `blend-heart/.opencode/lib/bh-dev-runtime/create-runtime.js`（构造参数）

**Interfaces:**
- Consumes: `resolveCompactionPointer`, `readActivePack`
- Produces: `createCompactionPreserve({ blendHeartRoot, client })`  
  仍导出 `captureAndBuild` / `restore` / `onCompacting` / `onAutocontinue` / `onEvent` / `dispose` / `buildRecoveryPrompt`

- [x] **Step 1: 改 deps 与 captureAndBuild**

不再接收 `topicStage`。`captureAndBuild(sessionID)`：
1. `ptr = resolveCompactionPointer(root)`
2. 内存记 `sessionCheckpoints.set(sid, { packId, configRel, read_in_order, summary, resume_hint, captured_at })`
3. **可选**写 `control/compaction-pointer/.last-capture.json`（或仅内存）——v1 **只内存 + context 字符串**，不强制写盘 checkpoint（避免再绑题目录）。若需盘上痕迹：写到 `control/compaction-pointer/.session/<sessionID>.json`（gitignore）。**v1 决定：只注入 context + 内存；不写题目录 compaction-checkpoint.json。**
4. context 文案：

```
[bh-dev-runtime] compaction-preserve
压缩时请保留下列续跑指针（勿复述整段聊天）：
## 系统
- active_pack: `...`
- 续跑配置: `packs/...` 或 `control/...` 或 （未配置）
- source: pack|control|none
## 按序重读
1. path
...
## summary
...
## 压缩后纪律
- 真源在盘上；先 read 续跑配置再按 read_in_order
- 禁止编造已压缩对话
- 压缩不切换 Agent
```

- [x] **Step 2: 改 buildRecoveryPrompt / restore**

```
[bh-dev-runtime] compaction-restore
会话刚完成上下文压缩。……禁止编造……

## 系统框架
- active_pack: ...
- 有效续跑配置: `rel` （source=...）
  若 none：提示可写 packs/<pack>/compaction-pointer.yaml 或 control/compaction-pointer/<pack>.yaml

## 立刻要做的
1. read <configRel>（若有）
2. 按 read_in_order 依次 read
3. 若有 resume_hint：按其用人话确认后再继续
4. 配置与活文件冲突时，以活文件为准
```

`restore`：不切 Agent；无配置仍 ok（发系统纪律）；toast 文案用 packId + source 条数。

- [x] **Step 3: create-runtime 改为**

```js
const compactionPreserve = createCompactionPreserve({
  blendHeartRoot: root,
  client,
});
```

- [x] **Step 4: 跑旧测试会红 → Task 3 一起修**

---

### Task 3: 改写 `test-bh-compaction-preserve.mjs`

**Files:**
- Modify: `blend-heart/verification/scripts/test-bh-compaction-preserve.mjs`

- [x] **Step 1: 去掉 topicStage / 假题目录依赖**  
  用 `createCompactionPreserve({ blendHeartRoot: BH, client })`。  
  断言 context 含 `compaction-preserve`、含 `compaction-pointer` 或 `未配置`、restore 注入 `compaction-restore`、不传 agent、cooldown、toast、runtime hooks。

- [x] **Step 2: Run** — all passed

---

### Task 4: Pack 默认 yaml + control 说明

**Files:**
- Create: `packs/_template/compaction-pointer.yaml`
- Create: `packs/bh-dev-assist/compaction-pointer.yaml`
- Create: `packs/chat/compaction-pointer.yaml`
- Create: `packs/bmad/compaction-pointer.yaml`
- Create: `packs/superpowers/compaction-pointer.yaml`
- Create: `control/compaction-pointer/README.md`
- Create: `control/compaction-pointer/bh-dev-assist.yaml.example`
- Modify: `control/README.md`
- Modify: `packs/README.md` 或 `_template/README.md`（一行登记）

**bh-dev-assist 默认（不写死题名路径）：**

```yaml
compaction_pointer_version: 1
summary: 开发辅助 · 压缩后续跑
read_in_order: []
resume_hint: 确认 design-docs/bh-dev-assist 下当前题的 plan.md 与 agent_status.json，核对待办与 stage 后再继续；勿编造压缩前对话。本机可将具体文件写入 control/compaction-pointer/bh-dev-assist.yaml。
```

**chat：**

```yaml
compaction_pointer_version: 1
summary: 闲聊 Pack
read_in_order: []
resume_hint: 无固定产物时先向用户确认当前话题再继续。
```

**bmad / superpowers：** 同类空列表 + 一句 resume_hint。

**example：**

```yaml
compaction_pointer_version: 1
summary: 本机覆盖示例
read_in_order:
  - ../design-docs/bh-dev-assist/my-topic/plan.md
  - ../design-docs/bh-dev-assist/my-topic/agent_status.json
resume_hint: 核对待办与 stage 后再改代码
```

---

### Task 5: 模拟输出验收 + doctor 可选

- [x] **Step 1: 再跑一次模拟** — 已确认走 packs/bh-dev-assist/compaction-pointer.yaml，无 topicStage 扫描。
- [ ] **Step 2（可选）:** doctor 检查 — 未做（非阻断）。

---

## Spec coverage

- [x] 系统框架 + Pack 配置 + 本机覆盖  
- [x] 简洁 schema（无 pointer_file/also_read）  
- [x] 拆 topicStage  
- [x] 不切 Agent  
- [x] 对齐「配置列文件 → AI read」实践  

## Execution

用户要求：计划完成后**本会话逐步执行**（inline executing-plans）。不自动 git commit。
