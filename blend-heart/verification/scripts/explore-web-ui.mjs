import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const base = process.env.OPENCODE_BASE || "http://127.0.0.1:4111";
const sid =
  process.env.SESSION_ID || "ses_029e9e556ffe7kyuduDcZkWXio";
const out = path.join(root, ".opencode", "live-cold-start");
fs.mkdirSync(out, { recursive: true });

const chrome =
  process.env.LOCALAPPDATA + "\\Google\\Chrome\\Application\\chrome.exe";
const browser = await chromium.launch({
  headless: true,
  executablePath: chrome,
});
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });

await page.goto(base + "/", { waitUntil: "networkidle", timeout: 60000 });
await page.waitForTimeout(2000);
console.log("title", await page.title(), "url", page.url());

const links = await page.$$eval("a", (as) =>
  as.map((a) => ({ href: a.href, text: (a.innerText || "").slice(0, 60) })),
);
console.log("links", JSON.stringify(links.slice(0, 40), null, 2));

const texts = await page.$$eval("body *", (nodes) =>
  nodes
    .map((n) => (n.innerText || "").trim())
    .filter((t) => t && t.length < 40)
    .slice(0, 80),
);
console.log("short texts", [...new Set(texts)].slice(0, 50));

// click plus / new session if present
for (const sel of [
  'button:has-text("添加项目")',
  'button:has-text("创建")',
  '[aria-label*="New"]',
  'button:has-text("+")',
]) {
  const loc = page.locator(sel).first();
  if (await loc.count()) {
    console.log("click", sel);
    await loc.click().catch(() => {});
    await page.waitForTimeout(1000);
  }
}

const routes = [
  `${base}/`,
  `${base}/session/${sid}`,
  `${base}/sessions/${sid}`,
  `${base}/?session=${sid}`,
  `${base}/?sessionId=${sid}`,
  `${base}/#/session/${sid}`,
];
for (const u of routes) {
  try {
    const res = await page.goto(u, {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    await page.waitForTimeout(1500);
    const body = await page.innerText("body").catch(() => "");
    const hit =
      body.includes("融核") ||
      body.includes("基座待命") ||
      body.includes("bh-start-topic");
    console.log(
      "ROUTE",
      u,
      "status",
      res?.status(),
      "hit",
      hit,
      "snip",
      JSON.stringify(body.slice(0, 100)),
    );
    if (hit) {
      await page.screenshot({
        path: path.join(out, "hit.png"),
        fullPage: true,
      });
      break;
    }
  } catch (e) {
    console.log("ROUTE fail", u, e.message);
  }
}

await page.screenshot({ path: path.join(out, "explore.png"), fullPage: true });
await browser.close();
console.log("done");
