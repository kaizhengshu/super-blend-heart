/**
 * 生成单文件 HTML：把三篇 paper、样式、脚本、图片全部内联进一个 .html。
 *   node build-single-html.cjs
 * 产物：blend-heart-技术分享.html（双击即可打开，不依赖 preview-server）
 */
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const ASSETS = path.join(__dirname, "../tech-share-2026-08-19/assets");
const OUT = path.join(ROOT, "blend-heart-技术分享.html");

const SOURCES = [
  { file: "paper-1-引言.md" },
  { file: "paper-2-设计.md" },
  { file: "paper-3-实践.md" },
];

const GROUP_META = {
  先把话说清: { id: "g1", group: "先把话说清" },
  现场卡在哪: { id: "g2", group: "现场卡在哪" },
  为什么是同一根因: { id: "g3", group: "为什么是同一根因" },
  怎么接住: { id: "g4", group: "怎么接住" },
  本机走一遍: { id: "g5", group: "本机走一遍" },
  接住了没有: { id: "g6", group: "接住了没有" },
};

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

function slug(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^\w\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function splitByH1(md, file) {
  const text = String(md || "").replace(/^\uFEFF/, "");
  const lines = text.split(/\r?\n/);
  const parts = [];
  let cur = null;
  let fence = false;

  for (const line of lines) {
    if (/^```/.test(line)) fence = !fence;
    const m = !fence && /^(#)\s+(.+)$/.exec(line);
    if (m && m[1] === "#") {
      if (cur) parts.push(cur);
      const title = m[2].trim();
      const meta = GROUP_META[title];
      cur = {
        id: meta ? meta.id : "g-" + slug(title),
        title,
        group: meta ? meta.group : title,
        file,
        bodyLines: [line],
      };
      continue;
    }
    if (!cur) {
      cur = { id: "g-preface", title: "前言", group: "先把话说清", file, bodyLines: [] };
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

function loadBook() {
  const chapters = [];
  for (const src of SOURCES) {
    const file = path.join(ROOT, src.file);
    const markdown = fs.readFileSync(file, "utf8");
    for (const part of splitByH1(markdown, src.file)) {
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

/** 去掉对本地服务器的依赖：SSE、轮询、/api 后备 */
function stripServerDeps(html) {
  let out = html;
  // 移除 /api/events 连接块
  const esStart = out.indexOf("const es = new EventSource");
  if (esStart !== -1) {
    const segStart = out.lastIndexOf("try {", esStart);
    const segEnd = out.indexOf("setInterval", esStart);
    if (segStart !== -1 && segEnd !== -1) {
      // 找到 setInterval 块结束 "}, 2500);"
      const close = out.indexOf("}, 2500);", segEnd);
      if (close !== -1) {
        out = out.slice(0, segStart) + out.slice(close + "}, 2500);".length);
      }
    }
  }
  // loadAll 里 fetch(/api/book) 的后备改为抛错（单文件应始终走内联数据）
  const fetchMark = 'const res = await fetch("/api/book");';
  const fetchAt = out.indexOf(fetchMark);
  if (fetchAt !== -1) {
    const start = out.lastIndexOf("\n", fetchAt) + 1;
    const endMark = 'await renderBook(data.chapters || [], { keepScroll });';
    const endAt = out.indexOf(endMark, fetchAt);
    if (endAt !== -1) {
      const end = out.indexOf("\n", endAt) + 1;
      const replacement =
        'throw new Error("单文件版无 /api/book，请带内联 bh-book 数据打开");\n';
      out = out.slice(0, start) + replacement + out.slice(end);
    }
  }
  return out;
}

const shell = fs.readFileSync(path.join(ROOT, "preview.html"), "utf8");
const html = stripServerDeps(injectBook(shell));
fs.writeFileSync(OUT, html, "utf8");
const size = (fs.statSync(OUT).size / 1024 / 1024).toFixed(2);
console.log(`wrote ${OUT} (${size} MB)`);
