/** Session-scoped skill discovery and loading; never consumes the global handoff. */
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { resolveSessionPack } from './bh-pack-mount-lib.js';
import { resolveLoadResult } from './bh-load-result-lib.js';
import {assertRunSkillPins} from './bh-node-skill-pin-lib.js';

export async function resolveSessionSkillLoad(root, sessionID, getSession) {
  let sessions = {};
  try { sessions = JSON.parse(fs.readFileSync(path.join(root, '.opencode/bh-welcome-session.json'), 'utf8')).sessions || {}; } catch {}
  const visited = new Set();
  let id = sessionID;
  while (id && !visited.has(id) && visited.size < 8) {
    visited.add(id);
    const pack = resolveSessionPack(root, id);
    const meta = sessions[id];
    if (pack || meta) {
      if(meta?.source==='batch'&&Array.isArray(meta.skill_pins))assertRunSkillPins(root,meta.skill_pins)
      return resolveLoadResult(root, {
      mode: pack ? 'pack' : 'guide', packIdOverride: pack || undefined,
      skillPathsOverride: meta?.source === 'batch' && Array.isArray(meta.skill_paths) ? meta.skill_paths : undefined,
    });
    }
    if (!getSession) break;
    try { const response = await getSession(id); id = (response?.data || response)?.parentID; } catch { break; }
  }
  return resolveLoadResult(root, { mode: 'guide' });
}

function allowed(name, rules) {
  let action = 'deny';
  for (const [pattern, value] of Object.entries(rules || {})) {
    const regex = '^' + pattern.split('*').map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$';
    if (new RegExp(regex).test(name)) action = value;
  }
  return action === 'allow';
}

export function sessionSkillCatalog(load) {
  if (load._mount?.error) throw new Error(`Skill mount failed: ${load._mount.error}`);
  const entries = new Map();
  const mount = load._mount;
  for (const base of mount.paths_abs) {
    const visited = new Set();
    function walk(dir) {
      let real;
      try { real = fs.realpathSync(dir); } catch { return; }
      if (visited.has(real)) return;
      visited.add(real);
      const file = path.join(dir, 'SKILL.md');
      if (fs.existsSync(file)) {
        const name = path.basename(dir);
        if (!mount.skills.includes(name) || !allowed(name, mount.skill_permission)) return;
        if (mount.dropped?.some(d => d.name === name && path.resolve(d.from) === path.resolve(base))) return;
        try {
          const text = fs.readFileSync(file, 'utf8');
          const match = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
          const fm = match ? parse(match[1]) : {};
          entries.set(name, { name, description: String(fm?.description || ''), file, body: match ? text.slice(match[0].length) : text });
        } catch {
          // A malformed/unreadable local skill is unavailable, not a failure of every session.
        }
        return;
      }
      let children;
      try { children = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const ent of children) {
        const child = path.join(dir, ent.name);
        try { if (ent.isDirectory() || (ent.isSymbolicLink() && fs.statSync(child).isDirectory())) walk(child); } catch {}
      }
    }
    walk(base);
  }
  return entries;
}

export function formatSessionSkills(catalog) {
  return '[bh-session-skills]\n本会话可用技能（仅限此列表；使用 skill 工具按需加载正文）：\n' +
    [...catalog.values()].map(s => `- ${s.name}: ${s.description.replace(/\s+/g, ' ')}`).join('\n') + '\n[/bh-session-skills]';
}

export function requireSessionSkill(catalog, name) {
  const skill = catalog.get(name);
  if (!skill) throw new Error(`Skill ${JSON.stringify(name)} is not available in this session (本会话不可用).`);
  return skill;
}
