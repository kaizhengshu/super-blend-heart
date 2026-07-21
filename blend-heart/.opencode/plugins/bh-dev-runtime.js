/**
 * bh-dev-runtime — 日常开发助手运行时插件（生产 ③）
 *
 * 做什么：
 * - 仅当 active_pack === bh-dev-assist 时装配 createRuntime 重逻辑；其它 Pack 加载但 no-op
 * - 注册工具：bh_runtime_ensure_role / bh_runtime_start_work / bh_runtime_stop
 *   （background 开时还有 bh_runtime_bg_*）
 * - 挂 hooks：批准前禁改业务文件、开工须 approved、邻近 AGENTS.md、压缩保全/恢复
 * - 可选：弱续跑（continuation）、Background 子会话（默认关，见 bh-dev-assist.yaml）
 *
 * 不做：不负责 Pack 挂载与开题选路（见 pack-skills / session-welcome）。
 * 逻辑真源：lib/bh-dev-runtime/create-runtime.js 及同目录 managers
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveBlendHeartRoot } from "../lib/bh-route-lib.js";
import { createRuntime } from "../lib/bh-dev-runtime/create-runtime.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_BLEND_ROOT = path.resolve(__dirname, "../..");

export const BhDevRuntimePlugin = async ({ directory, client, serverUrl }) => {
  const root = resolveBlendHeartRoot(directory || PLUGIN_BLEND_ROOT);
  const runtime = createRuntime({ root, client, serverUrl });

  /** @type {Record<string, any>} */
  const out = {
    tool: runtime.tools,
    async dispose() {
      runtime.dispose();
    },
  };

  if (runtime.hooks["tool.execute.before"]) {
    out["tool.execute.before"] = runtime.hooks["tool.execute.before"];
  }
  if (runtime.hooks["tool.execute.after"]) {
    out["tool.execute.after"] = runtime.hooks["tool.execute.after"];
  }
  if (runtime.hooks["experimental.session.compacting"]) {
    out["experimental.session.compacting"] =
      runtime.hooks["experimental.session.compacting"];
  }
  if (runtime.hooks["experimental.compaction.autocontinue"]) {
    out["experimental.compaction.autocontinue"] =
      runtime.hooks["experimental.compaction.autocontinue"];
  }
  if (runtime.hooks.event) {
    out.event = runtime.hooks.event;
  }

  return out;
};

export default {
  id: "bh.dev-runtime",
  server: BhDevRuntimePlugin,
};
