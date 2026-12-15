import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
// 支持从工作区根或 blend-heart 目录运行，避免在后者重复拼接目录。
const root = path.basename(process.cwd()).toLowerCase() === "blend-heart"
  ? process.cwd()
  : path.resolve("blend-heart");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "code-wiki-"));
const script = path.join(root, "skills/hourly/code-wiki/scripts/wiki-version-check.mjs");
function run(args=[]) { return spawnSync(process.execPath,[script,root,out,...args],{encoding:"utf8"}); }
let r=run(); if(r.status!==0) throw new Error("first-run should generate");
const first=JSON.parse(r.stdout); fs.writeFileSync(path.join(out,".codewiki-state.json"),JSON.stringify({branch:first.branch,source_sha:first.source_sha,generator:"code-wiki-v0.2.0"}));
r=run(); if(r.status!==10) throw new Error("unchanged should skip with exit 10");
r=run(["--force"]); if(r.status!==0) throw new Error("force should generate");
const state=JSON.parse(fs.readFileSync(path.join(out,".codewiki-state.json"))); state.generator="old"; fs.writeFileSync(path.join(out,".codewiki-state.json"),JSON.stringify(state));
r=run(); if(r.status!==0) throw new Error("generator change should generate");
console.log("test-code-wiki-version: ALL PASS");
