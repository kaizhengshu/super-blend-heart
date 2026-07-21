---
description: 停下自动续跑 / 全力干推进；人工必停
agent: bh-dev-assist
---

# /bh-stop

立刻停止本会话的自动续跑与「全力干」推进。

## 你要做的

1. **先调用工具** `bh_runtime_stop`（钉死 session stop 旗标，idle 弱续跑立即失效）。  
2. 用人话确认：「好，先停手，不再自动续跑。」  
3. 若有 `agent_status.json`，标一下当前 stage / 未决项，方便下次续。  
4. 不要再发续跑向内部推进，除非人明确再说「继续」或 `/bh-start-work`。

本命令**始终可用**，不依赖 `bh-dev-assist.yaml` 里 `goal` / `runtime.continuation` 是否开启。
