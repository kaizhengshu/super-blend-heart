#!/usr/bin/env bash
# 控制台 API · 实连 OpenCode（非 stub）
# Console API 将自动启动专用 opencode serve（动态端口，与用户 IDE 实例隔离）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export BH_BATCH_STUB=0
echo "BH_BATCH_STUB=0 (实连 · 控制台自管 opencode serve)"
echo "启动后将自动 spawn 专用 OpenCode 客户端（动态端口）"
cd "$ROOT"
exec node "$(dirname "$0")/index.mjs" "$@"
