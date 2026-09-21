/**
 * bh-pack-skills — Pack 技能挂载插件（生产 ①）
 *
 * 做什么：
 * - config 仅提供 guide 基线；不以全局交接决定会话权限
 * - skill 工具与系统技能目录按会话 Pack 解析；子会话继承父会话
 * - Pack 模式：chat.params 把 doc-index + 全局 system_nudge + 可选 Pack 叠加写入 input.system
 *
 * 不做：不负责开题选 Pack、不负责交付门禁（见 welcome / dev-runtime）。
 * 逻辑真源：lib/bh-load-result-lib.js · lib/bh-pack-system-lib.js
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { tool } from "@opencode-ai/plugin";
import { resolveBlendHeartRoot } from "../lib/bh-route-lib.js";
import {
  applyLoadResultToConfig,
  resolveLoadResult,
} from "../lib/bh-load-result-lib.js";
import { resolveSessionPack } from "../lib/bh-pack-mount-lib.js";
import { resolveSessionSkillLoad, sessionSkillCatalog, formatSessionSkills, requireSessionSkill } from "../lib/bh-session-skills-lib.js";
import { applyPackSystemToChatParams } from "../lib/bh-pack-system-lib.js";
import { injectTopicOutputSystem, resolveSessionOutputContext } from "../lib/bh-topic-output-lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_BLEND_ROOT = path.resolve(__dirname, "../..");

function applyPackSkillsToConfig(root, config) {
  // config has no sessionID. Never let the latest handoff choose another session's skills.
  const loadResult = resolveLoadResult(root, { mode: "guide" });
  applyLoadResultToConfig(config, loadResult);
  // The custom skill tool validates the session catalog before asking host permission.
  config.permission.skill = { "*": "allow" };
  return loadResult;
}

export const BhPackSkillsPlugin = async ({ directory, client }) => {
  const root = resolveBlendHeartRoot(directory || PLUGIN_BLEND_ROOT);
  const getSession = client?.session?.get ? (id) => client.session.get({ path: { id } }) : null;
  const catalogFor = async (id) => sessionSkillCatalog(await resolveSessionSkillLoad(root, id, getSession));
  const skillDescription = "Load a skill available to the current session by exact name. Omit name to list this session's skills. The [bh-session-skills] system block is the authoritative catalog.";

  return {
    tool: {
      skill: tool({
        description: skillDescription,
        args: { name: tool.schema.string().optional().describe("Exact skill name from this session's catalog; omit to list") },
        async execute(args, ctx) {
          const catalog = await catalogFor(ctx.sessionID);
          if (!args.name) return formatSessionSkills(catalog);
          const skill = requireSessionSkill(catalog, args.name);
          await ctx.ask({ permission: "skill", patterns: [skill.name], always: [skill.name], metadata: { name: skill.name } });
          ctx.metadata({ title: `Skill: ${skill.name}`, metadata: { name: skill.name, directory: path.dirname(skill.file) } });
          return `<skill_content name="${skill.name}">\n# Skill: ${skill.name}\n\nBase directory for this skill: ${path.dirname(skill.file)}\nRelative paths in this skill refer to this directory.\n\n${skill.body}\n</skill_content>`;
        },
      }),
    },
    "tool.definition": async (input, output) => {
      if (input.toolID === "skill") output.description = skillDescription;
    },
    "tool.execute.before": async (input, output) => {
      if (input.tool === "skill" && output.args?.name) requireSessionSkill(await catalogFor(input.sessionID), output.args.name);
    },
    // Refresh session-scoped system context without modifying user messages.
    "experimental.chat.system.transform": async (input, output) => {
      const sessionID = input?.sessionID;
      const context = await resolveSessionOutputContext(root, sessionID,
        client?.session?.get ? (id) => client.session.get({ path: { id } }) : null);
      injectTopicOutputSystem(root, input, output, context);
      if (sessionID && Array.isArray(output?.system)) {
        const block = formatSessionSkills(await catalogFor(sessionID));
        const clean = output.system.map(s => s.replace(/\[bh-session-skills\][\s\S]*?\[\/bh-session-skills\]/g, "")).filter(s => s.trim());
        output.system.splice(0, output.system.length, ...clean, block);
      }
    },
    config: async (config) => {
      applyPackSkillsToConfig(root, config);
    },

    /** Pack 流程系统提示：doc-index + 全局/Pack nudge → input.system */
    "chat.params": async (input) => {
      try {
        const packId = resolveSessionPack(root, input?.sessionID);
        const loadResult = resolveLoadResult(root, packId
          ? { mode: "pack", packIdOverride: packId }
          : { mode: "guide" });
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
