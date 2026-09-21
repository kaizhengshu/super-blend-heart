/** Session-scoped document output context. Never writes shared prompt/config files. */
import fs from "node:fs";
import path from "node:path";
import { loadPackOutputs, parseFrontmatterFile, CONTRACT_FILE } from "./bh-topic-contract-lib.js";

export const TOPIC_OUTPUT_START = "[bh-topic-output]";
export const TOPIC_OUTPUT_END = "[/bh-topic-output]";
const BLOCK = /\n*\[bh-topic-output\][\s\S]*?\[\/bh-topic-output\]/g;

/** Read an explicit topic or THIS session's binding; never use the global handoff/latest topic. */
export function resolveTopicOutputContext(root, { sessionID, topicDir, packId } = {}) {
  let binding = null;
  if (!topicDir && sessionID) {
    try {
      binding = JSON.parse(fs.readFileSync(path.join(root, ".opencode/bh-welcome-session.json"), "utf8"))
        ?.sessions?.[sessionID];
    } catch { /* unbound sessions have no output context */ }
    topicDir = binding?.topic_rel;
    packId = binding?.pack;
  }
  if (!topicDir) return null;
  try {
    const dir = path.resolve(root, topicDir);
    const contractPath = path.join(dir, CONTRACT_FILE);
    const meta = parseFrontmatterFile(fs.readFileSync(contractPath, "utf8"))?.meta;
    if (!meta?.pack_id || !meta?.task_id) throw new Error("题契约缺少 pack_id 或 task_id");
    if (packId && packId !== meta.pack_id) throw new Error("会话 Pack 与题契约不一致");
    const registered = loadPackOutputs(root)[meta.pack_id];
    if (!registered) throw new Error("题目的 Pack 未注册 output");
    // Existing topics use a single directory below output, including legacy task IDs.
    if (path.relative(registered.outputAbs, path.dirname(dir)) !== "") {
      throw new Error("题目录与当前注册 output 不一致；请先核对目录配置和题绑定");
    }
    return {
      ok: true, packId: String(meta.pack_id), taskId: String(meta.task_id),
      outputRoot: path.resolve(registered.outputAbs), topicDir: dir, contractPath,
      progressPath: path.join(dir, "topic-progress.md"),
    };
  } catch (error) {
    return { ok: false, error: String(error.message || error) };
  }
}

export function formatTopicOutputBlock(context) {
  if (!context) return "";
  if (!context.ok) {
    return `${TOPIC_OUTPUT_START}\n本题文档产物目录尚未确认：${context.error}。先修复题绑定，再生成 Pack 交付文档；业务代码编辑不受此目录规则限制。\n${TOPIC_OUTPUT_END}`;
  }
  const posix = (p) => p.replace(/\\/g, "/");
  return [
    TOPIC_OUTPUT_START,
    `topic_output: ${posix(context.topicDir)}`,
    "本题 Pack 交付文档必须写入上述绝对目录。替换 Pack/技能的原生文档输出根（含 docs/superpowers、自定义目录、绝对 output_folder），保留文件名和 specs/plans/reports 等相对子目录；流程与内容仍遵循 Pack。",
    "调用生成工具时，将 output_dir/output/output_folder 等输出参数设为此目录，并传给子任务。",
    "业务代码、测试、配置和项目已有 README/接口文档仍在目标项目原位修改，不按 .md 扩展名归为本题产物。",
    TOPIC_OUTPUT_END,
  ].join("\n");
}

/** A delegated session inherits its parent's topic, never a process-global Pack. */
export async function resolveSessionOutputContext(root, sessionID, getSession) {
  const visited = new Set();
  let current = sessionID;
  while (current && !visited.has(current) && visited.size < 8) {
    visited.add(current);
    const context = resolveTopicOutputContext(root, { sessionID: current });
    if (context) return context;
    if (!getSession) return null;
    try {
      const response = await getSession(current);
      const session = response?.data || response;
      current = session?.parentID;
    } catch { return null; }
  }
  return null;
}

/** Refresh only the transient messages sent to the model; never mutate persisted session state. */
export function injectTopicOutputSystem(root, input, output, resolvedContext) {
  if (!Array.isArray(output?.system)) return;
  const sessionID = input?.sessionID;
  if (!sessionID) return; // Host requests without a session retain their supplied system context.
  const block = formatTopicOutputBlock(resolvedContext === undefined
    ? resolveTopicOutputContext(root, { sessionID }) : resolvedContext);
  // Also deduplicate the official batch system field. Preserve all unrelated prompts.
  const system = output.system.map(text => text.replace(BLOCK, "")).filter(text => text.trim());
  if (block) system.push(block);
  // The host retains the array reference passed into this hook.
  output.system.splice(0, output.system.length, ...system);
}
