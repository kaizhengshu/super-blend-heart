# 来源卡 · Running Codex safely at OpenAI

- 类型：文章（官方工程治理）
- 热度：官方博客；被各类 Agent 安全设计清单收录
- URL：https://openai.com/index/running-codex-safely/
- 收录：2026-09-02（W36）
- 标签：#治理 #审计 #企业落地 #安全
- 相关笔记：[[knowledge/notes/治理三件套]]
- 状态：已读

## 一句话定位

OpenAI 自述如何用「控制面」治理内部 Codex：有界环境、审批分层、网络/命令策略、托管配置、agent 级遥测与 AI 分诊。

## 为什么值得收

「安全受限」的正确写法范本：把安全写成正面控制面设计；可直接映射到文章 03 骨架与底座治理能力清单。

## 可复用 / 可借鉴点

- 控制面六要素（沙箱/审批/网络/命令分级/托管配置/遥测）
- 审批 + 沙箱分层、Auto-review 低风险放行思路
- agent-native 遥测（OTel → SIEM/合规）与 AI 分诊兜底
