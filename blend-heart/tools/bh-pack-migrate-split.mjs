#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadPackConfig, loadYaml } from "../.opencode/lib/bh-pack-mount-lib.js";

const args = process.argv.slice(2); const rootArg = args[args.indexOf("--root") + 1]; const root = path.resolve(rootArg || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")); const dry = args.includes("--dry-run");
const remove = new Set(["bh-dev-assist", "bmad"]);
function scalar(v) { if (v === null || v === undefined) return "null"; if (typeof v === "boolean" || typeof v === "number") return String(v); const s = String(v); return /^[a-zA-Z0-9_.\/-]+$/.test(s) ? s : JSON.stringify(s); }
function yaml(obj, n = 0) { const p = " ".repeat(n); return Object.entries(obj).map(([k,v]) => Array.isArray(v) ? `${p}${k}:\n${v.map(x => `${p}  - ${scalar(x)}`).join("\n")}` : v && typeof v === "object" ? `${p}${k}:\n${yaml(v,n+2)}` : `${p}${k}: ${scalar(v)}`).join("\n"); }
function write(file, text) { if (!dry) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, "utf8"); } }
const cfg = loadPackConfig(root); const packs = cfg.packs || {}; const backup = path.join(root, `.pack-migrate-backup-${Date.now()}`); if (!dry) { fs.mkdirSync(backup, { recursive: true }); for (const rel of ["registry/packs.yaml", "control/pack-load.yaml"]) { const src = path.join(root, rel); if (fs.existsSync(src)) { fs.mkdirSync(path.dirname(path.join(backup, rel)), { recursive: true }); fs.copyFileSync(src, path.join(backup, rel)); } } }
const index = { packs_version: 2, common_skills: cfg.commonPaths || [], pack_common_skills: cfg.packCommonPaths || [], system_nudge: cfg.packsDoc.system_nudge || "registry/system-nudge.md", welcome_boot: cfg.packsDoc.welcome_boot || "registry/welcome-boot.md", defaults: cfg.packsDoc.defaults || {}, packs: {} }; const report = { root, dryRun: dry, migrated: [], removed: [], missing: [], backup: dry ? null : backup };
for (const [id, def] of Object.entries(packs)) { if (remove.has(id)) {
    report.removed.push(id);
    for (const rel of [`packs/${id}`, `skills/pack/${id}`, `.opencode/agents/${id === "bmad" ? "bh-bmad" : id}.md`, `.opencode/commands/${id}-start-work.md`]) {
      const target = path.join(root, rel);
      if (!dry && fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
    }
    continue;
  } const manifest = { format_version: 1, id, version: String(def.version || "0.1.0"), label: String(def.label || id), category: String(def.category || "other"), entry: String(def.entry || ""), entry_type: String(def.entry_type || "skill"), agent: def.agent ? String(def.agent) : null, output: def.output ? String(def.output) : null, uploader: String(def.uploader || ""), description: String(def.description || "") }; write(path.join(root, "packs", id, "pack.yaml"), yaml(manifest) + "\n"); index.packs[id] = { manifest: `packs/${id}/pack.yaml`, route_id: def.route_id != null ? String(def.route_id) : id, status: def.status || "active" }; report.migrated.push(id); }
write(path.join(root, "registry/packs.yaml"), yaml(index) + "\n"); const loadPath = path.join(root, "control/pack-load.yaml"); const load = loadYaml(loadPath) || {}; if (Array.isArray(load.disabled_packs)) { load.disabled_packs = load.disabled_packs.filter(x => !remove.has(String(x))); write(loadPath, `disabled_packs:\n${load.disabled_packs.length ? load.disabled_packs.map(x => `  - ${x}`).join("\n") : "  []"}\n`); }
console.log(JSON.stringify(report, null, 2));
