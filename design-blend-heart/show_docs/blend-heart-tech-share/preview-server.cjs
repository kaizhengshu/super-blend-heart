/**
 * 技术分享网页（单文件 HTML，正文内联）
 *   node preview-server.cjs
 * 打开终端打印的地址（默认 http://127.0.0.1:8767 ）
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const ASSETS = path.join(__dirname, "../tech-share-2026-08-19/assets");
const PORT = Number(process.env.BH_SHARE_PREVIEW_PORT || 8767);

/** 源稿 → 按文内一级标题拆成侧栏分组 */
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

const sseClients = new Set();

function mime(ext) {
  return (
    {
      ".html": "text/html; charset=utf-8",
      ".js": "text/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".json": "application/json; charset=utf-8",
      ".md": "text/markdown; charset=utf-8",
    }[ext] || "application/octet-stream"
  );
}

function send(res, code, type, body) {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

function json(res, code, obj) {
  send(res, code, "application/json; charset=utf-8", JSON.stringify(obj));
}

/** 按一级标题拆分；保留 ##/### 结构 */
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
      cur = {
        id: "g-preface",
        title: "前言",
        group: "先把话说清",
        file,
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

function slug(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^\w\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

function loadBook() {
  const chapters = [];
  for (const src of SOURCES) {
    const file = path.join(ROOT, src.file);
    let markdown = "";
    let error = null;
    try {
      markdown = fs.readFileSync(file, "utf8");
    } catch (e) {
      error = String(e.message || e);
      chapters.push({
        id: "err-" + src.file,
        title: src.file,
        group: "读不到",
        file: src.file,
        markdown: "",
        error,
      });
      continue;
    }
    for (const part of splitByH1(markdown, src.file)) {
      chapters.push({ ...part, error: null });
    }
  }
  return chapters;
}

function catalogMtimes() {
  const files = {};
  for (const src of SOURCES) {
    const p = path.join(ROOT, src.file);
    try {
      files[src.file] = fs.statSync(p).mtimeMs;
    } catch {
      files[src.file] = 0;
    }
  }
  const preview = path.join(ROOT, "preview.html");
  try {
    files._shell = fs.statSync(preview).mtimeMs;
  } catch {
    files._shell = 0;
  }
  for (const ch of loadBook()) {
    files[ch.id] = files[ch.file] || 0;
  }
  return files;
}

function broadcast() {
  const payload = `data: ${JSON.stringify({ mtimes: catalogMtimes() })}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(payload);
    } catch {
      sseClients.delete(client);
    }
  }
}

let watchTimer = null;
function scheduleBroadcast() {
  clearTimeout(watchTimer);
  watchTimer = setTimeout(broadcast, 120);
}

try {
  fs.watch(ROOT, { recursive: true }, (_evt, name) => {
    if (!name) return;
    const n = String(name).replace(/\\/g, "/");
    if (n.includes("node_modules") || n.endsWith(".cjs") || n.endsWith("package-lock.json")) return;
    scheduleBroadcast();
  });
} catch {
  /* Windows 某些目录不支持 recursive；靠客户端轮询 */
}

function inlineAssets(md) {
  return String(md || "").replace(/\]\(\/assets\/([^)]+)\)/g, (all, name) => {
    const file = safeAsset(name);
    if (!file || !fs.existsSync(file)) return all;
    const buf = fs.readFileSync(file);
    const type = mime(path.extname(file));
    return `](data:${type};base64,${buf.toString("base64")})`;
  });
}

function injectBook(html) {
  const chapters = loadBook().map((ch) => ({
    id: ch.id,
    title: ch.title,
    group: ch.group,
    file: ch.file,
    markdown: inlineAssets(ch.markdown),
    error: ch.error,
  }));
  const payload = JSON.stringify({ chapters, mtimes: catalogMtimes() }).replace(/</g, "\\u003c");
  return html.replace(
    '<script type="application/json" id="bh-book">null</script>',
    `<script type="application/json" id="bh-book">${payload}</script>`,
  );
}

function safeAsset(name) {
  const base = path.basename(name);
  if (!/^[A-Za-z0-9._-]+\.(png|jpe?g|webp|svg|gif)$/i.test(base)) return null;
  const file = path.normalize(path.join(ASSETS, base));
  if (!file.startsWith(path.normalize(ASSETS))) return null;
  return file;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === "/api/catalog" || pathname === "/api/book") {
    return json(res, 200, { chapters: loadBook(), mtimes: catalogMtimes() });
  }

  if (pathname === "/api/mtime") {
    return json(res, 200, { mtimes: catalogMtimes() });
  }

  if (pathname === "/api/events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    res.write(`data: ${JSON.stringify({ mtimes: catalogMtimes() })}\n\n`);
    sseClients.add(res);
    req.on("close", () => sseClients.delete(res));
    return;
  }

  if (pathname.startsWith("/assets/")) {
    const file = safeAsset(pathname.slice("/assets/".length));
    if (!file) {
      res.writeHead(400);
      return res.end("bad asset");
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404);
        return res.end("no asset");
      }
      res.writeHead(200, {
        "Content-Type": mime(path.extname(file)),
        "Cache-Control": "public, max-age=60",
      });
      res.end(data);
    });
    return;
  }

  let rel = pathname === "/" ? "/preview.html" : pathname;
  rel = rel.replace(/^\/+/, "").replace(/\.\./g, "");
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end("forbidden");
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end("no " + rel);
    }
    if (path.basename(file) === "preview.html") {
      const html = injectBook(data.toString("utf8"));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(html);
    }
    res.writeHead(200, { "Content-Type": mime(path.extname(file)), "Cache-Control": "no-store" });
    res.end(data);
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`blend-heart 技术分享  http://127.0.0.1:${PORT}/`);
  console.log(`单文件 HTML：正文内联；改 Markdown 后热更新`);
});
