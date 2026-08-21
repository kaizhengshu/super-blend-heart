# blend-heart 技术分享

论证链：提出 → 分析 → 解决 → 验证 → 回扣。侧栏六组。

## 预览（开发）

```text
cd show_docs/blend-heart-tech-share
node preview-server.cjs
```

打开 http://127.0.0.1:8767/

## 单文件 HTML（交付）

```text
node build-single-html.cjs
```

产物 `blend-heart-技术分享.html`：正文、样式、脚本、图片全部内联，不依赖本地服务器，可直接双击打开或发给别人。

## 源稿

| 组 | 源稿 |
|----|------|
| 先把话说清 · 现场卡在哪 · 为什么是同一根因 | `paper-1-引言.md` |
| 怎么接住 | `paper-2-设计.md` |
| 本机走一遍 · 接住了没有 | `paper-3-实践.md` |
