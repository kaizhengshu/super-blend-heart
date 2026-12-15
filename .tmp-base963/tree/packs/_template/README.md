# Pack 脚手架

复制后改成你的 Pack：

```bash
cp -r packs/_template packs/<your-pack>
```

里面已经有 README、doc-index、system-capabilities、compaction-preserve 和 references。按下面做完即可开题用；细节与例外见 [新增 Pack](../../docs/howto/新增-Pack.md)。

## 你要做的事

1. **说明这个 Pack** — 改本目录 `README.md`；没有特有文档就让 `doc-index.yaml` 保持空表。  
2. **系统基础能力** — `system-capabilities.yaml`、`compaction-preserve.yaml` 一般不用动；要关邻近 AGENTS / 压缩保全，或要指定压缩后重读哪些文件时再改。  
3. **自用材料** — 需要就放进 `references/`；想让会话发现它们，在 doc-index 里登记。  
4. **登记** — 在 [`registry/packs.yaml`](../../registry/packs.yaml) 加一条（名称、入口 Agent、产物目录、技能路径、开题编号）。  
5. **入口 Agent** — 新建 `.opencode/agents/bh-<your-pack>.md`，只写角色和硬规则，不要堆路径清单。  
6. **有技能再挂** — 技能放在 `skills/pack/<id>/`，并在 packs.yaml 里挂上。  
7. **产物 seed（可选）** — 需要定制题内骨架时加 `artifact-seed.yaml`（可参考 `packs/bh-dev-assist/artifact-seed.yaml` 或 `_template/artifact-seed.yaml.example`）。  
8. **选 Pack 后口播（可选）** — 需要追加对人说明时，把 `welcome-after.md.example` 复制为 `welcome-after.md` 并改文案（接在系统表与收需求之后）。  
9. **Pack 叠加系统提示（可选）** — 本 Pack 特有短纪律：复制 `system-nudge.md.example` → `system-nudge.md`（`defaults.pack_system_nudge`）。跨 Pack 纪律改 [`registry/system-nudge.md`](../../registry/system-nudge.md)。长文仍走 Skill / doc-index。  
10. **检查** — `node tools/bh-doctor/index.mjs`，再用 `@bh-welcome` 选一次新 Pack 试开题。

有阶段流程、工人派工这类，是个别 Pack 自己的事，不在这份脚手架里。

## 流程一览

```mermaid
flowchart TB
  subgraph s1["内容层 · packs/你的Pack/"]
    direction TB
    A["① 复制脚手架<br/>命令：cp -r packs/_template packs/你的Pack<br/>得到：README · doc-index.yaml · system-capabilities.yaml<br/>compaction-preserve.yaml · references/"]
    B["② 改说明与发现表<br/>README.md → 写清本 Pack 做什么、产物在哪<br/>doc-index.yaml → entries 里每条含<br/>id / summary / when / path<br/>无特有文档则 entries: 空表，删掉示例"]
    C["③ 系统基础能力与压缩保全（按需）<br/>system-capabilities.yaml → capabilities：<br/>proximity_agents / compaction_preserve<br/>compaction-preserve.yaml →<br/>read_in_order: 要重读的文件列表<br/>resume_hint: 读完后确认什么<br/>一般保持默认即可"]
    D["④ 自用材料（按需）<br/>references/ 下放 md 等<br/>若要进会话发现表：<br/>回写 doc-index.yaml 的 path"]
    A --> B --> C --> D
  end

  subgraph s2["登记与宿主"]
    direction TB
    E["⑤ registry/packs.yaml 增一条<br/>label：开题菜单文案<br/>entry / entry_type / agent：入口<br/>output：../design-docs/你的Pack<br/>skills：技能目录或空列表<br/>route_id：不与已有冲突的编号"]
    F["⑥ .opencode/agents/bh-你的Pack.md<br/>frontmatter：description / mode / permission<br/>正文：角色 · 协议 · 硬门<br/>只写规则，不堆 packs 路径长名单<br/>agent 名与 packs.yaml 一致"]
    G["⑦ 技能（如有）<br/>目录：skills/pack/你的Pack/<br/>packs.yaml 填写 skills 路径<br/>需要时加 allow 前缀如 mypack-*"]
    E --> F --> G
  end

  subgraph s3["验证"]
    direction TB
    H["⑧ 跑通并开题试一次<br/>node tools/bh-doctor/index.mjs<br/>@bh-welcome 选新 route_id<br/>确认进到 bh-你的Pack"]
  end

  D --> E
  G --> H
```

更细的判定（要不要新建 Pack、vendor 怎么接）在 howto。题目录见 [paths](../../standards/dev/paths.md)；`output` 挂靠见 packs.yaml；[隔离](../../standards/dev/pack-isolation.md)。
