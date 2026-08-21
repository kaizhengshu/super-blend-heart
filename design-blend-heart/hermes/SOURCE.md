# Hermes 源码镜像说明

## 放哪

```text
design-blend-heart/hermes/source/    ← 上游整仓镜像（与 omo/ 同级策略）
```

- **设计文档**（`README.md`、`QUICKSTART-3MIN.md`、`modules/`）可提交 git。  
- **`source/`** 写入根 `.gitignore`，本机按需下载，不当普通子目录提交。

## 怎么下

```powershell
# 推荐：浅 clone
git clone --depth 1 https://github.com/NousResearch/hermes-agent.git design-blend-heart/hermes/source

# 或 zip（网络慢时可用）
Invoke-WebRequest -Uri "https://github.com/NousResearch/hermes-agent/archive/refs/heads/main.zip" -OutFile hermes-agent.zip
Expand-Archive hermes-agent.zip -DestinationPath design-blend-heart/hermes/_tmp
# 将 _tmp/hermes-agent-main 内容移到 source/
```

## 怎么更新

```powershell
cd design-blend-heart/hermes/source
git pull --depth 1
# 或重新 clone 覆盖
```

## 版本记录

| 日期 | 来源 | 备注 |
|------|------|------|
| 2026-07-23 | [main @ NousResearch/hermes-agent](https://github.com/NousResearch/hermes-agent) | 首次镜像；自 zip 解压 + 补全 `tools/` |

## 与 vendor/ 的区别

| 位置 | 用途 |
|------|------|
| `blend-heart/vendor/` | 底座**运行时**依赖的方法包（BMAD、superpowers…） |
| `design-blend-heart/hermes/source/` | **架构参考**用上游镜像，不进 OpenCode 默认上下文 |
