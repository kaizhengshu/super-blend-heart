import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assets = path.join(__dirname, "assets");
const origin = "http://127.0.0.1:8787";
const topicId = encodeURIComponent("全流程演练0818-t20260818-9109");

const pages = [
  ["01-topics.png", `/pack/topics`],
  ["02-topic-detail.png", `/pack/topics/${topicId}`],
  ["03-templates.png", `/batch/templates`],
  ["04-jobs.png", `/batch/jobs`],
  ["05-job-edit-pack.png", `/batch/jobs/job-pbytor/edit`],
  ["06-job-edit-prompt.png", `/batch/jobs/job-hk4x8l/edit`],
  ["07-runs.png", `/batch/runs`],
  ["08-run-detail.png", `/batch/runs/run-20260818-140415-920ea6`],
  ["09-supervisor.png", `/batch/supervisor`],
  ["10-companion.png", `/agent/companion`],
  ["11-packs.png", `/config/packs`],
  ["12-pack-detail.png", `/config/packs/bh-dev-assist`],
  ["13-load.png", `/config/load`],
  ["14-skills.png", `/config/skills`],
  ["15-platform.png", `/config/platform`],
  ["16-systems.png", `/config/systems`],
  ["17-doctor.png", `/config/doctor`],
  ["18-help-usage.png", `/help/usage`],
  ["19-help-arch.png", `/help/arch`],
  ["20-arch-svg.png", `/help/control-plane-layers.svg`],
];

for (const [file, urlPath] of pages) {
  const out = path.join(assets, file);
  const url = origin + urlPath;
  console.log("shot", file, url);
  const r = spawnSync(
    "npx",
    [
      "playwright",
      "screenshot",
      "--viewport-size=1440,900",
      "--wait-for-timeout=1800",
      "--timeout=45000",
      url,
      out,
    ],
    { cwd: "c:\\super-blend-heart\\blend-heart\\bh-web", stdio: "inherit", shell: true },
  );
  if (r.status !== 0) {
    console.error("failed", file, r.status);
  }
}
console.log("done");
