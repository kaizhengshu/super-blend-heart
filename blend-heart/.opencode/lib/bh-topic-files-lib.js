/** Topic artifact preview/edit/reveal. Discovery and authorization share one index. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveTopicFileAbs } from "./bh-topic-artifacts-lib.js";
export { resolveTopicFileRoots, buildTopicFileTrees } from "./bh-topic-artifacts-lib.js";

const TEXT_EXT = new Set([".md", ".markdown", ".txt", ".json", ".yaml", ".yml", ".js", ".mjs", ".ts", ".tsx", ".vue", ".css", ".html", ".htm", ".xml", ".csv", ".log", ".sql"]);
const MAX_FILE_BYTES = 512 * 1024;

function formatModifiedAt(stat) {
  const mtimeMs = Number(stat?.mtimeMs || 0);
  return {
    modifiedAt: String(mtimeMs),
    modifiedAtIso: Number.isFinite(mtimeMs) ? new Date(mtimeMs).toISOString() : "",
    mtime: mtimeMs,
  };
}

function matchModifiedAt(stat, expectedModifiedAt) {
  if (expectedModifiedAt === undefined || expectedModifiedAt === null) return true;
  const rawExpected = String(expectedModifiedAt).trim();
  if (!rawExpected) return true;
  const st = formatModifiedAt(stat);
  return st.modifiedAt === rawExpected || st.modifiedAtIso === rawExpected;
}

/**
 * 在操作系统文件管理器中打开文件所在目录（Windows/macOS 定位选中该文件）。
 * @param {string} abs
 * @param {(info: { event: string, code?: number|null, message?: string }) => void} [onEvent]
 */
function revealInFolder(abs, onEvent) {
  const dir = path.dirname(abs);
  const opts = { detached: true, stdio: "ignore", windowsHide: true };
  /** @type {[string, string[]]} */
  let command;
  if (process.platform === "win32") {
    // cmd start 走 ShellExecute 语义，从后台/隐藏进程拉起 explorer 更可靠
    command = ["cmd.exe", ["/c", "start", "", "explorer.exe", "/select," + abs]];
  } else if (process.platform === "darwin") {
    command = ["open", ["-R", abs]];
  } else {
    command = ["xdg-open", [dir]];
  }
  const child = spawn(command[0], command[1], opts);
  child.on("error", (e) => onEvent?.({ event: "error", message: String(e?.message || e?.code || "spawn_error") }));
  child.on("spawn", () => onEvent?.({ event: "spawn" }));
  child.on("exit", (code) => onEvent?.({ event: "exit", code }));
  child.unref();
}

/**
 * 打开文件所在文件夹（文件管理器中定位到该文件），供详情页「打开文件夹」使用。
 * @param {string} blendHeartRoot
 * @param {string} taskId
 * @param {string} fileRel
 * @param {"topic"|"output"} [rootKind]
 * @param {(info: { event: string, code?: number|null, message?: string }) => void} [onEvent]
 */
export function openTopicFileFolder(blendHeartRoot, taskId, fileRel, rootKind = "topic", onEvent) {
  const resolved = resolveTopicFileAbs(blendHeartRoot, taskId, fileRel, rootKind);
  if (!resolved.ok) return resolved;

  revealInFolder(resolved.abs, onEvent);
  return {
    ok: true,
    path: resolved.normalized,
    root: resolved.root,
    abs: resolved.abs,
    opened: true,
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 * @param {string} fileRel
 * @param {"topic"|"output"} [rootKind]
 */
export function readTopicFile(blendHeartRoot, taskId, fileRel, rootKind = "topic") {
  const resolved = resolveTopicFileAbs(blendHeartRoot, taskId, fileRel, rootKind);
  if (!resolved.ok) return resolved;
  const { abs, normalized } = resolved;

  const stat = fs.statSync(abs);
  if (stat.size > MAX_FILE_BYTES) {
    return {
      ok: false,
      code: "file_too_large",
      path: fileRel,
      size: stat.size,
      maxBytes: MAX_FILE_BYTES,
    };
  }

  const ext = path.extname(abs).toLowerCase();
  const binary = !TEXT_EXT.has(ext);
  const content = binary ? null : fs.readFileSync(abs, "utf8");
  const isMarkdown = ext === ".md" || ext === ".markdown";
  const isHtml = ext === ".html" || ext === ".htm";
  return {
    ok: true,
    path: normalized,
    root: rootKind,
    absolutePath: abs,
    misplaced: resolved.misplaced,
    ext,
    binary,
    ...formatModifiedAt(stat),
    content,
    size: stat.size,
    isMarkdown,
    isHtml,
    markdown: isMarkdown, // 兼容旧字段
  };
}

/**
 * @param {string} blendHeartRoot
 * @param {string} taskId
 * @param {string} fileRel
 * @param {"topic"|"output"} [rootKind]
 * @param {string} fileContent
 * @param {string|number|null} [expectedModifiedAt]
 */
export function writeTopicFile(
  blendHeartRoot,
  taskId,
  fileRel,
  fileContent,
  rootKind = "topic",
  expectedModifiedAt = null,
) {
  const resolved = resolveTopicFileAbs(blendHeartRoot, taskId, fileRel, rootKind);
  if (!resolved.ok) return resolved;

  const { abs, normalized } = resolved;
  const stat = fs.statSync(abs);
  if (!matchModifiedAt(stat, expectedModifiedAt)) {
    return { ok: false, code: "file_conflict", path: fileRel, expectedModifiedAt, currentModifiedAt: formatModifiedAt(stat).modifiedAt };
  }
  const payload = String(fileContent == null ? "" : fileContent);
  fs.writeFileSync(abs, payload, "utf8");
  const next = fs.statSync(abs);
  return {
    ok: true,
    path: normalized,
    root: rootKind,
    bytes: Buffer.byteLength(payload, "utf8"),
    ...formatModifiedAt(next),
  };
}
