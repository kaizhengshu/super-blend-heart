# 新增按需技能

`hourly` 是按需技能目录名，不表示每小时自动执行。定时运行需另建任务。

## 1. 写技能正文

先检索现有技能，再创建：

```text
skills/hourly/my-skill/
  SKILL.md
  README.md       # 可选
  scripts/        # 可选
```

`SKILL.md` 包含 name、description，并写清触发条件、输入、输出、步骤、停止条件与验证方法。已有 ID 保持稳定；命名规则见 [naming](../../standards/platform/naming.md)。

## 2. 选择挂载范围

| 用途 | 配置 |
| --- | --- |
| 仅某个 Pack 使用 | 该 Pack 的 `pack.yaml` → `skills` |
| 所有已选 Pack 会话共用 | `registry/skill-mounts.yaml` → `pack_common_skills` |
| 未选 Pack 也需要 | 同文件 → `common_skills` |
| 用户本机追加 | 控制台 Skills 页，写用户目录 `skill-mounts.yaml` |
| 单个定时任务 | 任务的 `skillPaths` |

用户项只追加到默认项，不能删除仓库默认项。相对路径以底座根解析，用户外部目录可用绝对路径；不要假设托管 OpenCode 会自动读取原生用户 Skills 目录。

用户目录的 `skill-mounts.yaml` 也支持仅向指定 Pack 追加目录：

```yaml
version: 1
common_skills: []           # 所有会话
pack_common_skills: []      # 已选 Pack 的会话
packs:
  superpowers:
    - skills/local/my-superpowers-skill
  mattpocock: []
```

上述路径须已存在并包含 `SKILL.md`。控制台页面编辑两组公共路径时会保留 `packs`；指定 Pack 的路径可直接编辑 YAML。会话工具在下次查询/调用时重读路径；清空该 Pack 数组可移除用户追加项。修改前已读入对话的技能正文仍保留在历史消息中。

通过 `start-bh-web.bat` 或 `node tools/bh-opencode.mjs` 启动的宿主只按底座配置挂载技能，保留原有模型配置和登录数据。普通 `opencode` 命令仍采用 OpenCode 自己的用户目录扫描规则。

## 3. 添加发现入口

需要按场景发现的正文可登记到 Pack 的 `doc-index.yaml`；跨 Pack 公共内容才登记到 [公共索引](../../registry/doc-index.yaml)。

```yaml
entries:
  my-skill:
    summary: 一句话用途
    path: skills/hourly/my-skill/SKILL.md
    when: 明确的触发条件
    kind: hourly
```

索引负责发现，不会自动授予 skill 工具权限；技能可调用性还取决于挂载与 `allow`。斜杠命令为可选薄入口。

## 4. 验证

```bat
node tools/bh-doctor/index.mjs --catalog
node tools/bh-doctor/index.mjs --json
```

在目标 Pack 的新会话实际调用，核对技能名、权限和产物路径。任务交付文档归当前题目录，技能本身留在技能目录。
