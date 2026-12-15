import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const write = path.join(__dirname, "write-control-plane-svg.mjs");
const r = spawnSync(process.execPath, [write], { stdio: "inherit" });
process.exit(r.status ?? 1);
