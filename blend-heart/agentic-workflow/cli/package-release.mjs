#!/usr/bin/env node
/**
 * package-release.mjs — 交付包生成（根 AGENTS.md §0.3）：
 * 保留目录结构的文件包 + MANIFEST(SHA-256) + 合并说明 → bh-releases/。
 *
 * 分类：
 *  - whole：可整文件覆盖（本次新增的模块文件）；
 *  - merge：必须按改动点合并（改动了既有文件，公司版可能已有自己的新增）。
 *
 * 用法：node agentic-workflow/cli/package-release.mjs [--version 0.1.0]
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODULE_ROOT = path.resolve(__dirname, "..");
const BH_ROOT = path.resolve(MODULE_ROOT, "..");
const WORKSPACE_ROOT = path.resolve(BH_ROOT, "..");
const RELEASES_DIR = path.join(WORKSPACE_ROOT, "bh-releases");

/** [源相对路径, 分类] */
const FILES = [
  ["blend-heart/agentic-workflow/README.md", "whole"],
  ["blend-heart/agentic-workflow/docs/prompt-loop.md", "whole"],
  ["blend-heart/agentic-workflow/docs/acceptance-checklist.md", "whole"],
  ["blend-heart/agentic-workflow/lib/index.js", "whole"],
  ["blend-heart/agentic-workflow/lib/engine.js", "whole"],
  ["blend-heart/agentic-workflow/lib/state.js", "whole"],
  ["blend-heart/agentic-workflow/lib/time.js", "whole"],
  ["blend-heart/agentic-workflow/lib/memory.js", "whole"],
  ["blend-heart/agentic-workflow/lib/port.js", "whole"],
  ["blend-heart/agentic-workflow/lib/bh.js", "whole"],
  ["blend-heart/agentic-workflow/lib/channel.js", "whole"],
  ["blend-heart/agentic-workflow/lib/runner.js", "whole"],
  ["blend-heart/agentic-workflow/lib/templates.js", "whole"],
  ["blend-heart/agentic-workflow/lib/butler.js", "whole"],
  ["blend-heart/agentic-workflow/templates/missions/rd-5step.yaml", "whole"],
  ["blend-heart/agentic-workflow/cli/register-mission.mjs", "whole"],
  ["blend-heart/agentic-workflow/cli/mission-tick.mjs", "whole"],
  ["blend-heart/agentic-workflow/cli/run-mission.mjs", "whole"],
  ["blend-heart/agentic-workflow/cli/stub-node.mjs", "whole"],
  ["blend-heart/agentic-workflow/cli/package-release.mjs", "whole"],
  ["blend-heart/agentic-workflow/tests/engine.test.mjs", "whole"],
  ["blend-heart/agentic-workflow/tests/time.test.mjs", "whole"],
  ["blend-heart/agentic-workflow/tests/templates.test.mjs", "whole"],
  ["blend-heart/agentic-workflow/tests/purity.test.mjs", "whole"],
  ["blend-heart/agentic-workflow/tests/console-integration.test.mjs", "whole"],
  ["blend-heart/agentic-workflow/tests/cdp-recon.mjs", "whole"],
  ["blend-heart/bh-web/src/views/FlowTemplates.vue", "whole"],
  ["blend-heart/bh-web/src/views/FlowInstances.vue", "whole"],
  ["blend-heart/bh-web/src/views/FlowInstanceDetail.vue", "whole"],
  ["blend-heart/bh-web/src/router.js", "merge"],
  ["blend-heart/bh-web/src/api.js", "merge"],
  ["blend-heart/packs/qa-e2e/pack.yaml", "whole"],
  ["blend-heart/packs/qa-e2e/usage.md", "whole"],
  ["blend-heart/.opencode/agents/bh-qa-e2e.md", "whole"],
  ["blend-heart/skills/pack/qa-e2e/qa-run/SKILL.md", "whole"],
  ["blend-heart/registry/packs.yaml", "merge"],
  ["blend-heart/.gitignore", "merge"],
  ["blend-heart/tools/bh-console-api/index.mjs", "merge"],
];

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

const version = process.argv.includes("--version") ? process.argv[process.argv.indexOf("--version") + 1] : "0.1.0";
const outDir = path.join(RELEASES_DIR, `superagent-${version}`);

function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const manifestRows = [];
  const mergeNotes = [];

  for (const [rel, kind] of FILES) {
    const src = path.join(WORKSPACE_ROOT, rel);
    if (!fs.existsSync(src)) {
      console.error("缺失文件:", rel);
      process.exit(1);
    }
    const dst = path.join(outDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    const h = sha256(src);
    manifestRows.push(`| \`${rel}\` | ${kind === "whole" ? "整文件覆盖" : "按改动点合并"} | \`${h}\` |`);
    if (kind === "merge") mergeNotes.push(rel);
  }

  const manifest = [
    `# superagent 交付包 MANIFEST · v${version}`,
    "",
    "> 由 package-release.mjs 生成。公司侧解压后手工合并（无 git 远端）。",
    "",
    "## 文件清单（SHA-256）",
    "",
    "| 文件 | 合并方式 | SHA-256 |",
    "|---|---|---|",
    ...manifestRows,
    "",
    "## 必须按改动点合并的文件（公司版可能已有自己的新增，勿整文件覆盖）",
    "",
    ...mergeNotes.map((f) => `- \`${f}\``),
    "",
    "### 合并说明",
    "",
    "- `blend-heart/registry/packs.yaml`：在 `packs:` 下追加 `qa-e2e` 段（route_id 取本机未用值）。",
    "- `blend-heart/.gitignore`：追加 `control/superagent/` 一行。",
    "- `blend-heart/tools/bh-console-api/index.mjs`：在「bh-web 静态托管」块之前插入 `superagent 合作端点` 整块（以注释标记边界）。",
    "- `blend-heart/bh-web/src/router.js`：把 `/flows/templates`、`/flows/instances` 两个 MenuPlaceholder 替换为 FlowTemplates / FlowInstances，并新增 `/flows/instances/:id` 路由。",
    "- `blend-heart/bh-web/src/api.js`：文件末尾追加 superagent API 函数段（以注释标记边界）。",
    "- 前端需重新构建：`bh-build-web.bat`（或 bh-web 下 `npm run build`）。",
    "",
    "## 上线开关",
    "",
    "- 默认关闭：`SUPERAGENT_ENABLED` 不设或 `0`；灰度打开设 `SUPERAGENT_ENABLED=1`。",
    "- 个人模板目录：`~/.config/blend-heart/superagent/templates/missions/`（用户自建，不进包）。",
  ].join("\n");

  fs.writeFileSync(path.join(outDir, "MANIFEST.md"), manifest, "utf8");
  console.log("交付包:", outDir);
  console.log("文件数:", FILES.length, "· 整文件覆盖:", FILES.filter(([, k]) => k === "whole").length, "· 按改动点合并:", FILES.filter(([, k]) => k === "merge").length);
  console.log("MANIFEST.md 已含逐文件 SHA-256 与合并说明");
}

main();
