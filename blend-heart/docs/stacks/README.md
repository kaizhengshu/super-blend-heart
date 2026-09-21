# 技术栈文档

按任务读取相关单文件。当前只有 [Java / 后台](java/README.md) 的核对指南；它不是已颁布的公司统一编码规范。

| 目录 | 用途 |
| --- | --- |
| [java](java/README.md) | 进仓、接口、分层、事务、日志和测试核对 |
| [_template](_template/README.md) | 新技术栈文档模板 |

当前公共 doc-index 没有 `doc-java-backend` 条目，不应宣称该索引已自动挂载。若某 Pack 需要自动发现，应在其 doc-index 登记；真正跨 Pack 的内容才进公共 [registry/doc-index.yaml](../../registry/doc-index.yaml)。

新增栈时说明适用范围、事实来源和仓库差异，不把待制定规范写成强制标准。跨栈约定见 [standards](../../standards/)。
