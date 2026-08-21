// 统计公众号三篇的字数与标题层级
const fs = require("fs");
const path = require("path");
const dir = path.join(__dirname, "show_docs", "wechat-articles");
const files = ["01-为什么做-上.md", "02-怎么设计-中.md", "03-怎么用-下.md"];
for (const f of files) {
  const md = fs.readFileSync(path.join(dir, f), "utf8");
  const text = md.replace(/```[\s\S]*?```/g, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "");
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const h1 = (md.match(/^#\s/gm) || []).length;
  const h2 = (md.match(/^##\s/gm) || []).length;
  const h3 = (md.match(/^###\s/gm) || []).length;
  const imgs = (md.match(/!\[/g) || []).length;
  const mmd = (md.match(/```mermaid/g) || []).length;
  console.log(f, "| CJK:", cjk, "| h1:", h1, "| h2:", h2, "| h3:", h3, "| imgs:", imgs, "| mermaid:", mmd);
}
