#!/usr/bin/env node
/**
 * 资料抓取（零依赖）—— 给调研用的最小工具，不是 BH 产品代码。
 *
 * 用法:
 *   node fetch-material.mjs <url> [--out <dir>] [--name <slug>]
 *
 * 能力:
 *   1) 普通网页: 跟随跳转、桌面 UA、抽取 title/description/正文段落，存 .md + .html 快照
 *   2) 小红书分享链 (xhslink.cn / xiaohongshu.com): 走移动端 UA + 分享 token，
 *      从 __INITIAL_STATE__ 里取笔记正文（只对公开分享链有效，不做登录绕过）
 *
 * 合规: 只读公开/分享内容，单次低频；不处理验证码，不存储账号密码。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_OUT = path.resolve(__dirname, "..", "refs");

const UA_D =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const UA_M =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

const args = process.argv.slice(2);
if (!args.length) {
  console.error("usage: node fetch-material.mjs <url> [--out dir] [--name slug]");
  process.exit(1);
}
let url = args[0];
let outDir = DEFAULT_OUT;
let name = "";
for (let i = 1; i < args.length; i++) {
  if (args[i] === "--out") outDir = path.resolve(args[++i]);
  else if (args[i] === "--name") name = args[++i];
}

const decodeEnt = (s) =>
  String(s || "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));

const stripTags = (html) =>
  decodeEnt(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, "")
      .replace(/<[^>]+>/g, "\n"),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** 先把脚本/样式整段删掉，再做段落提取，避免抓到 JS 源码里的假 <p> */
const removeScripts = (html) =>
  String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, "");

/** 公众号正文容器：从 id="js_content" 到 rich_media_tool 之间 */
function wechatBody(html) {
  const clean = removeScripts(html);
  const i = clean.indexOf('id="js_content"');
  if (i < 0) return "";
  const gt = clean.indexOf(">", i);
  if (gt < 0) return "";
  const end = clean.indexOf("rich_media_tool", gt);
  return stripTags(clean.slice(gt + 1, end > 0 ? end : undefined));
}

function meta(html, key) {
  const re = new RegExp(
    `<meta[^>]+(?:name|property)=["']${key}["'][^>]*content=["']([\\s\\S]*?)["'][^>]*>`,
    "i",
  );
  const m = html.match(re);
  if (m) return decodeEnt(m[1]).trim();
  const re2 = new RegExp(
    `<meta[^>]+content=["']([\\s\\S]*?)["'][^>]*(?:name|property)=["']${key}["'][^>]*>`,
    "i",
  );
  const m2 = html.match(re2);
  return m2 ? decodeEnt(m2[1]).trim() : "";
}

function pageTitle(html) {
  return (
    meta(html, "og:title") ||
    meta(html, "twitter:title") ||
    decodeEnt((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").trim()
  );
}

function parseInitialState(html) {
  const marker = "__INITIAL_STATE__=";
  const i = html.indexOf(marker);
  if (i < 0) return null;
  const end = html.indexOf("</script>", i);
  if (end < 0) return null;
  let raw = html.slice(i + marker.length, end).trim();
  if (raw.endsWith(";")) raw = raw.slice(0, -1);
  raw = raw.replace(/\bundefined\b/g, "null");
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function findXhsNote(state) {
  const map = state?.note?.noteDetailMap;
  if (!map || typeof map !== "object") return null;
  for (const key of Object.keys(map)) {
    const n = map[key]?.note;
    if (n && (n.title || n.desc)) return n;
  }
  return null;
}

async function fetchText(u, ua) {
  const res = await fetch(u, {
    redirect: "follow",
    headers: { "user-agent": ua, "accept-language": "zh-CN,zh;q=0.9" },
  });
  return { res, text: await res.text() };
}

async function handleXhs(shortUrl) {
  const { res: r0 } = await fetchText(shortUrl, UA_D);
  const final = r0.url;
  const q = new URL(final).searchParams.get("redirectPath");
  if (!q) throw new Error("分享链没有 redirectPath，可能已失效");
  const noteUrl = decodeURIComponent(q);
  const { res, text } = await fetchText(noteUrl, UA_M);
  const state = parseInitialState(text);
  const note = findXhsNote(state);
  const title = note?.title || pageTitle(text) || "小红书笔记";
  let body = note?.desc || meta(text, "og:description") || "";
  if (!body) {
    const m = text.match(/"desc"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    body = m ? JSON.parse(`"${m[1]}"`) : "";
  }
  const tags = (note?.tagList || []).map((t) => t.name).filter(Boolean);
  const author = note?.user?.nickname || "";
  const interact = note?.interactInfo
    ? `赞 ${note.interactInfo.likedCount ?? "?"} · 藏 ${note.interactInfo.collectedCount ?? "?"} · 评 ${note.interactInfo.commentCount ?? "?"}`
    : "";
  return {
    kind: "xiaohongshu",
    finalUrl: noteUrl,
    status: res.status,
    title,
    body,
    meta: { author, tags: tags.join(", "), interact, htmlLen: text.length },
    html: text,
  };
}

async function handleGeneric(u) {
  const { res, text } = await fetchText(u, UA_D);
  const title = pageTitle(text) || u;
  const desc = meta(text, "description") || meta(text, "og:description");
  const clean = removeScripts(text);
  let body = "";
  if (/mp\.weixin\.qq\.com/i.test(u)) body = wechatBody(text);
  const article = clean.match(/<article[\s\S]*?<\/article>/i);
  if (body.length < 200 && article) body = stripTags(article[0]);
  if (body.length < 200) {
    const ps = [...clean.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => stripTags(m[1]));
    body = ps.filter((p) => p.length > 20).join("\n\n");
  }
  if (body.length < 200) body = stripTags(clean);
  return {
    kind: "web",
    finalUrl: res.url,
    status: res.status,
    title,
    body: body.slice(0, 60000),
    meta: { description: desc.slice(0, 500) },
    html: text,
  };
}

function slugify(s) {
  return (
    String(s || "material")
      .replace(/[\\/:*?"<>|#\s]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60) || "material"
  );
}

async function main() {
  const isXhs = /xhslink\.cn|xiaohongshu\.com/i.test(url);
  const data = isXhs ? await handleXhs(url) : await handleGeneric(url);
  fs.mkdirSync(outDir, { recursive: true });
  const base = name || slugify(data.title || new URL(url).hostname);
  const mdPath = path.join(outDir, `${base}.md`);
  const htmlPath = path.join(outDir, `${base}.html`);
  fs.writeFileSync(htmlPath, data.html, "utf8");
  const lines = [
    `# ${data.title}`,
    "",
    `> 来源：${data.finalUrl}`,
    `> 抓取：${new Date().toISOString()} · 方式：${data.kind} · HTTP ${data.status}`,
    ...(Object.entries(data.meta)
      .filter(([, v]) => v)
      .map(([k, v]) => `> ${k}：${v}`)),
    "",
    "## 正文",
    "",
    data.body || "(未提取到正文)",
    "",
    `---`,
    `原始快照：${path.basename(htmlPath)}`,
    "",
  ];
  fs.writeFileSync(mdPath, lines.join("\n"), "utf8");
  console.log(JSON.stringify({ ok: true, md: mdPath, html: htmlPath, title: data.title, chars: (data.body || "").length }, null, 2));
}

main().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
