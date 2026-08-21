/**
 * bh-pack-skills — Pack 技能挂载插件（生产 ①）
 *
 * 做什么：
 * - 开题阶段：只挂 common（与盘上 active_pack 无关），欢迎语恒定
 * - 本会话已选 Pack（armed / 已路由会话）：按 active_pack 挂 skills.paths
 * - Pack 模式：chat.params 把 doc-index + 全局 system_nudge + 可选 Pack 叠加写入 input.system
 *
 * 不做：不负责开题选 Pack、不负责交付门禁（见 welcome / dev-runtime）。
 * 逻辑真源：lib/bh-load-result-lib.js · lib/bh-pack-system-lib.js
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveBlendHeartRoot } from "../lib/bh-route-lib.js";
import {
  applyLoadResultToConfig,
} from "../lib/bh-load-result-lib.js";
import { resolveEffectiveLoadResult } from "../lib/bh-batch-runtime-load-lib.js";
import { applyPackSystemToChatParams } from "../lib/bh-pack-system-lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_BLEND_ROOT = path.resolve(__dirname, "../..");

function applyPackSkillsToConfig(root, config) {
  const loadResult = resolveEffectiveLoadResult(root);
  applyLoadResultToConfig(config, loadResult);
  return loadResult;
}

export const BhPackSkillsPlugin = async ({ directory }) => {
  const root = resolveBlendHeartRoot(directory || PLUGIN_BLEND_ROOT);

  return {
    config: async (config) => {
      applyPackSkillsToConfig(root, config);
    },

    /** Pack 流程系统提示：doc-index + 全局/Pack nudge → input.system */
    "chat.params": async (input) => {
      try {
        const loadResult = resolveEffectiveLoadResult(root);
        applyPackSystemToChatParams(root, input, loadResult);
      } catch {
        // 装载失败不挡主路径
      }
    },
  };
};

export default {
  id: "bh.pack-skills",
  server: BhPackSkillsPlugin,
};
