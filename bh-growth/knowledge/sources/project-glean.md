# 来源卡 · jaypetez/glean

- 类型：工具（digest Agent）
- 热度：较低（新项目，star 待核）；形态匹配度高
- URL：https://github.com/jaypetez/glean
- 收录：2026-09-02（W36）
- 标签：#工具 #digest #自托管
- 状态：已读（README 级）

## 一句话定位

自托管、可插拔的个人「信号清扫 Agent」：RSS/抓取/搜索/API → LLM 管道（dedup/rank/summarize/apply_skill）→ 定时送达各 sink（含 markdown 文件）。

## 为什么值得收

与 ai-radar「源 → LLM → 简报 → 归档」形态几乎同构，其 feed/pipeline 设计可直接借鉴；公司允许 Docker 时可试跑。

## 可复用 / 可借鉴点

- YAML feed 配方 + 管道阶段（去重/分级/摘要）思路
- per-source 模型路由（便宜模型去噪、贵模型精读）
- 失败告警与 run 历史（可审计）
