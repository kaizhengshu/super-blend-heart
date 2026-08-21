# 弱催办策略（本机）



| 文件 | 用途 |

|------|------|

| [`continuation.yaml`](./continuation.yaml) | **怎么催**（有界 / incomplete / 默认文案） |

| [`continuation.yaml.example`](./continuation.yaml.example) | 同上模板（对照） |



### 与 system-capabilities 不重复



| 层 | 问什么 | 文件 |

|----|--------|------|

| **挂不挂** | 这个 Pack 要不要装弱催办引擎 | `registry/system-capabilities.yaml` default ⊕ `packs/<id>/system-capabilities.yaml` |

| **怎么催** | 次数 / 冷却 / incomplete / 文案 | 本文件；Pack 仅可盖 `nudge.message` / `nudge.agent` |



真催 = Pack（或 registry default）挂上 `weak_continuation: true`。



合并：`代码 defaults ＜ continuation.yaml ＜ packs/<id>/continuation.yaml`（白名单）。



兼容（缺本文件时依次尝试）：`policy.yaml` → `default.yaml` → `control/continuation.yaml`（根目录旧路径）。



已移除 `enabled`：旧文件若仍含该键，解析时会 warn 并忽略。

