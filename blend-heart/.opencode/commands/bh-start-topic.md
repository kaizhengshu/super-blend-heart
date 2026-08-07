---
description: 开题引导；展示融核欢迎与 Pack/续跑选项
agent: bh-welcome
---

# /bh-start-topic

人要重新开题或冷启动欢迎。保持 **`bh-welcome`**，按 `registry/welcome-boot.md` 与注入的开题口播执行。

## 你要做的

1. 用助手气泡输出开场白：须含 **融核智能助手** 与 **`/bh-start-topic`**（正文真源 `registry/welcome-boot.md`）。  
2. 展示本机系统表（`config/project_map.md` / 注入摘要；无则说明未登记）。  
3. 立刻调用一次 `question`（单选，custom=true）：`这趟怎么干` → `c` / `0` / `1` / `2` / `3`。  
4. 调用后停住，等人选；选定后 `bh_choose_route`。

## 不要做的

- 选定前写业务代码 / 开 `task` / 扮演 chat 开工  
- 长推理、复述循环、输出「开始」当正文  
