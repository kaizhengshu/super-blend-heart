/** 系统仓库批量导入：把绝对目录下的一级子文件夹登记为系统。 */
import fs from "node:fs";
import path from "node:path";
import { summarizeProjectMap, saveProjectMapSystems } from "./bh-route-lib.js";

export function normalizeSystemId(name) {
  return String(name || "").normalize("NFKD").replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/^[^a-z]+/, "");
}

/** 只识别一级文件夹，初始名称严格使用文件夹名。 */
export function discoverProjects(sourcePath) {
  const root = path.resolve(sourcePath);
  const projects = [];
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); }
  catch (error) { return { ok: false, error: "directory_unreadable", message: error.message, projects }; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.startsWith(".")) continue;
    projects.push({
      folderName: entry.name,
      id: normalizeSystemId(entry.name),
      path: path.join(root, entry.name),
      guide: "-",
    });
  }
  return { ok: true, projects, skipped: [] };
}

function inspectSystemsDirectory(blendHeartRoot, input) {
  const sourcePath = String(input?.sourcePath || "").trim();
  if (!sourcePath) return { ok: false, error: "source_path_required" };
  if (!path.isAbsolute(sourcePath)) return { ok: false, error: "absolute_path_required" };
  let stat;
  try { stat = fs.statSync(sourcePath); } catch { return { ok: false, error: "directory_not_found" }; }
  if (!stat.isDirectory()) return { ok: false, error: "not_a_directory" };
  const discovery = discoverProjects(sourcePath);
  if (!discovery.ok) return discovery;
  if (!discovery.projects.length) return { ok: false, error: "no_projects_found", sourcePath: path.resolve(sourcePath) };
  const rows = summarizeProjectMap(blendHeartRoot).rows.map((row) => ({ ...row }));
  const existingIds = rows.map((row) => row.id);
  const existing = new Set(existingIds);
  const projects = discovery.projects.map((project) => ({
    ...project,
    status: project.id ? (existing.has(project.id) ? "existing" : "new") : "invalid",
    existingPath: rows.find((row) => row.id === project.id)?.path || null,
  }));
  return { ok: true, sourcePath: path.resolve(sourcePath), projects, skipped: [], rows, existing, existingIds };
}

/** 只分析，不写 project_map。 */
export function previewSystemsDirectory(blendHeartRoot, input) {
  const inspected = inspectSystemsDirectory(blendHeartRoot, input);
  if (!inspected.ok) return inspected;
  return { ok: true, sourcePath: inspected.sourcePath, discovered: inspected.projects.length,
    projects: inspected.projects, existingIds: inspected.existingIds, skipped: inspected.skipped };
}

/** 按用户勾选与修改后的系统 ID 导入；文件路径始终由后端一级目录重新解析。 */
export function importSystemsDirectory(blendHeartRoot, input) {
  const inspected = inspectSystemsDirectory(blendHeartRoot, input);
  if (!inspected.ok) return inspected;
  const selections = Array.isArray(input?.selections) ? input.selections : [];
  if (!selections.length) return { ok: false, error: "no_projects_selected" };
  const byFolder = new Map(inspected.projects.map((project) => [project.folderName, project]));
  const normalized = [];
  for (const raw of selections) {
    const folderName = String(raw?.folderName || "");
    const project = byFolder.get(folderName);
    if (!project) return { ok: false, error: "unknown_project_folders", folders: [folderName] };
    const id = String(raw?.id || "").trim();
    if (!id || !/^[a-z][a-z0-9-]*$/.test(id)) {
      return { ok: false, error: "invalid_system_id", folderName, id };
    }
    normalized.push({ ...project, id });
  }
  const ids = normalized.map((project) => project.id);
  const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicateIds.length) return { ok: false, error: "duplicate_selected_ids", ids: [...new Set(duplicateIds)] };

  const rows = inspected.rows;
  const existing = inspected.existing;
  const added = [];
  const merged = [];
  for (const project of normalized) {
    if (existing.has(project.id)) {
      const current = rows.find((row) => row.id === project.id);
      merged.push({ id: project.id, existingPath: current?.path, discoveredPath: project.path });
    } else {
      rows.push({ id: project.id, path: project.path, guide: "-" });
      existing.add(project.id);
      added.push(project);
    }
  }
  const saved = saveProjectMapSystems(blendHeartRoot, rows);
  if (!saved.ok) return saved;
  const map = summarizeProjectMap(blendHeartRoot);
  return { ok: true, sourcePath: inspected.sourcePath, selected: normalized.length, added, merged,
    skipped: [], view: { ok: map.ok, markdown: map.markdown, rows: map.rows } };
}
