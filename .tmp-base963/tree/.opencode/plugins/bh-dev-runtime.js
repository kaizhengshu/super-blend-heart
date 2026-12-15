/**
 * bh-dev-runtime — 日常开发助手运行时插件（生产 ③）
 *
 * 做什么：
 * - 跨 Pack 共用：platform.effective → 邻近 AGENTS / 压缩保全 / 弱催办（任意 Pack 可配）
 * - Pack 独有：仅 bh-dev-assist 装配 topic tools（bh_runtime_*）；门禁由提示词约束
 * - Background 工具默认不挂（无 YAML 开关）
 *
 * 不做：不负责 Pack 挂载与开题选路（见 pack-skills / session-welcome）。
 * 逻辑真源：lib/bh-dev-runtime/create-runtime.js（Pack 独有）+ lib/bh-* 共用能力引擎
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
  if (runtime.hooks["experimental.chat.messages.transform"]) {
    out["experimental.chat.messages.transform"] =
      runtime.hooks["experimental.chat.messages.transform"];
  }

  if (runtime.hooks.event) {
    out.event = runtime.hooks.event;
  }
  if (runtime.hooks["chat.message"]) {
    out["chat.message"] = runtime.hooks["chat.message"];
  }

  return out;
};

export default {
  id: "bh.dev-runtime",
  server: BhDevRuntimePlugin,
};
