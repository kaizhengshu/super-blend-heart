<template><main class="page guide"><h1>以 mattpocock 为例：接入你的 Pack</h1><p class="lead">准备好资料后，打开 OpenCode，切换到 <code>bh-rongrong</code>，再按图完成整理、检查和确认。</p><div class="flow"><span>准备资料</span><b>→</b><span>打开 OpenCode<br>切换 rongrong</span><b>→</b><span>整理 Pack</span><b>→</b><span>检查确认</span></div><section><h2>1 · 准备 5 项资料</h2><ul><li><strong>名称</strong>：mattpocock</li><li><strong>分类</strong>：研发类</li><li><strong>作者</strong>：你的名字</li><li><strong>用途</strong>：代码审查与工程实践</li><li><strong>流程资料</strong>：文档、示例、规则或已有技能</li></ul></section><section><h2>2 · 发给 bh-rongrong</h2><pre>我有一套流程要接入 Pack。
名称：mattpocock；分类：研发类；作者：我的名字；用途：代码审查与工程实践。
原料资料：&lt;粘贴资料或说明目录&gt;。
请按 mattpocock 的目录结构协助整理，先告诉我缺什么，再生成配置、说明、技能和最小测试。</pre></section><section><h2>3 · 最终目录</h2><pre>packs/mattpocock/
├─ pack.yaml          ★ 必填：元数据
├─ README.md          ★ 必填：使用说明
├─ skills/             可选：技能
├─ agents/             可选：专属 Agent
├─ docs/               可选：详细资料
└─ tests/              建议：最小检查</pre><p class="tip">★ 两个必填文件缺一不可；有技能或 Agent 时再添加对应目录。</p></section><section><h2>4 · 确认可用</h2><p>让融融提供检查命令和结果，你亲自用真实任务验证，再通过 Git 分支、提交和合并共享。</p></section></main></template>
<style scoped>.guide{max-width:960px;margin:auto;padding:30px}.lead{font-size:16px;color:#475569}.flow{display:flex;gap:12px;align-items:center;justify-content:center;margin:24px 0;padding:18px;background:#eef6ff;border-radius:12px;color:#145ea8;font-weight:600}.flow span{padding:10px 14px;background:white;border-radius:8px;box-shadow:0 1px 4px #0001}.flow b{font-size:20px}section{margin:24px 0}h2{font-size:18px}li{margin:8px 0}pre{padding:18px;background:#f6f8fb;border:1px solid #e2e8f0;border-radius:10px;line-height:1.65;overflow:auto}code{background:#eef2f7;padding:2px 5px;border-radius:4px}.tip{color:#64748b}</style>


