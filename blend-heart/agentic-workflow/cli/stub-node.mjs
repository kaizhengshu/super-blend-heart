#!/usr/bin/env node
/**
 * stub-node.mjs — Mission 节点脚本 job 的兜底脚本体（无 LLM 依赖）。
 * 真实接线时节点 job 用 workflow/prompt（走 OpenCode+Pack）；脚本类节点可用本文件占位。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nodeId = process.env.BH_NODE_ID || process.argv[2] || "node";
const out = path.resolve(__dirname, "..", "..", "..", "design-docs", "superagent-stub");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(
  path.join(out, `${nodeId}-${Date.now().toString(36)}.md`),
  `# stub node run\nnode=${nodeId}\nat=${new Date().toISOString()}\n`,
  "utf8",
);
console.log(`[stub-node] ${nodeId} done`);
