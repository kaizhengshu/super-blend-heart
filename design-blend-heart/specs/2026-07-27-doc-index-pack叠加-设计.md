# doc-index · 公共 + Pack 特有叠加（设计）

> **路径已退役（2026-07-30）：** 勿再按本文使用 systems/ · control/runtime/ · systems-graph。现行见 [CURRENT.md](../CURRENT.md) 与 [2026-07-30-目录清理-systems与runtime退役.md](./2026-07-30-目录清理-systems与runtime退役.md)。

> 状态：**已签收并落地 P0**（合并进 `LoadResult.contextPack` + doctor；宿主 sticky 目录注入已接上，超出原 D7「注入另开」）  
> 日期：2026-07-27（实现 2026-07-28）  
> 范围：约定/地图发现表如何按 Pack 叠加；**不**把整份 LoadResult 写入 topic。  
> 前置共识：doc-index = 文档按需加载索引；默认共用一份；Pack 可自配；**合并 + 同 id Pack 优先**（不做整文件覆盖）。
> 运行时契约：`blend-heart/standards/platform/doc-index.md` · `bh-doc-index-lib.js`

---

## 1. 目标

1. 保留公司级 **公共** `systems/doc-index.yaml`（地图、路径、规范、配套 hourly）。  
2. 允许各 Pack 提供 **特有** index，只表达本方法论额外/改写的发现项。  
3. 装载时合成 **有效 INDEX** → 写入 `LoadResult.contextPack`（session / onDemand）。  
4. 为后续「宿主消费 contextPack（至少 session 进提示）」留同一形状，不依赖 Agent 文案绕路。

非目标：

- 整表替换公共 INDEX  
- 把完整 LoadResult 落盘进 topic 当提示词  
- 用 Pack index 替代 `packs/<pack>/` 阶段正文  

---

## 2. 分工（不变）

| 用途 | 真源 |
|------|------|
| 开题选 Pack | `@bh-welcome` + `registry/packs.yaml` |
| 怎么做 | `packs/<pack>/` + Pack skills |
| 约定/地图按需读 | **有效 INDEX**（公共 ⊕ Pack） |

---

## 3. 文件与登记

### 3.1 公共（必有）

```text
systems/doc-index.yaml
```

字段：`doc_index_version` · `entries.<id>.{summary,path,when,kind?}`（**无 presets**；目录全表注入，`when` 控读全文）

### 3.2 Pack 特有（可选）

默认路径（约定）：

```text
packs/<packId>/doc-index.yaml
```

亦可在 `registry/packs.yaml` 显式声明（便于非默认路径）：

```yaml
packs:
  bh-dev-assist:
    # …
    doc_index: packs/bh-dev-assist/doc-index.yaml   # 可选；缺省则尝试默认路径；文件不存在 = 无叠加
```

Pack 文件形状（与公共同构，可更瘦）：

```yaml
doc_index_version: 1

# 可选：从有效表中去掉某些公共 id（显式，默认不用）
# exclude_ids:
#   - doc-java-backend

entries:
  pack-foo-guide:
    summary: 本 Pack 特有发现项
    path: packs/bh-dev-assist/references/foo.md
    when: 走本 Pack 某某阶段时
```

规则：

- **无文件 / 未声明** → 仅用公共（现状兼容）。  
- Pack **不必**复制公共 entries。  
- `path` 仍相对 `blend-heart/`。

---

## 4. 合并算法（装载器）

输入：`mode`、`packId`（guide 无 pack 叠加）。

### 4.1 entries

```text
effective.entries = copy(public.entries)

若 mode == pack 且存在 packIndex:
  对每个 id in packIndex.exclude_ids:
    delete effective.entries[id]
  对每个 (id, entry) in packIndex.entries:
    effective.entries[id] = entry    # 同 id → Pack 覆盖整条
```

| 情况 | 结果 |
|------|------|
| 仅公共 | 保留 |
| 仅 Pack | 追加 |
| 同 id | **Pack 覆盖**（summary/path/when/kind 整条替换） |
| exclude | 从有效表删除该公共（或已有）id |

**禁止**「Pack 文件存在则忽略整个公共文件」。

### 4.2 presets（已删除）

不再使用 `presets.base`。有效 INDEX **全表**进入 `contextPack.onDemand` 与 sticky 目录；是否读正文只看 `when`。

### 4.3 写入 LoadResult.contextPack

与现逻辑相同，数据源改为 **effective**：

| 档 | 内容 |
|----|------|
| `stable` | 仍至少 `AGENTS.md`（威胁扫描） |
| `session` | 空（兼容字段；不再由 presets 填充） |
| `onDemand` | 全部 `effective.entries` → id/summary/path/when/kind |
| guide 模式 | 不读 Pack index；可不装 doc-index session/onDemand（保持现状） |

合并元数据（建议写入 contextPack，便于调试）：

```yaml
indexSources:
  public: systems/doc-index.yaml
  pack: packs/<id>/doc-index.yaml | null
  merge: id-override
```

---

## 5. 宿主消费（分阶段）

| 阶段 | 做什么 |
|------|--------|
| **P0（已落地）** | 装载器按 §4 合并；doctor 校验；debug JSON 可见 effective |
| **P1（已接 sticky）** | 宿主将 `contextPack.session` 目录注入会话（`[bh-doc-index]`）；压缩丢首轮后重注；onDemand 仍按 when `read` |
| **不采用** | 整份 LoadResult 写入 topic 当提示词 |

`AGENTS.md` / Agent 文案：继续约定「约定与地图经 INDEX 按需读」；P1 后可改为「以 LoadResult.contextPack 声明为准」，避免双真源。

---

## 6. 校验（bh-doctor）

1. 公共 `doc-index.yaml` 存在；entries path 存在（`project_map.md` 本机可缺则 warn）。  
2. 若 Pack 声明或默认路径存在 pack index：  
   - YAML 可解析；entries 字段齐全；path 存在。  
   - `exclude_ids` 均曾出现在公共或 Pack entries（排除未知 id → fail）。  
   - （无 presets 校验）
3. `--catalog` 可打印：按 pack 模拟 merge 后的列表（可选）。

---

## 7. 示例

**公共（节选）** 仍含 `doc-paths`、`doc-conventions`…

**`packs/bmad/doc-index.yaml`（示意）**

```yaml
doc_index_version: 1
entries:
  bmad-workflow-map:
    summary: BMAD 阶段与产物地图（本 Pack）
    path: packs/bmad/README.md
    when: 使用 BMAD 走需求到落地、不清楚阶段产物时
```

合并后：公共条目仍在；多 `bmad-workflow-map`；sticky 注全表。

---

## 8. 实现触点（签收后）

| 触点 | 改动 |
|------|------|
| `bh-load-result-lib.js` → `buildContextPack` | 读公共 + 可选 Pack；§4 合并 |
| `bh-pack-mount-lib` / packs.yaml 解析 | 可选字段 `base_index` |
| `standards/platform/doc-index.md` | 升格为「公共 ⊕ Pack」契约 |
| `tools/bh-doctor` | §6 |
| 各 Pack | 按需新增 `packs/<id>/doc-index.yaml`（可先空着） |

---

## 9. 决策摘要（请签收）

| # | 决策 |
|---|------|
| D1 | **doc-index** = 按需文档发现表；默认公共一份（原名 base-index 已弃用） |
| D2 | Pack 可可选叠加；默认路径 `packs/<pack>/doc-index.yaml` |
| D3 | **合并**；同 id **Pack 覆盖**；整文件覆盖 **禁止** |
| D4 | 隐藏公共项仅允许 **`exclude_ids`** |
| D5 | **无 presets**；有效 INDEX 全表进 onDemand + sticky；`when` 控读全文 |
| D6 | 合成结果进 `LoadResult.contextPack`；topic **不**存完整 LoadResult |
| D7 | 注入提示词：宿主 sticky 目录摘要（id+summary+when+path）；非全文 LoadResult |

---

## 10. 签收

- [x] D1–D7 通过  
- [x] 运行时契约 + P0 合并 + doctor + sticky 目录注入
```
