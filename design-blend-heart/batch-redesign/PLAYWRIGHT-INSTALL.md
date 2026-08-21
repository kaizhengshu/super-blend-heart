# Playwright 浏览器安装（国内镜像）

Playwright **默认不从 GitHub 下载**，而是从 Microsoft CDN（`cdn.playwright.dev`）拉 **Chrome for Testing** 压缩包。国内常慢或超时。

## 推荐：npmmirror 镜像（已验证）

PowerShell：

```powershell
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\ms-playwright" -ErrorAction SilentlyContinue
$env:PLAYWRIGHT_DOWNLOAD_HOST = "https://cdn.npmmirror.com/binaries/playwright"
# 注意：不要单独设 PLAYWRIGHT_CHROMIUM_DOWNLOAD_HOST，新版路径会 404
npx playwright install chromium
```

或：

```powershell
npm run install:browsers
```

## 与 GitHub 的关系

| 来源 | 说明 |
|------|------|
| `cdn.playwright.dev` | Playwright 官方默认 |
| `cdn.npmmirror.com/binaries/playwright` | 国内镜像，目录结构与官方 CDN 一致 |
| [GoogleChromeLabs/chrome-for-testing](https://github.com/GoogleChromeLabs/chrome-for-testing) | Chromium **上游**在 GitHub，但 Playwright 安装器**不直接**用该地址；需手动解压并设 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` |

## 备选：用本机 Chrome / Edge（免下载）

若已安装浏览器，可在脚本里用 `channel: 'chrome'` 或 `'msedge'`，跳过 `playwright install`。

## 验证

```bash
node verify-demo.mjs
```
