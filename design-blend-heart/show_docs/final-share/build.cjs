/** 生成单文件 HTML：把 final-share/tech-share.md 内联图片后打进 preview 壳。
 *  运行：node build.cjs
 *  产物：融合进化—万法皆插件提效实践.html（双击打开）
 */
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const ASSETS = path.join(ROOT, "../tech-share-2026-08-19/assets");
const SHELL = path.join(ROOT, "../blend-heart-tech-share/preview.html");
const SOURCE = path.join(ROOT, "tech-share.md");
const OUT = path.join(ROOT, "融合进化—万法皆插件提效实践.html");
const TITLE = "blend-heart 融核进化——万法皆插件提效实践";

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
      cur = { id: "g-" + slug(title), title, group: title, file, bodyLines: [line] };
      continue;
    }
    if (!cur) cur = { id: "g-preface", title: "前言", group: "前言", file, bodyLines: [] };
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

function stripServerDeps(html) {
  let out = html;
  const esStart = out.indexOf("const es = new EventSource");
  if (esStart !== -1) {
    const segStart = out.lastIndexOf("try {", esStart);
    const segEnd = out.indexOf("setInterval", esStart);
    if (segStart !== -1 && segEnd !== -1) {
      const close = out.indexOf("}, 2500);", segEnd);
      if (close !== -1) out = out.slice(0, segStart) + out.slice(close + "}, 2500);".length);
    }
  }
  const fetchMark = 'const res = await fetch("/api/book");';
  const fetchAt = out.indexOf(fetchMark);
  if (fetchAt !== -1) {
    const start = out.lastIndexOf("\n", fetchAt) + 1;
    const endMark = 'await renderBook(data.chapters || [], { keepScroll });';
    const endAt = out.indexOf(endMark, fetchAt);
    if (endAt !== -1) {
      const end = out.indexOf("\n", endAt) + 1;
      out = out.slice(0, start) + 'throw new Error("单文件版无 /api/book，请带内联 bh-book 数据打开");\n' + out.slice(end);
    }
  }
  return out;
}

const shell = fs
  .readFileSync(SHELL, "utf8")
  .replace(/<title>.*?<\/title>/, `<title>${TITLE}</title>`);
const chapters = splitByH1(fs.readFileSync(SOURCE, "utf8"), "tech-share.md").map((ch) => ({
  id: ch.id,
  title: ch.title,
  group: ch.group,
  file: ch.file,
  markdown: inlineAssets(ch.markdown),
  error: null,
}));
const payload = JSON.stringify({ chapters, mtimes: {} }).replace(/</g, "\\u003c");
const html = stripServerDeps(
  shell.replace(
    '<script type="application/json" id="bh-book">null</script>',
    `<script type="application/json" id="bh-book">${payload}</script>`,
  ),
);
fs.writeFileSync(OUT, html, "utf8");
console.log("wrote", OUT, (fs.statSync(OUT).size / 1024 / 1024).toFixed(2), "MB");
