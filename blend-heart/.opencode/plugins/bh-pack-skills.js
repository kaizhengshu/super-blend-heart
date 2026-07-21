/**
 * bh-pack-skills — Pack 技能挂载插件（生产 ①）
 *
 * 做什么：
 * - 开题阶段：只挂 common（与盘上 active_pack 无关），欢迎语恒定
 * - 本会话已选 Pack（armed / 已路由会话）：按 active_pack 挂 skills.paths
 * - 仅当本会话已选 superpowers 时注入 using-superpowers bootstrap
 * - 提供调试工具 bh_debug_pack_skills；server.connected 时写调试快照
 *
 * 不做：不负责开题选 Pack、不负责交付门禁（见 welcome / dev-runtime）。
 * 逻辑真源：lib/bh-pack-mount-lib.js
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tool } from "@opencode-ai/plugin";
import { resolveBlendHeartRoot } from "../lib/bh-route-lib.js";
import {
  applyMountToConfig,
  resolveMount,
  resolveGuideMount,
  shouldMountActivePack,
  setPackMountArmed,
  writeMountDebug,
} from "../lib/bh-pack-mount-lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_BLEND_ROOT = path.resolve(__dirname, "../..");

function resolveHostMount(root) {
  // 无已选 Pack 会话 → 开题挂载（欢迎语不随 Pack 变）
  if (!shouldMountActivePack(root)) {
    setPackMountArmed(root, false);
    return resolveGuideMount(root);
  }
  return resolveMount(root);
}

function applyPackSkillsToConfig(root, config) {
  const mount = resolveHostMount(root);
  applyMountToConfig(config, mount);
  return mount;
}

function extractAndStripFrontmatter(content) {
  const match = content.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) return { frontmatter: {}, content };
  const frontmatterStr = match[1];
  const body = match[2];
  const frontmatter = {};
  for (const line of frontmatterStr.split("\n")) {
    const colonIdx = line.indexOf(":");
    if (colonIdx > 0) {
      const key = line.slice(0, colonIdx).trim();
      const value = line
        .slice(colonIdx + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      frontmatter[key] = value;
    }
  }
  return { frontmatter, content: body };
}

/** @type {string|null|undefined} */
let _bootstrapCache;

function getSuperpowersBootstrap(root) {
  if (_bootstrapCache !== undefined) return _bootstrapCache;
  const skillPath = path.join(
    root,
    "plugin/hourly-skills/superpowers/using-superpowers/SKILL.md",
  );
  if (!fs.existsSync(skillPath)) {
    _bootstrapCache = null;
    return null;
  }
  const fullContent = fs.readFileSync(skillPath, "utf8");
  const { content } = extractAndStripFrontmatter(fullContent);
  const toolMapping = `**Tool Mapping for OpenCode:**
When skills request actions, substitute OpenCode equivalents:
- Create or update todos → \`todowrite\`
- \`Subagent (general-purpose):\` → \`task\` with \`subagent_type: "general"\`
- Invoke a skill → OpenCode's native \`skill\` tool
- Read files → \`read\`
- Create, edit, or delete files → \`apply_patch\`
- Run shell commands → \`bash\`
- Search files → \`grep\`, \`glob\`
- Fetch a URL → \`webfetch\`

Use OpenCode's native \`skill\` tool to list and load skills.`;

  _bootstrapCache = `<EXTREMELY_IMPORTANT>
You have superpowers.

**IMPORTANT: The using-superpowers skill content is included below. It is ALREADY LOADED - you are currently following it. Do NOT use the skill tool to load "using-superpowers" again - that would be redundant.**

${content}

${toolMapping}
</EXTREMELY_IMPORTANT>`;
  return _bootstrapCache;
}

/**
 * 仅本会话已走开题并选定 superpowers 后才注入 bootstrap。
 * 欢迎语不得随盘上 active_pack 变化。
 */
function sessionChoseSuperpowers(root, sessionID) {
  if (!sessionID) return false;
  try {
    const raw = fs.readFileSync(
      path.join(root, ".opencode/bh-welcome-session.json"),
      "utf8",
    );
    const state = JSON.parse(raw);
    const meta = state?.sessions?.[sessionID];
    if (!meta || typeof meta !== "object") return false;
    return meta.agent === "bh-superpowers" || meta.pack === "superpowers";
  } catch {
    return false;
  }
}

export const BhPackSkillsPlugin = async ({ directory }) => {
  const root = resolveBlendHeartRoot(directory || PLUGIN_BLEND_ROOT);

  return {
    tool: {
      bh_debug_pack_skills: tool({
        description:
          "调试：列出当前 Pack 挂载的 skill name，写入 bh-pack-skills-debug.json",
        args: {},
        async execute() {
          const config = { permission: { "*": "allow" }, skills: {} };
          const mount = applyPackSkillsToConfig(root, config);
          const { file, out } = writeMountDebug(root, mount, "tool");
          return {
            title: "bh-pack-skills-debug",
            output: JSON.stringify(out, null, 2),
            metadata: {
              file,
              skills: out.skills,
              active_pack: out.active_pack,
              guide: mount.source === "welcome-guide",
            },
          };
        },
      }),
    },

    config: async (config) => {
      const mount = applyPackSkillsToConfig(root, config);
      writeMountDebug(root, mount, "config");
    },

    event: async ({ event }) => {
      if (event.type !== "server.connected") return;
      const config = { permission: { "*": "allow" }, skills: {} };
      const mount = applyPackSkillsToConfig(root, config);
      writeMountDebug(root, mount, "server.connected");
    },

    "experimental.chat.messages.transform": async (_input, output) => {
      const bootstrap = getSuperpowersBootstrap(root);
      if (!bootstrap || !output.messages?.length) return;
      const firstUser = output.messages.find((m) => m.info?.role === "user");
      if (!firstUser?.parts?.length) return;

      const sessionID = firstUser.info?.sessionID;
      const agent = String(firstUser.info?.agent || "").trim();
      // 开题或未选 SP：永不注入（与盘上 active_pack 无关）
      if (agent === "bh-welcome") return;
      if (!sessionChoseSuperpowers(root, sessionID)) return;

      if (
        firstUser.parts.some(
          (p) =>
            p.type === "text" &&
            typeof p.text === "string" &&
            p.text.includes("EXTREMELY_IMPORTANT"),
        )
      ) {
        return;
      }
      const ref = firstUser.parts[0];
      firstUser.parts.unshift({ ...ref, type: "text", text: bootstrap });
    },
  };
};

export default {
  id: "bh.pack-skills",
  server: BhPackSkillsPlugin,
};
