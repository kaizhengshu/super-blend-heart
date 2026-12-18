/**
 * 状态持久化：context.json / events.jsonl / checkpoint.json
 * 原子写（tmp + rename）；默认目录 control/superagent（gitignore）。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const MODULE_ROOT = path.resolve(__dirname, "..");

export function stateDir() {
  return process.env.SUPERAGENT_STATE_DIR
    ? path.resolve(process.env.SUPERAGENT_STATE_DIR)
    : path.resolve(MODULE_ROOT, "..", "control", "superagent");
}

export function missionDir(missionId) {
  return path.join(stateDir(), "missions", String(missionId));
}

export function writeJSONAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), "utf8");
  fs.renameSync(tmp, file);
  return file;
}

export function readJSON(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

export function saveMission(mission) {
  return writeJSONAtomic(path.join(missionDir(mission.id), "context.json"), mission);
}

export function loadMission(missionId) {
  return readJSON(path.join(missionDir(missionId), "context.json"));
}

export function appendEvent(missionId, event) {
  const file = path.join(missionDir(missionId), "events.jsonl");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(event) + "\n", "utf8");
}

export function readEvents(missionId, limit = 500) {
  const file = path.join(missionDir(missionId), "events.jsonl");
  try {
    const lines = fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean);
    return lines.slice(-limit).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

export function saveCheckpoint(missionId, snapshot) {
  return writeJSONAtomic(path.join(missionDir(missionId), "checkpoint.json"), snapshot);
}

export function loadCheckpoint(missionId) {
  return readJSON(path.join(missionDir(missionId), "checkpoint.json"));
}
