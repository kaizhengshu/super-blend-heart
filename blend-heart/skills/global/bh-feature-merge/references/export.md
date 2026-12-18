# 外网打包与合并说明书

## 判断范围

从外网 blend-heart 根执行，命令示例使用 cmd。出包需要 Node、Git 和 Python 3（Windows 使用 py）。公司合入只需 Node。优先使用上次明确验收的 snapshot 目录，不能把“最近生成”视为“已验收”。不要以当前 HEAD 冒充上次交付。首次无历史时只能生成全量起点，旧功能补合按 SKILL.md 的 --port 处理。

- full 带上全部可分发源码。已有起点时也要指定 --base，说明书只展开变更。
- partial 必须指定 --base。默认带上全部变化。单功能包重复使用 --include 限定路径、目录或 glob，相对 blend-heart。纳入调用方、注册、测试、依赖与改名前路径。暂缓文件不要选入。
- 包含 Git 已跟踪文件的当前工作树内容及未忽略的新文件。排除 vendor、本机配置、运行态、私有技能、常见密钥与构建产物。检查预览和 diff，核对隐藏敏感信息、个人路径、无关未提交内容和被忽略的依赖。混有其他功能的单文件先在独立干净副本整理，勿直接发送。检查新增和删除是否只是改名。
- 默认仅同步 blend-heart 代码。跨根设计文档的必要结论写进说明书。不要将整个工作区、snapshot 或内部资料随 ZIP 发送。

## 准备研发说明

外网模型阅读设计与实现、调用链、变更前后行为和实测输出，在 bh-releases 生成本批独立 JSON。参考 ../templates/brief.example.json 的五个字段，替换全部示例。不能猜公司现状。steps 按顺序列相对路径、符号、旧行为和新行为、可与公司合并的最小改动点；多个功能分段说明。preserve 写已知兼容约束、不能覆盖的公司行为和待确认项。tests 为每项列命令或人工操作、预期及失败处理。results 写真实执行结果及未测原因。不要让公司模型从上千行补丁自行推断业务目的。

## 命令

先给相同参数加 --preview 获取范围和摘要，不写包。检查内容后去掉 --preview 并提供 --brief。以下示例的批次名需换成未使用的小写英文、数字、连字符组合。

```bat
node skills/global/bh-feature-merge/scripts/pack.mjs --mode full --name bh-start --brief ../bh-releases/start.json
node skills/global/bh-feature-merge/scripts/pack.mjs --mode partial --name bh-next --base ../bh-releases/bh-start/snapshot --include "tools/example" --include "verification/scripts/test-example.mjs" --brief ../bh-releases/next.json
node skills/global/bh-feature-merge/scripts/pack.mjs --mode full --name bh-third --base ../bh-releases/bh-next/snapshot --brief ../bh-releases/third.json
```

第二、三条只在上一批已验收后依次使用。默认输出 ../bh-releases/批次名/。package 是 ZIP 的展开内容，snapshot 是本批验收后对应的完整外网状态。增量包内不含未选文件；本地 snapshot 保留暂缓部分的旧内容。不得手工改包或快照。

## 出包后

1. 读回 package/合并说明.md。检查首批与升级入口、功能顺序、diff 链接、删除候选、离线依赖、预期及未验项目。patches 是审阅材料，不直接执行。全量起点无法推断历史变化。
2. 另解压 ZIP，运行 node skills/global/bh-feature-merge/scripts/verify-package.mjs "<解压目录>"。摘要用于一致性核对，来源须另行确认。
3. 给用户 ZIP、说明书链接、ZIP SHA-256、基于哪批、未验证风险和需保留的快照位置。只交付 ZIP 和摘要，不自动发邮件。每次只推进一批。内网确认 finalize 后再使用这批 snapshot。若有暂缓，按确认范围从原基线重新出包。内网拒绝某个改动并永久保留公司版本时，照常记录该外网版本。
