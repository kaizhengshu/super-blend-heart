#!/usr/bin/env node
/**
 * 需求中心固定假数据 API 验收。
 * 用法：node verification/scripts/test-requirements-api.mjs
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = 18897;
const BASE = `http://127.0.0.1:${PORT}`;
const fails = [];
const ok = (name, condition) => {
  if (condition) console.log(`  ✓ ${name}`);
  else {
    console.log(`  ✗ ${name}`);
    fails.push(name);
  }
};

let proc = null;

function start() {
  return new Promise((resolve, reject) => {
    proc = spawn(process.execPath, ["tools/bh-console-api/index.mjs", "--port", String(PORT)], {
      cwd: ROOT,
      env: { ...process.env, BH_BATCH_STUB: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const timer = setTimeout(() => reject(new Error(`console API 启动超时：${output.slice(-500)}`)), 15000);
    proc.stdout?.on("data", (chunk) => {
      output += String(chunk);
      if (output.includes("listening")) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.stderr?.on("data", (chunk) => {
      output += String(chunk);
    });
    proc.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function request(url) {
  const res = await fetch(BASE + url);
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

async function main() {
  console.log("test-requirements-api\n");
  await start();

  const team = await request("/api/v1/requirements?scope=team&team=CTT449");
  ok("团队列表返回 200", team.status === 200);
  ok("团队列表标记为固定假数据", team.body.demo === true);
  ok("团队信息正确", team.body.team?.id === "CTT449" && team.body.team?.name === "商城研发团队");
  ok("数据源与同步时间固定", team.body.dataSource === "a1 本地最新版本" && team.body.lastSyncedAt === "2026/12/4 14:57:26");
  ok("团队总数为 12", team.body.total === 12);
  ok("按版本分为两组", team.body.groups?.length === 2);
  ok("分组数量与需求数量一致", team.body.groups.every((group) => group.total === group.items.length));
  ok("总数等于分组之和", team.body.groups.reduce((sum, group) => sum + group.total, 0) === 12);
  const firstGroup = team.body.groups.find((group) => group.version === "20261230");
  ok("第一个版本组含 1 条需求", firstGroup && firstGroup.total === 1 && firstGroup.items[0].id === "P675045");
  const detailGroup = team.body.groups.find((group) => group.version === "20261230-FYBFZ-商城平台-商城");
  ok("第二个版本组含 11 条需求", detailGroup && detailGroup.total === 11);
  ok("团队列表包含 P674780", detailGroup.items.some((item) => item.id === "P674780"));
  const roleField = /^(产品|架构|测试)[A-Z]$/;
  ok(
    "列表人员字段均为角色占位",
    team.body.groups.every((group) =>
      group.items.every((item) => roleField.test(item.domainProduct) && roleField.test(item.architect) && roleField.test(item.testOwner)),
    ),
  );

  const mine = await request("/api/v1/requirements?scope=mine&team=CTT449");
  ok("我的列表返回 200", mine.status === 200);
  ok("我的范围总数为 4", mine.body.total === 4);
  ok("我的范围仅返回标记为我的需求", mine.body.groups.every((group) => group.items.every((item) => item.mine)));
  ok("我的范围不改变版本分组结构", mine.body.groups.length === 1 && mine.body.groups[0].versionId === "14591");

  const defaultTeam = await request("/api/v1/requirements");
  ok("缺省团队参数默认 CTT449", defaultTeam.status === 200 && defaultTeam.body.team?.id === "CTT449");

  const detail = await request("/api/v1/requirements/CTT449/P674780");
  const taskList = detail.body.requirement?.tasks || [];
  ok("需求详情返回 200", detail.status === 200);
  ok("详情标题正确", detail.body.requirement?.title === "【商品下架通知】膨胀标价");
  ok("P674780 固定挂 10 个 R 任务", taskList.length === 10);
  ok("R 任务编号唯一", new Set(taskList.map((task) => task.id)).size === 10);
  ok("R 任务编号均以 R 开头", taskList.every((task) => /^R\d+$/.test(task.id)));
  ok("R 任务包含处理人 / 研发系统 / 服务", taskList.every((task) => task.owner && task.system && task.service));
  ok("R 任务处理人均为角色占位", taskList.every((task) => /^研发[A-Z]$/.test(task.owner)));
  ok("任务初始 A2 状态为新建", taskList.every((task) => task.a2Status === "新建"));
  ok("首个 R 任务为 R744468", taskList[0]?.id === "R744468" && taskList[0]?.title === "商品下架通知");
  ok("存在已绑定流程的 R 任务", taskList.some((task) => task.processName !== "未绑定流程"));
  ok("存在带详设文档的 R 任务", taskList.some((task) => task.designDoc?.content));
  ok("需求级流程字段齐全", detail.body.requirement?.flow?.name === "需求开发流程" && detail.body.requirement?.flow?.currentNode === "R01 需求分析");
  ok("需求文档随详情下发", Boolean(detail.body.requirement?.requirementDoc?.content));

  const missingTeam = await request("/api/v1/requirements?scope=team&team=NOPE");
  ok("未知团队返回 404", missingTeam.status === 404 && missingTeam.body.error === "team_not_found");
  const missingRequirement = await request("/api/v1/requirements/CTT449/P0");
  ok("未知需求返回 404", missingRequirement.status === 404 && missingRequirement.body.error === "requirement_not_found");
  const wrongTeam = await request("/api/v1/requirements/NOPE/P674780");
  ok("需求详情未知团队返回 404", wrongTeam.status === 404);
}

try {
  await main();
} catch (error) {
  fails.push(`未捕获异常：${error.message}`);
  console.error(error);
} finally {
  if (proc) proc.kill();
}

if (fails.length) {
  console.error(`\n失败 ${fails.length} 项：\n- ${fails.join("\n- ")}`);
  process.exit(1);
}
console.log("\n全部通过");
