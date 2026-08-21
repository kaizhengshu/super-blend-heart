# -*- coding: utf-8 -*-
"""生成单文件 HTML：把微信三篇 md、样式、脚本、图片全部内联进一个 .html。
用法: python build-wechat-html.py
产物: blend-heart-微信三篇.html（双击即可打开，不依赖预览服务器）
"""
import base64
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT.parent / "tech-share-2026-08-19" / "assets"
OUT = ROOT / "blend-heart-微信三篇.html"

SOURCES = [
    {"file": "01-为什么做-上.md", "id": "g1", "group": "上 · 为什么做"},
    {"file": "02-怎么设计-中.md", "id": "g2", "group": "中 · 怎么设计"},
    {"file": "03-怎么用-下.md", "id": "g3", "group": "下 · 照着做"},
]

MIME = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".gif": "image/gif",
}

IMG_RE = re.compile(r"^[A-Za-z0-9._-]+\.(png|jpe?g|webp|svg|gif)$", re.I)


def safe_asset(name):
    base = os.path.basename(name)
    if not IMG_RE.match(base):
        return None
    file = os.path.normpath(os.path.join(ASSETS, base))
    if not file.startswith(os.path.normpath(ASSETS)):
        return None
    return file


def inline_assets(md):
    def _rep(m):
        name = m.group(1)
        file = safe_asset(name)
        if not file or not os.path.exists(file):
            return m.group(0)
        ext = os.path.splitext(file)[1].lower()
        with open(file, "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")
        return f"](data:{MIME.get(ext, 'application/octet-stream')};base64,{b64})"

    return re.sub(r"\]\(/assets/([^)]+)\)", _rep, md or "")


def split_by_h1(md, meta):
    text = (md or "").lstrip("\ufeff")
    parts = []
    cur = None
    fence = False
    for line in text.splitlines():
        if re.match(r"^```", line):
            fence = not fence
        m = None if fence else re.match(r"^#\s+(.+)$", line)
        if m:
            if cur:
                parts.append(cur)
            cur = {
                "id": meta["id"],
                "title": m.group(1).strip(),
                "group": meta["group"],
                "file": meta["file"],
                "bodyLines": [line],
            }
            continue
        if cur is None:
            cur = {
                "id": meta["id"],
                "title": os.path.basename(meta["file"]),
                "group": meta["group"],
                "file": meta["file"],
                "bodyLines": [],
            }
        cur["bodyLines"].append(line)
    if cur:
        parts.append(cur)
    return [
        {
            "id": p["id"],
            "title": p["title"],
            "group": p["group"],
            "file": p["file"],
            "markdown": "\n".join(p["bodyLines"]).lstrip("\n"),
        }
        for p in parts
    ]


def load_book():
    chapters = []
    for src in SOURCES:
        md = (ROOT / src["file"]).read_text(encoding="utf-8")
        chapters.extend(split_by_h1(md, src))
    return chapters


def inject_book(html):
    chapters = [
        {
            "id": ch["id"],
            "title": ch["title"],
            "group": ch["group"],
            "file": ch["file"],
            "markdown": inline_assets(ch["markdown"]),
            "error": None,
        }
        for ch in load_book()
    ]
    payload = json.dumps({"chapters": chapters, "mtimes": {}}, ensure_ascii=False).replace("<", "\\u003c")
    marker = '<script type="application/json" id="bh-book">null</script>'
    return html.replace(marker, f'<script type="application/json" id="bh-book">{payload}</script>')


def inline_vendor(html):
    marked = (ROOT / "vendor" / "marked.min.js").read_text(encoding="utf-8").replace("</script", "<\\/script")
    mermaid = (ROOT / "vendor" / "mermaid.min.js").read_text(encoding="utf-8").replace("</script", "<\\/script")
    return html.replace("__MARKED_INLINE__", marked).replace("__MERMAID_INLINE__", mermaid)


def main():
    shell = (ROOT / "template.html").read_text(encoding="utf-8")
    html = inline_vendor(inject_book(shell))
    OUT.write_text(html, encoding="utf-8")
    size_mb = os.path.getsize(OUT) / 1024 / 1024
    print(f"wrote {OUT} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
