import { chromium } from "playwright";
import { access, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
if (args.includes("--help") || args.length === 0) {
  console.log("Usage: npm run capture -- <url> [--out <directory>] [--screenshot]");
  process.exit(args.length === 0 ? 1 : 0);
}

const url = args[0];
const outFlag = args.indexOf("--out");
const outputDir = path.resolve(outFlag >= 0 ? args[outFlag + 1] : "captures");
if (!/^https?:\/\//i.test(url)) throw new Error("URL must start with http:// or https://");

const candidates = [
  process.env.BH_BROWSER_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
].filter(Boolean);

let executablePath;
for (const candidate of candidates) {
  try {
    await access(candidate);
    executablePath = candidate;
    break;
  } catch {}
}

await mkdir(outputDir, { recursive: true });
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const response = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  const payload = await page.evaluate(() => ({
    url: location.href,
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.content ?? "",
    capturedAt: new Date().toISOString(),
    text: (document.querySelector("main") ?? document.body).innerText.trim()
  }));
  payload.httpStatus = response?.status() ?? null;
  await writeFile(path.join(outputDir, "page.json"), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  if (args.includes("--screenshot")) {
    await page.screenshot({ path: path.join(outputDir, "page.png"), fullPage: true });
  }
  console.log(`Captured ${payload.httpStatus}: ${payload.title}`);
  console.log(`Output: ${outputDir}`);
} finally {
  await browser.close();
}
