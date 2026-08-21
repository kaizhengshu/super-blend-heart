# -*- coding: utf-8 -*-
"""无头渲染验证：打开单文件 HTML，检查章节/目录/mermaid/图片，并截图。"""
import glob
import pathlib
import sys

from playwright.sync_api import sync_playwright

f = glob.glob("blend-heart-*.html")[0]
url = pathlib.Path(f).resolve().as_uri()

with sync_playwright() as p:
    browser = p.chromium.launch(channel="msedge")
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    errors = []
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    page.goto(url, wait_until="load", timeout=60000)
    page.wait_for_selector("section.chapter", timeout=15000)
    page.wait_for_timeout(6000)  # 等 mermaid 渲染

    report = {
        "chapters": page.locator("section.chapter").count(),
        "headings_h1": page.locator("section.chapter h1").count(),
        "headings_h2": page.locator("section.chapter h2").count(),
        "headings_h3": page.locator("section.chapter h3").count(),
        "toc_links": page.locator("#toc a").count(),
        "mermaid_svg": page.locator("div.mermaid svg").count(),
        "img": page.locator("img").count(),
        "img_natural_width_0": page.eval_on_selector_all("img", "els => els.filter(i => i.naturalWidth === 0).length"),
        "live_text": page.text_content("#live"),
        "console_errors": errors,
    }
    print(report)

    page.screenshot(path="render-full.png", full_page=True)
    page.locator("#toc").screenshot(path="render-toc.png")
    browser.close()
