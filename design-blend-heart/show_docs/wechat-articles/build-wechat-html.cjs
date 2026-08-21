/**
 * 生成单文件 HTML：把微信三篇 md、样式、脚本、图片全部内联进一个 .html。
 *   node build-wechat-html.cjs
 * 产物：blend-heart-微信三篇.html（双击即可打开，不依赖预览服务器）
 */
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const ASSETS = path.join(__dirname, "../tech-share-2026-08-19/assets");
const OUT = path.join(ROOT, "blend-heart-微信三篇.html");

const SOURCES = [
  { file: "01-为什么做-上.md", id: "g1", group: "上 · 为什么做" },
  { file: "02-怎么设计-中.md", id: "g2", group: "中 · 怎么设计" },
  { file: "03-怎么用-下.md", id: "g3", group: "下 · 照着做" },
];

function mime(ext) {
  return (
    {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".svg": "image/svg+xml",
      ".gif": "image/gif",
    }[ext] || "application/octet-stream"
  );
}

function safeAsset(name) {
  const base = path.basename(name);
  if (!/^[A-Za-z0-9._-]+\.(png|jpe?g|webp|svg|gif)$/i.test(base)) return null;
  const file = path.normalize(path.join(ASSETS, base));
  if (!file.startsWith(path.normalize(ASSETS))) return null;
  return file;
}

function inlineAssets(md) {
  return String(md || "").replace(/\]\(\/assets\/([^)]+)\)/g, (all, name) => {
    const file = safeAsset(name);
    if (!file || !fs.existsSync(file)) return all;
    const buf = fs.readFileSync(file);
    return `](data:${mime(path.extname(file))};base64,${buf.toString("base64")})`;
  });
}

function slug(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^\w\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function splitByH1(md, meta) {
  const text = String(md || "").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/);
  const parts = [];
  let cur = null;
  let fence = false;

  for (const line of lines) {
    if (/^```/.test(line)) fence = !fence;
    const m = !fence && /^(#)\s+(.+)$/.exec(line);
    if (m) {
      if (cur) parts.push(cur);
      cur = {
        id: meta.id,
        title: m[2].trim(),
        group: meta.group,
        file: meta.file,
        bodyLines: [line],
      };
      continue;
    }
    if (!cur) {
      cur = {
        id: meta.id,
        title: path.basename(meta.file),
        group: meta.group,
        file: meta.file,
        bodyLines: [],
      };
    }
    cur.bodyLines.push(line);
  }
  if (cur) parts.push(cur);

  return parts.map((p) => ({
    id: p.id,
    title: p.title,
    group: p.group,
    file: p.file,
    markdown: p.bodyLines.join("\n").replace(/^\n+/, ""),
  }));
}

function loadBook() {
  const chapters = [];
  for (const src of SOURCES) {
    const file = path.join(ROOT, src.file);
    const markdown = fs.readFileSync(file, "utf8");
    for (const part of splitByH1(markdown, src)) {
      chapters.push(part);
    }
  }
  return chapters;
}

function injectBook(html) {
  const chapters = loadBook().map((ch) => ({
    id: ch.id,
    title: ch.title,
    group: ch.group,
    file: ch.file,
    markdown: inlineAssets(ch.markdown),
    error: null,
  }));
  const payload = JSON.stringify({ chapters, mtimes: {} }).replace(/</g, "\\u003c");
  return html.replace(
    '<script type="application/json" id="bh-book">null</script>',
    `<script type="application/json" id="bh-book">${payload}</script>`,
  );
}

function inlineVendor(html) {
  const marked = fs.readFileSync(path.join(ROOT, "vendor/marked.min.js"), "utf8").replace(/<\/script/gi, "<\\/script");
  const mermaid = fs
    .readFileSync(path.join(ROOT, "vendor/mermaid.min.js"), "utf8")
    .replace(/<\/script/gi, "<\\/script");
  return html.replace("__MARKED_INLINE__", marked).replace("__MERMAID_INLINE__", mermaid);
}

const shell = fs.readFileSync(path.join(ROOT, "template.html"), "utf8");
const html = inlineVendor(injectBook(shell));
fs.writeFileSync(OUT, html, "utf8");
const size = (fs.statSync(OUT).size / 1024 / 1024).toFixed(2);
console.log(`wrote ${OUT} (${size} MB)`);
