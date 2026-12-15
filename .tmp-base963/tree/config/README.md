# config/

**本机必填** — 不填则底座无法正经找业务仓 / 开工。有合理默认、按需才改的放 `control/`。

| 文件 | 用途 | 提交 |
|------|------|------|
| [`project_map.md`](./project_map.md) | 系统 ID ↔ 本机路径（+ 探索指南） | **勿提交** |
| [`project_map.example.md`](./project_map.example.md) | 模板：`cp config/project_map.example.md config/project_map.md` | 可提交 |

新机器：

```bash
cp config/project_map.example.md config/project_map.md
# 再改「路径」列
```

以后同类本机硬依赖（如工具链路径）也可进本目录；**不要**把 Pack 选择、弱催办等可默认项塞进来（那些在 `control/`）。
