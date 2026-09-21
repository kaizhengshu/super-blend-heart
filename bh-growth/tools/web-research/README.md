# Web Research

为 JavaScript 渲染页面提供 Playwright 采集兜底。普通研究优先使用可引用的搜索结果、官方文档或 API；浏览器采集不能代替来源核验。

```powershell
cd tools/web-research
npm install
npm run capture -- "https://example.com" --out captures/example --screenshot
```

脚本优先复用本机 Chrome/Edge，亦可通过 `BH_BROWSER_PATH` 指定浏览器。输出 `page.json`，可选完整页面截图；`captures/` 不提交。
