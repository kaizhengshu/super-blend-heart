import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const capPath = path.join(ROOT, "modules/bh-dev-assist/capabilities.yaml");
const text = fs.readFileSync(capPath, "utf8");

function fail(m) {
  console.error("FAIL:", m);
  process.exit(1);
}

if (!/^version:\s*2\s*$/m.test(text)) fail("capabilities.yaml must have version: 2");
if (!/one_task_one_system:\s*true/.test(text)) fail("missing defaults.one_task_one_system");
if (!/parallel_allowed:/.test(text) || !/backend/.test(text) || !/frontend/.test(text)) {
  fail("missing parallel_allowed backend/frontend");
}
for (const id of ["research", "design", "backend", "frontend", "gateway_test", "validate", "consult"]) {
  if (!new RegExp(`id:\\s*${id}\\b`).test(text)) fail(`missing category ${id}`);
}
for (const gone of [
  "analysis-history-agent",
  "report-agent",
  "backend-coding-agent",
  "requirement-researcher",
]) {
  if (text.includes(gone)) fail(`removed/legacy agent still listed: ${gone}`);
}
if (/id:\s*history\b/.test(text) || /id:\s*deliver\b/.test(text)) {
  fail("history/deliver categories must be removed");
}
for (const w of [
  "bh-worker-researcher",
  "bh-worker-analysis",
  "bh-worker-backend",
  "bh-worker-frontend",
  "bh-worker-gateway",
  "bh-worker-unittest",
  "bh-worker-validation",
]) {
  if (!text.includes(w)) fail(`missing worker agent: ${w}`);
}
if (!/\balign\b/.test(text)) fail("capabilities must reference stage align");
if (/\bstages:\s*\[intent\b/.test(text)) fail("do not use intent-only stages; use align");

for (const id of ["research", "design", "backend", "frontend", "validate"]) {
  const block = text.split(new RegExp(`- id:\\s*${id}\\b`))[1]?.split(/\n  - id:/)[0] || "";
  if (!/stages:/.test(block)) fail(`${id}: missing stages`);
  if (!/inputs:/.test(block)) fail(`${id}: missing inputs`);
  if (!/outputs:/.test(block)) fail(`${id}: missing outputs`);
}
console.log("OK: capabilities contract shape");
