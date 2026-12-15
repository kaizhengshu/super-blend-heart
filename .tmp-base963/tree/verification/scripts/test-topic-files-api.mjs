#!/usr/bin/env node
/** 研发任务目录树 API 冒烟 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LIB = path.join(ROOT, ".opencode/lib");
const PORT = 18791;
const BASE = `http://127.0.0.1:${PORT}`;

/** @type {import('node:child_process').ChildProcess | null} */
let proc = null;

async function j(url) {
  const res = await fetch(BASE + url);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

function start() {
  return new Promise((resolve, reject) => {
    proc = spawn(process.execPath, ["tools/bh-console-api/index.mjs", "--port", String(PORT)], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback(value);
    };
    proc.stdout?.on("data", (d) => {
      out += d;
      if (out.includes("listening")) finish(resolve);
    });
    proc.on("error", (error) => finish(reject, error));
    const timer = setTimeout(() => finish(reject, new Error("timeout")), 8000);
  });
}

async function stop() {
  const child = proc;
  proc = null;
  if (!child || child.exitCode != null) return;
  await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 2000);
    child.once("exit", finish);
    child.kill();
  });
}

const fails = [];
const ok = (n, c) => (c ? console.log("  ✓", n) : (console.log("  ✗", n), fails.push(n)));

async function main() {
  console.log("test-topic-files-api\n");

  const filesLib = await import(pathToFileURL(path.join(LIB, "bh-topic-files-lib.js")).href);
  const topicContract = await import(pathToFileURL(path.join(LIB, "bh-topic-contract-lib.js")).href);
  const topics = topicContract.listTopicsNewestFirst(ROOT, { limit: 5, includeChat: true });
  ok("has topics", topics.length >= 1);
  const taskId = topics[0]?.task_id;
  if (!taskId) {
    console.log("skip API (no topics)");
    process.exit(0);
  }

  const trees = filesLib.buildTopicFileTrees(ROOT, taskId);
  ok("lib file trees", trees.ok && Array.isArray(trees.topicTree));

  const md = trees.topicTree.find((n) => n.label === "task-topic.md" || n.label === "topic-progress.md");
  if (md) {
    const f = filesLib.readTopicFile(ROOT, taskId, md.path, "topic");
    ok("lib read md", f.ok && f.isMarkdown);
  } else {
    ok("lib read md (skip)", true);
  }

  const badOpen = filesLib.openTopicFileFolder(ROOT, taskId, "../escape.md", "topic");
  ok("lib open-folder rejects escape", badOpen.ok === false);

  await start();
  await new Promise((r) => setTimeout(r, 300));

  const treeApi = await j(`/api/v1/pack/topics/${encodeURIComponent(taskId)}/files`);
  ok("GET topic files", treeApi.status === 200 && treeApi.body.topicTree);

  if (md) {
    const content = await j(
      `/api/v1/pack/topics/${encodeURIComponent(taskId)}/files/content?path=${encodeURIComponent(md.path)}`,
    );
    ok("GET file content", content.status === 200 && content.body.content);
  }

  await stop();
  console.log(fails.length ? `\nFAIL ${fails.length}` : "\nALL PASS");
  process.exitCode = fails.length ? 1 : 0;
}

main().catch(async (e) => {
  await stop();
  console.error(e);
  process.exitCode = 1;
});
