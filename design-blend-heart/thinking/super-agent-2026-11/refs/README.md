# refs · 资料快照

这里放抓取到的原文快照（`.md` 正文 + `.html` 原始页），用于「以后不用重抓、结论可回溯」。

## 怎么再加一份

```bash
node ../scripts/fetch-material.mjs <url> --name <短名>
```

支持：

| 类型 | 处理方式 |
|---|---|
| 普通网页 | 跟随跳转、桌面 UA、抽 title/description/正文段落 |
| 公众号（mp.weixin.qq.com） | 定位 `#js_content` 容器后抽正文 |
| 小红书分享链（xhslink.cn / xiaohongshu.com） | 移动端 UA + 分享 token，从 `__INITIAL_STATE__` 取笔记正文 |

## 已知边界

- **只认公开/分享链接**：需要登录才能看的笔记、付费墙、需要验证码的站点，抓不到；不做登录绕过。
- **图片型笔记**：正文在图片里时只能拿到标题/简短描述，需要 OCR 才能读全。
- **快照会占空间**：`.html` 是原始页，长文可能几百 KB，按需清理。
- **低频使用**：同一站点不要连续抓，避免触发风控。

## 当前快照

| 文件 | 来源 | 说明 |
|---|---|---|
| `xhs-deepseek-super-agent.md` | 小红书分享链 | DeepSeek Super-agent 笔记，正文与官方文章一致 |
| `xhs-images/` | 同上 | 12 张配图（这篇的精华在图里：架构总图、实验数据、原型边界） |
| `wechat-agent-paradigm.md` | 公众号「月牙寂」 | Agent 范式全景三视角 |
| `zhidongxi-super-agent.md` | 智东西（网易号） | Super-agent 五模块 + 实验数据 |
