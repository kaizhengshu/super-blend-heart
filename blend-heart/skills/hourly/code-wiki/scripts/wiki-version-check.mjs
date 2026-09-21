#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = path.resolve(process.argv[2] || process.cwd());
const output = path.resolve(process.argv[3] || path.join(root, "docs", "wiki"));
const force = process.argv.includes("--force");
const stateFile = path.join(output, ".codewiki-state.json");
function git(args) {
  try { return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
}
const branch = git(["rev-parse", "--abbrev-ref", "HEAD"]) || "no-git";
const commit = git(["rev-parse", "HEAD"]) || "uncommitted";
let previous = null;
try { previous = JSON.parse(fs.readFileSync(stateFile, "utf8")); } catch {}
const changed = force || !previous || previous.branch !== branch || previous.source_sha !== commit || previous.generator !== "code-wiki-v0.2.0";
const result = { decision: changed ? "generate" : "skip", reason: force ? "forced" : !previous ? "first-run" : changed ? "version-changed" : "unchanged", branch, source_sha: commit, stateFile };
console.log(JSON.stringify(result, null, 2));
process.exitCode = changed ? 0 : 10;
